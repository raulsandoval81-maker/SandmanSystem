"""Protected one-function/seven-file awards release. No Firestore writes."""
import difflib
import gzip
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import time
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

import leaderboard_1092_create as cloud
import leaderboard_1092_publish as hosting
import leaderboard_1092_readiness as read

REPO = "raulsandoval81-maker/SandmanSystem"
TARGET = "ee4a480933b69f955c60bf0943ac70bffb3cb465"
WORKFLOW = ".github/workflows/collected-awards-1278-protected.yml"
APPROVAL = "APPROVE_1278_AWARDS_PRODUCTION_INSTALL"
RECOVERY_APPROVAL = "APPROVE_1278_FAILED_AWARDS_RECOVERY"
RECOVERY_OPERATIONS = {"recovery-preflight","recovery-release"}
RESUME_OPERATIONS = {"resume-preflight","resume-hosting"}
RESUME_APPROVAL = "APPROVE_1278_AWARDS_HOSTING_RESUME"
REPAIRED_UPDATE = cloud.PARENT + "/operations/operation-1797868754211-66326f07293ad-08f2b186-3bd160cf"
FAILED_CREATE = cloud.PARENT + "/operations/operation-1797837607453-6631faff4c191-6bc960d8-6f3d20fc"
FAILED_BUILD = "fc2ab2d0-b926-4561-b82c-7779bdd1a1b0"
ENDPOINT = "collectedAthleteAwards"
SERVICE_ID = "collectedathleteawards"
FN = cloud.PARENT + "/functions/" + ENDPOINT
SERVICE = cloud.PARENT + "/services/" + SERVICE_ID
SERVICE_NAMES = {SERVICE, SERVICE.replace("/" + read.PROJECT + "/", "/" + read.NUMBER + "/")}
FUNCTION_NAMES = {FN, FN.replace("/" + read.PROJECT + "/", "/" + read.NUMBER + "/")}
FAILED_CREATE_NAMES = {FAILED_CREATE, FAILED_CREATE.replace("/" + read.PROJECT + "/", "/" + read.NUMBER + "/")}
RECOVERY_URL = read.CF + FN + "?" + urlencode({
    "updateMask":"buildConfig.source,buildConfig.environmentVariables,serviceConfig.serviceAccountEmail"
})
BUILD_ENV = {"GOOGLE_NODE_RUN_SCRIPTS":""}
PAGES = {
    "/athletes/profile/adult-profile.html": ("77d82f8400dc6341b381b61976e89eb8868a925b", "b7d0e244f04da135e7fc6c46cb1dad4fe1de909b"),
    "/athletes/profile/adult-profile.js": ("8554e25616b6403791e03087822dccc64000e40b", "e4d4cb753f2a232772f37f27d72576c36886eb40"),
    "/athletes/profile/athlete-profile.html": ("fce1151b293b14b5e4ba5b9bca3bb0b10d96a1a5", "b73aa3a71f455e5ee05f55924b0fa91e196e0dec"),
    "/athletes/profile/earned-collections.js": (None, "5b2d4c3d8297d1569e5039468cfead1edac445b1"),
    "/athletes/profile/profile.js": ("18a272c2b9abf59662371774f71c61303232d71f", "5c1078e28429c6da79fe2c0b654d02df51356bbd"),
    "/coaches/ceremonies/awards.html": ("f9265f67ec252849de18d78626676bc10bb5902c", "bb2e525b922e6c0eb885eee154c0a25f5d23705f"),
    "/coaches/ceremonies/collected-awards.js": (None, "22c88a1544b7ca185a80a285f5f39c6dff0a21dd"),
}
FUNCTION_INPUTS = {
    "package.json": "8cd6b3239e40059c0a55df3effead0d91ce84de8",
    "package-lock.json": "b13aa3652fe199022435d9c43180a5f2ba081eab",
    "src/modules/athlete/collectedAthleteAwards.ts": "8f194666dc81dab77d7c00f2582f3c867702338d",
    "src/services/athleteProfileReadAuthorization.ts": "a2ebf70fab40952691072f0c258fcecb4c987253",
    "src/services/guardianRelationship.ts": "93874e2630bae18c22a3570905adb6bc951d2fa5",
    "src/services/staffAuthorization.ts": "7e0b827381a2dae84295412c7d6c93690e69053e"
}
FUNCTION_ARCHIVE = {
    "package.json", "package-lock.json", "lib/index.js",
    "lib/modules/athlete/collectedAthleteAwards.js",
    "lib/services/athleteProfileReadAuthorization.js",
    "lib/services/guardianRelationship.js",
    "lib/services/staffAuthorization.js",
}
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
EVIDENCE = Path("awards-release-evidence")
require, sha = read.require, cloud.sha

