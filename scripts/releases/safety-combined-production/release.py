"""Two separately protected Safety release phases. No IAM or Firestore writes."""
import gzip, hashlib, importlib.util, io, json, os, re, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, unquote, urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

REPO = "raulsandoval81-maker/SandmanSystem"
P, N, REGION, SITE = "sandmandashboard", "889326401061", "us-central1", "sandman-main"
PRINCIPAL = "github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
ACCOUNT = N + "-compute@developer.gserviceaccount.com"
PARENT = f"projects/{P}/locations/{REGION}"
CF = "https://cloudfunctions.googleapis.com/v2/"
RUN = "https://run.googleapis.com/v2/"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/"
BUCKET = f"gcf-v2-uploads-{N}.{REGION}.cloudfunctions.appspot.com"
SOURCE_BUCKET = f"gcf-v2-sources-{N}-{REGION}"
CHANNEL = f"sites/{SITE}/channels/live"
BASE = {"version": "sites/sandman-main/versions/8b224295d7f4264b", "release": "sites/sandman-main/channels/live/releases/1798507880968000",
        "fileCount": 3225, "inventorySha256": "8f2d0d8110c8468003ec60898b46168ada2d9e0965f5003b7d75fe5828122e1d",
        "configSha256": "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"}
RULE = {"pointer": "projects/sandmandashboard/rulesets/4937fe09-0164-4ee5-9ef5-9b9728a3501f",
        "sha256": "196ecc01f6f7b684812a783d4551c668c6dc40a9b35766ff0c48254d1049a7c7"}
INV_HASH = "d46a9654e642665f2de271b422eae585fa575940e8009db7afe99b86dd8a7a0c"
COMPARISON = "strict-v2-production-eventarc-unique-eventFilters-permutation-only-v3"
NAMES = ("getCoachSafetyProfile", "facilitySafety")
APPS = ("66d5b2c3e4fd0876e14d17818b2224f9769754d0", "1710ca1df95eccbe6178de3bdc5d46116980cf5b")
AUDIT_DIGESTS = ("89eb664c889e8066db062d42e9d29730fa9941a10c68ee20282f2d93399490c2", "d0f9440a7d1d5e130c06b12dbf589f02a852b9f88032db92ad7e82c2ac02eec8")
SOURCE_DIGESTS = ("2399aca1c5cd4caa0bb01ad25b67c092d7c11b03004b72a04c060a77e3e4e4dc", "7bcb3037067648ada3f7f68c55182b6247b72cc59d6c1143283838e891384a30")
AUDIT_FILES = ("emergency-audit.zip", "facility-audit.zip")
STAGE_FILES = ("emergency-stage.zip", "facility-stage.zip")
ASSETS = {
    "/coaches/safety/safety.js": "2c1abb25a367e8d1e8f5c3fe80ee8e118669e4f22eb762893225c3797c14cdfc",
    "/coaches/safety/facility.html": "1485e9fc7588ec553c62af0590b7006c7ce698cc0fa86e8eaff2c90e2f10650f",
    "/management/logistics/index.html": "db269a98762610f9fcb53265b796f10bdbc9df697642b8fbebb052936cac8047",
    "/assets/js/facility-safety.js": "f58f49680e7586bff63551a7e5f80cb80cf5d59c3318c11b5ca18590de3ee4b6",
    "/assets/css/facility-safety.css": "b871c2447153c2bd1f29d0125b814812638204b961b443c1998064147ae165cf",
}
NEW = {"/assets/js/facility-safety.js", "/assets/css/facility-safety.css"}
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
WORKFLOW = ".github/workflows/safety-combined-production.yml"
APPROVAL = {"private-create": "APPROVE_BOTH_PRIVATE_SAFETY_FUNCTIONS", "publish-hosting": "APPROVE_BOTH_SAFETY_HOSTING_AFTER_OWNER_ACCESS"}
VERSION = re.compile(r"sites/sandman-main/versions/[A-Za-z0-9_-]+")
ROOT = Path(__file__).resolve().parents[3]

def need(ok, msg):
    if not ok: raise RuntimeError(msg)
