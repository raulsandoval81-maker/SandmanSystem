"""Protected stage-only installer for reviewed #1510. No rules, unrelated function, or production writes."""
import base64,hashlib,importlib,io,json,os,re,subprocess,sys,time,zipfile
from pathlib import Path
from urllib.parse import urlencode
from urllib.error import HTTPError
from urllib.request import Request,build_opener,HTTPRedirectHandler

PROJECT="sandman-combat-staging"
REPO="raulsandoval81-maker/SandmanSystem"
APP="1710ca1df95eccbe6178de3bdc5d46116980cf5b"
BASE=APP
ACTION="facility-safety-1510-stage"
ORIGIN=f"https://{PROJECT}.web.app"
WORKFLOW=REPO+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
NAME="facilitySafety"
PARENT=f"projects/{PROJECT}/locations/us-central1"
TARGET=PARENT+"/functions/"+NAME
CF="https://cloudfunctions.googleapis.com/v2/"
RUN="https://run.googleapis.com/v2/"+PARENT+"/services/facilitysafety"
CALL=f"https://us-central1-{PROJECT}.cloudfunctions.net/{NAME}"
RULES="https://firebaserules.googleapis.com/v1/"
RUNTIME=f"sandman-billing-runtime@{PROJECT}.iam.gserviceaccount.com"
BUILDER=f"sandman-practice-build@{PROJECT}.iam.gserviceaccount.com"
DEPLOYER=f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com"
DB=f"projects/{PROJECT}/databases/(default)/documents"
DOCS="https://firestore.googleapis.com/v1/"+DB
SY="santa-ynez-valley"
LP="lompoc"
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
COACH="public/coaches/safety/facility.html"
MANAGER="public/management/logistics/index.html"
JS="public/assets/js/facility-safety.js"
CSS="public/assets/css/facility-safety.css"
BASELINES={
 "/coaches/safety/facility.html":"c382fa0b9162f2f8ab9edcc40ebbb73d6d2c12d8691c2303d22f4db82c58e904",
 "/management/logistics/index.html":"05916177bfd18c044378b9e1cb15fc598847f2a8a426a5b47c72c67ef88a5189",
 "/assets/js/facility-safety.js":None,
 "/assets/css/facility-safety.css":None,
 "/assets/js/firebase-init.js":"3b723e8db7f8b5dede2e3580bd3681e40cccd2544491ad75d82becc03713a831",
 "/coaches/safety/safety.css":"f58ff92c73fd9dbb8572651fc82effe2b30df6156ab97539d0fea63c4e5c32b9",
 "/management/logistics/logistics.js":"bb475d84d1d07185f16f751da37aeeb4849a91ff160ed892ba99eb8a5d7723c2",
 "/management/shared/management-shell.js":"db60f3309cf6277675886d3c137653a101be4381f2d8aff882eb527e8bb00b1e"
}
# Pinned source hashes filled by exact git export of reviewed merge.
SOURCE={'functions/package.json': '0c09f17ea6e7fc8359b4a53829430afb6f614824810a2aa596b64d2802109e4e', 'functions/package-lock.json': 'a21380a189e6f11b1bda3c9ca493374f5145f2280107bd9342802405eab5f0d3', 'functions/src/modules/facilitySafety.ts': '8ca8e98e632d86f8fcd941042c753f1b4858b1385fe5dcbd86fcb155b6a812fc', 'functions/src/services/staffAuthorization.ts': '980586845669c98237da23f2ddfc76a7a18bd6f8e3d862560474ff912b849553', 'functions/src/modules/gatekeeper/appointment/appointmentLocations.ts': 'cc1a00c9eff1f71436de81b3f380028925812ed70d0eadcf4c3bc886f08447bc', 'functions/src/modules/gatekeeper/appointment/appointmentTypes.ts': '4c40e2b8f6280bd75bd3e30ffdca2dbd3608ea284c2bbdd8b008792d79f03496', 'functions/tests/facilitySafety.emulator.cjs': '370851a1e08c923acbe1f6e9ff15b3e751cb1a32bf923946e7bcb9d387d8389b', 'public/coaches/safety/facility.html': '1485e9fc7588ec553c62af0590b7006c7ce698cc0fa86e8eaff2c90e2f10650f', 'public/management/logistics/index.html': 'db269a98762610f9fcb53265b796f10bdbc9df697642b8fbebb052936cac8047', 'public/assets/js/facility-safety.js': 'f58f49680e7586bff63551a7e5f80cb80cf5d59c3318c11b5ca18590de3ee4b6', 'public/assets/css/facility-safety.css': 'b871c2447153c2bd1f29d0125b814812638204b961b443c1998064147ae165cf'}
COMPILED={'lib/modules/facilitySafety.js': '23b3e012b63ade3cf39ff30e70aed2853b56be14f09ef19f77761e587c16ccfc', 'lib/services/staffAuthorization.js': '170043600a3e7aa0552fae83211879650e39e2807391f0427fc561e9281df412', 'lib/modules/gatekeeper/appointment/appointmentLocations.js': 'afc3002fce51477b72e593e0ec9f7c3dfebec68ad1ef6ae76d95d76abe9de0f4', 'lib/modules/gatekeeper/appointment/appointmentTypes.js': 'd43aa81f5bc89faa359e0f97c814ba25155591ff078fbb9bfd40f8c7c9683230'}
HOSTING={'public/coaches/safety/facility.html': '3997842c4a4640f33004e82b67a61058d55b3f03088ecef748e3314739f89373', 'public/management/logistics/index.html': '4f426a154d127b8dd629eb21a736a23d718e35f6946d8de5065dabd8ccce3209', 'public/assets/js/facility-safety.js': 'f58f49680e7586bff63551a7e5f80cb80cf5d59c3318c11b5ca18590de3ee4b6', 'public/assets/css/facility-safety.css': 'b871c2447153c2bd1f29d0125b814812638204b961b443c1998064147ae165cf'}
def need(ok,why):
    if not ok: raise RuntimeError(why)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def pinned(path):
    raw=subprocess.check_output(["git","show",APP+":"+path],cwd=ROOT)
    need(sha(raw)==SOURCE[path],"Reviewed source drift: "+path)
    return raw