def guard(env, operation):
    required = {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": REPO + "/" + WORKFLOW + "@refs/heads/main",
        "CONFIRM_PROJECT": read.PROJECT, "CONFIRM_TARGET": TARGET,
    }
    head = env.get("GITHUB_SHA", "")
    require(operation in ({"preflight","release"} | RECOVERY_OPERATIONS | RESUME_OPERATIONS) and all(env.get(k) == v for k, v in required.items())
            and re.fullmatch(r"[a-f0-9]{40}", head) and env.get("CONFIRM_HEAD") == head,
            "Protected workflow, repository, commit or target mismatch")
    approvals = {"release":APPROVAL,"recovery-release":RECOVERY_APPROVAL,"resume-hosting":RESUME_APPROVAL}
    if operation in approvals:
        require(env.get("AWARDS_APPROVAL") == approvals[operation]
                and re.fullmatch(r"[a-f0-9]{64}", env.get("REVIEWED_RECEIPT", "")),
                "Exact production approval and reviewed receipt required")
    else:
        require(not env.get("AWARDS_APPROVAL") and not env.get("REVIEWED_RECEIPT"),
                "Preflight accepts no write approval")

def git_blob(raw):
    prefix = ("blob " + str(len(raw))).encode() + bytes([0])
    return hashlib.sha1(prefix + raw).hexdigest()

def get_file(root, relative):
    path = root / relative
    require(not path.is_symlink() and path.is_file(), "Missing approved file: " + relative)
    data = path.read_bytes()
    require(0 < len(data) <= 2_000_000, "Unexpected approved file size: " + relative)
    return data

def input_files(root):
    for p, expected in FUNCTION_INPUTS.items():
        require(git_blob(get_file(root / "inputs", p)) == expected, "Function input not pinned: " + p)
    before, after = {}, {}
    for p, (old, new) in PAGES.items():
        after[p] = get_file(root / "after", p.lstrip("/"))
        require(git_blob(after[p]) == new, "Reviewed Hosting asset not pinned: " + p)
        if old is not None:
            before[p] = get_file(root / "before", p.lstrip("/"))
            require(git_blob(before[p]) == old, "Previous Hosting asset not pinned: " + p)
    out = root / "function"
    require(not any(p.is_symlink() for p in out.rglob("*")), "Symlink in function package")
    require({str(p.relative_to(out)) for p in out.rglob("*") if p.is_file()} == FUNCTION_ARCHIVE,
            "Function archive is not the exact callable package")
    files = {p: get_file(out, p) for p in FUNCTION_ARCHIVE}
    for p in ("package.json", "package-lock.json"):
        require(git_blob(files[p]) == FUNCTION_INPUTS[p], "Production package manifest drift")
    entry = files["lib/index.js"]
    require(entry.count(b"collectedAthleteAwards") >= 2
            and entry.count(b"require(") == 2 and b"firebase-admin/app" in entry,
            "Unexpected callable entry point")
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        for p in sorted(files):
            archive.writestr(zipfile.ZipInfo(p, (2026, 12, 21, 0, 0, 0)), files[p],
                             compress_type=zipfile.ZIP_DEFLATED)
    return before, after, stream.getvalue(), {p: sha(data) for p, data in files.items()}

