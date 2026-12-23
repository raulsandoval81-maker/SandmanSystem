#!/usr/bin/env python3
"""Protected exact five-file Parent schedule production Hosting release."""
import gzip,hashlib,json,os,re,sys,time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode,urlsplit,quote
from urllib.request import HTTPRedirectHandler,Request,build_opener
HOST="https://firebasehosting.googleapis.com/v1beta1/"
UPLOAD="https://upload-firebasehosting.googleapis.com/upload/"
SITE="sites/sandman-main"
CHANNEL=SITE+"/channels/live"
BASE=SITE+"/versions/2274d1f23ac0dba8"
LIVE_RELEASE=CHANNEL+"/releases/1797975877254000"
PROJECT="sandmandashboard"
WORKFLOW="raulsandoval81-maker/SandmanSystem/.github/workflows/competition-disciplines-production.yml@refs/heads/main"
APPROVAL="APPROVE_PARENT_SCHEDULE_1348_PRODUCTION"
TARGET="aa2a1dd017de17117ea4967b30dacca40b6eef8c"
DOMAINS=("sandmancombat.com","sandman-main.web.app")
STAFF="/coaches/competition-schedule/competition-schedule.js"
NEW="/parent/schedule/schedule-presentation.js"
PINS={
 "/parent/schedule/index.html":("b69f514eea23cf6cb8c505f64b0160362f589f622350197a43c5365d96118b0f","5ac915f79b9ebdc2fcc3c1fc85afff8de3509b684f80350d0c90d792860a9506"),
 "/parent/schedule/schedule.js":("f4900e1e3627f2f5c03f7c082e6c09275ad24c9c315f0524ecea65f64a264798","f3a302571828d4985ec01ff3b032887435e5afe7c575575a18110cae698be104"),
 "/parent/schedule/schedule.css":("c486d8ea6f560469273256889fc77c74b538e06c424dcd856a67f05f3dde14ae","b5d68ebbd285fa982de94a79932c89436b96ba048c0ba9ff3092ff27c6fba9da"),
 NEW:(None,"f1f1da743573f8ac74159d0046d200b5e2c00fcb3e40090d8c4ed3dad5d08263"),
 STAFF:("213980434b8d56ef7c11badd94a2b0d320dc5e578de7b61780488a0a2741d9f3","5602d9ccec72bf53d7f2caad18ea321ce634fe15beb5a7c5a298977442c53a15")
}
ROOT=Path(__file__).resolve().parent
REPO_ROOT=ROOT.parents[2]
JOURNAL=ROOT/"production-receipt.json"
progress={"status":"STOP_NO_RETRY","phase":"before-write","rollbackHosting":BASE,"target":TARGET}
def need(ok,why):
    if not ok:raise RuntimeError(why)
def sha(data):return hashlib.sha256(data).hexdigest()
def digest(value):return sha(json.dumps(value,sort_keys=True,separators=(",",":")).encode())
def guard(env):
    exact={"GITHUB_REPOSITORY":"raulsandoval81-maker/SandmanSystem","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":WORKFLOW,"RELEASE_APPROVAL":APPROVAL,"RELEASE_ID":"parent-schedule-1348","CONFIRM_PROJECT":PROJECT}
    need(all(env.get(k)==v for k,v in exact.items()) and re.fullmatch(r"[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong protected production release dispatch")
def save(**fields):
    progress.update(fields);JOURNAL.write_text(json.dumps(progress,indent=2,sort_keys=True)+"\n");print(json.dumps(progress,sort_keys=True),flush=True)
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):return None
opener=build_opener(NoRedirect())
def version_ok(v):return bool(re.fullmatch(re.escape(SITE)+r"/versions/[a-zA-Z0-9-]+",v))
def write_allowed(url,method,v):
    if url==HOST+SITE+"/versions":return method=="POST" and v is None
    if not v or not version_ok(v) or v==BASE:return False
    if url==HOST+v+":populateFiles":return method=="POST"
    if url==HOST+v+"?updateMask=status":return method=="PATCH"
    if url==HOST+CHANNEL+"/releases?"+urlencode({"versionName":v}):return method=="POST"
    prefix=UPLOAD+v+"/files/"
    return method=="POST" and url.startswith(prefix) and re.fullmatch(r"[0-9a-f]{64}",url[len(prefix):]) is not None
def call(url,method="GET",data=None,token=None,v=None):
    headers={"Cache-Control":"no-cache","Accept-Encoding":"identity"}
    if token:
        u=urlsplit(url)
        need(u.scheme=="https" and u.netloc in {"firebasehosting.googleapis.com","upload-firebasehosting.googleapis.com"},"Unexpected authenticated endpoint")
        headers["Authorization"]="Bearer "+token
    if method!="GET":need(token and write_allowed(url,method,v),"Unapproved Hosting write")
    if data is not None:
        headers["Content-Type"]="application/octet-stream" if isinstance(data,bytes) else "application/json"
        if not isinstance(data,bytes):data=json.dumps(data,separators=(",",":")).encode()
    with opener.open(Request(url,data=data,headers=headers,method=method),timeout=90) as response:
        raw=response.read(12_000_001)
        need(len(raw)<=12_000_000,"Oversized response")
        return raw
def api(path,token,method="GET",data=None,v=None):
    raw=call(HOST+path,method,data,token,v)
    return json.loads(raw) if raw else {}
def active(token):
    rows=api(CHANNEL+"/releases?pageSize=1",token).get("releases",[])
    need(bool(rows),"No live release found")
    row=rows[0];version=row["version"]["name"]
    need(version_ok(version) and row["name"].startswith(CHANNEL+"/releases/"),"Unexpected Hosting channel")
    return row["name"],version
