"""Guarded dark install of exactly two Leaderboard callables and five Hosting files."""
import gzip
import io
import json
import os
import re
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode
from urllib.request import Request, build_opener

import leaderboard_1092_create as original
import leaderboard_1092_publish as hosting
import leaderboard_1092_readiness as read
import leaderboard_1258_update as update

REPO = "raulsandoval81-maker/SandmanSystem"
TARGET = "ed832f70b69cbc9698d5651955487ac75cef0f27"
APPROVAL = "APPROVE_SANDMAN_WIDE_DARK_INSTALL"
KNOWN_XP_REVISION = "getathleteleaderboard-00003-res"
KNOWN_XP_SOURCE = update.PIN | {"generation": "1797816808099129"}
NEW_ENDPOINT = "manageSandmanWideConsent"
NEW_FN = original.PARENT + "/functions/" + NEW_ENDPOINT
NEW_SERVICE = original.PARENT + "/services/managesandmanwideconsent"
SOURCE_BUCKETS = {KNOWN_XP_SOURCE["bucket"], original.BUCKET}
OLD_ARCHIVE = original.HASHES | {update.SCORER: update.SCORER_SHA}
COMPILED = {
    "lib/modules/athlete/getAthleteLeaderboard.js",
    "lib/modules/athlete/sandmanWideConsent.js",
    "lib/services/athleteLeaderboard.js",
    "lib/services/guardianRelationship.js",
    "lib/services/leaderboardConsentPolicy.js",
}
ATHLETE = (
    "/athletes/leaderboard/leaderboard.app.js",
    "/athletes/leaderboard/teen/index.html",
    "/athletes/leaderboard/youth/index.html",
)
PARENT_HTML = "/parent/my-athlete/index.html"
PARENT_JS = "/parent/my-athlete/my-athlete.js"
PAGES = set(ATHLETE) | {PARENT_HTML, PARENT_JS}
EVIDENCE = Path("leaderboard-wide-evidence")
sha, require = original.sha, read.require
FLAG = "SANDMAN_WIDE_LEADERBOARD_ENABLED"
ENTRY_BEFORE = b'module.exports={getAthleteLeaderboard:require("./lib/modules/athlete/getAthleteLeaderboard").getAthleteLeaderboard};'
ENTRY_AFTER = b'module.exports={getAthleteLeaderboard:require("./lib/modules/athlete/getAthleteLeaderboard").getAthleteLeaderboard,manageSandmanWideConsent:require("./lib/modules/athlete/sandmanWideConsent").manageSandmanWideConsent};'

def guard(env, mode):
    head = env.get("GITHUB_SHA", "")
    wanted = {"GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
              "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
              "GITHUB_WORKFLOW_REF": REPO + "/.github/workflows/leaderboard-wide-protected.yml@refs/heads/main",
              "CONFIRM_PROJECT": read.PROJECT, "CONFIRM_TARGET": TARGET}
    require(mode in {"preflight", "release"}
            and all(env.get(k) == v for k,v in wanted.items())
            and re.fullmatch(r"[a-f0-9]{40}", head) and env.get("CONFIRM_HEAD") == head,
            "Wrong protected workflow, commit or target")
    if mode == "release":
        require(env.get("WIDE_APPROVAL") == APPROVAL
                and re.fullmatch(r"[a-f0-9]{64}", env.get("REVIEWED_RECEIPT", "")),
                "Exact dark-install approval and reviewed receipt required")
    else:
        require(not env.get("WIDE_APPROVAL") and not env.get("REVIEWED_RECEIPT"),
                "Read-only preflight accepts no write approval")

def once(text, old, new):
    require(text.count(old) == 1, "Missing or ambiguous Parent overlay anchor")
    return text.replace(old, new, 1)

