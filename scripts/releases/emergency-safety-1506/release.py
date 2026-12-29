"""One protected staging install for #1506. Existing services/rules/records are immutable."""
import hashlib, importlib, io, json, os, re, subprocess, sys, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler

PROJECT = "sandman-combat-staging"
REPO = "raulsandoval81-maker/SandmanSystem"
APP = "9212b570bcb3159b7ffc6a5422a99033c5fdac35"
ACTION = "emergency-safety-1506-stage"
ORIGIN = "https://" + PROJECT + ".web.app"
WORKFLOW = REPO + "/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
NAME = "getCoachSafetyProfile"
PARENT = f"projects/{PROJECT}/locations/us-central1"
TARGET = PARENT + "/functions/" + NAME
CF = "https://cloudfunctions.googleapis.com/v2/"
RUN = "https://run.googleapis.com/v2/" + PARENT + "/services/getcoachsafetyprofile"
CALL = f"https://us-central1-{PROJECT}.cloudfunctions.net/{NAME}"
RUNTIME = f"sandman-billing-runtime@{PROJECT}.iam.gserviceaccount.com"
BUILDER = f"sandman-practice-build@{PROJECT}.iam.gserviceaccount.com"
DEPLOYER = f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com"
DB = f"projects/{PROJECT}/databases/(default)/documents"
DOCS = "https://firestore.googleapis.com/v1/" + DB
HOSTFILE = "public/coaches/safety/safety.js"
HOSTHASH = "2083316563610b72ace3e79225164d4d3496e4f0e5ec7c1e126c97323a31dec2"
BASELINES = {
    "/coaches/safety/safety.js": "cbe0b14dfb38e1296e3039f44954b38db956a4434b204233177c8e604271cedf",
    "/coaches/safety/lookup.html": "c51b721e5c2b01840cd0135ce2d11df1eb82726517644ffa2e7f0160c90c1809",
    "/assets/js/scoped-coach-athletes.js": "c47537edfb9acd3c84c2e81aa0bbc120318b4c6886b9d3b11324f7ef3df2ff16",
    "/assets/js/firebase-init.js": "3b723e8db7f8b5dede2e3580bd3681e40cccd2544491ad75d82becc03713a831",
}
SOURCE = {
    "functions/package.json": "0c09f17ea6e7fc8359b4a53829430afb6f614824810a2aa596b64d2802109e4e",
    "functions/package-lock.json": "a21380a189e6f11b1bda3c9ca493374f5145f2280107bd9342802405eab5f0d3",
    "functions/src/modules/getCoachSafetyProfile.ts": "4afb8e3f4bb6c669891ed2ed9f416fa56b56fa56ff4225465c5008ba6bdd8cde",
    "functions/src/services/staffAuthorization.ts": "980586845669c98237da23f2ddfc76a7a18bd6f8e3d862560474ff912b849553",
    HOSTFILE: HOSTHASH,
}
COMPILED = {
    "lib/modules/getCoachSafetyProfile.js": "6bcef2e28c5218ddbbf3355545c42d9d1c2650dd5344f254bdced95b09595682",
    "lib/services/staffAuthorization.js": "170043600a3e7aa0552fae83211879650e39e2807391f0427fc561e9281df412",
}
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]

def need(ok, why):
    if not ok: raise RuntimeError(why)
