"""Protected belt stripe release: one existing callable, four Hosting files."""
import gzip
import json
import os
import re
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener

import collected_awards_1278_release as awards

read, cloud, hosting = awards.read, awards.cloud, awards.hosting
require, sha = awards.require, awards.sha
TARGET = "573a56c257edfd04cd4660981aa2093c83a593f4"
BASE = "ee4a480933b69f955c60bf0943ac70bffb3cb465"
WORKFLOW = ".github/workflows/collected-awards-1287-protected.yml"
APPROVAL = "APPROVE_1287_VERIFIED_BELT_STRIPES"
EVIDENCE = Path("belt-stripe-release-evidence")
PAGES = {
    "/assets/js/athlete-collection-belt-art.js": ("26def2b18a80f4cc3b96d30b7df7b83ae9678817", "402b7219dbe7bcffb3519f14faeb2ca1c7176592"),
    "/athletes/profile/earned-collections.js": ("5b2d4c3d8297d1569e5039468cfead1edac445b1", "940fffc285cd0bb2237abf791000568aaba86a82"),
    "/coaches/ceremonies/awards.html": ("bb2e525b922e6c0eb885eee154c0a25f5d23705f", "dd39727a965b75f05f8ba1103374c3a9ffc515d3"),
    "/coaches/ceremonies/collected-awards.js": ("22c88a1544b7ca185a80a285f5f39c6dff0a21dd", "2b2c04ee4394ec6daa4ceb66a8f0311a89de19ca"),
}
BUILD_MASK = "buildConfig.source"
FUNCTION_UPDATE = read.CF + awards.FN + "?" + urlencode({"updateMask": BUILD_MASK})
TSCONFIG = "ff805ed8aba9fab7de3f24a64030d3f0a5dfe567"
CALLABLE = "src/modules/athlete/collectedAthleteAwards.ts"
CANDIDATE_HASH = "5e12b3df24b2b90b8afbee861f41c60581b01a24"

def guard(env, mode):
    expected = {
        "GITHUB_REPOSITORY":awards.REPO, "GITHUB_REF":"refs/heads/main",
        "GITHUB_EVENT_NAME":"workflow_dispatch", "GITHUB_RUN_ATTEMPT":"1",
        "GITHUB_WORKFLOW_REF":awards.REPO + "/" + WORKFLOW + "@refs/heads/main",
        "CONFIRM_PROJECT":read.PROJECT, "CONFIRM_TARGET":TARGET,
    }
    head = env.get("GITHUB_SHA", "")
    require(mode in {"preflight","release"} and all(env.get(k)==v for k,v in expected.items())
            and re.fullmatch(r"[a-f0-9]{40}",head) and env.get("CONFIRM_HEAD")==head,
            "Wrong repository, workflow or reviewed target")
    receipt, approval = env.get("REVIEWED_RECEIPT",""), env.get("AWARDS_APPROVAL","")
    require((mode=="preflight" and not receipt and not approval)
            or (mode=="release" and approval==APPROVAL and re.fullmatch(r"[a-f0-9]{64}",receipt)),
            "Separate reviewed preflight receipt and exact release approval required")

def package_callable(root, candidate=False):
    expected = dict(awards.FUNCTION_INPUTS, **{"tsconfig.json":TSCONFIG})
    if candidate:
        expected[CALLABLE] = CANDIDATE_HASH
    for path, digest in expected.items():
        require(awards.git_blob(awards.get_file(root/"inputs",path))==digest, "Function input mismatch: "+path)
    out = root/"function"
    require(not any(p.is_symlink() for p in out.rglob("*"))
            and {str(p.relative_to(out)) for p in out.rglob("*") if p.is_file()}==awards.FUNCTION_ARCHIVE,
            "Unexpected callable archive members")
    files = {p:awards.get_file(out,p) for p in awards.FUNCTION_ARCHIVE}
    entry = files["lib/index.js"]
    require(entry.count(b"require(")==2 and entry.count(b"collectedAthleteAwards")>=2 and b"firebase-admin/app" in entry,
            "Unexpected callable export")
    for path in ("package.json","package-lock.json"):
        require(awards.git_blob(files[path])==expected[path], "Unexpected callable dependencies")
    require((b"set-belt-stripes" in files["lib/modules/athlete/collectedAthleteAwards.js"])==candidate,
            "Wrong compiled callable version")
    import io
    stream = io.BytesIO()
    with zipfile.ZipFile(stream,"w") as archive:
        for path in sorted(files):
            archive.writestr(zipfile.ZipInfo(path,(2026,12,21,0,0,0)),files[path],compress_type=zipfile.ZIP_DEFLATED)
    return stream.getvalue(),{p:sha(v) for p,v in files.items()}

