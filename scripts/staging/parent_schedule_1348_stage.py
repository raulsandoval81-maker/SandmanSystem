"""Exact, protected, Hosting-only Parent schedule #1348 staging release."""
import gzip,json,os,re,sys,time,subprocess
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote,urlencode
from urllib.request import Request
import adult_quest_1325_preflight as pre
import coach_index_1345_preflight as prepare

PROJECT=pre.PROJECT
TARGET="aa2a1dd017de17117ea4967b30dacca40b6eef8c"
PRIOR="b1c283800a53b8cf399e3ff0766caad7c4750313"
VERSION="sites/sandman-combat-staging/versions/79be6013959701b5"
RELEASE="sites/sandman-combat-staging/channels/live/releases/1797986816099000"
INVENTORY="6ab8f90203c9dcca2cadc2f0cc25fcfdd5548903242a8dfbe28088bd7a2c7566"
CONFIG="b47cc6b1ff332bb0db360bfb891da0f4239eb61cad31d5e2dab1203ccf9dcf6f"
NEW="/parent/schedule/schedule-presentation.js"
PATHS=("/parent/schedule/index.html","/parent/schedule/schedule.js","/parent/schedule/schedule.css",NEW,"/coaches/competition-schedule/competition-schedule.js")
APPROVAL="APPROVE_PARENT_SCHEDULE_1348_STAGING"
SITE="sites/"+PROJECT
CHANNEL=SITE+"/channels/live"
UPLOAD="https://upload-firebasehosting.googleapis.com/upload/"
PERMISSION_URL="https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT+":testIamPermissions"
OUT=Path("parent-schedule-1348-staging-release.json")
require=pre.require
progress={"phase":"before-write","rollbackHosting":VERSION,"target":TARGET}

def guard(env):
    exact={"GITHUB_REPOSITORY":pre.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
           "GITHUB_WORKFLOW_REF":pre.REPO+"/.github/workflows/"+pre.WORKFLOW+"@refs/heads/main","CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET,
           "STAGING_RELEASE":"parent-schedule-1348","STAGING_ACTION":"parent-schedule-1348","RELEASE_APPROVAL":APPROVAL}
    require(all(env.get(k)==v for k,v in exact.items()) and re.fullmatch(r"[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"] and not env.get("REVIEWED_RECEIPT"),"Wrong protected Parent schedule staging dispatch")

def latest(token):
    h=pre.hosting(token)
    require(h["version"]==VERSION and h["release"]==RELEASE and h["inventoryDigest"]==INVENTORY and h["configDigest"]==CONFIG and h["fileCount"]==3165,"Staging rollback baseline drifted; stop")
    return h

def save(status,**fields):
    progress.update(fields)
    out={"status":status,**progress}
    OUT.write_text(json.dumps(out,indent=2,sort_keys=True)+"\n")
    print(json.dumps(out,sort_keys=True),flush=True)

def write_allowed(url,method,version):
    if url==PERMISSION_URL:return method=="POST"
    if url==pre.HOST+SITE+"/versions":return method=="POST" and version is None
    if version is None or not version.startswith(SITE+"/versions/") or version==VERSION:return False
    # The only version operations are populate, upload five approved blobs,
    # finalize, and publish that exact verified inactive version to staging live.
    if url==pre.HOST+version+":populateFiles":return method=="POST"
    if url==pre.HOST+version+"?updateMask=status":return method=="PATCH"
    if url==pre.HOST+CHANNEL+"/releases?"+urlencode({"versionName":version}):return method=="POST"
    prefix=UPLOAD+version+"/files/"
    return method=="POST" and url.startswith(prefix) and re.fullmatch(r"[a-f0-9]{64}",url[len(prefix):]) is not None

def request(token,url,method,body,version=None):
    require(write_allowed(url,method,version),"Unexpected staging Hosting write destination")
    raw=body if isinstance(body,bytes) else json.dumps(body).encode()
    headers={"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream" if isinstance(body,bytes) else "application/json"}
    try:
        with pre.OPENER.open(Request(url,data=raw,method=method,headers=headers),timeout=90) as r:
            response=r.read(2_000_001)
            require(len(response)<=2_000_000,"Oversized Hosting API response")
            return json.loads(response) if response else {}
    except HTTPError as e:
        raise RuntimeError("Scoped Hosting request denied HTTP "+str(e.code)) from None

def version_files(token,v):
    files={};seen=set();cursor=""
    while True:
        require(cursor not in seen,"Repeated Hosting inventory page");seen.add(cursor)
        args={"pageSize":500,**({"pageToken":cursor} if cursor else {})}
        page=pre.get(pre.HOST+v+"/files?"+urlencode(args),token)
        for row in page["files"]:
            p,h=row["path"],row["hash"]
            require(p.startswith("/") and p not in files and pre.HEX.fullmatch(h),"Unexpected candidate inventory")
            files[p]=h
        cursor=page.get("nextPageToken","")
        if not cursor:break
    return files


