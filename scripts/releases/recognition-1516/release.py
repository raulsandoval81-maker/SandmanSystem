"""Explicitly approved staging-only Recognition 1516 overlay. No application data writes."""
import hashlib, importlib, json, os, re, subprocess, sys, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler
from copy import deepcopy

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
MANIFEST=json.loads((HERE/"manifest.json").read_text())
P="sandman-combat-staging"
ORIGIN=f"https://{P}.web.app"
REPO="raulsandoval81-maker/SandmanSystem"
WORKFLOW=REPO+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
ACTION="recognition-1516-stage"
APPROVAL="STAGE_RECOGNITION_1516_READ_ONLY"
NAME="testRecognitionQueue"
PARENT=f"projects/{P}/locations/us-central1"
TARGET=PARENT+"/functions/"+NAME
CF="https://cloudfunctions.googleapis.com/v2/"
RUN="https://run.googleapis.com/v2/"+PARENT+"/services/testrecognitionqueue"
CALL=f"https://us-central1-{P}.cloudfunctions.net/{NAME}"
ROUTE="/testRecognitionQueue"
REWRITE={"glob":ROUTE,"function":NAME,"functionRegion":"us-central1"}
RUNTIME=f"sandman-billing-runtime@{P}.iam.gserviceaccount.com"
BUILDER=f"sandman-practice-build@{P}.iam.gserviceaccount.com"
DEPLOYER=f"sandman-practice-deployer@{P}.iam.gserviceaccount.com"
BASELINES={
 "/coaches/ceremonies/certificates/queue.js":"994ae6ddeb0cc8b5a6ea4fc129e95eb309ef870a52e0fa4fc4fca4557d045de6",
 "/coaches/ceremonies/certificates/queue.html":"e38c8679f9fe87903bad65d7d9ed34094522830083f39d3a65f535b89e86d6ac",
 "/coaches/progression/queue.js":"4d34676c8adbb641374412bbe3ebe423e86c15fe27054ef9c524da51730fb157",
 "/coaches/recognition/index.html":"5229e81ce363c2a5e48b45fb9283f9f496c5fe0f7c969401cfe6b6999227ae0d",
 "/coaches/recognition/recognition.js":"7089b63393182259e304ae52d5df9cc5ff1acc72d9f8a0f91ea1a65d5a19b43c",
 "/assets/js/scoped-coach-athletes.js":"c47537edfb9acd3c84c2e81aa0bbc120318b4c6886b9d3b11324f7ef3df2ff16",
 "/assets/js/coach-guard.js":"38a87b8c39cfcdc21785db706f25dcd30ff862fbaa123f4e82c9144c13f59898",
 "/assets/js/firebase-init.js":"3b723e8db7f8b5dede2e3580bd3681e40cccd2544491ad75d82becc03713a831",
 "/assets/js/runtime-environment.js":"8d167a01b3c0451427d4f3baf3734fad731579fec7e2931abe194f374456d8bb",
 "/coaches/progression/queue.html":"09b6c95d6ecfab9aa60aa4a727a7cbe05383b8fd770c030c25f121977aacf844",
 "/coaches/testing-history/":"d601fc5afa07188472da83eac2d2b278b2e93ef6f67a5bdf7b8c9821c5e94893"
}
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def guard(env):
    want={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":P,"CONFIRM_APPROVAL":APPROVAL,"RECOGNITION_PHASE":ACTION}
    need(all(env.get(k)==v for k,v in want.items()),"Wrong protected staging context")
def rewrite_config(base):
    need(isinstance(base,dict),"Missing Hosting config")
    config=deepcopy(base)
    rewrites=config.setdefault("rewrites",[])
    need(isinstance(rewrites,list) and not any(r.get("glob")==ROUTE or r.get("function")==NAME for r in rewrites),"Recognition rewrite already present; stop")
    rewrites.insert(0,deepcopy(REWRITE))
    return config
def pinned(path):
    raw=(ROOT/path).read_bytes()
    need(sha(raw)==(MANIFEST["source"]|MANIFEST["hosting"])[path],"Source drift: "+path)
    return raw
def package(work, dependencies=None):
    need(not work.exists(),"Use fresh package directory")
    work.mkdir(parents=True)
    for name in [*MANIFEST["source"],*MANIFEST["hosting"]]:
        out=work/name;out.parent.mkdir(parents=True,exist_ok=True);out.write_bytes(pinned(name))
    f=work/"functions"
    if dependencies:(f/"node_modules").symlink_to(dependencies,target_is_directory=True)
    else:subprocess.run(["npm","ci","--prefix",str(f),"--ignore-scripts","--no-audit","--no-fund"],check=True)
    subprocess.run([str(f/"node_modules/.bin/tsc"),"--target","ES2020","--module","commonjs","--strict","--esModuleInterop","--rootDir","src","--outDir","lib","src/modules/testRecognitionQueue.ts"],cwd=f,check=True)
    compiled={str(x.relative_to(f)):sha(x.read_bytes()) for x in (f/"lib").rglob("*.js")}
    need(compiled==MANIFEST["compiled"],"Unexpected compiled dependency closure")
    pkg=json.loads((f/"package.json").read_text());pkg["main"]="index.cjs";pkg["scripts"]={"gcp-build":""}
    (f/"package.json").write_text(json.dumps(pkg,sort_keys=True)+"\n")
    (f/"index.cjs").write_text("require('firebase-admin/app').initializeApp(); exports.testRecognitionQueue = require('./lib/modules/testRecognitionQueue.js').testRecognitionQueue;\n")
    subprocess.run(["node","-e","const x=require(process.argv[1]);if(Object.keys(x).join()!=='testRecognitionQueue'||!x.testRecognitionQueue.__endpoint?.httpsTrigger||x.testRecognitionQueue.__endpoint?.callableTrigger)process.exit(1)",str(f/"index.cjs")],check=True)
    with zipfile.ZipFile(work/"source.zip","w",zipfile.ZIP_DEFLATED) as z:
        for name in sorted([*compiled,"index.cjs","package.json","package-lock.json"]):
            info=zipfile.ZipInfo(name,(1980,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED
            z.writestr(info,(f/name).read_bytes())
    verify_package(work)
def verify_package(work):
    with zipfile.ZipFile(work/"source.zip") as z:
        need(set(z.namelist())==set(MANIFEST["compiled"])|{"index.cjs","package.json","package-lock.json"} and len(z.namelist())==len(set(z.namelist())),"Wrong isolated archive")
        for name,digest in MANIFEST["compiled"].items():need(sha(z.read(name))==digest,"Compiled archive drift")
        need(z.read("index.cjs")==b"require('firebase-admin/app').initializeApp(); exports.testRecognitionQueue = require('./lib/modules/testRecognitionQueue.js').testRecognitionQueue;\n","Wrong archive entry")
        need(sha(z.read("package-lock.json"))==MANIFEST["source"]["functions/package-lock.json"],"Lockfile drift")
        pkg=json.loads(pinned("functions/package.json"));pkg["main"]="index.cjs";pkg["scripts"]={"gcp-build":""}
        need(json.loads(z.read("package.json"))==pkg,"Package drift")
    for path,digest in MANIFEST["hosting"].items():need(sha((work/path).read_bytes())==digest,"Hosting package drift")
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
def http(url):
    need(url.startswith(ORIGIN+"/") or url==CALL,"Non-staging public fetch")
    try:
        with build_opener(NoRedirect()).open(Request(url,headers={"Cache-Control":"no-cache"}),timeout=30) as r:return r.status,r.read()
    except HTTPError as e:return e.code,e.read()
def verify_public(expected):
    status,raw=http(ORIGIN+"/staging-environment.json")
    marker=json.loads(raw);need(status==200 and marker.get("projectId")==P and marker.get("syntheticDataOnly") is True,"Wrong staging host")
    for path,digest in expected.items():
        status,raw=http(ORIGIN+path+"?release=recognition1516")
        need(status==200 and sha(raw)==digest,"Unexpected staging asset "+path)
def deny(url):
    code,raw=http(url)
    need(code==401 and json.loads(raw)=={"ok":False,"error":"Authentication required."},"Unauthenticated recognition read was not denied")
def make_version(helper,token,old,work,log):
    api,pre=helper.api,helper.pre
    old_config=api.request(token,helper.HOSTING+old["version"])["config"]
    base=api.manifest(token,old["version"])
    need(api.sha(json.dumps(old_config,sort_keys=True).encode())==old["configSha256"] and api.sha(json.dumps(base,sort_keys=True).encode())==old["inventorySha256"],"Hosting baseline drift")
    targets={"/"+p.removeprefix("public/") for p in MANIFEST["hosting"]}
    need(targets<=base.keys() and ROUTE not in base and ROUTE+"/index.html" not in base,"Unexpected Hosting path inventory")
    config=rewrite_config(old_config)
    result,blobs=helper.overlay(base,MANIFEST,work)
    need(set(result)==set(base) and all(result[k]==base[k] for k in base if k not in targets),"Unrelated Hosting change")
    version=api.request(token,helper.HOSTING+helper.SITE+"/versions","POST",{"config":config})["name"]
    need(re.fullmatch(re.escape(helper.SITE)+r"/versions/[A-Za-z0-9_-]+",version),"Unexpected staging version")
    endpoint="https://upload-firebasehosting.googleapis.com/upload/"+version+"/files"
    rows=sorted(result.items());needed=set()
    for n in range(0,len(rows),900):
        upload=api.request(token,helper.HOSTING+version+":populateFiles","POST",{"files":dict(rows[n:n+900])})
        required=set(upload.get("uploadRequiredHashes",[]))
        need(required<=blobs.keys() and (not required or upload["uploadUrl"]==endpoint),"Unapproved file upload")
        needed.update(required)
    for digest in sorted(needed):api.request(token,endpoint+"/"+digest,"POST",blobs[digest],binary=True)
    row=api.request(token,helper.HOSTING+version+"?updateMask=status","PATCH",{"status":"FINALIZED"})
    need(row["status"]=="FINALIZED" and row["config"]==config and api.manifest(token,version)==result,"Unexpected finalized Hosting")
    log("prepared-hosting",version=version,rollback=old["version"])
    return version
def install(work,receipt):
    guard(os.environ);verify_package(work)
    sys.path.insert(0,str(ROOT/"scripts/releases/honor-1129"))
    helper=importlib.import_module("release-staging-install")
    pre,api,ready=helper.pre,helper.api,helper.ready
    need(helper.SITE=="sites/"+P and ready.P==P,"Helper target mismatch")
    transport=pre.transport
    def log(event,**data):
        with receipt.open("a") as f:f.write(json.dumps({"event":event,"project":P,**data},sort_keys=True)+"\n")
        print(event,flush=True)
    principal=ready.account_guard(DEPLOYER)
    publisher=os.environ.get("RECOGNITION_PUBLISHER_TOKEN","")
    need(bool(publisher),"No protected staging publisher")
    ready.require_permissions(principal,ready.PROJECT_IAM,{"cloudfunctions.functions.create","cloudfunctions.functions.get","cloudfunctions.functions.list","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    for identity in (RUNTIME,BUILDER):ready.require_permissions(principal,f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions",{"iam.serviceAccounts.actAs"})
    ready.require_permissions(publisher,ready.PROJECT_IAM,{"run.services.get","run.services.update","run.services.setIamPolicy","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.releases.get"})
    need(any({"cloudfunctions.functions.sourceCodeGet"}<=api.permission_probe(t,ready.PROJECT_IAM,{"cloudfunctions.functions.sourceCodeGet"}) for t in (principal,publisher)),"Source verification unavailable")
    original=api.inventory(principal);need(original and TARGET not in original,"Target exists or inventory unavailable")
    def absent():
        need(transport.call(CF+TARGET,token=principal)[0]==404 and transport.call("https://cloudfunctions.googleapis.com/v1/"+TARGET,token=principal)[0]==404 and transport.call(RUN,token=publisher)[0]==404,"Recognition function/service already exists")
    absent();old=pre.current_hosting(publisher);rules=helper.rules_ptr(publisher)
    verify_public(BASELINES)
    need(http(ORIGIN+ROUTE)[0]==404 and http(CALL)[0]==404,"Preexisting recognition route")
    base_config=api.request(publisher,helper.HOSTING+old["version"])["config"];rewrite_config(base_config)
    subprocess.run(["node",str(HERE/"stage-browser.mjs"),"--preflight"],check=True)
    log("read-only-preflight-passed",rollback=old,rulePointer=rules,functions=len(original))
    raw=(work/"source.zip").read_bytes()
    upload=api.request(principal,CF+PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    slot=helper.source_slot(upload);api.upload_gen2_source(upload,raw)
    need(api.inventory(principal)==original and pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==rules,"Staging drift before create")
    absent()
    body={"name":TARGET,"environment":"GEN_2","buildConfig":{"runtime":"nodejs22","entryPoint":NAME,"source":{"storageSource":slot},"serviceAccount":f"projects/{P}/serviceAccounts/{BUILDER}"},"serviceConfig":{"serviceAccountEmail":RUNTIME,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,"maxInstanceCount":10,"maxInstanceRequestConcurrency":80,"ingressSettings":"ALLOW_ALL"},"labels":{"sandman-recognition":"1516"}}
    op=api.request(principal,CF+PARENT+"/functions?functionId="+NAME,"POST",body)
    log("creating-isolated-http-function",operation=op["name"])
    api.wait_operation(principal,op["name"],TARGET)
    row=api.request(principal,CF+TARGET);b=row["buildConfig"];s=row["serviceConfig"]
    need(row["name"]==TARGET and row["environment"]=="GEN_2" and row["state"]=="ACTIVE" and not row.get("eventTrigger") and b["entryPoint"]==NAME and b["runtime"]=="nodejs22" and b["serviceAccount"]==f"projects/{P}/serviceAccounts/{BUILDER}" and s["serviceAccountEmail"]==RUNTIME,"Wrong function configuration")
    need(s["service"] in {PARENT+"/services/testrecognitionqueue","projects/991554514268/locations/us-central1/services/testrecognitionqueue"},"Wrong service")
    after=api.inventory(principal)
    need(set(after)==set(original)|{TARGET} and all(after[k]==v for k,v in original.items()),"Unrelated Function inventory drift")
    archive=helper.capture_archive_at((principal,publisher),CF+TARGET,b["sourceProvenance"]["resolvedStorageSource"])
    need(helper.archive_files(archive)==helper.archive_files(raw),"Deployed source differs")
    ready.require_permissions(publisher,RUN+":testIamPermissions",{"run.services.get","run.services.update","run.services.setIamPolicy"})
    before=api.request(publisher,RUN)
    need(before.get("latestReadyRevision","").rsplit("/",1)[-1]==s["revision"],"Wrong service revision")
    if not before.get("invokerIamDisabled",False):
        subprocess.run(["gcloud","run","services","update","testrecognitionqueue","--project="+P,"--region=us-central1","--no-invoker-iam-check","--quiet"],env={**os.environ,"CLOUDSDK_AUTH_ACCESS_TOKEN":publisher},check=True,stdout=subprocess.DEVNULL)
    service=api.request(publisher,RUN)
    need(service.get("invokerIamDisabled") is True and service.get("latestReadyRevision")==before.get("latestReadyRevision"),"Service transport mismatch")
    deny(CALL);log("function-auth-verified",revision=s["revision"])
    need(pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==rules,"Staging drift before preparing Hosting")
    verify_public(BASELINES)
    version=make_version(helper,publisher,old,work,log)
    expected={**BASELINES,**{"/"+p.removeprefix("public/"):h for p,h in MANIFEST["hosting"].items()}}
    try:
        need(pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==rules,"Staging drift before publishing")
        helper.publish_hosting(publisher,old["release"],version)
        verify_public(expected);deny(ORIGIN+ROUTE)
        subprocess.run(["node",str(HERE/"stage-browser.mjs")],check=True)
        final=api.inventory(principal)
        need(set(final)==set(original)|{TARGET} and all(final[k]==v for k,v in original.items()) and helper.rules_ptr(publisher)==rules and pre.current_hosting(publisher)["version"]==version,"Unexpected final staging drift")
        log("PASS_RECOGNITION_STAGING_ONLY",hosting=version,rollback=old["version"],recordsWritten=0,productionTouched=False)
    except BaseException:
        latest=pre.current_hosting(publisher)
        if latest["version"]==version:
            helper.publish_hosting(publisher,latest["release"],old["version"])
            verify_public(BASELINES);log("hosting-rollback-verified",retainedNewHttpFunction=NAME)
        log("STOP_NO_RETRY",productionTouched=False)
        raise
if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="package":package(Path(sys.argv[2]).resolve())
    elif len(sys.argv)==4 and sys.argv[1]=="install":install(Path(sys.argv[2]).resolve(),Path(sys.argv[3]).resolve())
    else:raise SystemExit("Unexpected action")