def guard(env):
    wanted={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"FACILITY_PHASE":ACTION}
    need(all(env.get(k)==v for k,v in wanted.items()),"Wrong protected stage context")
    run=env.get("GITHUB_RUN_ID","")
    need(re.fullmatch(r"[1-9][0-9]{5,18}",run),"Invalid synthetic run")
    return run
def once(s,old,new):
    need(s.count(old)==1,"Stage baseline insertion mismatch")
    return s.replace(old,new,1)
def overlay(coach,manager):
    baseC=(HERE/"baseline/facility.html").read_bytes()
    baseM=(HERE/"baseline/logistics.html").read_bytes()
    need(sha(baseC)==BASELINES["/coaches/safety/facility.html"] and sha(baseM)==BASELINES["/management/logistics/index.html"],"Stage baseline drift")
    c,m=baseC.decode(),baseM.decode()
    coach=coach.decode();manager=manager.decode()
    selector=re.search(r'  <section class="panel facility-selector".*?</section>',coach,re.S).group()
    selector=selector.replace('class="panel facility-selector"','class="card facility-selector"')
    c=once(c,'  <section class="grid">',selector+'\n  <section class="grid">')
    for label in ["Facility Address","First Aid Kit","AED Location","Emergency Exits","Nearest Hospital","Coach Emergency Contacts"]:
        old=re.search(r'    <article class="card">\s*<h2>'+label+r'</h2>.*?</article>',c,re.S).group()
        new=re.search(r'    <article class="card facility-field"><h2>'+label+r'</h2>.*?</article>',coach,re.S).group()
        # Retain the existing evacuation reminder, not the placeholder.
        if label=="Emergency Exits": new=new.replace("</article>","<p>Coach should account for all athletes after exiting.</p></article>")
        c=once(c,old,new)
    form=re.search(r'    <section class="notice-panel facility-editor".*?</section>',manager,re.S).group()
    m=once(m,"  </main>",form+"\n  </main>")
    for key,s in [(COACH,c),(MANAGER,m)]:
        s=once(s,"</head>",'  <link rel="stylesheet" href="/assets/css/facility-safety.css?v=1">\n</head>')
        s=once(s,"</body>",'<script type="module" src="/assets/js/facility-safety.js?v=1"></script>\n</body>')
        if key==COACH:c=s
        else:m=s
    return {COACH:c.encode(),MANAGER:m.encode()}