def sha(raw): return hashlib.sha256(raw).hexdigest()
def guard(env):
    values = {"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main",
        "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1",
        "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"SAFETY_PHASE":ACTION}
    need(all(env.get(k)==v for k,v in values.items()),"Wrong protected staging context")
    run = env.get("GITHUB_RUN_ID","")
    need(re.fullmatch(r"[1-9][0-9]{5,18}",run),"Invalid fixture run ID")
    return run

def package(work, local_dependencies=None):
    need(not work.exists(),"Use a fresh release directory")
    work.mkdir(parents=True)
    for path,digest in SOURCE.items():
        raw=subprocess.check_output(["git","show",APP+":"+path],cwd=ROOT)
        need(sha(raw)==digest,"Pinned file drift: "+path)
        out=work/path;out.parent.mkdir(parents=True,exist_ok=True);out.write_bytes(raw)
    f=work/"functions"
    if local_dependencies is not None:
        (f/"node_modules").symlink_to(local_dependencies, target_is_directory=True)
    else:
        subprocess.run(["npm","ci","--prefix",str(f),"--ignore-scripts","--no-audit","--no-fund"],check=True)
    subprocess.run([str(f/"node_modules/.bin/tsc"),"--target","ES2020","--module","commonjs","--strict","--esModuleInterop","--rootDir","src","--outDir","lib","src/modules/getCoachSafetyProfile.ts"],cwd=f,check=True)
    for path,digest in COMPILED.items():
        need(sha((f/path).read_bytes())==digest,"Compiled application drift: "+path)
    pkg=json.loads((f/"package.json").read_text())
    pkg["main"]="index.cjs";pkg["scripts"]={"gcp-build":""}
    (f/"package.json").write_text(json.dumps(pkg,sort_keys=True)+"\n")
    (f/"index.cjs").write_text("exports.getCoachSafetyProfile = require('./lib/modules/getCoachSafetyProfile.js').getCoachSafetyProfile;\n")
    subprocess.run(["node","-e","const a=require(process.argv[1]);if(Object.keys(a).join()!=='getCoachSafetyProfile'||!a.getCoachSafetyProfile.__endpoint?.callableTrigger)process.exit(1)",str(f/"index.cjs")],check=True)
    archive=io.BytesIO()
    with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED) as z:
        for path in sorted([*COMPILED,"index.cjs","package.json","package-lock.json"]):
            z.writestr(path,(f/path).read_bytes())
    return archive.getvalue()

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*_args,**_kwargs): return None
def public(path):
    need(path in {*BASELINES,"/staging-environment.json"},"Unexpected Hosting read")
    with build_opener(NoRedirect()).open(Request(ORIGIN+path+"?release=safety1506",headers={"Cache-Control":"no-cache"}),timeout=30) as r:return r.read()
def verify_public(expected):
    need(json.loads(public("/staging-environment.json")).get("projectId")==PROJECT and json.loads(public("/staging-environment.json")).get("syntheticDataOnly") is True,"Wrong staging host")
    for path,digest in {**BASELINES,"/coaches/safety/safety.js":expected}.items():
        need(sha(public(path))==digest,"Unexpected staged asset: "+path)

def encode(x):
    if isinstance(x,bool): return {"booleanValue":x}
    if isinstance(x,str): return {"stringValue":x}
    if isinstance(x,int): return {"integerValue":str(x)}
    if isinstance(x,list): return {"arrayValue":{"values":[encode(i) for i in x]}}
    if isinstance(x,dict): return {"mapValue":{"fields":{k:encode(v) for k,v in x.items()}}}
    raise ValueError("Unapproved fixture type")
def decode(x):
    if "stringValue" in x:return x["stringValue"]
    if "booleanValue" in x:return x["booleanValue"]
    if "integerValue" in x:return int(x["integerValue"])
    if "arrayValue" in x:return [decode(v) for v in x["arrayValue"].get("values",[])]
    if "mapValue" in x:return {k:decode(v) for k,v in x["mapValue"].get("fields",{}).items()}
    raise ValueError("Unexpected fixture field type")
def scope(staff):
    out=set()
    for name in ("locationIds","locations","locationId"):
        val=staff.get(name,[])
        out.update(x for x in (val if isinstance(val,list) else [val]) if isinstance(x,str) and x)
    return out