def parent_overlay(path, live, before, reviewed):
    raw, start, target = (x.decode("utf-8") for x in (live,before,reviewed))
    if path == PARENT_HTML:
        anchor = ('      <section class="card">\n'
                  '        <div class="section-head">\n'
                  '          <h3 class="card__title">\n'
                  '            <span class="en">Today’s Practice</span>')
        block_start = '      <section class="card" id="sandman-wide-parent-card"'
        require(target.count(block_start) == 1 and target.count(anchor) == 1, "Reviewed Parent HTML anchor changed")
        block = target[target.index(block_start):target.index(anchor)]
        pattern = r'(?<=src=")/parent/my-athlete/my-athlete\.js(?:\?[^"\s]*)?(?=")'
        def apply(text):
            require(block_start not in text, "Parent approval is already present")
            text = once(text, anchor, block + anchor)
            text, count = re.subn(pattern, "/parent/my-athlete/my-athlete.js?v=sandman-wide-consent-v1", text)
            require(count == 1, "Expected exactly one Parent script reference")
            return text
    elif path == PARENT_JS:
        anchor = "let spartanRenderRequest = 0;"
        marker = "let consentRenderRequest = 0;"
        first = "    renderAthlete(athlete);"
        second = first + "\n    void renderSandmanWideConsent(athleteUid);"
        require(target.count(marker) == 1 and target.count(anchor) == 1, "Reviewed Parent JS anchor changed")
        block = target[target.index(marker):target.index(anchor)]
        def apply(text):
            require(marker not in text and second not in text, "Parent consent script already present")
            return once(once(text, anchor, block + anchor), first, second)
    else:
        raise RuntimeError("Unknown Parent overlay target")
    require(apply(start).encode() == reviewed, "Parent overlay does not reproduce exact reviewed patch")
    return apply(raw).encode()

def package_inputs(root):
    compiled = root / "compiled"
    names = {p.relative_to(compiled).as_posix() for p in compiled.rglob("*") if p.is_file()}
    require(names == COMPILED and not any(p.is_symlink() for p in compiled.rglob("*")), "Unexpected build files")
    out = {p:(compiled / p).read_bytes() for p in COMPILED}
    def pages(folder):
        base = root / folder
        require({"/"+p.relative_to(base).as_posix() for p in base.rglob("*") if p.is_file()} == PAGES,
                "Unexpected Hosting inputs")
        return {p:(base / p[1:]).read_bytes() for p in PAGES}
    before, after = pages("previous"),pages("reviewed")
    for p in (PARENT_HTML, PARENT_JS):
        require(parent_overlay(p, before[p], before[p], after[p]) == after[p], "Unreviewed Parent change")
    require(b'id="board-scope"' not in after[ATHLETE[2]], "Youth must not expose Sandman-wide")
    return out,before,after

def candidate(rollback,compiled):
    old = update.unpack(rollback, OLD_ARCHIVE)
    require(old["entry.cjs"].count(ENTRY_BEFORE) == 1, "Unexpected function entry point")
    old["entry.cjs"] = old["entry.cjs"].replace(ENTRY_BEFORE, ENTRY_AFTER, 1)
    require(set(compiled) == COMPILED, "Unexpected callable source scope")
    files = old | compiled
    hashes = {p:sha(v) for p,v in files.items()}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf,"w") as z:
        for p,v in sorted(files.items()):
            z.writestr(zipfile.ZipInfo(p, (2026,12,21,0,0,0)),v,compress_type=zipfile.ZIP_DEFLATED)
    zipped=buf.getvalue()
    update.unpack(zipped, hashes)
    return zipped,hashes

def request(token, method, url, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}
    with build_opener(read.NoRedirect()).open(Request(url,method=method,headers=headers,data=data),timeout=45) as r:
        return json.load(r)

def absent(token):
    for url in (read.CF+NEW_FN,original.RUN+NEW_SERVICE):
        try:
            request(token,"GET",url)
        except HTTPError as err:
            require(err.code==404, "Could not prove new consent endpoint absent")
        else:
            raise RuntimeError("Consent endpoint already exists; no update or retry")

def consent_source_zip(token,row,expected):
    src = update.source_of(row)
    url=request(token,"POST",read.CF+NEW_FN+":generateDownloadUrl",{})["downloadUrl"]
    q=original.source_url(url,src,SOURCE_BUCKETS)
    gen=str(src.get("generation",""))
    signed=parse_qs(q.query).get("generation",[])
    require(re.fullmatch(r"[0-9]+",gen) and (not signed or signed==[gen]),"Consent source generation not pinned")
    with build_opener(read.NoRedirect()).open(url,timeout=45) as resp:
        h=resp.headers.get("x-goog-generation")
        require((not h or h==gen) and (h or signed),"Consent source generation unproven")
        raw=resp.read(10_000_001)
    update.unpack(raw,expected)

