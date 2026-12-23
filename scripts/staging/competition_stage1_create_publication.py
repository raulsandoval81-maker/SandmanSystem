"""Protected phase 1 only: create the absent staging publication callable.

No existing callable, Hosting deployment, Firestore event, or IAM policy is
written. Only the newly-created revision can receive the separately approved
browser transport setting. A subsequent gated phase handles parity updates.
"""
import hashlib
import importlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
import time
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, build_opener
from urllib.error import HTTPError, URLError
import zipfile

p = importlib.import_module("competition-schedule-readonly")
legacy = importlib.import_module("competition-stage-create")
PROJECT, NUMBER, PARENT = p.PROJECT, p.NUMBER, p.PARENT
CANDIDATE = "ffa65c190bc229f92f5012dfda9a5c834f91ea6c"
RELEASE = "competition-stage1-prerequisites-1352"
ACTION = "competition-stage1-create-publication"
APPROVAL = "APPROVE_STAGE1_PUBLICATION_CREATE_STAGING_ONLY"
TRANSPORT = "APPROVE_STAGE1_PUBLICATION_TEST_TRANSPORT_ONLY"
ENTRY = "setCompetitionPublication"
RESOURCE = PARENT + "/functions/" + ENTRY
SERVICE = PARENT + "/services/" + ENTRY.lower()
WORKFLOW = p.REPO + "/.github/workflows/staging-exact-sha-release.yml@refs/heads/main"
OUT = Path("competition-stage1-publication-create-receipt.json")
ROOT = Path(__file__).resolve().parent
REVIEW = ROOT / "competition-stage1-prerequisites" / "review-manifest.json"
BASELINE_REVIEW_DIGEST = "aae28c8cccaa65fdc182f8b6a28aad0117b6c749a76872757fbdea1951c20b64"
UPDATES = ("listCompetitionEvents", "listMyCompetitionEvents", "upsertCompetitionEvent")
OVERLAY = ("lib/competitions/competitionAcademy.js", "lib/competitions/setCompetitionPublication.js")
OP = build_opener(p.NoRedirect())

def need(condition, message):
    if not condition:
        raise p.Blocked(message)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def guard(env):
    exact = {"GITHUB_REPOSITORY": p.REPO, "GITHUB_REF": "refs/heads/main",
             "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
             "GITHUB_WORKFLOW_REF": WORKFLOW, "CONFIRM_PROJECT": PROJECT,
             "RELEASE_ID": RELEASE, "ACTION": ACTION, "CANDIDATE": CANDIDATE,
             "CREATE_APPROVAL": APPROVAL, "TRANSPORT_APPROVAL": TRANSPORT}
    need(all(env.get(k) == v for k, v in exact.items()), "Incorrect protected create-only dispatch")
    need(re.fullmatch("[a-f0-9]{40}", env.get("GITHUB_SHA", "")) and
         env.get("CONFIRM_HEAD") == env["GITHUB_SHA"], "Confirm exact merged installer revision")
    need(re.fullmatch("[1-9][0-9]*", env.get("GITHUB_RUN_ID", "")), "Missing run ID")
    need((ROOT.parent.parent / ".github/workflows/staging-exact-sha-release.yml").stat().st_size <= 512000,
         "Workflow exceeds GitHub size limit")

def reviewed():
    raw = REVIEW.read_bytes()
    need(sha(raw) == BASELINE_REVIEW_DIGEST, "Reviewed inventory moved")
    data = json.loads(raw)
    need(data["project"] == PROJECT and set(data["functionBaseline"]) == set(UPDATES) | {ENTRY}
         and data["functionBaseline"][ENTRY]["blocked"].endswith("HTTP 404"), "Incorrect staging absence receipt")
    return data

def record(state):
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2, sort_keys=True)+"\n")
    tmp.replace(OUT)

def host_baseline(token, expected):
    release, version = p.active_hosting(token)
    need((release, version) == (expected["release"], expected["version"]), "Staging Hosting release drifted")
    detail = p.read_json("Staging Hosting configuration", p.HOST + version, token)
    need(detail.get("status") == "FINALIZED" and p.sha_json(detail["config"]) == expected["configDigest"], "Hosting config drifted")
    need(p.hosting_inventory(token, version) == expected["manifestDigest"], "Hosting manifest drifted")
    need(p.active_hosting(token) == (release, version), "Hosting release changed")