def fixture(run,coach_scope,outsider_scope,coach_uid):
    need(re.fullmatch(r"[1-9][0-9]{5,18}",run) and coach_uid=="staging-coach-wrestling","Wrong fixture owner")
    need("santa-ynez-valley" in coach_scope and not outsider_scope.intersection({"santa-ynez-valley","lompoc"}),"Fixture role scope cannot prove denial")
    rows={}
    ids={}
    for k,location in (("local","santa-ynez-valley"),("visitor","lompoc")):
        uid="F8_9"+run+("01" if k=="local" else "02")
        ids[k]=uid
        a={"synthetic":True,"acceptanceRun":run,"uid":uid,"publicName":"Synthetic Safety "+k+" "+run,
           "fullName":"Synthetic Safety "+k+" "+run,"locationId":location,"primaryDiscipline":"wrestling","coachIds":[],"rosterStatus":"current"}
        if location not in coach_scope:a["coachUid"]=coach_uid
        rows["athletes/"+uid]=a
        rows["intakes/safety1506-"+run+"-"+k]={"synthetic":True,"acceptanceRun":run,"approvedUid":uid,"minted":True,"used":True,
            "status":"approved","approved":True,"locationId":location,"emergency":{"name":"Synthetic Emergency "+k,"phoneDigits":"5550101234"},
            "medical":"Synthetic medical note "+k,"privateWaiver":"Do not disclose"}
    return ids,rows

def exact_doc(path,obj):
    return {"name":DB+"/"+path,"fields":{k:encode(v) for k,v in obj.items()}}
def verify_record(row,path,obj):
    need(row.get("name")==DB+"/"+path and row.get("updateTime") and {k:decode(v) for k,v in row.get("fields",{}).items()}==obj,"Fixture changed; refuse deletion: "+path)
def run_accept(transport,publisher,ids,rows,session,browser,log):
    _,(coach,athlete,outsider)=session
    def call(url,body=None,t=publisher):
        return transport.call(url,body,t,{"Origin":ORIGIN})
    def read(path):
        code,row=call(DOCS+"/"+path)
        need(code in (200,404),"Fixture read failed")
        return row if code==200 else None
    need(all(read(path) is None for path in rows),"Synthetic record collision")
    try:
        writes=[{"update":exact_doc(p,r),"currentDocument":{"exists":False}} for p,r in rows.items()]
        code,_=call(DOCS+":commit",{"writes":writes})
        need(code==200,"Atomic synthetic create failed")
        for key,uid in ids.items():
            data={"data":{"athleteId":uid}}
            for token,wanted in [(None,401),(athlete,403),(outsider,403),(coach,200)]:
                code,body=call(CALL,data,token)
                need(code==wanted,"Synthetic callable access mismatch: "+key+" HTTP "+str(code))
                if wanted==200:
                    want={"athleteId":uid,"emergency":{"name":"Synthetic Emergency "+key,"phone":"5550101234"},
                          "emergencySource":"enrollment","medical":"Synthetic medical note "+key,
                          "medicalSource":"enrollment","enrollmentStatus":"matched"}
                    need(body.get("result")==want,"Callable returned unexpected safety data")
        log("synthetic-callable-passed")
        browser()
    finally:
        deletes=[]
        for path,obj in rows.items():
            row=read(path)
            if row is not None:
                verify_record(row,path,obj)
                deletes.append({"delete":DB+"/"+path,"currentDocument":{"updateTime":row["updateTime"]}})
        if deletes:
            code,_=call(DOCS+":commit",{"writes":deletes})
            need(code==200,"Exact fixture cleanup failed")
        need(all(read(p) is None for p in rows),"Fixture cleanup readback failed")
        log("synthetic-cleanup-verified",temporaryRecords=len(rows))