def overlay_asset(path, before, after, live):
    if live == before:
        return after
    require(live != after, "Unexpected already-published asset: " + path)
    old = before.splitlines(keepends=True)
    new = after.splitlines(keepends=True)
    rebuilt, result = before, live
    groups = list(difflib.SequenceMatcher(None, old, new, autojunk=False).get_grouped_opcodes(2))
    require(1 <= len(groups) <= 25, "Unexpected reviewed change shape: " + path)
    for group in groups:
        first, last = group[0], group[-1]
        anchor = b"".join(old[first[1]:last[2]])
        replacement = b"".join(new[first[3]:last[4]])
        require(anchor and anchor != replacement and rebuilt.count(anchor) == 1 and result.count(anchor) == 1,
                "Overlapping or missing live edit: " + path)
        rebuilt = rebuilt.replace(anchor, replacement, 1)
        result = result.replace(anchor, replacement, 1)
    require(rebuilt == after, "Overlay does not reproduce reviewed source: " + path)
    return result

def request(token, method, url, payload=None):
    # Restrict the exact function, fixed failed operation and recovery field mask.
    allowed = {
        "GET": {read.CF + FN, cloud.RUN + SERVICE, read.CF + FAILED_CREATE, read.CF + REPAIRED_UPDATE},
        "PATCH": {RECOVERY_URL},
        "POST": {read.CF + cloud.PARENT + "/functions?" + urlencode({"functionId": ENDPOINT}),
                 read.CF + FN + ":generateDownloadUrl"},
    }
    require(url in allowed.get(method, set()), "Unexpected awards API route")
    data = None if payload is None else json.dumps(payload).encode()
    h = {"Authorization":"Bearer "+token,"Content-Type":"application/json"}
    with build_opener(read.NoRedirect()).open(Request(url,method=method,headers=h,data=data),timeout=45) as response:
        return json.load(response)

def absent(token):
    for url in (read.CF + FN, cloud.RUN + SERVICE):
        try:
            request(token, "GET", url)
        except HTTPError as error:
            require(error.code == 404 and json.load(error).get("error", {}).get("status") == "NOT_FOUND",
                    "Could not prove the awards function and service absent")
        else:
            raise RuntimeError("The awards endpoint already exists; do not update or retry")

def failed_target(token):
    op = request(token,"GET",read.CF + FAILED_CREATE)
    meta, error = op.get("metadata",{}), op.get("error",{})
    message = error.get("message","")
    require(op.get("name") in FAILED_CREATE_NAMES and op.get("done") is True
            and meta.get("target") in FUNCTION_NAMES
            and str(meta.get("verb","")).lower() in {"create","createfunction"}
            and error.get("code")==3 and "TS5057" in message and FAILED_BUILD in message,
            "Could not tie the failed build to the reviewed create operation")
    row = request(token,"GET",read.CF + FN)
    build, service = row.get("buildConfig",{}), row.get("serviceConfig",{})
    require(row.get("name") in FUNCTION_NAMES and row.get("state")=="FAILED"
            and row.get("environment")=="GEN_2" and row.get("labels",{}).get("sandman-release")=="awards-1278"
            and build.get("runtime")=="nodejs22" and build.get("entryPoint")==ENDPOINT
            and build.get("serviceAccount") in {cloud.BUILDER,f"projects/{read.NUMBER}/serviceAccounts/{cloud.ACCOUNT}"}
            and any(m.get("type")=="CloudRunServiceNotFound" and m.get("severity")=="ERROR"
                    for m in row.get("stateMessages",[])), "Target is not the reviewed failed awards function")
    expected_builds = {f"projects/{project}/locations/{read.REGION}/builds/{FAILED_BUILD}"
                       for project in (read.PROJECT,read.NUMBER)}
    # Google can omit the runtime account when the build never created a service.
    # Only the exact failed build can use that exception; a different value is never accepted.
    require(service.get("serviceAccountEmail")==cloud.ACCOUNT
            or ("serviceAccountEmail" not in service and build.get("build") in expected_builds),
            "Failed function runtime account differs or lacks exact build evidence")
    if build.get("build"):
        require(build["build"] in expected_builds,"Failed function build changed")
    else:
        # A failed build can omit buildConfig.build; bind its record to the original operation window.
        start = datetime.fromisoformat(meta["createTime"].replace("Z","+00:00"))
        end = datetime.fromisoformat(meta["endTime"].replace("Z","+00:00"))
        updated = datetime.fromisoformat(row["updateTime"].replace("Z","+00:00"))
        require(all(v.tzinfo is not None for v in (start,end,updated))
                and start <= updated <= end + timedelta(seconds=5),
                "Failed function timestamp is outside the original create operation")
    try:
        request(token,"GET",cloud.RUN + SERVICE)
    except HTTPError as error:
        require(error.code==404 and json.load(error).get("error",{}).get("status")=="NOT_FOUND",
                "Could not prove the awards Cloud Run service absent")
    else:
        raise RuntimeError("Awards Cloud Run service exists; stop and reconcile")
    return {"operation":FAILED_CREATE,"failedBuild":FAILED_BUILD,"functionSnapshotSha256":read.digest(row)}

