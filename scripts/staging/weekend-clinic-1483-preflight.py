"""Read-only Weekend Clinic #1483 release qualification; never deploy or write records."""
import hashlib, importlib, io, json, os, re, subprocess, sys, zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import quote
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

BASE = "3463f561872a4a1f28a3828a2a018dd087eb6ae9"
APP = "06aff60cfcc379189d54750e3d7de91edba5ad9a"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/weekend-clinic-1483-preflight.yml"
TARGETS = {"xpHttp":"lib/modules/xpHttp.js","incrementXp":"lib/modules/incrementXp.js"}
CHANGED = set(TARGETS.values()) | {"lib/services/authoritativeXpService.js","lib/services/weekendClinicAccess.js"}
HOSTING = {
    "public/coaches/practice/index.html":"b03a580a5e420ecdbb56f4656e307954045dc74e35a6da241c0e92fc680853ba",
    "public/coaches/daily-xp/index.html":"cb28162d3bd1c771e187dfad27dd1e222aab8ce214d2f79bac52a80b1d0a7b30",
    "public/coaches/daily-xp/daily-grind.js":"10a2d03446a3288abb9d0c40cbddfe354a30d14700b26536af1ae0129045715f",
    "public/assets/js/scoped-coach-athletes.js":"c47537edfb9acd3c84c2e81aa0bbc120318b4c6886b9d3b11324f7ef3df2ff16",
}
LIVE_PROD_BLOBS = {
    "public/coaches/practice/index.html":"a04b09bf95f1fa6bced985fa128017228bf814ff",
    "public/coaches/daily-xp/index.html":"ead0185d395d9e411b8937eb082416cf30c80d1b",
    "public/coaches/daily-xp/daily-grind.js":"8df3ac2077954d6e84929102d8a8a7ecbefa66b2",
    "public/assets/js/scoped-coach-athletes.js":"6a7d02e490f460a593632e634242cb5f2b804fbe",
}
def sha(raw): return hashlib.sha256(raw).hexdigest()
def blob(raw): return hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
def require(ok, why):
    if not ok: raise RuntimeError(why)
def guard(project):
    require(project in {"sandman-combat-staging","sandmandashboard"},"Unexpected project")
    workflow = ".github/workflows/staging-xp-http-bootstrap.yml" if project=="sandman-combat-staging" else WORKFLOW
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
              "GITHUB_WORKFLOW_REF":f"{REPO}/{workflow}@refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
              "CONFIRM_PROJECT":project,"CONFIRM_APP":APP}
    require(all(os.environ.get(k)==v for k,v in expected.items()),"Wrong exact protected read-only release context")
def file_hashes(root, entry):
    result={}
    def add(rel):
        f=(root/rel).resolve()
        require(f.is_relative_to((root/"lib").resolve()) and f.is_file(),"Missing compiled import: "+rel)
        key=f.relative_to(root.resolve()).as_posix()
        if key in result: return
        raw=f.read_bytes();result[key]=sha(raw)
        for dep in re.findall(r"""require\(["'](\.[^"']+)["']\)""",raw.decode()):
            p=(f.parent/dep).resolve()
            if p.suffix!=".js": p=Path(str(p)+".js")
            require(p.is_relative_to((root/"lib").resolve()),"Import escaped compiled root")
            add(p.relative_to(root.resolve()).as_posix())
    add(entry);return result
def archive_hashes(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        require(len(names)==len(set(names)) and all(not p.startswith("/") and ".." not in PurePosixPath(p).parts for p in names),"Unsafe or duplicate archive paths")
        require(sum(i.file_size for i in z.infolist())<100_000_000 and z.testzip() is None,"Invalid archive")
        return {p:sha(z.read(p)) for p in names if not p.endswith("/")}
def compare(old, new, live):
    rows={}
    for p in sorted(set(old)|set(new)):
        a,b,c=old.get(p),new.get(p),live.get(p)
        status="same" if a==b==c else "already_candidate" if b==c else "approved_delta" if a==c and p in CHANGED else "reconcile"
        rows[p]={"baseline":a,"candidate":b,"live":c,"status":status}
    return rows
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): raise RuntimeError("Unexpected redirect")
def fetch(url, token=None, method="GET", data=None, raw=False):
    headers={"Cache-Control":"no-cache"}
    if token: headers["Authorization"]="Bearer "+token
    if data is not None: headers["Content-Type"]="application/json";data=json.dumps(data).encode()
    try:
        with build_opener(NoRedirect()).open(Request(url,data=data,headers=headers,method=method),timeout=90) as res:
            body=res.read(10_000_001);require(len(body)<=10_000_000,"Response limit")
            return body if raw else json.loads(body)
    except HTTPError as e: raise RuntimeError(f"Read-only request returned HTTP {e.code}") from None
def local_inputs(base, app):
    for path,expected in HOSTING.items(): require(sha((app/path).read_bytes())==expected,"Candidate Hosting hash drift: "+path)
    require(subprocess.check_output(["git","-C",str(base),"rev-parse","HEAD"],text=True).strip()==BASE,"Wrong base")
    require(subprocess.check_output(["git","-C",str(app),"rev-parse","HEAD"],text=True).strip()==APP,"Wrong candidate")
    return {n:(file_hashes(base/"functions",p),file_hashes(app/"functions",p)) for n,p in TARGETS.items()}
