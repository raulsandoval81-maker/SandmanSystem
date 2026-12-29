"""Recognition production read-only qualification. No deployment, IAM, database or Hosting writes."""
import hashlib,importlib,importlib.util,io,json,os,re,sys,zipfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request,build_opener,HTTPRedirectHandler
from urllib.error import HTTPError

HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[2]
REPO="raulsandoval81-maker/SandmanSystem"
PROJECT="sandmandashboard";NUMBER="889326401061";SITE="sandman-main"
PARENT=f"projects/{PROJECT}/locations/us-central1"
NAME="testRecognitionQueue";TARGET=PARENT+"/functions/"+NAME
CF="https://cloudfunctions.googleapis.com/v2/";CF1="https://cloudfunctions.googleapis.com/v1/"
RUN="https://run.googleapis.com/v2/"+PARENT+"/services/testrecognitionqueue"
RULES="https://firebaserules.googleapis.com/v1/"
CRM="https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT
WORKFLOW=REPO+"/.github/workflows/recognition-1520-production-readonly.yml@refs/heads/main"
APP="630fa71b102e6d30e198469966dfa928c59e2507"
PHASE="READ_ONLY_RECOGNITION_1520"
STAGE_SHA="fd0b75dcc14f732430673b53204d8677013dea8644e926abebf835732135976d"
MODULE="lib/modules/testRecognitionQueue.js"
OLD_MODULE_SHA="60c5d974ea8f9f09f449385bfbb3859967b02437230243c4a3359ee972a459a5"
ORIGINS=("https://sandmancombat.com","https://sandman-main.web.app")
BASELINES={
 "/coaches/progression/queue.js":"d3408e46e77e5318acaeb8700f1991bc2a95c25b1dddd14d6200cd70509b2eed",
 "/coaches/recognition/index.html":"5229e81ce363c2a5e48b45fb9283f9f496c5fe0f7c969401cfe6b6999227ae0d",
 "/coaches/recognition/recognition.js":"7089b63393182259e304ae52d5df9cc5ff1acc72d9f8a0f91ea1a65d5a19b43c",
 "/coaches/ceremonies/certificates/queue.js":"2094d7b48999f317eca4ba291f63c26dd5da4e148acfb64717decb95f6c96620"}
MANIFEST_PATH=HERE/"manifest.json"
def need(ok,why):
    if not ok:raise RuntimeError(why)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def digest(row):return sha(json.dumps(row,sort_keys=True,separators=(",",":")).encode())