def check_signed_out(endpoint):
    url=f"https://{read.REGION}-{read.PROJECT}.cloudfunctions.net/{endpoint}"
    r=Request(url,method="POST",data=b'{"data":{}}',headers={"Origin":hosting.HOST,"Content-Type":"application/json"})
    try:
        with build_opener(read.NoRedirect()).open(r,timeout=25):
            raise RuntimeError("Signed-out callable unexpectedly succeeded")
    except HTTPError as err:
        require(err.code==401 and json.load(err).get("error",{}).get("status")=="UNAUTHENTICATED",
                "Firebase signed-out rejection not verified")

def await_operation(token,operation,target):
    require(re.fullmatch(re.escape(original.PARENT)+r"/operations/[A-Za-z0-9_-]+",operation),"Unexpected operation")
    journal("submitted",operation=operation, target=target)
    for _ in range(110):
        row=original.request(token,read.CF+operation)
        if row.get("done"):
            require(not row.get("error") and row.get("response",{}).get("name")==target,"Function operation failed")
            return
        time.sleep(5)
    raise RuntimeError("Function operation unsettled; reconcile before another attempt")

def served(path):
    allowed={path}
    if path.endswith("/index.html"):
        allowed.add(path.removesuffix("index.html"))
    q=hosting.HOST+path+"?widePreflight="+str(time.time_ns())
    with build_opener(hosting.SameAssetRedirect(allowed)).open(Request(q,headers={"Cache-Control":"no-cache"}),timeout=30) as r:
        raw=r.read(2_000_001)
    require(0<len(raw)<=2_000_000,"Unexpected live Hosting asset")
    return raw

def journal(stage,**fields):
    EVIDENCE.mkdir(mode=0o700,exist_ok=True)
    line=json.dumps({"stage":stage,**fields},sort_keys=True)
    with (EVIDENCE/"journal.jsonl").open("a") as f:
        f.write(line+"\n")
    print(line,flush=True)

def dark(row):
    require(row.get("serviceConfig",{}).get("environmentVariables",{}).get(FLAG) in (None,"false"),"Feature is not off")