class AssetRedirect(HTTPRedirectHandler):
    def __init__(self, origin, path):
        self.origin, self.path = origin, path

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        dest = urlsplit(newurl)
        if dest.scheme != "https" or dest.netloc != urlsplit(self.origin).netloc or dest.path != self.path:
            return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def served(path):
    require(path in PAGES, "Unexpected public path")
    copies = []
    for origin in ORIGINS:
        url = origin + path + "?awards1278=" + str(time.time_ns())
        with build_opener(AssetRedirect(origin, path)).open(
                Request(url, headers={"Cache-Control":"no-cache"}),timeout=30) as response:
            data = response.read(2_000_001)
        require(0 < len(data) <= 2_000_000, "Unexpected public asset length")
        copies.append(data)
    require(copies[0] == copies[1], "Production origins disagree: " + path)
    return copies[0]

def journal(stage, **fields):
    EVIDENCE.mkdir(mode=0o700, exist_ok=True)
    line = json.dumps({"stage":stage, **fields}, sort_keys=True)
    with (EVIDENCE / "journal.jsonl").open("a") as stream:
        stream.write(line + "\n")
    print(line, flush=True)

def permissions(token, recovery=False):
    write_permission = "cloudfunctions.functions.update" if recovery else "cloudfunctions.functions.create"
    needed = {write_permission,"cloudfunctions.functions.sourceCodeSet",
              "cloudfunctions.functions.sourceCodeGet","cloudfunctions.operations.get",
              "run.services.get","run.services.update","firebasehosting.sites.get","firebasehosting.sites.update"}
    actual = read.request(token,read.CRM + f"projects/{read.PROJECT}:testIamPermissions", sorted(needed))
    require(needed <= set(actual.get("permissions", [])), "Protected deploy identity is missing permissions")
    require(not any(read.missing_permissions(token, cloud.ACCOUNT, cloud.ACCOUNT).values()),
            "Existing runtime or builder lacks permissions; no grants performed")

def hosting_baseline(token, before, after):
    prior = hosting.latest(token)
    config = read.request(token,read.HOST+prior[1])["config"]
    inventory = hosting.inventory(token,prior[1])
    require(set(inventory) & set(PAGES) == set(before), "Production asset existence differs from the reviewed release")
    live = {p:served(p) for p in before}
    assets = {p:overlay_asset(p,before[p],after[p],live[p]) if p in before else after[p] for p in PAGES}
    require(hosting.latest(token)==prior,"Hosting changed during preflight")
    return prior,config,inventory,live,assets

def preflight(token, inputs, recovery_head=None):
    before, after, archive, members = inputs
    read.project_identity(token)
    if recovery_head:
        failed = failed_target(token)
    else:
        absent(token)
    permissions(token, recovery=bool(recovery_head))
    prior,config,inventory,live,assets = hosting_baseline(token,before,after)
    if recovery_head:
        require(failed_target(token)==failed,"Failed function changed during preflight")
    else:
        absent(token)
    receipt = {"target":TARGET, "existingFunction":failed if recovery_head else None,
               "hostingRelease":prior[0], "hostingRollback":prior[1],
               "hostingConfigSha256":read.digest(config),"liveInventorySha256":read.digest(inventory),
               "oldAssets":{p:sha(v) for p,v in live.items()}, "candidateAssets":{p:sha(v) for p,v in assets.items()},
               "sourceArchive":sha(archive)}
    if recovery_head:
        receipt.update({"operation":"failed-function-recovery","reviewedHead":recovery_head,
                        "buildEnvironment":BUILD_ENV})
    EVIDENCE.mkdir(mode=0o700, exist_ok=True)
    (EVIDENCE/"receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    journal("PASS_READ_ONLY_RECOVERY_1278" if recovery_head else "PASS_READ_ONLY",
            reviewedReceipt=read.digest(receipt), function=ENDPOINT,
            hostingRollback=prior[1], hostingPaths=sorted(PAGES))
    return receipt, prior, config, inventory, assets, archive, members