def read_cloud(project, base, app):
    guard(project); deps=local_inputs(base,app)
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"staging"))
    downloader=importlib.import_module("sprint3-group-skill-release")
    if project=="sandman-combat-staging":
        ready=importlib.import_module("sprint4-guardian-callable-readiness")
        primary=ready.account_guard(f"sandman-practice-deployer@{project}.iam.gserviceaccount.com")
        publisher=os.environ["CLINIC_STAGING_PUBLISHER_TOKEN"]
    else:
        import google.auth
        from google.auth.transport.requests import Request as AuthRequest
        creds,_=google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        creds.refresh(AuthRequest());primary=publisher=creds.token
        require(getattr(creds,"service_account_email",None)=="github-action-1258739245@sandmandashboard.iam.gserviceaccount.com","Wrong production identity")
    root=f"https://cloudfunctions.googleapis.com/v2/projects/{project}/locations/us-central1/functions/"
    result={"project":project,"application":APP,"baseline":BASE,"readOnly":True,"functions":{},"hosting":{}}
    for n,(old,new) in deps.items():
        before=fetch(root+n,primary)
        b,s=before["buildConfig"],before["serviceConfig"]
        require(before["name"]==root.removeprefix("https://cloudfunctions.googleapis.com/v2/")+n and before["state"]=="ACTIVE" and before["environment"]=="GEN_2" and b["entryPoint"]==n and b["runtime"]=="nodejs22" and not before.get("eventTrigger"),"Unexpected Function identity: "+n)
        source=b["sourceProvenance"]["resolvedStorageSource"]
        number="991554514268" if project=="sandman-combat-staging" else "889326401061"
        require(re.fullmatch(r"gcf-v2-(sources|uploads)-"+number+r"[.a-z0-9-]*",source["bucket"]) and re.fullmatch(r"[A-Za-z0-9_./-]+",source["object"]) and ".." not in source["object"].split("/") and str(source["generation"]).isdigit(),"Unexpected immutable source pointer")
        archive=None
        for token in dict.fromkeys([primary,publisher]):
            try:
                signed=fetch(root+n+":generateDownloadUrl",token,"POST",{})["downloadUrl"]
                archive=downloader.download_resolved_source(signed,source,require_generation=True);break
            except (RuntimeError,ValueError,KeyError): pass
        require(archive is not None,"Cannot verify rollback archive: "+n)
        live=archive_hashes(archive)
        require(fetch(root+n,primary)==before,"Live Function changed during capture")
        result["functions"][n]={"revision":s["revision"],"source":source,"archiveSha256":sha(archive),"metadataSha256":sha(json.dumps(before,sort_keys=True).encode()),"archiveFileCount":len(live),"modules":compare(old,new,live),"packageAndEntrypoint":{p:live.get(p) for p in ("package.json","package-lock.json","index.cjs","lib/index.js","lib/staging.js")} }
    site="sandman-combat-staging" if project=="sandman-combat-staging" else "sandman-main"
    hroot=f"https://firebasehosting.googleapis.com/v1beta1/sites/{site}/"
    rel=fetch(hroot+"releases?pageSize=1",publisher)["releases"][0]
    version=rel["version"]["name"]
    require(version.startswith(f"sites/{site}/versions/"),"Unexpected Hosting rollback")
    cfg=fetch("https://firebasehosting.googleapis.com/v1beta1/"+version,publisher)
    require(cfg["status"]=="FINALIZED","Hosting rollback not finalized")
    result["hostingRollback"]={"release":rel["name"],"version":version,"configSha256":sha(json.dumps(cfg["config"],sort_keys=True).encode())}
    for origin in (["https://sandman-combat-staging.web.app"] if project=="sandman-combat-staging" else ["https://sandmancombat.com","https://sandman-main.web.app"]):
        result["hosting"][origin]={}
        for p,expected in HOSTING.items():
            try: raw=fetch(origin+"/"+p.removeprefix("public/")+"?v=clinic-1483-preflight",raw=True)
            except RuntimeError as e: result["hosting"][origin][p]={"status":str(e)};continue
            actual=sha(raw); gitblob=blob(raw)
            prior=(base/p).read_bytes() if (base/p).exists() else None
            status="candidate" if actual==expected else "baseline" if (gitblob==LIVE_PROD_BLOBS[p] if project=="sandmandashboard" else prior is not None and actual==sha(prior)) else "reconcile"
            result["hosting"][origin][p]={"sha256":actual,"blob":gitblob,"status":status}
    require(fetch(hroot+"releases?pageSize=1",publisher)["releases"][0]["name"]==rel["name"],"Hosting pointer changed")
    result["status"]="READ_ONLY_EVIDENCE_CAPTURED"
    return result
if __name__=="__main__":
    if sys.argv[1]=="offline":
        local_inputs(Path(sys.argv[2]),Path(sys.argv[3]))
        print("Pinned build and exact Hosting inventory verified")
    else:
        result=read_cloud(sys.argv[1],Path(sys.argv[2]),Path(sys.argv[3]))
        Path(sys.argv[4]).write_text(json.dumps(result,sort_keys=True,indent=2)+"\n")
        print("Read-only rollback evidence captured; inspect module and Hosting conflicts before release.")