def package(root):
    before, after = {}, {}
    for path,(prior,target) in PAGES.items():
        before[path] = awards.get_file(root/"before",path.lstrip("/"))
        after[path] = awards.get_file(root/"after",path.lstrip("/"))
        require(awards.git_blob(before[path])==prior and awards.git_blob(after[path])==target,
                "Unexpected reviewed Hosting asset: "+path)
    return before,after,package_callable(root/"rollback"),package_callable(root/"candidate",candidate=True)

def target_state(token,members):
    source = awards.verify_callable(token,members)
    row = awards.request(token,"GET",read.CF+awards.FN)
    build = row["buildConfig"]
    require(row.get("state")=="ACTIVE" and build.get("sourceProvenance",{}).get("resolvedStorageSource")==source
            and build.get("environmentVariables",{}).get("GOOGLE_NODE_RUN_SCRIPTS")=="",
            "Active callable source or compiled-build configuration drifted")
    service = awards.request(token,"GET",cloud.RUN+awards.SERVICE)
    ready = service.get("latestReadyRevision")
    require(service.get("name") in awards.SERVICE_NAMES and service.get("uid") and ready
            and ready==service.get("latestCreatedRevision") and service.get("reconciling") is not True
            and service.get("terminalCondition",{}).get("state")=="CONDITION_SUCCEEDED"
            and service.get("invokerIamDisabled") is True and service.get("ingress")=="INGRESS_TRAFFIC_ALL",
            "Expected existing Cloud Run service is not ready with verified transport")
    return {"source":source,"serviceUid":service["uid"],"readyRevision":ready,
            "cloudRunSha256":read.digest(service),"functionUpdateTime":row.get("updateTime","")}

def served(path):
    require(path in PAGES, "Unexpected public path")
    copies = []
    for origin in awards.ORIGINS:
        url = origin + path + "?beltStripes1287=" + str(time.time_ns())
        with build_opener(awards.AssetRedirect(origin, path)).open(
                Request(url, headers={"Cache-Control":"no-cache"}),timeout=30) as response:
            data = response.read(2_000_001)
        require(0 < len(data) <= 2_000_000, "Unexpected public asset length")
        copies.append(data)
    require(copies[0] == copies[1], "Production origins disagree: " + path)
    return copies[0]


def publish_hosting(token,prior,assets,version):
    require(set(assets)==set(PAGES),"Only the four reviewed assets may publish")
    require(hosting.latest(token)==prior,"Hosting changed before publication")
    awards.journal("HOSTING_PUBLISH_ATTEMPT",version=version,rollback=prior[1])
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


def exact_assets(inventory, live, before):
    require(set(before)==set(PAGES) and set(live)==set(PAGES) and set(PAGES)<=set(inventory)
            and all(live[p]==before[p] for p in PAGES),
            "Hosting baseline differs from the four reviewed assets; no writes")