def overlay_inventory(inventory, assets):
    require(set(assets)==set(PAGES), "Only the seven reviewed Hosting paths may change")
    target, blobs = dict(inventory), {}
    for path, data in assets.items():
        blob = gzip.compress(data,compresslevel=9,mtime=0)
        target[path] = sha(blob)
        blobs[sha(blob)] = blob
    require({p for p in target if target[p]!=inventory.get(p)} == set(PAGES),
            "Expected exactly seven Hosting changes")
    return target, blobs

def stage_hosting(token, prior, config, inventory, assets):
    target, blobs = overlay_inventory(inventory, assets)
    require(hosting.latest(token)==prior, "Hosting changed before staging")
    version = hosting.post_host(token, hosting.SITE+"/versions", {"config":config})["name"]
    require(hosting.VERSION_PATTERN.fullmatch(version) and version!=prior[1], "Unexpected Hosting candidate")
    journal("INACTIVE_HOSTING_CANDIDATE",version=version)
    entries, needed = sorted(target.items()), set()
    for start in range(0,len(entries),900):
        response = hosting.post_host(token,version+":populateFiles",{"files":dict(entries[start:start+900])})
        more = set(response.get("uploadRequiredHashes",[]))
        require(more <= blobs.keys() and (not more or response.get("uploadUrl")==hosting.UPLOAD+version+"/files"),
                "Hosting requested an unrelated upload")
        needed.update(more)
    for digest in sorted(needed):
        hosting.upload(token,version,digest,blobs[digest])
    row = hosting.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(row.get("name")==version and row.get("status")=="FINALIZED" and row.get("config")==config
            and hosting.inventory(token,version)==target,"Hosting candidate verification failed")
    return version

def signed_out():
    url = f"https://{read.REGION}-{read.PROJECT}.cloudfunctions.net/{ENDPOINT}"
    req = Request(url,method="POST",data=b'{"data":{"action":"read"}}',
                  headers={"Origin":ORIGINS[0],"Content-Type":"application/json"})
    try:
        with build_opener(read.NoRedirect()).open(req,timeout=25):
            raise RuntimeError("Signed-out callable unexpectedly succeeded")
    except HTTPError as error:
        require(error.code==401 and json.load(error).get("error",{}).get("status")=="UNAUTHENTICATED",
                "Firebase application-level signed-out rejection not verified")

def verify_callable(token, members):
    row = request(token,"GET",read.CF+FN)
    build,service = row["buildConfig"],row["serviceConfig"]
    require(row.get("name")==FN and row.get("state")=="ACTIVE" and row.get("environment")=="GEN_2"
            and row.get("labels",{}).get("sandman-release")=="awards-1278"
            and build.get("entryPoint")==ENDPOINT and build.get("runtime")=="nodejs22"
            and build.get("serviceAccount") in {cloud.BUILDER,f"projects/{read.NUMBER}/serviceAccounts/{cloud.ACCOUNT}"}
            and service.get("serviceAccountEmail")==cloud.ACCOUNT and service.get("service") in SERVICE_NAMES,
            "Unexpected deployed awards configuration")
    source = build["sourceProvenance"]["resolvedStorageSource"]
    url = request(token,"POST",read.CF+FN+":generateDownloadUrl",{})["downloadUrl"]
    q = cloud.source_url(url,source,{cloud.BUCKET,f"gcf-v2-sources-{read.NUMBER}-{read.REGION}"})
    generation = str(source.get("generation",""))
    signed = parse_qs(q.query).get("generation",[])
    require(re.fullmatch(r"[0-9]+",generation) and (not signed or signed==[generation]), "Source generation is not pinned")
    with build_opener(read.NoRedirect()).open(url,timeout=45) as response:
        got = response.headers.get("x-goog-generation")
        require((not got or got==generation) and (got or signed), "Source generation was not proven")
        raw = response.read(10_000_001)
    require(len(raw)<=10_000_000,"Unexpected source archive length")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        require(len(archive.namelist())==len(members) and set(archive.namelist())==set(members)
                and sum(i.file_size for i in archive.infolist())<=10_000_000,"Unexpected installed source archive")
        require({p:sha(archive.read(p)) for p in members}==members,"Installed source archive digest mismatch")
    return source

