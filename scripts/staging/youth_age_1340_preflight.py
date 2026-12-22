"""Read-only staging inventory for Youth age-first #1318/#1340.
No deployment, IAM writes, athlete reads/writes, awards, or scheduler actions.
"""
import concurrent.futures
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit
from urllib.request import Request
import adult_quest_1325_preflight as pre
from adult_quest_full_staging import unpack

PROJECT = pre.PROJECT
TARGET = "c27460d46639515c183650bdc482e590619ec066"
BEFORE_1318 = "d6aa764c96028e6bf01e3ac8c1f47072d68e1b7a"
BEFORE_1340 = "0c58194b26ab0d4f4c4253a5f218d5d50d5a3e0d"
VERSION = "sites/sandman-combat-staging/versions/2d7d8a94a8121728"
RELEASE = "sites/sandman-combat-staging/channels/live/releases/1797965340749000"
PARENT = "projects/" + PROJECT + "/locations/us-central1"
OUT = Path("youth-age-1340-staging-inventory.json")
HOST_PATHS = (
    "/assets/js/f8-strength-honor-access.js",
    "/assets/js/athlete-nav.js",
    "/assets/js/combat-iq/access-policy.js",
    "/athletes/combat-iq/combat-iq.js",
    "/athletes/arsenal/arsenal.app.js",
    "/athletes/arsenal/mini-arsenal.app.js",
    "/athletes/arsenal/mini-arsenal.html",
    "/athletes/arsenal/strength/inseason/session/session.js",
    "/athletes/arsenal/strength/strength.app.js",
    "/athletes/lanes/f8-conditioning/f8-conditioning.js",
    "/athletes/lanes/f8-conditioning/index.html",
    "/athletes/lanes/honor/honor.js",
    "/athletes/lanes/honor/index.html",
    "/athletes/lanes/lanes.js",
    "/athletes/lanes/strength/strength.js",
)
# Read these existing active function archives because they contain/shared-use the
# policy, award progression or session authorization code. Inventory is not
# an authorization to update every one. Scheduler remains read-only.
FUNCTIONS = (
    "spartanSessionCall", "incrementXp", "xpHttp", "createManagementXpAdjustment",
    "resolveManagementInactivityState", "closePracticeSession",
    "finalizePracticeAttendance", "completePracticeDailyGrind",
    "recordCompletedPractice", "saveDailyPracticeLog", "challengeBlockCall",
    "promoteTier", "startTesting", "finalizeTestingSession", "stagingSessionAutoAwards",
)
MODULES = (
    "policy/f8StrengthHonorAccessPolicy",
    "services/authoritativeXpService", "services/spartanSessions",
    "services/honorSubmission", "management/managementXpTools",
)
require = pre.require

def guard(env):
    exact = {"GITHUB_REPOSITORY": pre.REPO, "GITHUB_REF": "refs/heads/main",
             "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
             "GITHUB_WORKFLOW_REF": pre.REPO + "/.github/workflows/" + pre.WORKFLOW + "@refs/heads/main",
             "CONFIRM_PROJECT": PROJECT, "CONFIRM_TARGET": TARGET,
             "STAGING_RELEASE": "youth-age-1340", "STAGING_ACTION": "youth-age-1340-readonly"}
    require(all(env.get(k) == v for k,v in exact.items())
            and re.fullmatch(r"[a-f0-9]{40}", env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD") == env["GITHUB_SHA"]
            and not env.get("RELEASE_APPROVAL") and not env.get("REVIEWED_RECEIPT"),
            "Exact protected read-only dispatch required")

def head(path):
    return subprocess.check_output(["git","-C",str(path),"rev-parse","HEAD"],text=True).strip()

def filehash(root, path):
    p = root / path
    if not p.exists():
        return None
    require(p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root.resolve()),
            "Unexpected local source path")
    return pre.sha(p.read_bytes())

