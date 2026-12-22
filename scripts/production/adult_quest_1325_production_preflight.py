"""Read-only preparation of the exact staged Adult Quest candidate for production.
No deploy, upload, IAM change, database read/write, or Function mutation.
"""
import gzip, io, json, os, re, subprocess, sys, tempfile, difflib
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
PRIOR="cb1e44255d7cf6f52e2de823b27d1afc490d9c77"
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
LIVE_DRIFT={
  "/assets/js/athlete-collection-belt-art.js": "4c6348f9b6a89a8b299f467044b85b2ba74bb2ffc1ab43964b2e30d079223576",
  "/assets/js/athlete-shadow-route.js": "227ea44b5e63894506e291d573cc07fd523c4268876d8f787e33135368296e13",
  "/athletes/arsenal/arsenal.app.js": "a8c8584eb28423a606c57a39c437c7c6943df6d4fac0710827013082f4d4ed9a",
  "/athletes/arsenal/combat/index.html": "320efb9f9b20129b8861b8d8e77a0c5ae6869b2db0b60986abec851491a31b56",
  "/athletes/hub/full-hub.html": "208c65860e9d4f51bc11d8d07a75834118731c98dc3185db8c452364d11132f0",
  "/athletes/profile/adult-profile.html": "595b3a8b74a29524dca79059021a7985bd0f334611f985b980cc6a55a7ca4e3e",
  "/athletes/profile/adult-profile.js": "2ed1475b31f73f5ef855f3134f23b64646f98a161f8862a89b8c6754ab75be2d",
  "/athletes/profile/earned-collections.js": "00ab7d09b8fa1f89875f0e7db34b68ec5be80f20e448e79a5ac4d527d49d5a09",
  "/athletes/profile/path2legend-skills.js": "49c652c032ef4d63bd60ee9dea64f0c5829b4936a504ec162de0b32eba1714a4",
  "/athletes/profile/profile.js": "128e6f58bdcc23303638445a4e6d05f85cc7473534d61ff0c81d53fdae645f52",
  "/coaches/ceremonies/collected-awards.js": "68c6e97c75f2e9b3e283c07fe8fb0cba068d8ff654765c0377af52babfbbcdaf",
  "/coaches/roster/roster.js": "f7efcae81d94d4f3cae3f690c4656e6af6c58551fc9452a782fab66cec425a00",
  "/assets/css/athlete-ui.css": "72a0fcb7247c2a51c72c5c7b8f8238572c6a1f4d6efa6360fa2a8a84f06ef432"
}
ARCHIVE_PINS={"getAthleteSkillsSummary":"ea74cfef1ff92c9b3cbe529f1043124d875e02633ebce4f8f9bae86e2cfa85f9","promoteTier":"5f59b26296bfc01104f35773a6a28510fa9e5d5e11e46ba78bc48e4a5f73b0b5"}
COMPILED_PINS={"getAthleteSkillsSummary":{"lib/modules/athlete/getAthleteSkillsSummary.js":"85cc60780b0b043e6282d94947180a13697be5dba0bad8e4a66e6d82f3d5ea95"},"promoteTier":{"lib/modules/promotion/promoteTierAction.js":"d82b308dd5cf5413844fe0fa404516d03d86ac6056edfe2ccef5c3664ca60178","lib/modules/promotion/rankMeta.js":"8c399c2a7502ce13717e3bbb70e2ae7ffd226db37693fbdb5301c0e4bb48503e"}}

CANDIDATE_COMPILED={"lib/modules/athlete/getAthleteSkillsSummary.js":"3eb43394d06465e62e20ab18a90569947c7922d0136fd9b435bf86b04a44ae52","lib/modules/promotion/promoteTierAction.js":"e78747a5e1f2499c2d0aefb47ca5e888a3dbe218e6d8a36eacc132f62b4b8c4e","lib/modules/promotion/rankMeta.js":"8d4cbf4c834e364f2c33643ebb20778be60f13672448beb96e25589da99565a2"}