def resume_target(token, members):
    op = request(token,"GET",read.CF+REPAIRED_UPDATE)
    expected_ops = {REPAIRED_UPDATE,REPAIRED_UPDATE.replace("/"+read.PROJECT+"/","/"+read.NUMBER+"/")}
    completed = op.get("response",{})
    require(op.get("name") in expected_ops and op.get("done") is True and not op.get("error")
            and completed.get("name") in FUNCTION_NAMES,
            "Reviewed in-place repair did not prove success")
    repaired_source = completed.get("buildConfig",{}).get("sourceProvenance",{}).get("resolvedStorageSource")
    require(isinstance(repaired_source,dict) and repaired_source.get("generation"),
            "Repair response did not pin the installed source")
    source = verify_callable(token,members)
    require(source==repaired_source,"Installed source differs from the reviewed repair operation")
    service = request(token,"GET",cloud.RUN+SERVICE)
    condition = service.get("terminalCondition",{})
    ready = service.get("latestReadyRevision","")
    require(service.get("name") in SERVICE_NAMES and service.get("ingress")=="INGRESS_TRAFFIC_ALL"
            and service.get("reconciling") is not True and condition.get("state")=="CONDITION_SUCCEEDED"
            and service.get("uid") and ready and ready==service.get("latestCreatedRevision"),
            "Awards Cloud Run service is not fully ready")
    # The runner does not change transport settings in either resume mode.
    return {"repairOperation":REPAIRED_UPDATE,"source":source,"serviceUid":service["uid"],"readyRevision":ready,
            "serviceSnapshotSha256":read.digest(service),"transportReady":service.get("invokerIamDisabled") is True}

def resume_preflight(token,inputs,head,publish=False):
    before,after,archive,members = inputs
    read.project_identity(token)
    needed = {"cloudfunctions.functions.sourceCodeGet","cloudfunctions.operations.get","run.services.get",
              "firebasehosting.sites.get","firebasehosting.sites.update"}
    actual = read.request(token,read.CRM + f"projects/{read.PROJECT}:testIamPermissions", sorted(needed))
    require(needed <= set(actual.get("permissions",[])),"Protected identity lacks Hosting resume permissions")
    target = resume_target(token,members)
    prior,config,inventory,live,assets = hosting_baseline(token,before,after)
    require(resume_target(token,members)==target,"Installed function or Cloud Run changed during resume preflight")
    if not target["transportReady"]:
        require(not publish,"Operator access setup is still pending; no writes")
        journal("RESUME_ACCESS_PENDING_1278",function=ENDPOINT,hostingRollback=prior[1])
        return None
    signed_out()
    receipt = {"operation":"hosting-only-resume","target":TARGET,"reviewedHead":head,"existingFunction":target,
               "hostingRelease":prior[0],"hostingRollback":prior[1],"hostingConfigSha256":read.digest(config),
               "liveInventorySha256":read.digest(inventory),"oldAssets":{p:sha(v) for p,v in live.items()},
               "candidateAssets":{p:sha(v) for p,v in assets.items()},"sourceArchive":sha(archive)}
    EVIDENCE.mkdir(mode=0o700,exist_ok=True)
    (EVIDENCE/"resume-receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    journal("PASS_READ_ONLY_RESUME_1278",reviewedReceipt=read.digest(receipt),function=ENDPOINT,
            hostingRollback=prior[1],hostingPaths=sorted(PAGES))
    return receipt,prior,config,inventory,assets,archive,members