def compare(live, prior, before, candidate):
    return {"live":live, "before1318":prior, "before1340":before, "candidate":candidate,
            "state":("candidate" if live == candidate and live is not None else
                     "prior" if live != None and live in (prior,before) else
                     "missing" if live is None else "different")}

def archive(token, name, row):
    path = PARENT + "/functions/" + name
    b = row["buildConfig"]
    loc = b["sourceProvenance"]["resolvedStorageSource"]
    bucket, key, gen = loc["bucket"], loc["object"], str(loc["generation"])
    require(bucket == "gcf-v2-sources-" + pre.NUMBER + "-us-central1" and
            isinstance(key,str) and 0 < len(key) < 1025 and
            not any(x in ("",".","..") for x in key.split("/")) and
            re.fullmatch(r"[0-9]{1,20}",gen), "Unverified source archive locator")
    uri = pre.STORAGE + "b/" + quote(bucket,safe="") + "/o/" + quote(key,safe="") + "?" + urlencode({"alt":"media","generation":gen})
    try:
        with pre.OPENER.open(Request(uri, headers={"Authorization":"Bearer "+token,"Accept-Encoding":"identity"}), timeout=50) as r:
            actual = r.headers.get("x-goog-generation")
            require(actual is None or actual == gen, "Storage generation drift")
            raw = r.read(100_000_001)
    except HTTPError:
        # Source-download URL is read-only; never log or persist it.
        try:
            with pre.OPENER.open(Request(pre.CF+path+":generateDownloadUrl", headers={"Authorization":"Bearer "+token}, method="POST"), timeout=40) as r:
                body = r.read(32769)
            require(len(body) <= 32768, "Oversized source URL response")
            url = json.loads(body)["downloadUrl"]
            u = urlsplit(url); fields = parse_qs(u.query,keep_blank_values=True,max_num_fields=32)
            require(u.scheme=="https" and u.netloc=="storage.googleapis.com" and not u.fragment and
                    unquote(u.path)=="/"+bucket+"/"+key and
                    (("X-Goog-Signature" in fields and "X-Goog-Credential" in fields) or
                     ("Signature" in fields and "GoogleAccessId" in fields)), "Unexpected source URL")
            pinned = fields.get("generation")
            require(pinned is None or pinned==[gen], "Unexpected signed generation")
            with pre.OPENER.open(Request(url,headers={"Accept-Encoding":"identity"}),timeout=50) as r:
                actual=r.headers.get("x-goog-generation")
                require((actual is None or actual==gen) and (pinned==[gen] or actual==gen), "Unverified source generation")
                raw=r.read(100_000_001)
        except HTTPError as e:
            raise RuntimeError("Source download denied HTTP "+str(e.code)) from None
    require(0<len(raw)<=100_000_000,"Unexpected archive size")
    return raw, bucket, key, gen

def function_info(token, name, prior, before, candidate):
    path=PARENT+"/functions/"+name
    row=pre.get(pre.CF+path,token)
    require(row and row["state"]=="ACTIVE" and row["environment"]=="GEN_2" and
            row["name"] in (path,path.replace(PROJECT,pre.NUMBER,1)) and
            row["buildConfig"]["entryPoint"]==name,"Wrong function identity")
    raw,bucket,key,gen=archive(token,name,row)
    files=unpack(raw); checks={}
    for member in MODULES:
        for p in ("lib/"+member+".js","src/"+member+".ts"):
            if p not in files:
                continue # some old archives contain only compiled source
            checks[p]=compare(pre.sha(files[p]),filehash(prior,"functions/"+p),
                              filehash(before,"functions/"+p),filehash(candidate,"functions/"+p))
    runpath=PARENT+"/services/"+name.lower()
    run=pre.get(pre.RUN+runpath,token)
    fiam=pre.get(pre.CF+path+":getIamPolicy",token)
    riam=pre.get(pre.RUN+runpath+":getIamPolicy",token)
    require(run is not None and fiam is not None and riam is not None,"Function/Run metadata unavailable")
    require(pre.get(pre.CF+path,token)==row,"Function moved during source read")
    return {"revision":row["serviceConfig"]["revision"],"generation":gen,
            "bucket":bucket,"object":key,"archiveSha256":pre.sha(raw),
            "archiveMemberCount":len(files),
            "entryPoint":row["buildConfig"]["entryPoint"],
            "serviceAccount":row["serviceConfig"].get("serviceAccountEmail"),
            "runtime":row["buildConfig"].get("runtime"),
            "configDigest":pre.digest({"build":row["buildConfig"],"service":row["serviceConfig"]}),
            "functionIamDigest":pre.digest(fiam),"runIamDigest":pre.digest(riam),
            "cloudRunDigest":pre.digest(run),"invokerIamDisabled":run.get("invokerIamDisabled",False),
            "packageLockSha256":pre.sha(files["package-lock.json"]), "moduleChecks":checks}