def read_baseline(token, name, expected):
    row = p.read_function(token, name)
    def verify_rollback(credential, pinned, entry):
        need(entry == name and pinned == expected["source"], "Existing callable source drifted: "+name)
        return sha(archive(credential, expected, row))
    evidence = p.function_evidence(token, name, row, archive_verifier=verify_rollback)
    need(evidence["revision"].rsplit("/", 1)[-1] == expected["revision"]
         and evidence["build"] == expected["build"]
         and evidence["source"] == expected["source"]
         and evidence["sourceSha256"] == expected["sourceSha256"]
         and evidence["functionConfigurationSha256"] == expected["functionConfigDigest"]
         and evidence["revisionConfigurationSha256"] == expected["revisionConfigDigest"], "Existing callable baseline drifted: "+name)
    service = row["serviceConfig"]["service"]
    policy = p.read_json("Existing callable IAM policy", p.FUNCTIONS+PARENT+"/functions/"+name+":getIamPolicy", token)
    run_policy = p.read_json("Existing service IAM policy", legacy.RUN+service+":getIamPolicy", token)
    need(p.sha_json(policy)==expected["functionIamDigest"] and p.sha_json(run_policy)==expected["runIamDigest"], "Existing IAM drifted: "+name)
    return row

def read_archive_bytes(url, headers):
    with OP.open(Request(url, headers=headers), timeout=90) as response:
        need(response.status == 200, "Rollback archive response was not a complete download")
        raw = response.read(250_000_001)
    need(0 < len(raw) <= 250_000_000, "Rollback archive is empty or too large")
    return raw

def archive(token, expected, row=None):
    src=expected["source"]
    need(src["bucket"]=="gcf-v2-sources-"+NUMBER+"-us-central1" and re.fullmatch(r"[A-Za-z0-9_./-]+",src["object"])
         and not {"", ".", ".."}.intersection(src["object"].split("/")) and re.fullmatch("[1-9][0-9]*",src["generation"]), "Unexpected rollback source")
    url="https://storage.googleapis.com/storage/v1/b/"+src["bucket"]+"/o/"+quote(src["object"],safe="")+"?"+urlencode({"alt":"media","generation":src["generation"]})
    try:
        raw=read_archive_bytes(url, {"Authorization":"Bearer "+token})
    except HTTPError as error:
        if error.code != 403:
            raise p.Blocked(f"Rollback source read: HTTP {error.code}") from None
        need(row is not None, "Signed rollback source requires verified Function metadata")
        resolved=row.get("buildConfig", {}).get("sourceProvenance", {}).get("resolvedStorageSource", {})
        pinned={k: str(resolved.get(k, "")) for k in ("bucket", "object", "generation")}
        entry=row.get("buildConfig", {}).get("entryPoint")
        need(pinned==src and entry in UPDATES and row.get("name")==PARENT+"/functions/"+entry,
             "Signed rollback source does not match reviewed Function")
        # Use the existing generation-checked Cloud Functions signed-download
        # method, without forwarding the bearer token to the signed URL.
        # The helper rechecks the live Function after download; exact bytes
        # must still match the pinned archive, even if direct GET was denied.
        raw=legacy.signed_source_digest(token, row, archive_reader=read_archive_bytes, read_targets=UPDATES)
    except (URLError, OSError):
        raise p.Blocked("Rollback source read: network or I/O error") from None
    need(sha(raw)==expected["sourceSha256"],"Archive hash changed")
    need(zipfile.is_zipfile(io.BytesIO(raw)), "Rollback source is not a readable ZIP")
    with zipfile.ZipFile(io.BytesIO(raw)) as bundle:
        need(bool(bundle.namelist()), "Rollback source archive is empty")
    return raw

def safe_entries(raw):
    entries={}
    total=0
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for item in z.infolist():
            if item.is_dir():continue
            name=item.filename.removeprefix("./")
            parts=PurePosixPath(name).parts
            need(name and not name.startswith("/") and "\\" not in name and ".." not in parts and name not in entries
                 and (item.external_attr>>16)&0o170000 != 0o120000, "Invalid archive entry")
            total+=item.file_size
            need(total<=300_000_000,"Archive too large")
            entries[name]=z.read(item)
    return entries

