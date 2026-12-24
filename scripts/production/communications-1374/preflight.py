"""Read-only communications release readiness. Never creates, updates, or deletes cloud resources."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import urllib.error
import zipfile

ROOT = Path(__file__).resolve().parents[3]
DIR = Path(__file__).resolve().parent
PLAN = json.loads((DIR / "baseline.json").read_text())
PROJECT = "sandmandashboard"
NUMBER = "889326401061"
REGION = "us-central1"
PARENT = f"projects/{PROJECT}/locations/{REGION}"
CF = "https://cloudfunctions.googleapis.com/v2/"
RUN = "https://run.googleapis.com/v2/"
RULES = "https://firebaserules.googleapis.com/v1/"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
DB = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)"
APPROVAL = "APPROVE_COMMUNICATIONS_1374_READ_ONLY_PREFLIGHT"

def require(ok, msg):
    if not ok:
        raise RuntimeError(msg)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def digest(x):
    return sha(json.dumps(x, sort_keys=True, separators=(",", ":")).encode())

def blob(b):
    return hashlib.sha1(b"blob " + str(len(b)).encode() + b"\0" + b).hexdigest()

def guard(e):
    expected = {"GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
                "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "RELEASE_ID": "communications-1374-preflight",
                "CONFIRM_PROJECT": PROJECT, "RELEASE_APPROVAL": APPROVAL,
                "DEPLOY": "false"}
    require(all(e.get(k)==v for k,v in expected.items()), "Protected read-only preflight required")
    head=e.get("GITHUB_SHA","")
    require(re.fullmatch("[0-9a-f]{40}",head) and e.get("CONFIRM_HEAD")==head, "Exact main revision confirmation required")
    require(subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()==head,"Wrong checkout")

def verify_source():
    require(PLAN["releaseReady"] is False and PLAN["project"]==PROJECT and PLAN["site"]=="sandman-main" and PLAN["safeguardingActivation"] is False,"Unexpected release scope")
    require(set(PLAN["functions"])=={"getParentInbox","markParentInboxRead","quickMessages","bulletin","safetyReports"},"Unexpected callable scope")
    require(len(PLAN["hosting"]["paths"])==36 and sum(x["priorGitBlob"] is None for x in PLAN["hosting"]["paths"].values())==8,"Unexpected Hosting scope")
    require(sha((DIR/"candidate.firestore.rules").read_bytes())==PLAN["rules"]["reconciledSha256"],"Wrong candidate Rules")
    for p,row in PLAN["hosting"]["paths"].items():
        require(p.startswith("/") and ".." not in Path(p).parts,"Unexpected Hosting path")
        require(blob((ROOT/"public"/p[1:]).read_bytes())==row["sourceGitBlob"],"Application file drift: "+p)
    for name,p in PLAN["functions"].items():
        if p["existing"]:
            require(name in {"getParentInbox","markParentInboxRead"} and p["bucket"]==f"gcf-v2-sources-{NUMBER}-{REGION}" and p["object"]==name+"/function-source.zip","Unexpected rollback locator")
    print("PASS_OFFLINE_COMMUNICATIONS_SCOPE")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

OP=urllib.request.build_opener(NoRedirect())
def get(url,token=None,*,body=None,allow404=False):
    # All POST destinations below are permission tests or Firestore read-only queries.
    if body is not None:
        require(url.endswith(":testIamPermissions") or url.endswith(":runQuery"),"Non-readonly request blocked")
    headers={}
    if token:headers["Authorization"]="Bearer "+token
    data=None if body is None else json.dumps(body).encode()
    if data is not None:headers["Content-Type"]="application/json"
    request=urllib.request.Request(url,headers=headers,data=data,method="GET" if data is None else "POST")
    try:
        with OP.open(request,timeout=60) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        if allow404 and e.code==404:return None
        raise RuntimeError(f"Read-only API failed: {urllib.parse.urlsplit(url).hostname} HTTP {e.code}") from e

def j(url,token,**kw):
    b=get(url,token,**kw)
    return json.loads(b) if b is not None else None

def pages(url,token,key,extra=None):
    page=""
    results=[]
    while True:
        params={"pageSize":1000,**(extra or {})}
        if page:params["pageToken"]=page
        data=j(url+"?"+urllib.parse.urlencode(params),token)
        results.extend(data.get(key,[]))
        page=data.get("nextPageToken","")
        if not page:return results
        require(len(results)<100000,"Read-only inventory unexpected size")

def capture(token, *, owner=False):
    identity=j(f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}",token)
    require(identity["projectId"]==PROJECT and str(identity["projectNumber"])==NUMBER,"Wrong production project")
    print("PASS_PROJECT")
    hp=PLAN["hosting"]
    releases=j(HOST+"sites/sandman-main/channels/live/releases?pageSize=1",token)["releases"]
    require(releases[0]["name"]==hp["release"] and releases[0]["version"]["name"]==hp["version"],"Hosting pointer changed")
    ver=j(HOST+hp["version"],token)
    inventory={f["path"]:f["hash"] for f in pages(HOST+hp["version"]+"/files",token,"files")}
    require(ver["status"]=="FINALIZED" and digest(ver["config"])==hp["configDigest"] and digest(inventory)==hp["inventoryDigest"] and len(inventory)==hp["inventoryCount"],"Hosting manifest changed")
    for path,row in hp["paths"].items():
        require((path in inventory)==(row["priorGitBlob"] is not None),"Hosting asset existence drift: "+path)
        if row["priorGitBlob"]:
            for host in ("https://sandmancombat.com","https://sandman-main.web.app"):
                require(blob(get(host+path+"?releasePreflight=1374"))==row["priorGitBlob"],"Hosting bytes changed: "+path)
    print("PASS_HOSTING_BASELINE")
    rp=PLAN["rules"]
    release=j(RULES+f"projects/{PROJECT}/releases/cloud.firestore",token)
    require(release["rulesetName"]==rp["rollbackRuleset"],"Firestore Rules pointer changed")
    sources=j(RULES+rp["rollbackRuleset"],token)["source"]["files"]
    require(len(sources)==1 and sources[0]["name"]=="firestore.rules" and sha(sources[0]["content"].encode())==rp["rollbackSha256"],"Firestore Rules bytes changed")
    print("PASS_RULES_BASELINE")
    all_rows=pages(CF+PARENT+"/functions",token,"functions",{"pageSize":100})
    states={}
    accounts=set()
    for name,pin in PLAN["functions"].items():
        namepath=PARENT+"/functions/"+name
        row=j(CF+namepath,token,allow404=True)
        if not pin["existing"]:
            require(row is None and not any(x["name"].endswith("/"+name) for x in all_rows),"New Function already exists: "+name)
            states[name]={"absent":True}
            continue
        require(row and row["state"]=="ACTIVE" and row["environment"]=="GEN_2","Existing Function not active")
        b,s=row["buildConfig"],row["serviceConfig"]
        require(b["entryPoint"]==name and b["runtime"]==pin["runtime"] and s["revision"]==pin["revision"],"Function runtime/revision drift: "+name)
        src=b.get("sourceProvenance",{}).get("resolvedStorageSource") or b.get("source",{}).get("storageSource")
        require(src and src=={k:pin[k] for k in ("bucket","object","generation")},"Function source drift: "+name)
        # Reuse the established generation-verified read-only archive path.
        # It uses the Function's signed download when direct Storage reads are denied.
        sys.path.insert(0,str(ROOT/"scripts/production"))
        from adult_quest_1325_production_preflight import read_archive
        archive=read_archive(token,namepath,src["bucket"],src["object"],src["generation"])
        require(sha(archive)==pin["archiveSha256"],"Rollback archive drift: "+name)
        service=s["service"]
        require(service in (f"{PARENT}/services/{name.lower()}",f"projects/{NUMBER}/locations/{REGION}/services/{name.lower()}"),"Unexpected service")
        run=j(RUN+service,token)
        require(not run.get("reconciling") and run.get("latestReadyRevision","").rsplit("/",1)[-1]==pin["revision"],"Cloud Run revision drift")
        iam=j(RUN+service+":getIamPolicy",token)
        fi=j(CF+namepath+":getIamPolicy",token)
        accounts.add(s["serviceAccountEmail"])
        if b.get("serviceAccount"):accounts.add(b["serviceAccount"].rsplit("/",1)[-1])
        states[name]={"revision":pin["revision"],"sourceSha256":pin["archiveSha256"],"functionDigest":digest(row),"runDigest":digest(run),"runIamDigest":digest(iam),"functionIamDigest":digest(fi),"runtimeAccount":s["serviceAccountEmail"],"buildAccount":b.get("serviceAccount",""),"transportInvokerIamDisabled":run.get("invokerIamDisabled",False)}
    print("PASS_FUNCTION_ROLLBACK_AND_ABSENCE")
    # Production publisher is intentionally not a Firestore data reader.
    # A 403 here is not an approval: record a distinct owner-only check requirement.
    owner_required=[]
    disabled=None
    index_ready=None
    try:
        result=j(DB+"/documents:runQuery",token,body={"structuredQuery":{"from":[{"collectionId":"safeguardingRoutes"}],"where":{"fieldFilter":{"field":{"fieldPath":"enabled"},"op":"EQUAL","value":{"booleanValue":True}}},"select":{"fields":[{"fieldPath":"enabled"}]},"limit":1}})
        require(not any("document" in x for x in result),"Enabled safeguarding configuration found; stop")
        disabled=True
        print("PASS_SAFEGUARDING_DISABLED")
    except RuntimeError as error:
        if str(error)!="Read-only API failed: firestore.googleapis.com HTTP 403":raise
        owner_required.append("safeguardingDisabled")
        print("OWNER_SAFEGUARDING_CHECK_REQUIRED")
    try:
        if owner:
            idx=json.loads(subprocess.check_output(["gcloud","firestore","indexes","composite","list","--project="+PROJECT,"--database=(default)","--account=raulsandoval81@gmail.com","--format=json"],text=True))
            idx=[x for x in idx if "/collectionGroups/parentInbox/" in x.get("name","") and x.get("queryScope")=="COLLECTION"]
        else:
            idx=pages(DB+"/collectionGroups/parentInbox/indexes",token,"indexes",{"pageSize":100})
        index_ready=any(x.get("state")=="READY" and any(f.get("fieldPath")=="parentUid" for f in x.get("fields",[])) and any(f.get("fieldPath")=="createdAt" and f.get("order")=="DESCENDING" for f in x.get("fields",[])) for x in idx)
        require(index_ready,"Parent Inbox compound index not verified; do not deploy")
        print("PASS_PARENT_INBOX_INDEX")
    except RuntimeError as error:
        if str(error)!="Read-only API failed: firestore.googleapis.com HTTP 403":raise
        owner_required.append("parentInboxIndexReady")
        print("OWNER_INDEX_CHECK_REQUIRED")
    wanted={"cloudfunctions.functions.get","cloudfunctions.functions.list","cloudfunctions.functions.create","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","run.services.get","run.services.update","run.services.setIamPolicy","run.services.getIamPolicy","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.rulesets.get","firebaserules.rulesets.create","firebaserules.releases.get","firebaserules.releases.update"}
    permissions=set(j(f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}:testIamPermissions",token,body={"permissions":sorted(wanted)}).get("permissions",[]))
    missing=set(wanted)-permissions
    if missing:print("PUBLISHER_PERMISSIONS_MISSING",",".join(sorted(missing)))
    for account in sorted(accounts):
        require(re.fullmatch(r"[^/\s]+@[^/\s]+",account),"Invalid existing account")
        got=j(f"https://iam.googleapis.com/v1/projects/{PROJECT}/serviceAccounts/{account}:testIamPermissions",token,body={"permissions":["iam.serviceAccounts.actAs"]})
        if "iam.serviceAccounts.actAs" not in got.get("permissions",[]):
            missing.add("iam.serviceAccounts.actAs:"+account)
    if not missing:print("PASS_PROTECTED_PERMISSIONS")
    status="STOP_PUBLISHER_PERMISSIONS" if missing else "PUBLISHER_BASELINE_REQUIRES_OWNER" if owner_required else "PASS_READ_ONLY_BASELINE"
    return {"status":status,"deploymentAuthorized":False,"safeguardingActivation":False,"safeguardingDisabled":disabled,"parentInboxIndexReady":index_ready,"ownerChecksRequired":owner_required,"missingPermissions":sorted(missing),"project":PROJECT,"hostingVersion":hp["version"],"ruleset":rp["rollbackRuleset"],"functionCount":len(all_rows),"functions":states,"permissions":sorted(permissions)}

def verify_package(path):
    receipt=json.loads((path/"package-receipt.json").read_text())
    # PR CI checks out the immutable synthetic merge commit, not its head ref.
    # Run 51638199955 checkout logs pin this exact merge of the reviewed head and base.
    require(receipt["application"]==PLAN["reviewedApplication"] and receipt["buildCommit"]=="92347fe40c071ba2239bb837e573fca2d8947cb0" and receipt["project"]=="demo-sandman-communications" and receipt["deploymentAuthorized"] is False,"Unexpected CI package identity")
    require(set(receipt["functions"])==set(PLAN["functions"]) and set(receipt["hosting"])==set(PLAN["hosting"]["paths"]),"Package scope changed")
    for name,info in receipt["functions"].items():
        archive=path/(name+".zip")
        require(sha(archive.read_bytes())==info["archiveSha256"],"Callable package differs: "+name)
        with zipfile.ZipFile(archive) as z:
            require(len(z.namelist())==len(set(z.namelist())) and set(z.namelist())==set(info["files"]),"Callable files differ: "+name)
            for n,expected in info["files"].items():
                require(not n.startswith("/") and ".." not in Path(n).parts and sha(z.read(n))==expected,"Callable package entry differs")
    for name,expected in receipt["hosting"].items():
        raw=(path/"hosting"/name[1:]).read_bytes()
        require(sha(raw)==expected and blob(raw)==PLAN["hosting"]["paths"][name]["sourceGitBlob"],"Packaged Hosting file differs: "+name)
    require(sha((path/"candidate.firestore.rules").read_bytes())==receipt["rulesSha256"]==PLAN["rules"]["reconciledSha256"],"Packaged Rules differ")
    print("PASS_PINNED_CI_PACKAGE_17789448602")
    return sha((path/"package-receipt.json").read_bytes())

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--guard-only",action="store_true")
    parser.add_argument("--offline",action="store_true")
    parser.add_argument("--package-dir",type=Path)
    args=parser.parse_args()
    if args.offline:
        verify_source()
        if args.package_dir:verify_package(args.package_dir)
        return
    guard(os.environ)
    verify_source()
    if args.guard_only:return
    require(args.package_dir is not None,"Pinned CI package directory required")
    package_digest=verify_package(args.package_dir)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token and len(token)>20,"Protected Google identity unavailable")
    receipt=capture(token)
    receipt["packageReceiptSha256"]=package_digest
    receipt["artifactId"]=17789448602
    receipt["artifactDigest"]="sha256:1f06adaf8e5e7f20d5f7cb1518eca770f4d281c7805240b1078bc0738a634cdd"
    (ROOT/"communications-1374-readiness.json").write_text(json.dumps(receipt,indent=2,sort_keys=True)+"\n")
    print(receipt["status"])
    require(not receipt["missingPermissions"],"Publisher deployment permissions incomplete; no writes")
if __name__=="__main__":main()