def package(work,local_dependencies=None):
    need(not work.exists(),"Fresh stage work directory required")
    work.mkdir(parents=True)
    for name in SOURCE:
        p=work/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(pinned(name))
    for path,raw in overlay((work/COACH).read_bytes(),(work/MANAGER).read_bytes()).items():(work/path).write_bytes(raw)
    for path,digest in HOSTING.items():need(sha((work/path).read_bytes())==digest,"Stage overlay drift")
    f=work/"functions"
    if local_dependencies:(f/"node_modules").symlink_to(local_dependencies,target_is_directory=True)
    else:subprocess.run(["npm","ci","--prefix",str(f),"--ignore-scripts","--no-audit","--no-fund"],check=True)
    subprocess.run([str(f/"node_modules/.bin/tsc"),"--target","ES2020","--module","commonjs","--strict","--esModuleInterop","--rootDir","src","--outDir","lib","src/modules/facilitySafety.ts"],cwd=f,check=True)
    for path,digest in COMPILED.items():need(sha((f/path).read_bytes())==digest,"Compiled module drift: "+path)
    pkg=json.loads((f/"package.json").read_text());pkg["main"]="index.cjs";pkg["scripts"]={"gcp-build":""}
    (f/"package.json").write_text(json.dumps(pkg,sort_keys=True)+"\n")
    (f/"index.cjs").write_text("exports.facilitySafety = require('./lib/modules/facilitySafety.js').facilitySafety;\n")
    subprocess.run(["node","-e","const x=require(process.argv[1]);if(Object.keys(x).join()!=='facilitySafety'||!x.facilitySafety.__endpoint?.callableTrigger)process.exit(1)",str(f/"index.cjs")],check=True)
    archive=io.BytesIO()
    with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED) as z:
        for path in sorted([*COMPILED,"index.cjs","package.json","package-lock.json"]):z.writestr(path,(f/path).read_bytes())
    return archive.getvalue()
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None
def public(path):
    need(path in {*BASELINES,"/staging-environment.json","/assets/js/runtime-environment.js"},"Unknown public path")
    req=Request(ORIGIN+path+"?release=facility1510",headers={"Cache-Control":"no-cache"})
    try:
        with build_opener(NoRedirect()).open(req,timeout=30) as r:return r.status,r.read()
    except HTTPError as e:
        if e.code==404:return 404,b""
        raise
def verify_public(expected):
    code,raw=public("/staging-environment.json")
    marker=json.loads(raw)
    need(code==200 and marker.get("projectId")==PROJECT and marker.get("syntheticDataOnly") is True,"Wrong staging host")
    for path,digest in expected.items():
        code,raw=public(path)
        need((code==404 if digest is None else code==200 and sha(raw)==digest),"Unexpected staging asset: "+path)
def fixture_details(run):
    need(re.fullmatch(r"[1-9][0-9]{5,18}",run),"Invalid fixture marker")
    return {"address":"SYNTHETIC STAGING ONLY "+run,"firstAid":"Synthetic first aid "+run,"aed":"","exits":"","hospital":"","contacts":""}
def verify_owned(row,run,manager):
    fields=row.get("fields",{})
    detail=fields.get("details",{}).get("mapValue",{}).get("fields",{})
    need(row.get("name")==DB+"/facility_safety/"+SY and row.get("updateTime") and
        set(fields)=={"locationId","details","revision","reviewedAt","reviewedBy"} and
        fields.get("locationId")=={"stringValue":SY} and fields.get("revision")=={"integerValue":"1"} and
        fields.get("reviewedBy")=={"stringValue":manager} and fields.get("reviewedAt",{}).get("timestampValue") and
        detail=={k:{"stringValue":v} for k,v in fixture_details(run).items()},"Facility record is not the exact synthetic write; refuse deletion")
    return row["updateTime"]