def guard(env):
    wanted={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"RECOGNITION_PHASE":PHASE}
    need(all(env.get(k)==v for k,v in wanted.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong protected production audit context")
def acceptance(raw):
    need(sha(raw)==STAGE_SHA,"Wrong #88 artifact digest")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(z.namelist()==["recognition-stage-receipt.jsonl"],"Unexpected stage receipt member")
        rows=[json.loads(x) for x in z.read(z.namelist()[0]).splitlines()]
    need([x["event"] for x in rows]==["read-only-preflight-passed","creating-isolated-http-function","function-auth-verified","prepared-hosting","PASS_RECOGNITION_STAGING_ONLY"],"Stage events incomplete")
    need(all(x["project"]=="sandman-combat-staging" for x in rows) and rows[2]["revision"]=="testrecognitionqueue-00001-xoy" and rows[-1]=={"event":"PASS_RECOGNITION_STAGING_ONLY","hosting":"sites/sandman-combat-staging/versions/8e855b970dd11ce8","productionTouched":False,"project":"sandman-combat-staging","recordsWritten":0,"rollback":"sites/sandman-combat-staging/versions/b6f4e98de396b1a2"},"Stage proof differs")
    return rows[-1]
def manifest():
    m=json.loads(MANIFEST_PATH.read_text())
    need({"/"+p.removeprefix("public/") for p in m["hosting"]}==set(BASELINES) and MODULE in m["compiled"],"Unexpected candidate scope")
    for p,h in {**m["source"],**m["hosting"]}.items():need(sha((ROOT/p).read_bytes())==h,"Candidate drift: "+p)
    return m
def entries(raw):
    need(0<len(raw)<=150*1024*1024,"Source archive size")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=z.infolist();need(len(infos)<100000 and len({x.filename for x in infos})==len(infos) and sum(x.file_size for x in infos)<=150*1024*1024,"Unsafe source archive")
        result={}
        for f in infos:
            if f.is_dir():continue
            p=f.filename.removeprefix("./")
            need(not p.startswith("/") and not {"",".",".."}.intersection(p.split("/")) and p not in result and (f.external_attr>>16)&0o170000!=0o120000,"Unsafe source archive member")
            result[p]=z.read(f)
        return result
def analyze_source(files,m):
    issues=[]
    # Do not replace a previously reviewed runtime package wholesale. A
    # one-module patch is eligible only if other runtime dependencies match.
    pkg=json.loads(files.get("package.json",b"{}"))
    if not ("package.json" in files and "package-lock.json" in files and pkg.get("scripts",{}).get("gcp-build")=="" and not any(p.startswith("src/") for p in files)):
        issues.append("live package is not verified compiled-only")
    if sha(files.get(MODULE,b""))!=OLD_MODULE_SHA:issues.append("live Recognition module differs from reviewed old source")
    dependency_drift=[p for p,h in m["compiled"].items() if p!=MODULE and sha(files.get(p,b""))!=h]
    if dependency_drift:issues.append("existing compiled dependencies differ")
    if sha(files.get("package-lock.json",b""))!=m["source"]["functions/package-lock.json"]:
        issues.append("live lockfile differs")
    # No raw package configuration or environment values in the receipt.
    return {"blockers":issues,"dependencyDrift":dependency_drift,"moduleSha256":sha(files.get(MODULE,b"")),"modulePresent":MODULE in files,"packageSha256":sha(files.get("package.json",b"")),"lockfileSha256":sha(files.get("package-lock.json",b"")),"packageMain":str(pkg.get("main","")),"memberHashesSha256":digest({p:sha(v) for p,v in files.items()}),"fileCount":len(files)}
def load_helpers():
    sys.path.insert(0,str(HERE.parent/"honor-1129"))
    pre=importlib.import_module("release-production-preflight")
    # Reuse the previously verified Eventarc order-only normalizer and
    # read-only Hosting/Roles inventory logic, not its create-only target check.
    d=HERE.parent/"emergency-safety-1506";saved={k:sys.modules.pop(k) for k in ("release","recover") if k in sys.modules}
    sys.path.insert(0,str(d))
    try:
        spec=importlib.util.spec_from_file_location("recognition_safety_reader",d/"production_preflight.py")
        e=importlib.util.module_from_spec(spec);spec.loader.exec_module(e)
    finally:
        sys.path.pop(0)
        for k in ("release","recover"):sys.modules.pop(k,None)
        sys.modules.update(saved)
    return pre,e
def inventory(e,reader):
    result={}
    for kind,base in (("v1",CF1),("v2",CF)):
        inv={}
        for row in reader.list(base+f"projects/{PROJECT}/locations/-/functions","functions"):
            name=row.get("name","")
            need(re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/locations/[a-z0-9-]+/functions/[A-Za-z0-9_-]+",name) and name not in inv,"Unexpected inventory row")
            inv[name]={"configurationSha256":e.configuration_digest(row,kind),"revision":row.get("serviceConfig",{}).get("revision"),"updateTime":row.get("updateTime"),"state":row.get("state",row.get("status"))}
        result[kind]=inv
    need(TARGET in result["v2"] and TARGET not in result["v1"],"Recognition function not found as existing Gen2")
    return result
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*_):return None
def public(origin,path):
    need(origin in ORIGINS and path in {*BASELINES,"/testRecognitionQueue"},"Unexpected public read")
    req=Request(origin+path+"?recognition-preflight=1520",headers={"Cache-Control":"no-cache"})
    try:
        with build_opener(NoRedirect()).open(req,timeout=35) as r:return r.status,r.read()
    except HTTPError as e:return e.code,e.read()
def verify_public():
    out={}
    for path,h in BASELINES.items():
        out[path]={}
        for origin in ORIGINS:
            code,raw=public(origin,path)
            need(code==200 and sha(raw)==h,"Live Hosting baseline drift: "+path)
            out[path][origin]=h
    for origin in ORIGINS:
        code,raw=public(origin,"/testRecognitionQueue")
        need(code==401 and json.loads(raw)=={"ok":False,"error":"Authentication required."},"Live unauthenticated Recognition endpoint does not deny")
    return out
def target(pre,api):
    row=api.get(CF+TARGET,"Read exact existing Recognition function")
    b=row["buildConfig"];svc=row["serviceConfig"]
    need(row["name"]==TARGET and row["state"]=="ACTIVE" and row["environment"]=="GEN_2" and b["entryPoint"]==NAME and not row.get("eventTrigger") and svc.get("allTrafficOnLatestRevision") is True,"Unexpected existing Recognition function configuration")
    need(svc["service"] in {PARENT+"/services/testrecognitionqueue",f"projects/{NUMBER}/locations/us-central1/services/testrecognitionqueue"},"Wrong backing service")
    service=api.get(RUN,"Read exact serving transport")
    traffic=service.get("trafficStatuses",[])
    need(not service.get("reconciling") and service.get("terminalCondition",{}).get("state")=="CONDITION_SUCCEEDED" and len(traffic)==1 and traffic[0].get("percent")==100 and traffic[0].get("revision","").rsplit("/",1)[-1]==svc["revision"],"Serving traffic not converged")
    return row,service
def permissions(api,row,e):
    req={"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","firebasehosting.sites.update"}
    granted=set(api.req(CRM+":testIamPermissions","Read effective production update permissions",{"permissions":sorted(req)}).get("permissions",[]))
    result={"project":sorted(req-granted)}
    b=row["buildConfig"];s=row["serviceConfig"]
    for role,identity in (("runtime",s.get("serviceAccountEmail")),("builder",b.get("serviceAccount","").rsplit("/",1)[-1] or NUMBER+"-compute@developer.gserviceaccount.com")):
        url=e.account(identity)+":testIamPermissions"
        returned=api.req(url,"Read "+role+" actAs permission",{"permissions":["iam.serviceAccounts.actAs"]}).get("permissions",[])
        result[role]=[] if "iam.serviceAccounts.actAs" in returned else ["iam.serviceAccounts.actAs"]
    return result
def audit(stage,out):
    guard(os.environ);acceptance(stage.read_bytes());m=manifest();pre,e=load_helpers()
    api=pre.auth();reader=e.Reader(api.headers["Authorization"].removeprefix("Bearer "))
    e.verify_project(reader);out.mkdir(parents=True,exist_ok=False)
    before=inventory(e,reader);host,cfg,files=e.hosting(reader);rule,rules=e.rules(reader)
    need(set(BASELINES)<=set(files),"Missing rollback file")
    # Capture only fingerprints and relevant module. No database documents or
    # arbitrary source archive members are written into the receipt artifact.
    row,run=target(pre,api);source=row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    archive=pre.get_archive(api,NAME,source);members=entries(archive)
    info=analyze_source(members,m)
    observed=verify_public()
    missing=permissions(api,row,e)
    after=inventory(e,reader);host2,cfg2,files2=e.hosting(reader);rule2,rules2=e.rules(reader);row2,run2=target(pre,api)
    need(before==after and host==host2 and cfg==cfg2 and files==files2 and rule==rule2 and rules==rules2 and row==row2 and run==run2,"Production baseline drift during inspection")
    blockers=list(info["blockers"])
    if row["buildConfig"].get("runtime")!="nodejs22":blockers.append("live runtime differs from staged Node 22")
    if any(missing.values()):blockers.append("effective update or rollback permissions missing")
    result={"status":"PASS_REVIEWED_BASELINE_READ_ONLY" if not blockers else "REVIEW_REQUIRED_READ_ONLY","project":PROJECT,"application":APP,"stagingRun":52618358586,"stagingArtifactSha256":STAGE_SHA,"cloudWrites":False,"deploymentAuthorized":False,"blockers":blockers,"function":{"revision":row["serviceConfig"]["revision"],"source":source,"archiveSha256":sha(archive),"configurationSha256":digest(row),"runtime":row["buildConfig"].get("runtime"),"ingress":run.get("ingress"),"invokerIamDisabled":run.get("invokerIamDisabled",False),"sourceAnalysis":info},"functionInventorySha256":digest(before),"hostingRollback":host,"rules":rule,"observedHosting":observed,"permissionsMissing":missing,"candidate":{"moduleSha256":m["compiled"][MODULE],"hosting":m["hosting"]}}
    (out/"receipt.json").write_text(json.dumps(result,sort_keys=True,indent=2)+"\n")
    (out/"function-inventory.json").write_text(json.dumps(before,sort_keys=True))
    (out/"hosting-rollback.json").write_text(json.dumps({"metadata":host,"config":cfg,"files":files},sort_keys=True))
    if MODULE in members:(out/"live-recognition-module.js").write_bytes(members[MODULE])
    safe={"status":result["status"],"blockers":blockers,"revision":result["function"]["revision"],"dependencyDrift":info["dependencyDrift"],"permissionsMissing":missing}
    print(json.dumps(safe,sort_keys=True),flush=True)
if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="verify":acceptance(Path(sys.argv[2]).read_bytes());manifest();print("Verified stage acceptance and exact candidates")
    elif len(sys.argv)==4 and sys.argv[1]=="audit":audit(Path(sys.argv[2]),Path(sys.argv[3]))
    else:raise SystemExit("Unexpected audit action")