def preflight(token, inputs, head):
    before,after,(rollback_archive,rollback_members),(archive,members) = inputs
    read.project_identity(token)
    needed = {"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet",
              "cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get",
              "run.services.get","firebasehosting.sites.get","firebasehosting.sites.update"}
    verified = read.request(token,read.CRM+f"projects/{read.PROJECT}:testIamPermissions",sorted(needed))
    require(needed<=set(verified.get("permissions",[])),"Protected identity lacks required permissions")
    account = read.request(token,read.account_resource(cloud.ACCOUNT)+":testIamPermissions",("iam.serviceAccounts.actAs",))
    require("iam.serviceAccounts.actAs" in account.get("permissions",[]),"Cannot act as the existing function account; no grants")
    old = target_state(token,rollback_members)
    # Also pin the live function to the known reviewed recovery operation.
    repaired = awards.resume_target(token,rollback_members)
    require(repaired["transportReady"] and repaired["source"]==old["source"]
            and repaired["serviceUid"]==old["serviceUid"] and repaired["readyRevision"]==old["readyRevision"],
            "Original awards function differs from the known recovered deployment")
    awards.signed_out()
    prior = hosting.latest(token)
    config = read.request(token,read.HOST+prior[1])["config"]
    inventory = hosting.inventory(token,prior[1])
    live = {path:served(path) for path in PAGES}
    exact_assets(inventory,live,before)
    require(hosting.latest(token)==prior and target_state(token,rollback_members)==old,
            "Live baseline changed during preflight")
    receipt = {"release":"verified-belt-stripes","target":TARGET,"head":head,
               "function":old,"rollbackArchive":sha(rollback_archive),"candidateArchive":sha(archive),
               "priorHostingRelease":prior[0],"rollbackHostingVersion":prior[1],
               "hostingConfig":read.digest(config),"hostingInventory":read.digest(inventory),
               "before":{p:sha(v) for p,v in before.items()},"after":{p:sha(v) for p,v in after.items()}}
    EVIDENCE.mkdir(mode=0o700,exist_ok=True)
    (EVIDENCE/"preflight.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    (EVIDENCE/"rollback-callable.zip").write_bytes(rollback_archive)
    awards.journal("PASS_READ_ONLY_BELT_STRIPES_1287",reviewedReceipt=read.digest(receipt),
                   function=awards.ENDPOINT,hostingPaths=sorted(PAGES))
    return receipt,prior,config,inventory,old,after,archive,members,rollback_members

def overlay_inventory(inventory, assets):
    require(set(assets)==set(PAGES), "Only the four reviewed Hosting paths may change")
    target, blobs = dict(inventory), {}
    for path, data in assets.items():
        blob = gzip.compress(data,compresslevel=9,mtime=0)
        target[path] = sha(blob)
        blobs[sha(blob)] = blob
    require({p for p in target if target[p]!=inventory.get(p)} == set(PAGES),
            "Expected exactly four Hosting changes")
    return target, blobs

def stage_hosting(token, prior, config, inventory, assets):
    target, blobs = overlay_inventory(inventory, assets)
    require(hosting.latest(token)==prior, "Hosting changed before staging")
    version = hosting.post_host(token, hosting.SITE+"/versions", {"config":config})["name"]
    require(hosting.VERSION_PATTERN.fullmatch(version) and version!=prior[1], "Unexpected Hosting candidate")
    awards.journal("INACTIVE_HOSTING_CANDIDATE",version=version)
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

def operation_name(name):
    numeric = cloud.PARENT.replace("/"+read.PROJECT+"/","/"+read.NUMBER+"/")
    require(isinstance(name,str) and any(re.fullmatch(re.escape(parent)+r"/operations/[A-Za-z0-9_-]+",name)
                                        for parent in (cloud.PARENT,numeric)),
            "Unexpected operation name; inspect before retrying")
    return name

def send_source_patch(token, storage):
    # Only use the already verified upload slot for this exact function.
    obj = storage.get("object","") if isinstance(storage,dict) else ""
    require(isinstance(storage,dict) and set(storage)<={"bucket","object","generation"}
            and storage.get("bucket")==cloud.BUCKET and isinstance(obj,str)
            and re.fullmatch(r"[A-Za-z0-9_./-]+",obj) and not obj.startswith("/") and ".." not in obj.split("/")
            and ("generation" not in storage or re.fullmatch(r"[0-9]+",str(storage["generation"]))),
            "Unexpected function source upload slot")
    body = {"name":awards.FN,"buildConfig":{"source":{"storageSource":storage}}}
    req = Request(FUNCTION_UPDATE,method="PATCH",data=json.dumps(body).encode(),
                  headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
    with build_opener(read.NoRedirect()).open(req,timeout=45) as response:
        return operation_name(json.load(response).get("name"))

def read_source_operation(token, operation):
    name = operation_name(operation)
    row = read.request(token,read.CF+name)
    reported = operation_name(row.get("name"))
    require(reported.rsplit("/",1)[-1]==name.rsplit("/",1)[-1],"Function update operation identity changed")
    return row

def update_source(token, archive, old, rollback_members, prior, before_hashes):
    def still_current():
        return (hosting.latest(token)==prior and target_state(token,rollback_members)==old
                and all(sha(served(p))==digest for p,digest in before_hashes.items()))
    require(still_current(),"Baseline changed before source upload")
    storage = cloud.upload(token,archive)
    require(still_current(),"Baseline changed before source update")
    awards.journal("BELT_STRIPES_FUNCTION_UPDATE_ATTEMPT",function=awards.ENDPOINT)
    operation = send_source_patch(token,storage)
    awards.journal("BELT_STRIPES_FUNCTION_UPDATE_SUBMITTED",operation=operation)
    for _ in range(110):
        job = read_source_operation(token,operation)
        if job.get("done"):
            require(not job.get("error") and job.get("response",{}).get("name") in awards.FUNCTION_NAMES,
                    "Function update stopped; inspect before retrying")
            return job.get("response",{}).get("buildConfig",{}).get("sourceProvenance",{}).get("resolvedStorageSource")
        time.sleep(5)
    raise RuntimeError("Function update is unsettled; reconcile before retrying")

def release(token, prepared, reviewed):
    receipt,prior,config,inventory,old,after,archive,members,rollback_members = prepared
    require(receipt.get("release")=="verified-belt-stripes" and read.digest(receipt)==reviewed,
            "Reviewed receipt no longer matches; no writes")
    require(target_state(token,rollback_members)==old and hosting.latest(token)==prior,
            "Baseline changed before Hosting staging")
    version = stage_hosting(token,prior,config,inventory,after)
    source = update_source(token,archive,old,rollback_members,prior,receipt["before"])
    new = target_state(token,members)
    require(source and source==new["source"] and new["serviceUid"]==old["serviceUid"],
            "Updated function source or service identity mismatch; Hosting not published")
    awards.signed_out()
    require(hosting.latest(token)==prior and target_state(token,members)==new,
            "Function or Hosting drifted before publication")
    published = publish_hosting(token,prior,after,version)
    require(hosting.latest(token)==published and target_state(token,members)==new,
            "Function or Hosting drifted after publication")
    awards.signed_out()
    awards.journal("PASS_LIVE_BELT_STRIPES_1287",function=awards.ENDPOINT,pages=len(PAGES),version=version,
                   hostingRollback=prior[1],awardRecordsWritten=False,signedInProductionAcceptance=False)

def main(argv):
    mode,root = argv
    if mode!="verify":
        guard(os.environ,mode)
    inputs = package(Path(root))
    if mode=="verify":
        print("PASS_OFFLINE_BELT_STRIPE_RELEASE_SCOPE")
        return
    credential = json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_text())
    require(credential.get("type")=="service_account"
            and credential.get("client_email")==hosting.PRODUCTION_PRINCIPAL,
            "Unexpected protected production credential")
    token = subprocess.check_output(["gcloud","auth","print-access-token","--quiet"],text=True).strip()
    require(bool(token),"Protected credential unavailable")
    prepared = preflight(token,inputs,os.environ["GITHUB_SHA"])
    if mode=="release":
        release(token,prepared,os.environ["REVIEWED_RECEIPT"])

if __name__=="__main__":
    try:
        main(sys.argv[1:])
    except (HTTPError,RuntimeError,ValueError,KeyError,OSError,zipfile.BadZipFile,subprocess.SubprocessError) as error:
        reason = str(error) if isinstance(error,RuntimeError) else f"HTTP {error.code}" if isinstance(error,HTTPError) else type(error).__name__
        sys.exit("STOP_NO_RETRY: "+reason)