def resume_hosting(token,prepared,reviewed):
    require(prepared is not None,"Resume preflight is incomplete; no writes")
    receipt,prior,config,inventory,assets,_,members = prepared
    require(receipt.get("operation")=="hosting-only-resume" and read.digest(receipt)==reviewed,
            "Exact Hosting resume receipt required; no writes")
    target = receipt["existingFunction"]
    require(target["transportReady"] and resume_target(token,members)==target,
            "Installed function or access changed before Hosting staging")
    signed_out()
    version = stage_hosting(token,prior,config,inventory,assets)
    require(resume_target(token,members)==target,"Installed function or access changed before publication")
    signed_out()
    published = publish_hosting(token,prior,assets,version)
    require(resume_target(token,members)==target and hosting.latest(token)==published,
            "Installed function or Hosting drifted")
    signed_out()
    journal("PASS_LIVE_AWARDS_1278",function=ENDPOINT,pages=len(PAGES),version=version,hostingRollback=prior[1],
            awardRecordsWritten=False,signedInProductionAcceptance=False)

def create_callable(token, archive, members):
    absent(token)
    storage = cloud.upload(token,archive)
    absent(token)
    url = read.CF + cloud.PARENT + "/functions?" + urlencode({"functionId":ENDPOINT})
    body={"name":FN,"environment":"GEN_2","labels":{"sandman-release":"awards-1278"},
          "buildConfig":{"runtime":"nodejs22","entryPoint":ENDPOINT,"serviceAccount":cloud.BUILDER,
                         # GitHub compiled this archive; it intentionally has no tsconfig.json.
                         "environmentVariables":BUILD_ENV,
                         "source":{"storageSource":storage}},
          "serviceConfig":{"serviceAccountEmail":cloud.ACCOUNT,"availableMemory":"256Mi","availableCpu":"1",
                           "timeoutSeconds":60,"maxInstanceCount":5,"maxInstanceRequestConcurrency":20,
                           "ingressSettings":"ALLOW_ALL"}}
    journal("AWARDS_CREATE_ATTEMPT", function=FN)
    operation = request(token,"POST",url,body)["name"]
    journal("AWARDS_CREATE_SUBMITTED",operation=operation)
    return finish_callable(token,operation,members)

def repair_callable(token, archive, members, expected):
    require(failed_target(token)==expected,"Failed function changed before recovery upload")
    storage = cloud.upload(token,archive)
    require(failed_target(token)==expected,"Failed function changed before recovery update")
    body = {"name":FN,"buildConfig":{"source":{"storageSource":storage},"environmentVariables":BUILD_ENV},
            "serviceConfig":{"serviceAccountEmail":cloud.ACCOUNT}}
    journal("AWARDS_RECOVERY_UPDATE_ATTEMPT",function=FN)
    operation = request(token,"PATCH",RECOVERY_URL,body)["name"]
    journal("AWARDS_RECOVERY_UPDATE_SUBMITTED",operation=operation)
    return finish_callable(token,operation,members)

def finish_callable(token, operation, members):
    require(re.fullmatch(re.escape(cloud.PARENT)+r"/operations/[A-Za-z0-9_-]+",operation),"Unexpected operation")
    for _ in range(110):
        row = read.request(token,read.CF+operation)
        if row.get("done"):
            require(not row.get("error") and row.get("response",{}).get("name") in FUNCTION_NAMES,
                    "Awards function operation failed; inspect the operation before retrying")
            break
        time.sleep(5)
    else:
        raise RuntimeError("Awards function operation unsettled; reconcile before any retry")
    pin = verify_callable(token,members)
    service = request(token,"GET",cloud.RUN+SERVICE)
    require(service.get("name") in SERVICE_NAMES and service.get("ingress")=="INGRESS_TRAFFIC_ALL",
            "Unexpected new callable transport")
    if service.get("invokerIamDisabled") is not True:
        # Match the approved Firebase callable transport on this new service only.
        # The callable itself checks authenticated identity, scope and role.
        journal("AWARDS_TRANSPORT_ATTEMPT", service=SERVICE)
        subprocess.run(["gcloud","run","services","update",SERVICE_ID,
                        "--project="+read.PROJECT,"--region="+read.REGION,"--no-invoker-iam-check","--quiet"],
                       check=True,capture_output=True,timeout=180,env={**os.environ,"CLOUDSDK_AUTH_ACCESS_TOKEN":token})
    service = request(token,"GET",cloud.RUN+SERVICE)
    require(service.get("name") in SERVICE_NAMES and service.get("invokerIamDisabled") is True
            and service.get("reconciling") is not True,"New awards callable transport not verified")
    require(verify_callable(token,members)==pin,"Awards source changed after transport setup")
    signed_out()
    journal("AWARDS_CALLABLE_VERIFIED", function=FN, source=pin)
    return pin

