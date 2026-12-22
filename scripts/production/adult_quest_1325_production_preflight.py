"""Read-only preparation of the exact staged Adult Quest candidate for production.
No deploy, upload, IAM change, database read/write, or Function mutation.
"""
import gzip, io, json, os, re, subprocess, sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit
from urllib.request import Request
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"staging"))
import adult_quest_1325_preflight as pre
import adult_quest_full_staging as full

PROJECT="sandmandashboard"
NUMBER="889326401061"
SITE="sites/sandman-main"
CHANNEL=SITE+"/channels/live"
RELEASE=CHANNEL+"/releases/1797928520054000"
VERSION=SITE+"/versions/03daa55439963a49"
REPO="raulsandoval81-maker/SandmanSystem"
WORKFLOW=".github/workflows/adult-quest-1325-production-preflight.yml"
TARGET="11dd8bf0e47171060744b9db1ffdf7fd91f09578"
PRIOR="d38a917752f38b6f52989a5527a6d091c1bc9ea2"
PRINCIPAL="github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
RUNTIME="889326401061-compute@developer.gserviceaccount.com"
PARENT="projects/"+PROJECT+"/locations/us-central1"
ORIGINS=("https://sandmancombat.com","https://sandman-main.web.app")
OUT=Path("adult-production-preflight.json")
FUNCTIONS={
 "getAthleteSkillsSummary":("getathleteskillssummary-00017-zit","1797896525518546",["lib/modules/athlete/getAthleteSkillsSummary.js"]),
 "promoteTier":("promotetier-00152-gih","1792191006698823",["lib/modules/promotion/promoteTierAction.js","lib/modules/promotion/rankMeta.js"]),
 "collectedAthleteAwards":("collectedathleteawards-00003-vib","1797880401539585",["lib/modules/athlete/collectedAthleteAwards.js"])
}
require,sha,digest=pre.require,pre.sha,pre.digest