def manifest(version,token):
    need(version_ok(version),"Wrong Hosting version")
    files={};cursor="";seen=set()
    while True:
        need(cursor not in seen and len(seen)<100,"Invalid Hosting pagination")
        seen.add(cursor);rows=api(version+"/files?"+urlencode({"pageSize":500,**({"pageToken":cursor} if cursor else {})}),token)
        for row in rows.get("files",[]):
            p,h=row["path"],row["hash"]
            need(p.startswith("/") and p not in files and re.fullmatch(r"[0-9a-f]{64}",h),"Invalid manifest entry")
            files[p]=h
        cursor=rows.get("nextPageToken","")
        if not cursor:return files
def payload():
    result={}
    for p,(_,after) in PINS.items():
        parent=ROOT if p==STAFF else REPO_ROOT
        f=parent/("public"+p)
        need(f.is_file() and not f.is_symlink(),"Missing reviewed asset: "+p)
        raw=f.read_bytes();need(sha(raw)==after,"Reviewed candidate bytes moved: "+p);result[p]=raw
    baseline=ROOT.parent/"competition-disciplines"/("public"+STAFF)
    need(sha(baseline.read_bytes())==PINS[STAFF][0],"Historical production scheduler evidence moved")
    return result
def matches(index):
    for domain in DOMAINS:
        for path,pin in PINS.items():
            if pin[index] is None:continue
            raw=call("https://"+domain+quote(path,safe="/")+"?parent1348="+str(time.time_ns()))
            if sha(raw)!=pin[index]:return False
    return True
def baseline(token):
    need(active(token)==(LIVE_RELEASE,BASE),"Live Hosting release moved")
    detail=api(BASE,token);config=detail.get("config")
    need(detail.get("name")==BASE and detail.get("status")=="FINALIZED" and isinstance(config,dict),"Invalid rollback configuration")
    files=manifest(BASE,token)
    need(len(files)==3188 and NEW not in files and all(p in files for p in PINS if p!=NEW),"Baseline file inventory changed")
    need(active(token)==(LIVE_RELEASE,BASE),"Live release changed during verification")
    return files,config
def overlay(files,assets):
    need(set(assets)==set(PINS) and NEW not in files and all(p in files for p in PINS if p!=NEW),"Wrong reviewed overlay")
    expected=dict(files);uploads={}
    for p,raw in assets.items():
        blob=gzip.compress(raw,mtime=0);h=sha(blob);expected[p]=h;uploads[h]=blob
    need(set(expected)==set(files)|{NEW} and {p for p in expected if expected[p]!=files.get(p)}==set(PINS),"Unexpected manifest difference")
    return expected,uploads
def run(token):
    data=payload();files,config=baseline(token);expected,uploads=overlay(files,data)
    need(matches(0) and baseline(token)==(files,config),"Live bytes/config differ from reviewed rollback")
    save(phase="reviewed-baseline-verified",priorInventory=digest(files),configDigest=digest(config),candidateInventory=digest(expected),changedPaths=list(PINS))
    name=api(SITE+"/versions",token,"POST",{"config":config})["name"]
    need(version_ok(name) and name!=BASE,"Invalid inactive version")
    save(phase="inactive-version-created",candidateVersion=name)
    entries=sorted(expected.items());needed=set()
    for i in range(0,len(entries),900):
        r=api(name+":populateFiles",token,"POST",{"files":dict(entries[i:i+900])},name)
        more=set(r.get("uploadRequiredHashes",[]))
        need(more<=uploads.keys() and (not more or r.get("uploadUrl")==UPLOAD+name+"/files"),"Unexpected Hosting upload")
        needed.update(more)
    for h in sorted(needed):call(UPLOAD+name+"/files/"+h,"POST",uploads[h],token,name)
    final=api(name+"?updateMask=status",token,"PATCH",{"status":"FINALIZED"},name)
    need(final.get("name")==name and final.get("status")=="FINALIZED" and final.get("config")==config and manifest(name,token)==expected,"Inactive version/config not exact")
    need(baseline(token)==(files,config) and matches(0),"Live Hosting moved before publication")
    save(phase="inactive-version-verified")
    save(phase="publishing")
    result=api(CHANNEL+"/releases?"+urlencode({"versionName":name}),token,"POST",{},name)
    need(result["name"].startswith(CHANNEL+"/releases/"),"Unexpected published release")
    save(phase="published-awaiting-verification",publishedVersion=name,release=result["name"])
    for _ in range(12):
        live=active(token)
        need(live==(result["name"],name),"Live release differs from candidate")
        meta=api(name,token)
        need(meta.get("config")==config and manifest(name,token)==expected,"Published inventory/config mismatch")
        if matches(1):
            save(status="PASS_PARENT_SCHEDULE_1348_PRODUCTION",phase="verified",fileCount=len(expected),inventoryDigest=digest(expected))
            return
        time.sleep(3)
    raise RuntimeError("Publication requested but could not verify both domains; inspect journal")
if __name__=="__main__":
    try:
        need(sys.argv[1:] in (["verify"],["publish"]),"Invalid mode")
        guard(os.environ);payload()
        if sys.argv[1]=="verify":print("PASS pinned Parent and reconciled production scheduler payload")
        else:
            import google.auth
            from google.auth.transport.requests import Request as AuthRequest
            credentials,_=google.auth.default(scopes=["https://www.googleapis.com/auth/firebase"])
            credentials.refresh(AuthRequest());need(bool(credentials.token),"Production identity unavailable")
            run(credentials.token)
    except Exception as e:
        save(status="STOP_NO_RETRY",reason=("HTTP "+str(e.code) if isinstance(e,HTTPError) else str(e)[:250]))
        sys.exit(1)