def sha(data): return hashlib.sha256(data).hexdigest()
def digest(value): return sha(json.dumps(value,sort_keys=True,separators=(",",":")).encode())
def read_json(path): return json.loads(path.read_text())
def function(name): return PARENT + "/functions/" + name
def service(name): return PARENT + "/services/" + name.lower()
def names_for(path): return {path,path.replace(f"projects/{P}/", f"projects/{N}/")}
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def load_preflight(folder,alias):
    # Each reviewed preflight imports its own local release.py. Isolate those
    # imports, while retaining the module's exact audited comparison functions.
    directory = ROOT/"scripts/releases"/folder
    saved={k:sys.modules.pop(k) for k in ("release","recover") if k in sys.modules}
    sys.path.insert(0,str(directory))
    try:
        spec=importlib.util.spec_from_file_location(alias,directory/"production_preflight.py")
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
        return mod
    finally:
        sys.path.pop(0)
        for k in ("release","recover"):sys.modules.pop(k,None)
        sys.modules.update(saved)
def preflights():
    return (load_preflight("emergency-safety-1506","safety_emergency_preflight"),
            load_preflight("facility-safety-1510","safety_facility_preflight"))

def zip_members(raw, limit=15_000_000):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        items=z.infolist()
        need(len(items)<=100 and len({x.filename for x in items})==len(items) and sum(x.file_size for x in items)<=limit,
             "Malformed or overlarge archive")
        need(all(re.fullmatch(r"[A-Za-z0-9_.\-/]+", x.filename) and not x.filename.startswith("/") and ".." not in x.filename.split("/") and not x.is_dir() and (x.external_attr>>16)&0o170000!=0o120000 for x in items),"Unsafe archive member")
        return {x.filename:z.read(x) for x in items}

def qualify(root, output=None):
    """Consume exact BLOCKED_PERMISSION evidence; this is NEVER a full deploy pass."""
    original=None;rollback=None;assets={};sources={};rules=None
    for i,p in enumerate(preflights()):
        stage=(root/STAGE_FILES[i]).read_bytes();p.acceptance(stage)
        raw=(root/AUDIT_FILES[i]).read_bytes()
        need(sha(raw)==AUDIT_DIGESTS[i],"Audit archive digest mismatch")
        z=zip_members(raw)
        paths=({"safety.js":"/coaches/safety/safety.js"} if i==0 else
              {"public"+k:k for k in ASSETS if k!="/coaches/safety/safety.js"})
        need(set(z)=={"receipt.json","function-inventory.json","hosting-rollback.json","active.firestore.rules","source.zip"}|set(paths),"Unexpected audit evidence files")
        r=json.loads(z["receipt.json"]);inv=json.loads(z["function-inventory.json"]);h=json.loads(z["hosting-rollback.json"])
        need(r["status"]=="BLOCKED_PERMISSION" and r["project"]==P and r["application"]==APPS[i]
             and r["cloudWrites"] is False and r["deploymentAuthorized"] is False and r["functionAbsent"] is True
             and r["localRulesProofRequired"] is True and r["functionConfigurationComparison"]==COMPARISON,
             "Not the exact blocked read-only receipt")
        need(r["permissions"]["missing"]=={"project":["run.services.setIamPolicy"],"runtime":[],"builder":[]}
             and r["permissions"]["runtime"]==ACCOUNT and r["permissions"]["builder"]==ACCOUNT,"Unexpected permission or identity blocker")
        need(r["stagingReceiptSha256"]==p.STAGE_SHA and r["candidate"]["sourceZipSha256"]==SOURCE_DIGESTS[i]
             and sha(z["source.zip"])==SOURCE_DIGESTS[i] and r["candidate"]["hosting"]=={"public"+k:ASSETS[k] for k in paths.values()},"Candidate digest mismatch")
        need(r["functionInventorySha256"]==INV_HASH and digest(inv)==INV_HASH and {k:len(v) for k,v in inv.items()}=={"v1":11,"v2":143}
             and not any(n.rsplit("/",1)[-1] in NAMES for g in inv.values() for n in g),"Function inventory mismatch")
        need({k:h["metadata"][k] for k in BASE}==BASE and {k:r["hosting"][k] for k in BASE}==BASE
             and len(h["files"])==BASE["fileCount"] and digest(h["files"])==BASE["inventorySha256"] and digest(h["config"])==BASE["configSha256"],"Rollback mismatch")
        need(r["rules"]==RULE and sha(z["active.firestore.rules"])==RULE["sha256"],"Rules pointer or content mismatch")
        if original is not None:need(original==inv and rollback["files"]==h["files"] and rollback["config"]==h["config"] and rules==z["active.firestore.rules"],"Audits disagree; fresh baseline required")
        original,rollback,rules=inv,h,z["active.firestore.rules"]
        for key,path in paths.items():
            need(sha(z[key])==ASSETS[path],"Asset mismatch");assets[path]=z[key]
        sources[NAMES[i]]=z["source.zip"]
    need(set(assets)==set(ASSETS) and NEW.isdisjoint(rollback["files"]) and set(ASSETS)-NEW<=set(rollback["files"]),"Unexpected asset presence")
    if output is not None:
        output.mkdir(parents=True,exist_ok=False)
        (output/"active.firestore.rules").write_bytes(rules)
        work=output/"facility"
        for path,raw in zip_members(sources["facilitySafety"]).items():
            dest=work/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw)
        raw=subprocess.check_output(["git","show",APPS[1]+":functions/tests/facilitySafety.emulator.cjs"],cwd=ROOT)
        need(sha(raw)=="370851a1e08c923acbe1f6e9ff15b3e751cb1a32bf923946e7bcb9d387d8389b","Fixture digest mismatch")
        (work/"tests").mkdir();(work/"tests/facilitySafety.emulator.cjs").write_bytes(raw)
    return original,rollback,assets,sources