def main():
    guard(os.environ)
    if sys.argv[1:] == ["--guard-only"]:
        return
    require(len(sys.argv)==4,"Expected candidate and two prior checkouts")
    candidate,prior,before=map(Path,sys.argv[1:])
    require(head(candidate)==TARGET and head(prior)==BEFORE_1318 and head(before)==BEFORE_1340,"Wrong source checkout")
    token=os.environ["STAGING_TOKEN"]
    require(bool(token),"Missing approved staging identity")
    marker=pre.get(pre.ORIGIN+"/staging-environment.json")
    require(marker.get("projectId")==PROJECT and marker.get("environment")=="staging" and marker.get("syntheticDataOnly") is True,
            "Wrong environment marker")
    host=pre.hosting(token)
    require(host["version"]==VERSION and host["release"]==RELEASE,"Hosting baseline changed")
    assets={}
    for p in HOST_PATHS:
        live=pre.get(pre.ORIGIN+quote(p,safe="/")+"?youth-age-readonly="+os.environ["GITHUB_RUN_ID"],cap=25_000_000,hash_only=True)
        assets[p]=compare(live,filehash(prior,"public/"+p[1:]),filehash(before,"public/"+p[1:]),filehash(candidate,"public/"+p[1:]))
        assets[p]["hostingHash"]=host["files"].get(p)
        require((live is not None)==(p in host["files"]),"Hosting file inventory mismatch "+p)
    functions={}; errors={}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures={pool.submit(function_info,token,n,prior,before,candidate):n for n in FUNCTIONS}
        for f in concurrent.futures.as_completed(futures):
            n=futures[f]
            try:
                functions[n]=f.result()
            except Exception as e:
                errors[n]=pre.safe_reason(e)
    require(pre.hosting(token)==host,"Hosting moved during inventory")
    result={"status":"INVENTORY_CAPTURED" if not errors else "STOP_NO_RETRY",
            "project":PROJECT,"target":TARGET,"hosting":{k:v for k,v in host.items() if k!="files"},
            "assets":assets,"functionInventory":functions,"archiveReadErrors":errors,
            "requiresReview":"Inventory only. Reconcile each differing asset and archive; no deployment or new merit awards authorized."}
    result["receiptSha256"]=pre.digest(result)
    OUT.write_text(json.dumps(result,indent=2,sort_keys=True)+"\n")
    print(json.dumps({"status":result["status"],"receiptSha256":result["receiptSha256"],
                      "assets":len(assets),"functions":len(functions),"errors":errors,
                      "reconciliationPaths":[p for p,x in assets.items() if x["state"]=="different"]},sort_keys=True))
    require(not errors,"Review source inventory errors; do not retry automatically")

if __name__=="__main__":
    try:
        main()
    except Exception as e:
        if not OUT.exists():
            OUT.write_text(json.dumps({"status":"STOP_NO_RETRY","reason":pre.safe_reason(e)})+"\n")
        print("STOP_NO_RETRY: inspect read-only receipt",file=sys.stderr)
        sys.exit(1)