def fixture_roles(manifest,password):
    # The protected P0 registry owns fixture identities. Do not copy a test-only
    # Management UID into the installer. The actual staff record, role, location
    # and synthetic Firebase Auth claim are still independently checked below.
    need(isinstance(password,str) and len(password)>=12,"Protected synthetic fixture password unavailable")
    cfg=manifest.get("roles",{})
    need(isinstance(cfg,dict),"Missing protected staging fixture roles")
    roles={"management":cfg.get("management",{}),"coach":cfg.get("coach",{}),"outsider":{"uid":"staging-outsider-coach","email":"coach.outsider@example.invalid"},"athlete":cfg.get("athlete",{})}
    for role,entry in roles.items():
        need(isinstance(entry,dict) and isinstance(entry.get("uid"),str) and isinstance(entry.get("email"),str)
            and re.fullmatch(r"staging-[A-Za-z0-9_-]{1,120}",entry["uid"])
            and re.fullmatch(r"[-+.\w]+@example\.(?:com|org|net|invalid)",entry["email"]), "Missing or invalid protected synthetic "+role+" fixture")
    need(roles["coach"]["uid"]=="staging-coach-wrestling","Unexpected established Coach fixture")
    need(len({r["uid"] for r in roles.values()})==4 and len({r["email"].lower() for r in roles.values()})==4,"Duplicate fixture identities")
    return roles
def scoped_fixture(transport,publisher):
    password=os.environ.get("P0_STAGING_PASSWORD","")
    roles=fixture_roles(json.loads(os.environ.get("P0_STAGING_FIXTURES","{}")),password)
    code,raw=public("/assets/js/runtime-environment.js")
    runtime=raw.decode();match=re.search(r'runtimeFirebaseConfig\s*=\s*Object\.freeze\((\{[\s\S]*?\})\)',runtime)
    need(code==200 and match and re.search(r'runtimeEnvironment\s*=\s*"staging"',runtime),"Staging Firebase config missing")
    web=json.loads(match.group(1));need(web.get("projectId")==PROJECT and web.get("apiKey"),"Wrong Firebase config")
    def staff(role):
        c,row=transport.call(DOCS+"/staff/"+roles[role]["uid"],token=publisher)
        f=row.get("fields",{})
        need(c==200 and f.get("synthetic",{}).get("booleanValue") is True and f.get("status")=={"stringValue":"active"},"Non-synthetic or inactive staff")
        expected="coach" if role in ("coach","outsider") else "management"
        need(f.get("role")=={"stringValue":expected},"Unexpected role")
        out=set()
        for key in ("locationIds","locations","locationId"):
            v=f.get(key,{})
            if "stringValue" in v:out.add(v["stringValue"])
            for item in v.get("arrayValue",{}).get("values",[]):
                if "stringValue" in item:out.add(item["stringValue"])
        return out
    scopes={k:staff(k) for k in ("management","coach","outsider")}
    need(SY in scopes["management"] and SY in scopes["coach"] and SY not in scopes["outsider"],"Fixture scope cannot prove authorized and denied host")
    url="https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?"+urlencode({"key":web["apiKey"]})
    tokens={}
    for role,r in roles.items():
        need(re.fullmatch(r"staging-[A-Za-z0-9_-]{1,120}",r.get("uid","")) and re.fullmatch(r"[-+.\w]+@example\.(?:com|org|net|invalid)",r.get("email","")),"Not a synthetic fixture")
        c,data=transport.call(url,{"email":r["email"],"password":password,"returnSecureToken":True},headers={"Referer":ORIGIN+"/"})
        need(c==200 and data.get("localId")==r["uid"],"Synthetic sign-in failed")
        token=data["idToken"]; part=token.split(".")[1]
        claims=json.loads(base64.urlsafe_b64decode(part+"="*(-len(part)%4)))
        need(claims.get("sub")==r["uid"] and claims.get("aud")==PROJECT and claims.get("iss")==f"https://securetoken.google.com/{PROJECT}" and claims.get("synthetic") is True and claims.get("environment")=="staging","Unexpected fixture claims")
        tokens[role]=token
    return roles,scopes,tokens