def rules_proofs(root):
    need(read_json(root/"emergency-rules-proof.json")=={"status":"PASS_LOCAL_RULES","rulesSha256":RULE["sha256"],"checks":22,"productionTouched":False},"Emergency local rules proof required")
    need(read_json(root/"facility-rules-proof.json")=={"status":"PASS_LOCAL_RULES","rulesSha256":RULE["sha256"],"checks":9,"directClientDenials":10,"productionTouched":False},"Facility local rules proof required")

def guard(mode,env):
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REF":"refs/heads/main",
        "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{REPO}/{WORKFLOW}@refs/heads/main",
        "CONFIRM_PROJECT":P,"SAFETY_RELEASE_PHASE":mode,"SAFETY_RELEASE_APPROVAL":APPROVAL[mode]}
    need(all(env.get(k)==v for k,v in expected.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong protected release context")

def auth():
    import google.auth
    from google.auth.transport.requests import Request as GoogleRequest
    credentials,_=google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    need(getattr(credentials,"service_account_email",None)==PRINCIPAL,"Wrong existing production identity")
    credentials.refresh(GoogleRequest())
    return credentials.token

def json_request(token,url,method="GET",data=None):
    body=None if data is None else json.dumps(data).encode()
    with build_opener(NoRedirect()).open(Request(url,method=method,data=body,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}),timeout=55) as r:
        return json.load(r)

def compare_inventory(a,original,created=()):
    e=preflights()[0]
    inv={}
    for g,api in (("v1",e.CF1),("v2",CF)):
        inv[g]={}
        for row in a.list(api+f"projects/{P}/locations/-/functions","functions"):
            name=row.get("name","")
            need(re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/locations/[a-z0-9-]+/functions/[A-Za-z0-9_-]+",name) and name not in inv[g],"Unexpected function inventory row")
            inv[g][name]={"configurationSha256":e.configuration_digest(row,g),"revision":row.get("serviceConfig",{}).get("revision"),"updateTime":row.get("updateTime"),"state":row.get("state",row.get("status"))}
    new={name:v for name,v in inv["v2"].items() if name.rsplit("/",1)[-1] in NAMES}
    need(set(new)=={function(name) for name in created},"Wrong new-function inventory")
    need({"v1":inv["v1"],"v2":{name:v for name,v in inv["v2"].items() if name not in new}}==original,"Unrelated function inventory drift")
    return new

def read_state(readers,original,rollback,created=()):
    e,f=preflights();a,b=readers
    e.verify_project(a);f.verify_project(b)
    new=compare_inventory(a,original,created)
    for p,reader in zip((e,f),readers):
        host,config,files=p.hosting(reader)
        need({k:host[k] for k in BASE}==BASE and config==rollback["config"] and files==rollback["files"],"Live Hosting changed")
        need(p.rules(reader)[0]==RULE,"Production rules changed")
    for origin in e.ORIGINS:
        for path,h in e.BASELINES.items():need(sha(e.public(origin,path))==h,"Emergency baseline drift")
    f.verify_public()
    return new

def assert_permissions(readers):
    for p,a in zip(preflights(),readers):
        witness=a.request(CF+p.WITNESS)
        need(witness.get("state")=="ACTIVE" and witness.get("environment")=="GEN_2" and witness.get("name")==p.WITNESS,"Identity witness changed")
        permit=p.permissions(a,witness)
        need(permit["runtime"]==ACCOUNT and permit["builder"]==ACCOUNT,"Identity witness changed")
        # This release does not request, exercise, bypass or grant setIamPolicy.
        # A human owner must handle transport; only that permission may be absent.
        need(set(permit["missing"]["project"])<={"run.services.setIamPolicy"} and not permit["missing"]["builder"] and not permit["missing"]["runtime"],"Other required permission missing")

def write_route(mode,name,url,method):
    if mode=="private-create" and name in NAMES and method=="POST":
        return url in {CF+PARENT+"/functions:generateUploadUrl",CF+PARENT+"/functions?"+urlencode({"functionId":name})}
    if mode=="publish-hosting" and name is None:
        v=r"sites/sandman-main/versions/[A-Za-z0-9_-]+"
        path=url.removeprefix(HOST)
        return url.startswith(HOST) and ((method=="POST" and (path==f"sites/{SITE}/versions" or re.fullmatch(v+r":populateFiles",path) or re.fullmatch(re.escape(CHANNEL+"/releases?versionName=sites%2Fsandman-main%2Fversions%2F")+r"[A-Za-z0-9_-]+",path))) or (method=="PATCH" and re.fullmatch(v+r"\?updateMask=status",path)))
    return False
def mutate(token,mode,name,url,method,body):
    need(write_route(mode,name,url,method),"Forbidden write route")
    return json_request(token,url,method,body)
def signed_source_url(url,source,allowed_buckets):
    u=urlsplit(url);obj=source.get("object","")
    need(source.get("bucket") in allowed_buckets and re.fullmatch(r"[A-Za-z0-9_./-]+",obj) and ".." not in obj.split("/")
         and u.scheme=="https" and u.netloc=="storage.googleapis.com" and not u.fragment and unquote(u.path)=="/"+source["bucket"]+"/"+obj,"Unexpected signed storage URL")
    return u
def upload_source(token,name,raw):
    slot=mutate(token,"private-create",name,CF+PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    source=slot["storageSource"];url=slot["uploadUrl"];signed_source_url(url,source,{BUCKET})
    with build_opener(NoRedirect()).open(Request(url,method="PUT",data=raw,headers={"Content-Type":"application/zip"}),timeout=90) as r:need(r.status in (200,201,204),"Source upload failed")
    return source
def source_readback(token,name,row,raw):
    need(name in NAMES,"Unexpected source readback target")
    src=row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    url=json_request(token,CF+function(name)+":generateDownloadUrl","POST",{})["downloadUrl"]
    u=signed_source_url(url,src,{BUCKET,SOURCE_BUCKET});generation=str(src.get("generation",""))
    signed=parse_qs(u.query).get("generation",[])
    need(re.fullmatch("[0-9]+",generation) and (not signed or signed==[generation]),"Source generation not pinned")
    with build_opener(NoRedirect()).open(url,timeout=45) as r:
        header=r.headers.get("x-goog-generation")
        need((not header or header==generation) and bool(header or signed),"Source generation unproven")
        data=r.read(10_000_001)
    need(len(data)<=10_000_000 and zip_members(data)==zip_members(raw),"Deployed source bytes differ")
    return generation
def validated_function(a,name):
    row=a.request(CF+function(name));s=row["serviceConfig"];b=row["buildConfig"];i=NAMES.index(name)
    need(row.get("name")==function(name) and row.get("state")=="ACTIVE" and row.get("environment")=="GEN_2" and not row.get("eventTrigger")
         and b.get("entryPoint")==name and b.get("runtime")=="nodejs22" and b.get("serviceAccount") in names_for(f"projects/{P}/serviceAccounts/{ACCOUNT}")
         and s.get("serviceAccountEmail")==ACCOUNT and s.get("service") in names_for(service(name))
         and row.get("labels",{}).get("sandman-safety-combined")==str((1506,1510)[i]) and row.get("labels",{}).get("sandman-source-sha")==APPS[i]
         and s.get("revision") and s.get("timeoutSeconds")==60 and s.get("maxInstanceCount")==10 and s.get("maxInstanceRequestConcurrency")==80 and s.get("availableMemory")=="256Mi" and str(s.get("availableCpu"))=="1" and s.get("ingressSettings")=="ALLOW_ALL","Unexpected callable source or configuration")
    return row
def transport_state(a,name,row,public):
    s=a.request(RUN+service(name))
    need(s.get("name") in names_for(service(name)) and s.get("latestReadyRevision","").rsplit("/",1)[-1]==row["serviceConfig"]["revision"]
         and s.get("ingress")=="INGRESS_TRAFFIC_ALL" and (s.get("invokerIamDisabled") is True if public else s.get("invokerIamDisabled") in (False,None)),"Incorrect service transport state")
def signed_out(name,public):
    url=f"https://{REGION}-{P}.cloudfunctions.net/{name}"
    # No record ID, data, token or save action in these requests.
    req=Request(url,data=b'{"data":{}}',method="POST",headers={"Origin":ORIGINS[0],"Content-Type":"application/json"})
    try:
        with build_opener(NoRedirect()).open(req,timeout=30):raise RuntimeError("Signed-out callable unexpectedly succeeded")
    except HTTPError as e:
        data=e.read(8192)
        try: app=json.loads(data).get("error",{}).get("status")
        except (ValueError,AttributeError):app=None
        if public:need(e.code==401 and app=="UNAUTHENTICATED","Firebase application authentication denial not verified")
        else:need(e.code in (401,403) and app!="UNAUTHENTICATED","Private platform transport denial not verified")

def log(out,event,**fields):
    out.mkdir(parents=True,exist_ok=True)
    line=json.dumps({"event":event,**fields},sort_keys=True)
    with (out/"events.jsonl").open("a") as f:f.write(line+"\n")
    print(line,flush=True)
def private_create(token,readers,original,rollback,sources,out):
    assert_permissions(readers);read_state(readers,original,rollback)
    for name,a in zip(NAMES,readers):
        p=preflights()[NAMES.index(name)]
        for url in (p.CF1+function(name),CF+function(name),RUN+service(name)):a.absent(url)
    created=[];proof={}
    def current():
        new=read_state(readers,original,rollback,created)
        need(all(proof[n]["inventory"]==new[function(n)] for n in created),"Previously created private function changed")
    for name,a in zip(NAMES,readers):
        i=NAMES.index(name);p=preflights()[i]
        current()
        for url in (p.CF1+function(name),CF+function(name),RUN+service(name)):a.absent(url)
        storage=upload_source(token,name,sources[name])
        current()
        for url in (p.CF1+function(name),CF+function(name),RUN+service(name)):a.absent(url)
        body={"name":function(name),"environment":"GEN_2","labels":{"sandman-safety-combined":str((1506,1510)[i]),"sandman-source-sha":APPS[i]},
              "buildConfig":{"runtime":"nodejs22","entryPoint":name,"serviceAccount":f"projects/{P}/serviceAccounts/{ACCOUNT}","source":{"storageSource":storage}},
              "serviceConfig":{"serviceAccountEmail":ACCOUNT,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,"maxInstanceCount":10,"maxInstanceRequestConcurrency":80,"ingressSettings":"ALLOW_ALL"}}
        log(out,"creating-private-function",function=name)
        op=mutate(token,"private-create",name,CF+PARENT+"/functions?"+urlencode({"functionId":name}),"POST",body)["name"]
        need(re.fullmatch(re.escape(PARENT)+r"/operations/[A-Za-z0-9_-]+",op),"Wrong operation")
        log(out,"operation",function=name,operation=op)
        for _ in range(150):
            state=json_request(token,CF+op)
            if state.get("done"):
                need(not state.get("error") and state.get("response",{}).get("name")==function(name),"Function creation failed; do not retry")
                break
            time.sleep(5)
        else:raise RuntimeError("Creation timeout; reconcile before retry")
        row=validated_function(a,name);transport_state(a,name,row,False)
        generation=source_readback(token,name,row,sources[name]);signed_out(name,False)
        created.append(name);new=read_state(readers,original,rollback,created)
        proof[name]={"revision":row["serviceConfig"]["revision"],"sourceGeneration":generation,"inventory":new[function(name)]}
        log(out,"private-function-verified",function=name,revision=proof[name]["revision"])
    new=read_state(readers,original,rollback,created)
    need(all(proof[n]["inventory"]==new[function(n)] for n in NAMES),"New function changed")
    receipt={"status":"PASS_PRIVATE_FUNCTIONS_ONLY","project":P,"head":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],
             "baseline":BASE,"rules":RULE,"inventorySha256":INV_HASH,"sources":dict(zip(NAMES,SOURCE_DIGESTS)),"functions":proof,
             "hostingPublished":False,"iamChanged":False,"firestoreWrites":False}
    (out/"private-receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    log(out,"PASS_PRIVATE_FUNCTIONS_ONLY")

def check_private_receipt(r,head,run):
    need(r.get("status")=="PASS_PRIVATE_FUNCTIONS_ONLY" and r.get("project")==P and r.get("head")==head and r.get("run")==run
         and r.get("baseline")==BASE and r.get("rules")==RULE and r.get("inventorySha256")==INV_HASH
         and r.get("sources")==dict(zip(NAMES,SOURCE_DIGESTS)) and set(r.get("functions",{}))==set(NAMES)
         and all(r.get(k) is False for k in ("hostingPublished","iamChanged","firestoreWrites")),"Unverified private-create receipt")
    for v in r["functions"].values():
        need(re.fullmatch(r"[A-Za-z0-9_-]+",v.get("revision","")) and re.fullmatch(r"[0-9]+",v.get("sourceGeneration","")) and isinstance(v.get("inventory"),dict),"Invalid private function proof")

def overlay(rollback,assets):
    need(set(assets)==set(ASSETS),"Exactly five assets required")
    files=dict(rollback["files"]);blobs={}
    need(NEW.isdisjoint(files) and set(assets)-NEW<=set(files),"Asset presence drift")
    for p,raw in assets.items():
        need(sha(raw)==ASSETS[p],"Unexpected asset bytes")
        blob=gzip.compress(raw,compresslevel=9,mtime=0);h=sha(blob);files[p]=h;blobs[h]=blob
    need(len(files)==BASE["fileCount"]+2 and all(files[k]==v for k,v in rollback["files"].items() if k not in assets),"Unrelated Hosting file changed")
    return files,blobs

def owner_ready(token,readers,original,rollback,sources,receipt):
    new=read_state(readers,original,rollback,NAMES)
    for name,a in zip(NAMES,readers):
        row=validated_function(a,name);proof=receipt["functions"][name]
        need(proof["inventory"]==new[function(name)] and row["serviceConfig"]["revision"]==proof["revision"],"Private function revision/config changed after creation")
        need(source_readback(token,name,row,sources[name])==proof["sourceGeneration"],"Source generation changed")
        transport_state(a,name,row,True);signed_out(name,True)
    return new

def hosting_publish(token,readers,original,rollback,assets,sources,receipt,out):
    assert_permissions(readers);prior=owner_ready(token,readers,original,rollback,sources,receipt)
    files,blobs=overlay(rollback,assets)
    mode="publish-hosting"
    def post(path,body,method="POST"):return mutate(token,mode,None,HOST+path,method,body)
    a=readers[0]
    version=post(f"sites/{SITE}/versions",{"config":rollback["config"]})["name"]
    need(VERSION.fullmatch(version) and version!=BASE["version"],"Invalid candidate version")
    log(out,"inactive-hosting-version",version=version)
    needed=set();entries=sorted(files.items())
    for at in range(0,len(entries),900):
        r=post(version+":populateFiles",{"files":dict(entries[at:at+900])})
        more=set(r.get("uploadRequiredHashes",[]));need(more<=blobs.keys() and (not more or r.get("uploadUrl")==UPLOAD+version+"/files"),"Unrelated upload requested")
        needed.update(more)
    for h in sorted(needed):
        with build_opener(NoRedirect()).open(Request(UPLOAD+version+"/files/"+h,data=blobs[h],method="POST",headers={"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream"}),timeout=60) as r:need(r.status in (200,201,204),"Hosting upload failed")
    final=post(version+"?updateMask=status",{"status":"FINALIZED"},"PATCH")
    candidate_files=a.list(HOST+version+"/files","files");candidate_map={x["path"]:x["hash"] for x in candidate_files}
    need(final.get("name")==version and final.get("status")=="FINALIZED" and final.get("config")==rollback["config"] and len(candidate_files)==len(candidate_map) and candidate_map==files,"Candidate inventory differs")
    need(owner_ready(token,readers,original,rollback,sources,receipt)==prior,"Release state changed before publishing")
    log(out,"publishing-five-assets",version=version,rollback=BASE["version"])
    result=post(CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    release=result["name"];need(result["version"]["name"]==version and re.fullmatch(r"sites/sandman-main/(?:channels/live/)?releases/[0-9]+",release),"Unexpected release response")
    def latest():return a.request(HOST+CHANNEL+"/releases?pageSize=1")["releases"][0]
    for _ in range(12):
        live=latest()
        if live["name"]==release and live["version"]["name"]==version:break
        need(live["name"]==BASE["release"],"Unexpected third Hosting release")
        time.sleep(3)
    else:raise RuntimeError("Publication not confirmed; do not retry")
    for origin in ORIGINS:
        for path,raw in assets.items():
            for attempt in range(5):
                try:
                    with build_opener(NoRedirect()).open(Request(origin+path+"?safetyRelease="+version.rsplit("/",1)[-1],headers={"Cache-Control":"no-cache"}),timeout=30) as r:
                        need(r.read(len(raw)+1)==raw,"Public bytes differ")
                    break
                except (HTTPError,RuntimeError):
                    need(latest()["name"]==release,"Hosting changed during readback")
                    if attempt==4:raise
                    time.sleep(4)
    for name,reader in zip(NAMES,readers):
        row=validated_function(reader,name);transport_state(reader,name,row,True);signed_out(name,True)
    final_files=a.list(HOST+version+"/files","files")
    need(len(final_files)==len(files) and {v["path"]:v["hash"] for v in final_files}==files
         and a.request(HOST+version).get("config")==rollback["config"] and latest()["name"]==release
         and preflights()[0].rules(a)[0]==RULE and compare_inventory(a,original,NAMES)==prior,
         "Final inventory, release or rules changed")
    log(out,"PASS_FIVE_SAFETY_HOSTING_ASSETS",version=version,release=release,rollback=BASE["version"],hostingFiles=len(files),firestoreWrites=False,iamChanged=False)

def main():
    mode=sys.argv[1];root=Path(sys.argv[2])
    if mode=="qualify":
        qualify(root,Path(sys.argv[3])); print("PASS_PINNED_BLOCKED_RECEIPTS_ONLY");return
    need(mode in APPROVAL,"Unknown phase");guard(mode,os.environ)
    original,rollback,assets,sources=qualify(root);rules_proofs(root)
    if mode=="publish-hosting":
        receipt=read_json(root/"private-receipt.json")
        check_private_receipt(receipt,os.environ["GITHUB_SHA"],os.environ["PRIVATE_RUN"])
    need(re.fullmatch("[0-9]+",os.environ.get("GITHUB_RUN_ID","")),"Missing run ID")
    token=auth();readers=tuple(p.Reader(token) for p in preflights());out=Path(sys.argv[3])
    if mode=="private-create":private_create(token,readers,original,rollback,sources,out)
    else:hosting_publish(token,readers,original,rollback,assets,sources,receipt,out)

if __name__=="__main__":
    try:main()
    except HTTPError as e:sys.exit(f"STOP_NO_RETRY: HTTP {e.code}")
    except (RuntimeError,ValueError,KeyError,OSError,zipfile.BadZipFile,subprocess.SubprocessError) as e:sys.exit("STOP_NO_RETRY: "+(str(e) if isinstance(e,RuntimeError) else type(e).__name__))