def release(token, prepared, reviewed, recovery=False):
    receipt,prior,config,inventory,assets,archive,members = prepared
    require(read.digest(receipt)==reviewed,"Reviewed receipt changed; no writes")
    require((receipt.get("operation")=="failed-function-recovery")==recovery,
            "Reviewed receipt is for a different operation; no writes")
    if recovery:
        failed = receipt["existingFunction"]
        require(failed_target(token)==failed,"Failed function changed before Hosting staging")
    else:
        absent(token)
    version = stage_hosting(token,prior,config,inventory,assets)
    require(hosting.latest(token)==prior,"Hosting changed before callable install")
    pin = repair_callable(token,archive,members,failed) if recovery else create_callable(token,archive,members)
    published = publish_hosting(token,prior,assets,version)
    require(verify_callable(token,members)==pin and hosting.latest(token)==published,"Function or Hosting drifted")
    signed_out()
    journal("PASS_LIVE_AWARDS_1278",function=ENDPOINT,pages=len(PAGES),version=version,hostingRollback=prior[1],
            awardRecordsWritten=False,signedInProductionAcceptance=False)

def publish_hosting(token,prior,assets,version):
    require(hosting.latest(token)==prior,"Hosting changed before publication")
    journal("HOSTING_PUBLISH_ATTEMPT",version=version,rollback=prior[1])
    row = hosting.post_host(token,hosting.CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    release_id,published = hosting.live_identity(row)
    require(published==version,"Unexpected Hosting response")
    hosting.reconcile(token,prior,release_id,published)
    for attempt in range(6):
        try:
            require(all(served(p)==v for p,v in assets.items()),"Published Hosting bytes differ")
            break
        except (HTTPError,RuntimeError):
            require(hosting.latest(token)==(release_id,version),"Unexpected concurrent Hosting publication")
            if attempt==5:
                raise
            time.sleep(4)
    return release_id,version

def main(argv):
    operation, root = argv
    inputs = input_files(Path(root))
    if operation == "verify":
        print("PASS_OFFLINE_AWARDS_SCOPE")
        return
    guard(os.environ,operation)
    credential = json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_text())
    require(credential.get("type")=="service_account"
            and credential.get("client_email")==hosting.PRODUCTION_PRINCIPAL,
            "Wrong protected Production service account")
    token = subprocess.check_output(["gcloud","auth","print-access-token","--quiet"],text=True).strip()
    require(bool(token),"Protected credential unavailable")
    if operation in RESUME_OPERATIONS:
        publish = operation=="resume-hosting"
        prepared = resume_preflight(token,inputs,os.environ["GITHUB_SHA"],publish=publish)
        if publish:
            resume_hosting(token,prepared,os.environ["REVIEWED_RECEIPT"])
        return
    recovery = operation in RECOVERY_OPERATIONS
    prepared = preflight(token,inputs,recovery_head=os.environ["GITHUB_SHA"] if recovery else None)
    if operation in {"release","recovery-release"}:
        release(token,prepared,os.environ["REVIEWED_RECEIPT"],recovery=recovery)

if __name__=="__main__":
    try:
        main(sys.argv[1:])
    except (HTTPError,RuntimeError,ValueError,KeyError,OSError,zipfile.BadZipFile,subprocess.SubprocessError) as error:
        # Never print credentials, signed URLs, API bodies or subprocess output.
        reason = str(error) if isinstance(error,RuntimeError) else f"HTTP {error.code}" if isinstance(error,HTTPError) else type(error).__name__
        sys.exit("STOP_NO_RETRY: "+reason)