def package(raw, compiled, expected):
    entries=safe_entries(raw)
    for name,digest in expected["sourceFiles"].items():
        need(name in entries and sha(entries[name])==digest,"Archived module drift: "+name)
    need("package.json" in entries and "package-lock.json" in entries,"Missing archived dependency manifest")
    manifest=json.loads(entries["package.json"])
    need(str(manifest.get("engines",{}).get("node"))=="22","Unexpected archived runtime")
    # Preserve exact archived dependency bytes; package only the two reviewed
    # replacement modules and a minimal new entry. Never use main's compiled
    # staff policy or dependencies in place of the verified staging archive.
    for name in OVERLAY:
        path=Path(compiled)/name
        need(path.is_file() and not path.is_symlink(),"Missing compiled reviewed module")
        entries[name]=path.read_bytes()
    manifest["main"]="stage1-publication.cjs"
    manifest["scripts"]={"gcp-build":""}
    entries["package.json"]=json.dumps(manifest,sort_keys=True).encode()
    entries["stage1-publication.cjs"]=(
      "const { getApps, initializeApp } = require('firebase-admin/app');\n"
      "if (!getApps().length) initializeApp();\n"
      "exports.setCompetitionPublication = require('./lib/competitions/setCompetitionPublication.js').setCompetitionPublication;\n").encode()
    # Check every local relative import in the new callable dependency closure.
    visited=set()
    pending=["stage1-publication.cjs"]
    import posixpath
    while pending:
        name=pending.pop()
        if name in visited:continue
        need(name in entries,"Missing archived relative dependency: "+name)
        visited.add(name)
        text=entries[name].decode("utf-8")
        for _,ref in re.findall(r"""\brequire\(\s*(['"])(\.[^'"]+)\1\s*\)""",text):
            target=posixpath.normpath(posixpath.join(posixpath.dirname(name),ref))
            if not target.endswith((".js",".cjs",".json")):target+=".js"
            need(not target.startswith("../"),"Relative dependency escapes archive")
            if target.endswith((".js",".cjs")):pending.append(target)
            else:need(target in entries,"Missing JSON dependency")
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
        for name,data in sorted(entries.items()):z.writestr(name,data)
    result=out.getvalue()
    need(0<len(result)<=10_000_000,"Review archive exceeds approved size")
    return result

def created_snapshot(token, run_id, archive_sha):
    row=p.read_function(token,ENTRY)
    service=row["serviceConfig"]["service"]
    need(row["name"]==RESOURCE and row["state"]=="ACTIVE" and row["environment"]=="GEN_2"
         and row["buildConfig"]["entryPoint"]==ENTRY and row["labels"].get("sandman-create-run")==run_id
         and row["labels"].get("sandman-source-sha")==CANDIDATE
         and service in (SERVICE,SERVICE.replace(PROJECT,NUMBER,1)),"New callable identity or ownership mismatch")
    revision=row["serviceConfig"].get("revision","")
    need(re.fullmatch(r"setcompetitionpublication-[a-z0-9-]+",revision)
         and row["buildConfig"].get("runtime")=="nodejs22","Unexpected new callable revision/runtime")
    verified=legacy.verify_source_archive(token,row,archive_sha)
    run=p.read_json("Read new service",legacy.RUN+service,token)
    revision_ref=service+"/revisions/"+revision
    need(run.get("latestReadyRevision")==revision_ref
         and any(t.get("percent")==100 and t.get("revision") in (revision,revision_ref) for t in run.get("trafficStatuses", [])),
         "New callable traffic is not on the verified revision")
    return row,run,verified

def enable_transport(token, run_id, archive_sha, expected_revision):
    row,run,_=created_snapshot(token,run_id,archive_sha)
    need(row["serviceConfig"]["revision"]==expected_revision and run.get("etag"),"New service drifted")
    service=row["serviceConfig"]["service"]
    before=p.sha_json(p.read_json("New service IAM policy",legacy.RUN+service+":getIamPolicy",token))
    if run.get("invokerIamDisabled") is not True:
        # The sole authorized transport change: the newly-created, labelled
        # staging publication service. No setIamPolicy or public role binding.
        url=legacy.RUN+service+"?updateMask=invokerIamDisabled"
        data={"name":service,"etag":run["etag"],"invokerIamDisabled":True}
        with OP.open(Request(url,data=json.dumps(data).encode(),method="PATCH",headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}),timeout=45) as r:
            operation=json.load(r)["name"]
        need(re.fullmatch(rf"projects/(?:{PROJECT}|{NUMBER})/locations/us-central1/operations/[^/?#]+",operation),"Unexpected transport operation")
        for _ in range(60):
            op=p.read_json("Transport operation",legacy.RUN+operation,token)
            if op.get("done"):
                need("error" not in op,"New callable transport failed");break
            time.sleep(5)
        else:raise p.Blocked("Transport pending; inspect receipt, do not retry")
    row,run,_=created_snapshot(token,run_id,archive_sha)
    need(run.get("invokerIamDisabled") is True,"Browser transport unverified")
    after=p.sha_json(p.read_json("New service IAM policy",legacy.RUN+service+":getIamPolicy",token))
    need(before==after,"New service IAM policy changed")
    return row