def guard(env):
    want={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
          "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@refs/heads/main",
          "CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET}
    require(all(env.get(k)==v for k,v in want.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong protected production check")

def get(url,token):
    require(url.startswith((pre.HOST,pre.CF,pre.RUN,"https://cloudresourcemanager.googleapis.com/v1/","https://storage.googleapis.com/storage/v1/")),"Unexpected metadata origin")
    with pre.OPENER.open(Request(url,headers={"Authorization":"Bearer "+token,"Accept-Encoding":"identity"}),timeout=40) as r:
        raw=r.read(25_000_001);require(len(raw)<=25_000_000,"Metadata too large");return json.loads(raw)

def public_hash(origin,path):
    require(origin in ORIGINS and path.startswith("/") and "?" not in path,"Unexpected public path")
    try:
        with pre.OPENER.open(Request(origin+quote(path,safe="/")+"?adult-prod-preflight="+os.environ["GITHUB_RUN_ID"],headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"}),timeout=35) as r:
            raw=r.read(25_000_001); require(0<len(raw)<=25_000_000,"Public response invalid"); return sha(raw)
    except HTTPError as e:
        if e.code==404:return None
        raise RuntimeError("Public asset read denied HTTP "+str(e.code)) from None

def latest(token):
    r=get(pre.HOST+CHANNEL+"/releases?pageSize=1",token)["releases"][0]
    require(r["name"]==RELEASE and r["version"]["name"]==VERSION,"Production Hosting baseline changed")
    return r

def host_inventory(token):
    latest(token); v=get(pre.HOST+VERSION,token)
    require(v["name"]==VERSION and v["status"]=="FINALIZED" and isinstance(v["config"],dict),"Rollback Hosting unavailable")
    out={}; cursor=""; seen=set()
    while True:
        require(cursor not in seen,"Repeated file inventory page");seen.add(cursor)
        q={"pageSize":500,**({"pageToken":cursor} if cursor else {})}
        page=get(pre.HOST+VERSION+"/files?"+urlencode(q),token)
        for x in page.get("files",[]):
            p,h=x["path"],x["hash"]; require(p.startswith("/") and p not in out and pre.HEX.fullmatch(h),"Bad Hosting inventory")
            out[p]=h
        cursor=page.get("nextPageToken","")
        if not cursor:break
    require(len(out)>500,"Incomplete Hosting inventory")
    return out,digest(v["config"])

def read_archive(token,path,bucket,key,gen):
    uri=pre.STORAGE+"b/"+quote(bucket,safe="")+"/o/"+quote(key,safe="")+"?"+urlencode({"alt":"media","generation":gen})
    try:
        with pre.OPENER.open(Request(uri,headers={"Authorization":"Bearer "+token,"Accept-Encoding":"identity"}),timeout=50) as r:
            actual=r.headers.get("x-goog-generation");require(actual is None or actual==gen,"Wrong storage generation");data=r.read(100_000_001)
            require(0<len(data)<=100_000_000,"Invalid source bytes");return data
    except HTTPError:
        pass
    req=Request(pre.CF+path+":generateDownloadUrl",headers={"Authorization":"Bearer "+token},method="POST")
    with pre.OPENER.open(req,timeout=40) as r:
        raw=r.read(32769);require(len(raw)<=32768,"Oversized download response");url=json.loads(raw)["downloadUrl"]
    u=urlsplit(url);q=parse_qs(u.query,keep_blank_values=True,max_num_fields=32)
    require(u.scheme=="https" and u.netloc=="storage.googleapis.com" and not u.fragment and unquote(u.path)=="/"+bucket+"/"+key and
            (("X-Goog-Signature" in q and "X-Goog-Credential" in q) or ("Signature" in q and "GoogleAccessId" in q)),"Wrong verified download source")
    pinned=q.get("generation");require(pinned is None or pinned==[gen],"Wrong download generation")
    with pre.OPENER.open(Request(url,headers={"Accept-Encoding":"identity"}),timeout=50) as r:
        actual=r.headers.get("x-goog-generation");require((actual is None or actual==gen) and (pinned==[gen] or actual==gen),"Unverified archive generation")
        data=r.read(100_000_001);require(0<len(data)<=100_000_000,"Invalid source bytes");return data

def source_identity(token,name):
    rev,gen,_=FUNCTIONS[name]; path=PARENT+"/functions/"+name
    row=get(pre.CF+path,token)
    b,s=row["buildConfig"],row["serviceConfig"];loc=b["sourceProvenance"]["resolvedStorageSource"]
    require(row["name"] in (path,path.replace(PROJECT,NUMBER,1)) and row["state"]=="ACTIVE" and row["environment"]=="GEN_2"
            and b["entryPoint"]==name and s["revision"]==rev and s["serviceAccountEmail"]==RUNTIME and str(loc["generation"])==gen,
            "Production function revision drift: "+name)
    require(loc["bucket"]=="gcf-v2-sources-"+NUMBER+"-us-central1" and loc["object"]==name+"/function-source.zip","Unexpected source object: "+name)
    rp=PARENT+"/services/"+name.lower(); run=get(pre.RUN+rp,token)
    require(run["name"] in (rp,rp.replace(PROJECT,NUMBER,1)),"Wrong Cloud Run service")
    iam=get(pre.RUN+rp+":getIamPolicy",token); fiam=get(pre.CF+path+":getIamPolicy",token)
    return {"revision":rev,"generation":gen,"runtime":b["runtime"],"serviceAccount":s["serviceAccountEmail"],
            "configDigest":digest({"build":b,"service":s}),"cloudRunDigest":digest(run),
            "cloudRunIamDigest":digest(iam),"functionIamDigest":digest(fiam),
            "invokerIamDisabled":run.get("invokerIamDisabled",False),"bucket":loc["bucket"],"object":loc["object"]}

def prepare_function(token,name,candidate,baseline):
    identity=source_identity(token,name); path=PARENT+"/functions/"+name
    raw=read_archive(token,path,identity["bucket"],identity["object"],identity["generation"])
    files=full.unpack(raw); changed={}; checks=[]; blockers=[]
    # Preserve every non-target member of the actual production archive.
    for p in FUNCTIONS[name][2]:
        old=(baseline/"functions"/p).read_bytes(); new=(candidate/"functions"/p).read_bytes()
        current=files.get(p)
        state="candidate" if current==new else "prior" if current==old else "different"
        checks.append({"path":p,"live":sha(current) if current is not None else None,"prior":sha(old),"candidate":sha(new),"state":state})
        if state=="prior" and old!=new:changed[p]=(old,new)
        elif state=="different":blockers.append("Production module differs from verified prior and candidate: "+p)
    # Reject source compilation risk: source-bearing archives need separate reviewed overlay
    if changed and any(p.startswith("src/") and p.endswith(".ts") for p in files):
        blockers.append("Archive contains TypeScript source; verify build path before overlay: "+name)
    proposed=None
    if not blockers:
        rebuilt=full.overlay(raw,changed) if changed else raw
        proposed=sha(rebuilt)
        require(full.unpack(rebuilt).keys()==files.keys(),"Archive membership changed")
    require(source_identity(token,name)==identity,"Function moved during preflight: "+name)
    return {**identity,"archiveSha256":sha(raw),"archiveMembers":len(files),"rollbackVerified":True,
            "proposedArchiveSha256":proposed,"moduleChecks":checks,"blockers":blockers}

def prepare_host(token,candidate,prior):
    base,config=host_inventory(token); out=dict(base); checks=[]; blockers=[]
    for row in pre.PLAN["compare"]:
        p=row["path"]
        a=candidate/"public"/p.lstrip("/"); b=prior/"public"/p.lstrip("/")
        after=a.read_bytes() if a.is_file() else None; before=b.read_bytes() if b.is_file() else None
        h=sha(after) if after is not None else None; old=sha(before) if before is not None else None
        actual=[public_hash(o,p) for o in ORIGINS]
        state="candidate" if actual==[h,h] else "prior" if actual==[old,old] else "different"
        excluded=p in pre.PLAN["excludedFromFutureOverlay"]
        check={"path":p,"candidate":h,"priorSource":old,"observed":actual,"present":p in base,"state":state,"excluded":excluded}
        checks.append(check)
        if excluded:continue
        if actual[0]!=actual[1] or (actual[0] is not None)!=(p in base):
            blockers.append("Live domains/inventory disagree: "+p);continue
        if state=="different":
            blockers.append("Production asset differs from prior and candidate: "+p);continue
        if state=="candidate":continue
        if after is None:out.pop(p,None)
        else:out[p]=sha(gzip.compress(after,compresslevel=9,mtime=0))
    latest(token)
    return {"release":RELEASE,"version":VERSION,"fileCount":len(base),"configDigest":config,"priorInventory":digest(base),
            "proposedInventory":digest(out),"changedPaths":sorted(p for p in set(base)|set(out) if base.get(p)!=out.get(p)),
            "comparisons":checks,"blockers":blockers}

def permission_report(token):
    # These endpoints only test the existing principal's permissions.
    queries={
       "https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT+":testIamPermissions":[
          "cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","firebasehosting.versions.create",
          "firebasehosting.versions.update","firebasehosting.releases.create","run.services.update"],
       "https://iam.googleapis.com/v1/projects/-/serviceAccounts/"+RUNTIME+":testIamPermissions":["iam.serviceAccounts.actAs"]}
    result={}
    for url, permissions in queries.items():
        req=Request(url,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},method="POST",
                    data=json.dumps({"permissions":permissions}).encode())
        try:
            with pre.OPENER.open(req,timeout=35) as r:
                payload=r.read(32769);require(len(payload)<=32768,"Permission response too large")
                granted=set(json.loads(payload).get("permissions",[]))
            result.update({p:p in granted for p in permissions})
        except Exception:
            result.update({p:None for p in permissions})
    return result

def preflight():
    guard(os.environ); candidate=Path("adult-candidate"); prior=Path("adult-host-prior"); baseline=Path("adult-prior")
    pre.validate_plan();pre.candidate(candidate)
    require(full.head(baseline)==PRIOR and full.head(prior)==PRIOR,"Wrong prior checkout")
    credential=json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_text())
    require(credential.get("type")=="service_account" and credential.get("project_id")==PROJECT and credential.get("client_email")==PRINCIPAL,"Wrong protected production credential")
    token=subprocess.check_output(["gcloud","auth","print-access-token","--quiet"],text=True).strip();require(bool(token),"Missing credential")
    identity=get("https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT,token)
    require(identity["projectId"]==PROJECT and str(identity["projectNumber"])==NUMBER and identity["lifecycleState"]=="ACTIVE","Wrong production project")
    site=get(pre.HOST+"projects/"+PROJECT+"/sites/sandman-main",token)
    require(site["name"] in ("projects/"+PROJECT+"/sites/sandman-main","projects/"+NUMBER+"/sites/sandman-main"),"Wrong Hosting site")
    receipt={"project":PROJECT,"target":TARGET,"mode":"read-only","functions":{},"blockers":[],"existingPermissions":permission_report(token)}
    try:
        receipt["hosting"]=prepare_host(token,candidate,prior);receipt["blockers"]+=receipt["hosting"]["blockers"]
    except Exception as e:receipt["blockers"].append("Hosting: "+safe(e))
    for name in FUNCTIONS:
        try:
            row=prepare_function(token,name,candidate,baseline);receipt["functions"][name]=row;receipt["blockers"]+=row["blockers"]
        except Exception as e:receipt["blockers"].append(name+": "+safe(e))
    receipt["status"]="PASS_PRODUCTION_READONLY_PREPARATION" if not receipt["blockers"] else "STOP_NO_RETRY"
    receipt["receiptSha256"]=digest(receipt)
    OUT.write_text(json.dumps(receipt,indent=2,sort_keys=True))
    print(json.dumps({"status":receipt["status"],"blockers":receipt["blockers"],"receiptSha256":receipt["receiptSha256"]}))
    require(not receipt["blockers"],"Production preparation blocked; inspect receipt")

def safe(e):
    if isinstance(e,HTTPError):return "HTTP "+str(e.code)
    if isinstance(e,RuntimeError):return str(e)[:200]
    return type(e).__name__

if __name__=="__main__":
    try:
        if sys.argv[1:]==["verify"]:
            pre.validate_plan();require(PROJECT!="sandman-combat-staging" and len(FUNCTIONS)==3 and len(pre.PLAN["compare"])==49,"Unexpected release plan")
            print("PASS: read-only Adult production plan")
        else:
            require(sys.argv[1:]==["preflight"],"Read-only mode only");preflight()
    except Exception as e:
        sys.exit("STOP_NO_RETRY: "+safe(e))