def rules_proof(helper,publisher,ptr,work,log):
    need(re.fullmatch(re.escape(f"projects/{PROJECT}/rulesets/")+r"[A-Za-z0-9_-]+",ptr),"Wrong staging rule set")
    rows=helper.api.request(publisher,RULES+ptr)["source"]["files"]
    need(len(rows)==1 and rows[0]["name"]=="firestore.rules","Unexpected rules source")
    rule=work/"active.firestore.rules";rule.write_text(rows[0]["content"])
    # Only demo project, isolated loopback, no cloud credentials supplied to test process.
    jar=Path(os.environ["FACILITY_EMULATOR_JAR"]);need(jar.is_file(),"Missing emulator")
    with (work/"rules-emulator.log").open("w") as output:
        proc=subprocess.Popen(["java","-Xmx512m","-jar",str(jar),"--host","127.0.0.1","--port","8797","--project_id","demo-sandman-facility","--single_project_mode","true","--rules",str(rule)],stdout=output,stderr=subprocess.STDOUT)
        try:
            for _ in range(40):
                need(proc.poll() is None,"Local rules emulator stopped")
                try:
                    with build_opener(NoRedirect()).open("http://127.0.0.1:8797/",timeout=1):break
                except OSError:time.sleep(1)
            else:raise RuntimeError("Local emulator not ready")
            env={"PATH":os.environ["PATH"],"HOME":os.environ["HOME"],"FIRESTORE_EMULATOR_HOST":"127.0.0.1:8797","GCLOUD_PROJECT":"demo-sandman-facility"}
            subprocess.run(["node",str(work/"functions/tests/facilitySafety.emulator.cjs")],env=env,check=True)
        finally:
            proc.terminate();proc.wait(timeout=15)
    need(helper.rules_ptr(publisher)==ptr,"Rules changed during proof")
    log("actual-staging-rules-proof-passed",rulesSha256=sha(rule.read_bytes()))
def verify_package(work):
    raw=(work/"source.zip").read_bytes()
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(len(z.namelist())==len(set(z.namelist())) and set(z.namelist())==set(COMPILED)|{"package.json","package-lock.json","index.cjs"},"Unexpected source archive scope")
        for p,h in COMPILED.items():need(sha(z.read(p))==h,"Source archive drift")
        need(sha(z.read("package-lock.json"))==SOURCE["functions/package-lock.json"],"Lockfile drift")
        pkg=json.loads(pinned("functions/package.json"));pkg["main"]="index.cjs";pkg["scripts"]={"gcp-build":""}
        need(json.loads(z.read("package.json"))==pkg and z.read("index.cjs")==b"exports.facilitySafety = require('./lib/modules/facilitySafety.js').facilitySafety;\n","Unexpected package entry point")
    for path,digest in HOSTING.items():need(sha((work/path).read_bytes())==digest,"Hosting candidate drift")
    need(sha((work/"functions/tests/facilitySafety.emulator.cjs").read_bytes())==SOURCE["functions/tests/facilitySafety.emulator.cjs"],"Rules test drift")
    return raw
def run_accept(transport,publisher,run,roles,scopes,tokens,browser,log):
    def read(location):
        need(location in (SY,LP),"Unexpected fixture location")
        code,row=transport.call(DOCS+"/facility_safety/"+location,token=publisher)
        need(code in (200,404),"Facility fixture preflight read failed")
        return row if code==200 else None
    def call(token,action,location=None,extra=None,expected=200):
        body={"action":action,**({"locationId":location} if location else {}),**(extra or {})}
        code,res=transport.call(CALL,{"data":body},token,{"Origin":ORIGIN})
        need(code==expected,"Unexpected callable acceptance HTTP: "+str(code))
        return res.get("result")
    need(read(SY) is None and read(LP) is None,"Existing facility record: stop without overwrite")
    for token,wanted in [(None,401),(tokens["outsider"],403),(tokens["athlete"],403)]:
        call(token,"get",SY,expected=wanted)
    for role in ("coach","management"):
        r=call(tokens[role],"get",SY)
        need(r.get("locationId")==SY and r.get("revision")==0 and r.get("reviewedAt") is None and set(r.get("details",{}))==set(fixture_details(run)) and not any(r["details"].values()),"Expected unconfigured facility")
    payload={"revision":0,"confirmed":True,"details":fixture_details(run)}
    call(tokens["coach"],"save",SY,payload,expected=403)
    call(tokens["outsider"],"save",SY,payload,expected=403)
    if LP not in scopes["coach"]:call(tokens["coach"],"get",LP,expected=403)
    else:need(call(tokens["coach"],"get",LP).get("revision")==0,"Unexpected other location")
    need(read(SY) is None and read(LP) is None,"Denied requests changed records")
    try:
        browser()
        row=read(SY);need(row is not None,"Management browser did not create fixture")
        verify_owned(row,run,roles["management"]["uid"])
        r=call(tokens["coach"],"get",SY)
        need(r.get("locationId")==SY and r.get("revision")==1 and r.get("details")==fixture_details(run) and r.get("reviewedAt") and r.get("canEdit") is False,"Coach readback differs")
        # An exact stale edit is rejected; do not issue a second valid write.
        call(tokens["management"],"save",SY,payload,expected=409)
        need(read(LP) is None,"Other location was changed")
        log("synthetic-management-coach-passed")
    finally:
        row=read(SY)
        if row is None:
            # A timed-out callable could commit late. Never resubmit.
            time.sleep(65);row=read(SY)
        if row is not None:
            stamp=verify_owned(row,run,roles["management"]["uid"])
            code,_=transport.call(DOCS+":commit",{"writes":[{"delete":DB+"/facility_safety/"+SY,"currentDocument":{"updateTime":stamp}}]},publisher)
            need(code==200,"Exact synthetic cleanup failed")
        need(read(SY) is None and read(LP) is None,"Synthetic cleanup readback failed")
        log("synthetic-cleanup-verified",temporaryFacilityRecords=1)