def overlay(base,assets):
    require(set(assets)==set(PATHS),"Wrong approved assets")
    require(NEW not in base and all(p in base for p in PATHS if p!=NEW),"Unexpected staging path existence")
    proposed=dict(base);blobs={}
    for p,data in assets.items():
        compressed=gzip.compress(data,compresslevel=9,mtime=0)
        h=pre.sha(compressed);proposed[p]=h;blobs[h]=compressed
    require(set(proposed)==set(base)|{NEW} and {p for p in proposed if proposed[p]!=base.get(p)}==set(PATHS),"Unexpected Hosting change set")
    return proposed,blobs

def run(candidate,prior):
    require(prepare.head(candidate)==TARGET and prepare.head(prior)==PRIOR,"Wrong pinned source")
    token=os.environ["STAGING_TOKEN"]
    marker=pre.get(pre.ORIGIN+"/staging-environment.json")
    require(marker.get("projectId")==PROJECT and marker.get("environment")=="staging" and marker.get("syntheticDataOnly") is True,"Wrong staging identity")
    base=latest(token);assets={};checks={}
    for path in PATHS:
        after=prepare.local(candidate,path)
        prepare.check_script(path,after)
        if path==NEW:
            require(path not in base["files"] and not (prior/"public"/path.lstrip("/")).exists(),"Unexpected new file baseline")
            checks[path]={"live":"absent","candidate":pre.sha(after)}
        else:
            before=prepare.local(prior,path)
            require(path in base["files"] and before!=after,"Wrong changed path")
            live_hash=pre.get(pre.ORIGIN+quote(path,safe="/")+"?parent-stage="+os.environ["GITHUB_RUN_ID"],cap=10_000_000,hash_only=True)
            require(live_hash==pre.sha(before),"Live staging differs from approved prior: "+path)
            checks[path]={"live":live_hash,"candidate":pre.sha(after)}
        assets[path]=after
    target,blobs=overlay(base["files"],assets)
    candidate_digest=pre.digest(target)
    require(latest(token)==base,"Staging moved before permission probe")
    permissions={"firebasehosting.sites.get","firebasehosting.sites.update"}
    actual=request(token,PERMISSION_URL,"POST",{"permissions":sorted(permissions)})
    require(permissions<=set(actual.get("permissions",[])),"Existing staging Hosting permissions insufficient")
    config=pre.get(pre.HOST+VERSION,token)["config"]
    require(pre.digest(config)==CONFIG and latest(token)==base,"Rollback baseline moved before first write")
    save("STOP_NO_RETRY",phase="before-first-write",changedPaths=list(PATHS),priorInventory=INVENTORY,candidateInventory=candidate_digest,checks=checks)
    v=request(token,pre.HOST+SITE+"/versions","POST",{"config":config})["name"]
    pre.resource(v,"versions");require(v!=VERSION,"Wrong inactive version")
    save("STOP_NO_RETRY",phase="inactive-version-created",candidateVersion=v)
    entries=sorted(target.items());needed=set()
    for i in range(0,len(entries),900):
        x=request(token,pre.HOST+v+":populateFiles","POST",{"files":dict(entries[i:i+900])},v)
        more=set(x.get("uploadRequiredHashes",[]))
        require(more<=blobs.keys() and (not more or x.get("uploadUrl")==UPLOAD+v+"/files"),"Unapproved Hosting upload requested")
        needed.update(more)
    for h in sorted(needed):
        request(token,UPLOAD+v+"/files/"+h,"POST",blobs[h],v)
    final=request(token,pre.HOST+v+"?updateMask=status","PATCH",{"status":"FINALIZED"},v)
    require(final["name"]==v and final["status"]=="FINALIZED" and final["config"]==config and version_files(token,v)==target,"Inactive version not exact")
    require(latest(token)==base,"Hosting moved before publication")
    save("STOP_NO_RETRY",phase="inactive-version-verified")
    save("STOP_NO_RETRY",phase="publishing")
    row=request(token,pre.HOST+CHANNEL+"/releases?"+urlencode({"versionName":v}),"POST",{},v)
    require(row["name"].startswith(CHANNEL+"/releases/"),"Wrong release resource")
    save("STOP_NO_RETRY",phase="published-awaiting-byte-verification",publishedVersion=v,release=row["name"])
    for _ in range(6):
        h=pre.hosting(token)
        require(h["version"]==v and h["release"]==row["name"] and h["files"]==target and h["configDigest"]==CONFIG,"Published Hosting inventory mismatch")
        matches=all(pre.get(pre.ORIGIN+quote(p,safe="/")+"?parent-publish="+v.rsplit("/",1)[-1],cap=10_000_000,hash_only=True)==pre.sha(data) for p,data in assets.items())
        if matches:
            save("PASS_PARENT_SCHEDULE_1348_STAGING",phase="verified",fileCount=h["fileCount"],inventoryDigest=h["inventoryDigest"])
            return
        time.sleep(5)
    raise RuntimeError("Published bytes could not be verified; review journal")

if __name__=="__main__":
    try:
        guard(os.environ)
        if sys.argv[1:]==["--guard-only"]:sys.exit(0)
        require(len(sys.argv)==3,"Expected pinned target and prior checkouts")
        run(*map(Path,sys.argv[1:]))
    except Exception as e:
        save("STOP_NO_RETRY",reason=pre.safe_reason(e))
        sys.exit(1)