def preflight(token,inputs):
    compiled,before,after=inputs
    read.project_identity(token)
    old=original.verified_function(token)
    require(update.source_of(old)==KNOWN_XP_SOURCE
            and old["serviceConfig"]["revision"]==KNOWN_XP_REVISION,"Live Leaderboard is not the verified XP release")
    dark(old)
    update.transport(token,KNOWN_XP_REVISION)
    check_signed_out(read.ENDPOINT)
    absent(token)
    rollback=update.source_zip(token,old,OLD_ARCHIVE)
    zipped,hashes=candidate(rollback,compiled)
    prior=hosting.latest(token)
    config=read.request(token,read.HOST+prior[1])["config"]
    inventory=hosting.inventory(token,prior[1])
    require(PAGES<=set(inventory),"Production Hosting does not contain all five existing files")
    live={p:served(p) for p in PAGES}
    assets={}
    for p in ATHLETE:
        require(live[p]==before[p],"Live picker baseline drifted: "+p)
        assets[p]=after[p]
    for p in (PARENT_HTML,PARENT_JS):
        assets[p]=parent_overlay(p,live[p],before[p],after[p])
    require(hosting.latest(token)==prior and original.verified_function(token)==old,"Production drifted during preflight")
    receipt={"target":TARGET,"functionRevision":KNOWN_XP_REVISION,"source":KNOWN_XP_SOURCE,
        "functionFingerprint":read.digest(update.fingerprint(old)), "backupSha256":sha(rollback),
        "sourceCandidateSha256":sha(zipped),"hostingRelease":prior[0],"hostingRollback":prior[1],
        "hostingConfigSha256":read.digest(config),"liveInventorySha256":read.digest(inventory),
        "liveAssets":{p:sha(v) for p,v in live.items()},"candidateAssets":{p:sha(v) for p,v in assets.items()}}
    EVIDENCE.mkdir(mode=0o700,exist_ok=True)
    (EVIDENCE/"receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    (EVIDENCE/"rollback-source.zip").write_bytes(rollback)
    journal("PASS_READ_ONLY",reviewedReceipt=read.digest(receipt),paths=sorted(PAGES),featureEnabled=False)
    return receipt,old,prior,config,inventory,assets,zipped,hashes

def checked_permissions(token):
    needed={"cloudfunctions.functions.create","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet",
        "cloudfunctions.functions.sourceCodeGet","cloudfunctions.operations.get","run.services.get","run.services.update",
        "firebasehosting.sites.get","firebasehosting.sites.update"}
    result=read.request(token,read.CRM+f"projects/{read.PROJECT}:testIamPermissions",sorted(needed))
    require(needed<=set(result.get("permissions",[])),"Deploy identity lacks required permissions; no grants performed")
    require(not any(read.missing_permissions(token,original.ACCOUNT,original.ACCOUNT).values()),
            "Existing runtime or builder permissions are incomplete")

def create_consent(token,zipped,hashes):
    absent(token)
    storage=original.upload(token,zipped)
    absent(token)
    url=read.CF+original.PARENT+"/functions?"+urlencode({"functionId":NEW_ENDPOINT})
    row={"name":NEW_FN,"environment":"GEN_2","labels":{"sandman-release":"leaderboard-wide-dark"},
         "buildConfig":{"runtime":"nodejs22","entryPoint":NEW_ENDPOINT,"serviceAccount":original.BUILDER,
                        "source":{"storageSource":storage}},
         "serviceConfig":{"serviceAccountEmail":original.ACCOUNT,"availableMemory":"256Mi","availableCpu":"1",
                          "timeoutSeconds":60,"maxInstanceCount":5,"maxInstanceRequestConcurrency":20,
                          "ingressSettings":"ALLOW_ALL"}}
    journal("create-attempt",function=NEW_FN)
    op=request(token,"POST",url,row)["name"]
    await_operation(token,op,NEW_FN)
    fn=request(token,"GET",read.CF+NEW_FN)
    service_names={NEW_SERVICE,NEW_SERVICE.replace(f"projects/{read.PROJECT}/",f"projects/{read.NUMBER}/")}
    require(fn.get("name")==NEW_FN and fn.get("state")=="ACTIVE" and fn.get("environment")=="GEN_2"
            and fn["buildConfig"]["entryPoint"]==NEW_ENDPOINT and fn["buildConfig"]["runtime"]=="nodejs22"
            and fn["serviceConfig"]["serviceAccountEmail"]==original.ACCOUNT
            and fn["serviceConfig"]["service"] in service_names,"Unexpected consent function configuration")
    dark(fn)
    consent_source_zip(token,fn,hashes)
    service=request(token,"GET",original.RUN+NEW_SERVICE)
    require(service.get("name") in service_names and service.get("ingress")=="INGRESS_TRAFFIC_ALL",
            "Unexpected consent browser transport")
    if service.get("invokerIamDisabled") is not True:
        # Match the existing Firebase callable pattern on this one service only.
        # No IAM role or policy changes; the Firebase application still rejects signed-out calls.
        journal("consent-transport-attempt",service=NEW_SERVICE)
        subprocess.run(["gcloud","run","services","update","managesandmanwideconsent",
                        "--project="+read.PROJECT,"--region="+read.REGION,"--no-invoker-iam-check","--quiet"],
                       check=True,capture_output=True,timeout=180,
                       env={**os.environ,"CLOUDSDK_AUTH_ACCESS_TOKEN":token})
    service=request(token,"GET",original.RUN+NEW_SERVICE)
    require(service.get("name") in service_names and service.get("invokerIamDisabled") is True
            and service.get("reconciling") is not True,"Consent transport not verified")
    deployed=request(token,"GET",read.CF+NEW_FN)
    require(update.source_of(deployed)==update.source_of(fn),"Consent source drift after transport verification")
    dark(deployed)
    check_signed_out(NEW_ENDPOINT)
    journal("new-consent-dark",function=NEW_FN,revision=deployed["serviceConfig"]["revision"],
            source=update.source_of(deployed))
    return deployed

def update_existing(token,old,zipped,hashes):
    storage=original.upload(token,zipped)
    require(original.verified_function(token)==old,"Existing function drifted before source swap")
    uri=update.transport(token,KNOWN_XP_REVISION)
    journal("update-attempt",function=original.FN,mask="buildConfig.source")
    await_operation(token,update.patch_source(token,storage),original.FN)
    row=original.verified_function(token)
    revision=row["serviceConfig"]["revision"]
    require(revision!=KNOWN_XP_REVISION and update.fingerprint(row)==update.fingerprint(old)
            and update.transport(token,revision)==uri,"Existing function config or traffic changed")
    dark(row)
    update.source_zip(token,row,hashes)
    check_signed_out(read.ENDPOINT)
    journal("existing-leaderboard-dark",function=original.FN,revision=revision,source=update.source_of(row))
    return row

def overlay(inventory,assets):
    require(set(assets)==PAGES and PAGES<=set(inventory),"Expected only the five reviewed existing files")
    target,blobs=dict(inventory),{}
    for path,data in assets.items():
        blob=gzip.compress(data,compresslevel=9,mtime=0)
        target[path]=sha(blob)
        blobs[sha(blob)]=blob
    require({p for p in target if target[p]!=inventory[p]}<=PAGES,"Unexpected Hosting file change")
    return target,blobs

def stage_hosting(token,prior,config,inventory,assets):
    target,blobs=overlay(inventory,assets)
    require(hosting.latest(token)==prior,"Hosting drifted before candidate creation")
    version=hosting.post_host(token,hosting.SITE+"/versions",{"config":config})["name"]
    require(hosting.VERSION_PATTERN.fullmatch(version) and version!=prior[1],"Unexpected Hosting candidate version")
    journal("inactive-hosting-candidate",version=version)
    entries,needed=sorted(target.items()),set()
    for start in range(0,len(entries),900):
        response=hosting.post_host(token,version+":populateFiles",{"files":dict(entries[start:start+900])})
        more=set(response.get("uploadRequiredHashes",[]))
        require(more<=blobs.keys() and (not more or response.get("uploadUrl")==hosting.UPLOAD+version+"/files"),
                "Hosting requested an unrelated file or upload URL")
        needed.update(more)
    for digest in sorted(needed):
        hosting.upload(token,version,digest,blobs[digest])
    final=hosting.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(final.get("name")==version and final.get("status")=="FINALIZED" and final.get("config")==config
            and hosting.inventory(token,version)==target,"Hosting candidate verification failed")
    return version

def release(token,result,expected_receipt):
    receipt,old,prior,config,inventory,assets,zipped,hashes=result
    require(read.digest(receipt)==expected_receipt,"Reviewed production receipt changed; no writes")
    checked_permissions(token)
    require(original.verified_function(token)==old and hosting.latest(token)==prior,"Live state changed; no writes")
    absent(token)
    version=stage_hosting(token,prior,config,inventory,assets)
    added=create_consent(token,zipped,hashes)
    row=update_existing(token,old,zipped,hashes)
    def checked():
        require(original.verified_function(token)==row
                and update.source_of(request(token,"GET",read.CF+NEW_FN))==update.source_of(added),
                "Function drifted around Hosting publication")
    checked()
    require(hosting.latest(token)==prior,"Hosting changed before publishing")
    journal("hosting-publish-attempt",version=version,rollback=prior[1])
    response=hosting.post_host(token,hosting.CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    release_id,new_version=hosting.live_identity(response)
    require(new_version==version,"Unexpected Hosting response")
    journal("hosting-publish-returned",releaseId=release_id,version=version)
    hosting.reconcile(token,prior,release_id,version)
    for attempt in range(6):
        try:
            hosting.assert_served(assets,version)
            break
        except (HTTPError,RuntimeError):
            require(hosting.latest(token)==(release_id,version),"Unexpected concurrent Hosting publication")
            if attempt==5:
                raise
            time.sleep(4)
    checked()
    check_signed_out(read.ENDPOINT)
    check_signed_out(NEW_ENDPOINT)
    require(hosting.latest(token)==(release_id,version),"Hosting changed during verification")
    journal("PASS_DARK_INSTALL",functions=2,pages=5,hostingVersion=version,rollback=prior[1],
            featureEnabled=False,signedInProductionAcceptance=False)

def main(argv):
    mode,inputs_path=argv
    inputs=package_inputs(Path(inputs_path))
    if mode=="verify":
        print("PASS_OFFLINE_PACKAGE_SCOPE")
        return
    guard(os.environ,mode)
    token=subprocess.check_output(["gcloud","auth","print-access-token","--quiet"],text=True).strip()
    require(bool(token),"Protected identity unavailable")
    result=preflight(token,inputs)
    if mode=="release":
        release(token,result,os.environ["REVIEWED_RECEIPT"])

if __name__=="__main__":
    try:
        main(sys.argv[1:])
    except (HTTPError,RuntimeError,ValueError,KeyError,OSError,zipfile.BadZipFile,subprocess.SubprocessError) as err:
        # Never log signed URLs, raw headers, access tokens or credential stderr.
        detail=str(err) if isinstance(err,RuntimeError) else (f"HTTP {err.code}" if isinstance(err,HTTPError) else type(err).__name__)
        sys.exit("STOP_NO_RETRY: "+detail)