def guard(env):
    want={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
          "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@refs/heads/main",
          "CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET}
    require(all(env.get(k)==v for k,v in want.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong protected production check")

def get(url,token):
    require(url.startswith((pre.HOST,pre.CF,pre.RUN,"https://cloudresourcemanager.googleapis.com/v1/","https://storage.googleapis.com/storage/v1/")),"Unexpected metadata origin")
    with pre.OPENER.open(Request(url,headers={"Authorization":"Bearer "+token,"Accept-Encoding":"identity"}),timeout=40) as r:
        raw=r.read(25_000_001);require(len(raw)<=25_000_000,"Metadata too large");return json.loads(raw)

def public_bytes(origin,path):
    require(origin in ORIGINS and path.startswith("/") and "?" not in path,"Unexpected public path")
    try:
        with pre.OPENER.open(Request(origin+quote(path,safe="/")+"?adult-prod-preflight="+os.environ["GITHUB_RUN_ID"],headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"}),timeout=35) as r:
            raw=r.read(25_000_001); require(0<len(raw)<=25_000_000,"Public response invalid"); return raw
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
            "invokerIamDisabled":run.get("invokerIamDisabled",False),"customBuildScriptsDisabled":b.get("environmentVariables",{}).get("GOOGLE_NODE_RUN_SCRIPTS")=="" and "GOOGLE_NODE_RUN_SCRIPTS" in b.get("environmentVariables",{}),"bucket":loc["bucket"],"object":loc["object"]}

def merge_adult_delta(live,before,after):
    # Use only the actual PR delta. No automatic conflict resolution.
    if live==after:return live
    if live==before:return after
    require(live is not None and before is not None and after is not None,"Add/remove requires exact prior bytes")
    with tempfile.TemporaryDirectory(prefix="adult-merge-") as d:
        paths=[Path(d)/x for x in ("live","before","after")]
        for p,b in zip(paths,(live,before,after)):p.write_bytes(b)
        merged=subprocess.run(["git","merge-file","-p",*map(str,paths)],capture_output=True,timeout=20)
        require(merged.returncode==0,"Adult delta conflicts with live file")
        require(b"<<<<<<<" not in merged.stdout and b">>>>>>>" not in merged.stdout,"Unresolved merge")
        return merged.stdout

def prepare_function(token,name,candidate,baseline,payloads=None):
    identity=source_identity(token,name); path=PARENT+"/functions/"+name
    raw=read_archive(token,path,identity["bucket"],identity["object"],identity["generation"])
    if name in ARCHIVE_PINS:require(sha(raw)==ARCHIVE_PINS[name],"Archived production source changed: "+name)
    files=full.unpack(raw); changed={}; checks=[]; blockers=[]
    has_ts=any(p.startswith("src/") and p.endswith(".ts") for p in files)
    pkg=json.loads(files["package.json"])
    # Compiled modules are exact prior/candidate bytes. If the archive contains
    # TypeScript, overlay the matching source as well, never a broad rebuild.
    for p in FUNCTIONS[name][2]:
        members=[p]
        ts="src/"+p.removeprefix("lib/").removesuffix(".js")+".ts"
        if has_ts:
            if ts not in files:blockers.append("Missing matching TypeScript source for "+p)
            else:members.append(ts)
        for member in members:
            old=(baseline/"functions"/member).read_bytes(); new=(candidate/"functions"/member).read_bytes()
            current=files.get(member); livehash=sha(current) if current is not None else None
            if member in CANDIDATE_COMPILED:require(sha(new)==CANDIDATE_COMPILED[member],"Staged candidate compiled digest changed")
            if member in COMPILED_PINS.get(name,{}):require(livehash==COMPILED_PINS[name][member],"Live compiled digest drift")
            state="candidate" if current==new else "prior" if current==old else "different"
            checks.append({"path":member,"live":livehash,"prior":sha(old),"candidate":sha(new),"state":state})
            if state=="prior" and old!=new:changed[member]=(old,new)
            elif state=="different":blockers.append("Production member differs from the exact prior and candidate: "+member)
    proposed=None
    if not blockers:
        rebuilt=full.overlay(raw,changed) if changed else raw
        proposed=sha(rebuilt)
        require(full.unpack(rebuilt).keys()==files.keys(),"Archive membership changed")
    require(source_identity(token,name)==identity,"Function moved during preflight: "+name)
    if payloads is not None and proposed is not None:payloads[name]={"prior":raw,"candidate":rebuilt}
    return {**identity,"archiveSha256":sha(raw),"archiveMembers":len(files),"rollbackVerified":True,
            "proposedArchiveSha256":proposed,"moduleChecks":checks,"blockers":blockers,
            "sourceBearing":has_ts,"hasBuildScript":bool(pkg.get("scripts",{}).get("build")),"hasGcpBuildScript":"gcp-build" in pkg.get("scripts",{}),
            "changedMembers":sorted(changed),"packageLockSha":sha(files["package-lock.json"]),
            "priorPackageLockSha":sha((baseline/"functions/package-lock.json").read_bytes()),
            "candidatePackageLockSha":sha((candidate/"functions/package-lock.json").read_bytes())}

def prepare_host(token,candidate,prior,payloads=None):
    base,config=host_inventory(token); out=dict(base); checks=[]; blockers=[]; assets={}
    for row in pre.PLAN["compare"]:
        p=row["path"]
        a=candidate/"public"/p.lstrip("/"); b=prior/"public"/p.lstrip("/")
        after=a.read_bytes() if a.is_file() else None; before=b.read_bytes() if b.is_file() else None
        h=sha(after) if after is not None else None; old=sha(before) if before is not None else None
        observations=[public_bytes(o,p) for o in ORIGINS]
        actual=[sha(x) if x is not None else None for x in observations]
        state="candidate" if actual==[h,h] else "prior" if actual==[old,old] else "different"
        excluded=p in pre.PLAN["excludedFromFutureOverlay"]
        check={"path":p,"candidate":h,"priorSource":old,"observed":actual,"present":p in base,"state":state,"excluded":excluded}
        checks.append(check)
        if excluded:check["decision"]="preserve excluded asset";continue
        if actual[0]!=actual[1] or (actual[0] is not None)!=(p in base):
            blockers.append("Live domains/inventory disagree: "+p);continue
        if p in LIVE_DRIFT and actual[0]!=LIVE_DRIFT[p]:
            blockers.append("Previously verified production asset changed: "+p);continue
        live=observations[0]
        if p not in pre.PLAN["changed"]:
            if live is not None:check["decision"]="preserve existing dependency";continue
            # Only explicitly reviewed missing staging dependencies may be added.
            selected=after;check["decision"]="add missing reviewed dependency"
        else:
            try:
                selected=merge_adult_delta(live,before,after)
                check["decision"]="exact Adult candidate" if selected==after else "Adult delta on preserved production file"
                if selected is not None and selected!=after:
                    # Record only the exact public text delta for review; do not publish.
                    atext=live.decode("utf-8").splitlines(keepends=True)
                    btext=selected.decode("utf-8").splitlines(keepends=True)
                    check["productionDelta"]="".join(difflib.unified_diff(atext,btext,fromfile=p+" (live)",tofile=p+" (proposed)",n=3))
            except Exception as e:
                blockers.append("Adult delta needs explicit reconciliation: "+p+" ("+safe(e)+")");continue
        if selected==live:continue
        assets[p]=selected
        if selected is None:out.pop(p,None)
        else:
            if p.endswith(".js"):
                checked=subprocess.run(["node","--input-type=module","--check"],input=selected,capture_output=True,timeout=15)
                if checked.returncode: blockers.append("Reconciled JavaScript does not parse: "+p);continue
            out[p]=sha(gzip.compress(selected,compresslevel=9,mtime=0))
        check["proposed"]=sha(selected) if selected is not None else None
    latest(token)
    if payloads is not None:payloads["hosting"]={"base":base,"target":out,"assets":assets}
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

def preflight(payloads=None):
    guard(os.environ); candidate=Path("adult-candidate"); prior=Path("adult-prior"); baseline=prior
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
        receipt["hosting"]=prepare_host(token,candidate,prior,payloads);receipt["blockers"]+=receipt["hosting"]["blockers"]
    except Exception as e:receipt["blockers"].append("Hosting: "+safe(e))
    for name in FUNCTIONS:
        try:
            row=prepare_function(token,name,candidate,baseline,payloads);receipt["functions"][name]=row;receipt["blockers"]+=row["blockers"]
        except Exception as e:receipt["blockers"].append(name+": "+safe(e))
    receipt["status"]="PASS_PRODUCTION_READONLY_PREPARATION" if not receipt["blockers"] else "STOP_NO_RETRY"
    receipt["receiptSha256"]=digest(receipt)
    OUT.write_text(json.dumps(receipt,indent=2,sort_keys=True))
    print(json.dumps({"status":receipt["status"],"blockers":receipt["blockers"],"receiptSha256":receipt["receiptSha256"]}))
    require(not receipt["blockers"],"Production preparation blocked; inspect receipt")
    return receipt,token

def safe(e):
    if isinstance(e,HTTPError):return "HTTP "+str(e.code)
    if isinstance(e,RuntimeError):return str(e)[:200]
    return type(e).__name__

if __name__=="__main__":
    try:
        if sys.argv[1:]==["verify"]:
            pre.validate_plan();require(PROJECT!="sandman-combat-staging" and len(FUNCTIONS)==3 and len(pre.PLAN["compare"])==49,"Unexpected release plan")
            require(merge_adult_delta(b"A\nkeep\nkeep\nb\n",b"a\nkeep\nkeep\nb\n",b"a\nkeep\nkeep\nB\n")==b"A\nkeep\nkeep\nB\n","Three-way merge failed")
            print("PASS: read-only Adult reconciliation plan")
        else:
            require(sys.argv[1:]==["preflight"],"Read-only mode only");preflight()
    except Exception as e:
        sys.exit("STOP_NO_RETRY: "+safe(e))