def install(work,receipt):
    run=guard(os.environ)
    sys.path.insert(0,str(HERE.parent/"honor-1129"))
    helper=importlib.import_module("release-staging-install")
    pre,api,ready=helper.pre,helper.api,helper.ready
    transport=pre.transport
    def log(event,**kw):
        with receipt.open("a") as f:f.write(json.dumps({"event":event,"project":PROJECT,"application":APP,**kw},sort_keys=True)+"\n")
        print(event,flush=True)
    # Package was built offline before authentication; verify every exact byte again.
    raw=(work/"source.zip").read_bytes()
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(set(z.namelist())==set(COMPILED)|{"package.json","package-lock.json","index.cjs"},"Unexpected package contents")
        for p,h in COMPILED.items():need(sha(z.read(p))==h,"Candidate compiled source drift")
        need(sha(z.read("package-lock.json"))==SOURCE["functions/package-lock.json"],"Lockfile drift")
        expected_pkg=json.loads(subprocess.check_output(["git","show",APP+":functions/package.json"],cwd=ROOT))
        expected_pkg["main"]="index.cjs";expected_pkg["scripts"]={"gcp-build":""}
        need(json.loads(z.read("package.json"))==expected_pkg and z.read("index.cjs")==b"exports.getCoachSafetyProfile = require('./lib/modules/getCoachSafetyProfile.js').getCoachSafetyProfile;\n","Unexpected package entry point")
    need(sha((work/HOSTFILE).read_bytes())==HOSTHASH,"Hosting artifact drift")
    principal=ready.account_guard(DEPLOYER)
    publisher=os.environ.get("SAFETY_PUBLISHER_TOKEN","")
    need(bool(publisher),"Staging publisher identity missing")
    ready.require_permissions(principal,ready.PROJECT_IAM,{"cloudfunctions.functions.create","cloudfunctions.functions.get","cloudfunctions.functions.list","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    for identity in (RUNTIME,BUILDER):
        ready.require_permissions(principal,f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions",{"iam.serviceAccounts.actAs"})
    ready.require_permissions(publisher,ready.PROJECT_IAM,{"run.services.get","run.services.update","run.services.setIamPolicy","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.releases.get","datastore.entities.get","datastore.entities.create","datastore.entities.delete"})
    source_permission={"cloudfunctions.functions.sourceCodeGet"}
    need(any(source_permission<=api.permission_probe(t,ready.PROJECT_IAM,source_permission) for t in (principal,publisher)),"Read-back source permission unavailable")
    original=api.inventory(principal)
    need(TARGET not in original,"Safety callable already exists; stop before writes")
    old=pre.current_hosting(publisher); old_rules=helper.rules_ptr(publisher)
    verify_public(BASELINES["/coaches/safety/safety.js"])
    session=transport.sessions(publisher)
    def staff(uid):
        code,row=transport.call(DOCS+"/staff/"+uid,token=publisher)
        need(code==200 and row.get("fields",{}).get("synthetic",{}).get("booleanValue") is True,"Not a synthetic account")
        values={k:decode(v) for k,v in row["fields"].items() if k in ("locationId","locationIds","locations","role","status")}
        need(values.get("role")=="coach" and values.get("status")=="active","Unexpected signed-in staff scope")
        return values
    ids,rows=fixture(run,scope(staff("staging-coach-wrestling")),scope(staff("staging-outsider-coach")),"staging-coach-wrestling")
    log("read-only-preflight-passed",rollbackHosting=old,previousRules=old_rules,functionBefore="ABSENT",functionInventoryCount=len(original),packageSha256=sha(raw))
    # Prepare inactive single-file overlay before publishing anything.
    manifest={"applicationSha":APP,"hosting":{HOSTFILE:HOSTHASH}}
    version=helper.make_version(publisher,old,manifest,work,log)
    need(api.inventory(principal)==original and pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==old_rules,"Staging baseline drift")
    upload=api.request(principal,CF+PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    storage=helper.source_slot(upload);api.upload_gen2_source(upload,raw)
    need(api.inventory(principal)==original,"Function baseline drift before create")
    body={"name":TARGET,"environment":"GEN_2","buildConfig":{"runtime":"nodejs22","entryPoint":NAME,"source":{"storageSource":storage},"serviceAccount":f"projects/{PROJECT}/serviceAccounts/{BUILDER}"},
          "serviceConfig":{"serviceAccountEmail":RUNTIME,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,"maxInstanceCount":5,"maxInstanceRequestConcurrency":80,"ingressSettings":"ALLOW_ALL"},
          "labels":{"sandman-safety-handoff":"1506","sandman-source-sha":APP}}
    log("creating-single-function")
    op=api.request(principal,CF+PARENT+"/functions?functionId="+NAME,"POST",body)
    log("operation",operation=op["name"]);api.wait_operation(principal,op["name"],TARGET)
    row=api.request(principal,CF+TARGET); service=row["serviceConfig"];build=row["buildConfig"]
    need(row["name"]==TARGET and row["environment"]=="GEN_2" and row["state"]=="ACTIVE" and not row.get("eventTrigger") and build["entryPoint"]==NAME and build["runtime"]=="nodejs22" and service["serviceAccountEmail"]==RUNTIME and build["serviceAccount"]==f"projects/{PROJECT}/serviceAccounts/{BUILDER}","Unexpected deployed callable")
    after=api.inventory(principal);need(set(after)==set(original)|{TARGET} and all(after[k]==v for k,v in original.items()),"Unexpected Function inventory change")
    need(service["service"] in {PARENT+"/services/getcoachsafetyprofile","projects/991554514268/locations/us-central1/services/getcoachsafetyprofile"},"Unexpected new Cloud Run service")
    # Same transport as existing Firebase-auth callables, applied only to the new revision.
    ready.require_permissions(publisher,RUN+":testIamPermissions",{"run.services.get","run.services.update","run.services.setIamPolicy"})
    before=api.request(publisher,RUN)
    need(before.get("latestReadyRevision","").rsplit("/",1)[-1]==service["revision"] and before.get("ingress")=="INGRESS_TRAFFIC_ALL","Unexpected new service revision")
    if not before.get("invokerIamDisabled",False):
        subprocess.run(["gcloud","run","services","update","getcoachsafetyprofile","--project="+PROJECT,"--region=us-central1","--no-invoker-iam-check","--quiet"],env={**os.environ,"CLOUDSDK_AUTH_ACCESS_TOKEN":publisher},check=True,stdout=subprocess.DEVNULL)
    reachable=api.request(publisher,RUN)
    need(reachable.get("invokerIamDisabled") is True and reachable.get("latestReadyRevision")==before.get("latestReadyRevision") and reachable.get("ingress")==before.get("ingress"),"New callable transport mismatch")
    # Confirm stored source matches the offline build before exposing the UI.
    src=build["sourceProvenance"]["resolvedStorageSource"]
    archive=helper.capture_archive_at((principal,publisher),CF+TARGET,src)
    need(helper.archive_files(archive)==helper.archive_files(raw),"Deployed source archive mismatch")
    log("new-callable-verified",revision=service["revision"])
    def browser():
        need(pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==old_rules,"Hosting or Rules changed before publish")
        helper.publish_hosting(publisher,old["release"],version)
        verify_public(HOSTHASH)
        subprocess.run(["node",str(HERE/"stage_browser.mjs")],env={**os.environ,"SAFETY_FIXTURE_IDS":json.dumps(ids)},check=True)
        log("signed-in-browser-passed")
    try:
        run_accept(transport,publisher,ids,rows,session,browser,log)
        final=api.inventory(principal)
        need(set(final)==set(original)|{TARGET} and all(final[k]==v for k,v in original.items()),"Unrelated function changed")
        need(helper.rules_ptr(publisher)==old_rules and pre.current_hosting(publisher)["version"]==version,"Unrelated rules or Hosting changed")
        log("PASS_STAGING_ONLY",productionTouched=False,hosting=version,rollbackVersion=old["version"])
    except BaseException:
        latest=pre.current_hosting(publisher)
        if latest["version"]==version:
            helper.publish_hosting(publisher,latest["release"],old["version"])
            verify_public(BASELINES["/coaches/safety/safety.js"])
            log("hosting-rollback-verified",retainedNewCallable=NAME)
        log("STOP_NO_RETRY",productionTouched=False)
        raise

if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="package":
        guard(os.environ); work=Path(sys.argv[2]); raw=package(work);(work/"source.zip").write_bytes(raw)
    elif len(sys.argv)==4 and sys.argv[1]=="install":
        install(Path(sys.argv[2]),Path(sys.argv[3]))
    else: raise SystemExit("Unexpected action")