def install(work,receipt):
    run=guard(os.environ);raw=verify_package(work)
    sys.path.insert(0,str(ROOT/"scripts/releases/honor-1129"))
    helper=importlib.import_module("release-staging-install")
    pre,api,ready=helper.pre,helper.api,helper.ready
    transport=pre.transport
    def log(event,**kw):
        with receipt.open("a") as f:f.write(json.dumps({"event":event,"project":PROJECT,"application":APP,**kw},sort_keys=True)+"\n")
        print(event,flush=True)
    principal=ready.account_guard(DEPLOYER);publisher=os.environ.get("FACILITY_PUBLISHER_TOKEN","")
    need(bool(publisher),"Staging publisher token missing")
    ready.require_permissions(principal,ready.PROJECT_IAM,{"cloudfunctions.functions.create","cloudfunctions.functions.get","cloudfunctions.functions.list","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    for identity in (RUNTIME,BUILDER):ready.require_permissions(principal,f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions",{"iam.serviceAccounts.actAs"})
    ready.require_permissions(publisher,ready.PROJECT_IAM,{"run.services.get","run.services.update","run.services.setIamPolicy","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.releases.get","firebaserules.rulesets.get","datastore.entities.get","datastore.entities.delete"})
    need(any({"cloudfunctions.functions.sourceCodeGet"}<=api.permission_probe(t,ready.PROJECT_IAM,{"cloudfunctions.functions.sourceCodeGet"}) for t in (principal,publisher)),"Source readback unavailable")
    original=api.inventory(principal)
    need(original and TARGET not in original,"Target already exists or inventory unavailable")
    def absent():
        need(transport.call(CF+TARGET,token=principal)[0]==404 and transport.call("https://cloudfunctions.googleapis.com/v1/"+TARGET,token=principal)[0]==404 and transport.call(RUN,token=publisher)[0]==404,"Function or backing service already exists; no overwrite")
    absent()
    old=pre.current_hosting(publisher);old_rules=helper.rules_ptr(publisher)
    verify_public(BASELINES)
    baseline_inventory=api.manifest(publisher,old["version"])
    need(all(("/"+p.removeprefix("public/") in baseline_inventory)==(BASELINES["/"+p.removeprefix("public/")] is not None) for p in HOSTING),"Hosting target presence mismatch")
    roles,scopes,tokens=scoped_fixture(transport,publisher)
    for location in (SY,LP):
        c,_=transport.call(DOCS+"/facility_safety/"+location+"?mask.fieldPaths=locationId",token=publisher)
        need(c==404,"Existing facility data or failed access; no writes")
    rules_proof(helper,publisher,old_rules,work,log)
    need(api.inventory(principal)==original and pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==old_rules,"Staging drift before writes")
    absent()
    verify_public(BASELINES)
    log("read-only-preflight-passed",rollbackHosting=old,previousRules=old_rules,packageSha256=sha(raw),functionInventoryCount=len(original))
    manifest={"applicationSha":APP,"hosting":HOSTING}
    version=helper.make_version(publisher,old,manifest,work,log)
    need(api.inventory(principal)==original and pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==old_rules,"Stage drift before create")
    absent()
    upload=api.request(principal,CF+PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    slot=helper.source_slot(upload);api.upload_gen2_source(upload,raw)
    need(api.inventory(principal)==original,"Function inventory changed before create")
    absent()
    body={"name":TARGET,"environment":"GEN_2","buildConfig":{"runtime":"nodejs22","entryPoint":NAME,"source":{"storageSource":slot},"serviceAccount":f"projects/{PROJECT}/serviceAccounts/{BUILDER}"},"serviceConfig":{"serviceAccountEmail":RUNTIME,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,"maxInstanceCount":10,"maxInstanceRequestConcurrency":80,"ingressSettings":"ALLOW_ALL"},"labels":{"sandman-facility-safety":"1510","sandman-source-sha":APP}}
    log("creating-single-callable")
    op=api.request(principal,CF+PARENT+"/functions?functionId="+NAME,"POST",body);log("operation",operation=op["name"])
    api.wait_operation(principal,op["name"],TARGET)
    row=api.request(principal,CF+TARGET);s=row["serviceConfig"];b=row["buildConfig"]
    need(row["name"]==TARGET and row["environment"]=="GEN_2" and row["state"]=="ACTIVE" and not row.get("eventTrigger") and b["entryPoint"]==NAME and b["runtime"]=="nodejs22" and b["serviceAccount"]==f"projects/{PROJECT}/serviceAccounts/{BUILDER}" and s["serviceAccountEmail"]==RUNTIME,"Unexpected deployed callable")
    after=api.inventory(principal);need(set(after)==set(original)|{TARGET} and all(after[k]==v for k,v in original.items()),"Unrelated Function inventory changed")
    need(s["service"] in {PARENT+"/services/facilitysafety","projects/991554514268/locations/us-central1/services/facilitysafety"},"Unexpected backing service")
    ready.require_permissions(publisher,RUN+":testIamPermissions",{"run.services.get","run.services.update","run.services.setIamPolicy"})
    before=api.request(publisher,RUN)
    need(before.get("latestReadyRevision","").rsplit("/",1)[-1]==s["revision"] and before.get("ingress")=="INGRESS_TRAFFIC_ALL","Invalid service configuration")
    if not before.get("invokerIamDisabled",False):
        subprocess.run(["gcloud","run","services","update","facilitysafety","--project="+PROJECT,"--region=us-central1","--no-invoker-iam-check","--quiet"],env={**os.environ,"CLOUDSDK_AUTH_ACCESS_TOKEN":publisher},check=True,stdout=subprocess.DEVNULL)
    live=api.request(publisher,RUN)
    need(live.get("invokerIamDisabled") is True and live.get("latestReadyRevision")==before.get("latestReadyRevision"),"Application auth transport mismatch")
    archive=helper.capture_archive_at((principal,publisher),CF+TARGET,b["sourceProvenance"]["resolvedStorageSource"])
    need(helper.archive_files(archive)==helper.archive_files(raw),"Deployed source archive mismatch")
    log("new-callable-verified",revision=s["revision"])
    expected={**BASELINES,**{"/"+p.removeprefix("public/"):h for p,h in HOSTING.items()}}
    def browser():
        need(pre.current_hosting(publisher)==old and helper.rules_ptr(publisher)==old_rules,"Stage drift before publish")
        helper.publish_hosting(publisher,old["release"],version)
        verify_public(expected)
        subprocess.run(["node",str(HERE/"stage_browser.mjs")],env={**os.environ,"FACILITY_TEST_RUN":run},check=True)
        log("signed-in-browser-passed")
    try:
        run_accept(transport,publisher,run,roles,scopes,tokens,browser,log)
        final=api.inventory(principal)
        need(set(final)==set(original)|{TARGET} and all(final[k]==v for k,v in original.items()),"Unrelated Function changed")
        need(helper.rules_ptr(publisher)==old_rules and pre.current_hosting(publisher)["version"]==version,"Unexpected Hosting/Rules drift")
        verify_public(expected)
        log("PASS_STAGING_ONLY",productionTouched=False,hosting=version,rollbackVersion=old["version"])
    except BaseException:
        latest=pre.current_hosting(publisher)
        if latest["version"]==version:
            helper.publish_hosting(publisher,latest["release"],old["version"])
            verify_public(BASELINES);log("hosting-rollback-verified",retainedNewCallable=NAME)
        log("STOP_NO_RETRY",productionTouched=False)
        raise
if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="package":
        guard(os.environ);work=Path(sys.argv[2]).resolve();raw=package(work);(work/"source.zip").write_bytes(raw)
    elif len(sys.argv)==4 and sys.argv[1]=="install":
        install(Path(sys.argv[2]).resolve(),Path(sys.argv[3]).resolve())
    else:raise SystemExit("Unexpected action")