def release(env, compiled):
    guard(env);data=reviewed();token=env.get("STAGING_TOKEN")
    need(bool(token),"Protected staging token required")
    run_id=env["GITHUB_RUN_ID"]
    state={"project":PROJECT,"candidate":CANDIDATE,"runId":run_id,"status":"STOP_NO_RETRY","phase":"read-only-preflight","target":RESOURCE}
    record(state)
    config=p.read_json("Staging Firebase configuration",p.ORIGIN+"/__/firebase/init.json")
    marker=p.read_json("Synthetic staging marker",p.ORIGIN+"/staging-environment.json")
    need(config.get("projectId")==PROJECT and config.get("authDomain")==PROJECT+".firebaseapp.com" and config.get("apiKey")
         and marker.get("projectId")==PROJECT and marker.get("syntheticDataOnly") is True,"Wrong test project or fixture marker")
    fixture=p.fixture_inputs(env);roles,_,password=fixture
    guardian=p.sign_in(config["apiKey"],roles["parent"],password,"parent")
    manager=p.sign_in(config["apiKey"],roles["management"],password,"management")
    baseline=data["functionBaseline"];host_baseline(token,data["hostingBaseline"])
    legacy.verify_absent(token,(ENTRY,))
    existing={name:read_baseline(token,name,baseline[name]) for name in UPDATES}
    save=existing["upsertCompetitionEvent"];runtime,builder=legacy.staging_accounts(save)
    legacy.require_permissions(token,runtime,builder)
    raw=archive(token,baseline["upsertCompetitionEvent"],save)
    bundle=package(raw,compiled,baseline["upsertCompetitionEvent"]);digest=sha(bundle)
    # Recheck all exact targets and the Hosting baseline immediately before any write.
    host_baseline(token,data["hostingBaseline"])
    legacy.verify_absent(token,(ENTRY,))
    for name in UPDATES:need(p.sha_json(p.read_function(token,name))==baseline[name]["functionConfigDigest"],"Callable drift: "+name)
    state.update(phase="source-upload",sourceArchiveSha256=digest,priorHosting=data["hostingBaseline"]["version"],priorFunctions={n:baseline[n]["revision"] for n in UPDATES});record(state)
    storage=legacy.upload(token,bundle)
    state.update(phase="create-request",uploadedSource=storage);record(state)
    legacy.verify_absent(token,(ENTRY,))
    response=p.read_json("Create exact missing staging publication callable",p.FUNCTIONS+PARENT+"/functions?"+urlencode({"functionId":ENTRY}),token,{
       "name":RESOURCE,"environment":"GEN_2",
       "buildConfig":{"runtime":"nodejs22","entryPoint":ENTRY,"serviceAccount":builder,"source":{"storageSource":storage}},
       "serviceConfig":{"serviceAccountEmail":runtime,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,"maxInstanceCount":2,"ingressSettings":"ALLOW_ALL"},
       "labels":{"sandman-create-run":run_id,"sandman-source-sha":CANDIDATE}})
    state.update(phase="create-operation",operation=response["name"]);record(state)
    legacy.wait_create(token,response["name"],RESOURCE)
    row,_,source=created_snapshot(token,run_id,digest)
    need(row["serviceConfig"].get("serviceAccountEmail")==runtime
         and row["buildConfig"].get("serviceAccount")==builder,
         "New callable runtime/build identity differs from reviewed source")
    state.update(phase="transport",createdRevision=row["serviceConfig"]["revision"],verifiedSource=source);record(state)
    row=enable_transport(token,run_id,digest,row["serviceConfig"]["revision"])
    state.update(phase="auth-check",createdRevision=row["serviceConfig"]["revision"]);record(state)
    # Invalid payloads only. No event publication or fixture writes.
    invalid={"locationId":p.ACADEMY,"seasonYear":1999,"programScope":"wrestling","publicationStatus":"published"}
    legacy.reject(ENTRY,None,invalid,401)
    legacy.reject(ENTRY,guardian,invalid,403)
    legacy.reject(ENTRY,manager,invalid,400)
    host_baseline(token,data["hostingBaseline"])
    for name in UPDATES:read_baseline(token,name,baseline[name])
    state.update(status="PASS_STAGE1_PUBLICATION_CREATED_ONLY",phase="verified",
        next="Separate protected parity update of existing staff callables and five Hosting assets; no event writes.")
    record(state)
    print(state["status"])

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--guard-only"]:guard(os.environ);reviewed()
        else:
            need(len(sys.argv)==2,"Pass isolated compiled Functions directory")
            release(os.environ,sys.argv[1])
    except Exception as exc:
        # Never print provider token, signed URL or unsanitized error.
        print("STOP_NO_RETRY",str(exc) if isinstance(exc,p.Blocked) else type(exc).__name__,file=sys.stderr)
        sys.exit(1)
