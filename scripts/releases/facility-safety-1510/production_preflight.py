"""Exact Facility Safety production read-only qualification; no cloud mutations."""
import hashlib,io,json,os,re,subprocess,sys,zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote,urlencode,urlsplit
from urllib.request import HTTPRedirectHandler,Request,build_opener
import release as r
REPO=r.REPO
PROJECT="sandmandashboard";NUMBER="889326401061";SITE="sandman-main";REGION="us-central1"
APP="1710ca1df95eccbe6178de3bdc5d46116980cf5b"
PHASE="READ_ONLY_FACILITY_SAFETY_1510"
WORKFLOW=REPO+"/.github/workflows/facility-safety-1510-production-readonly.yml@refs/heads/main"
STAGE_SHA="69b669a7958e0e7910d388028265daf12bdd55c6946c5b78ce4836ff93966022"
STAGE_VERSION="sites/sandman-combat-staging/versions/b6f4e98de396b1a2"
STAGE_REV="facilitysafety-00001-haz"
CRM="https://cloudresourcemanager.googleapis.com/v1/"
CF1="https://cloudfunctions.googleapis.com/v1/"
CF2="https://cloudfunctions.googleapis.com/v2/"
RUN="https://run.googleapis.com/v2/"
HOST="https://firebasehosting.googleapis.com/v1beta1/"
RULES="https://firebaserules.googleapis.com/v1/"
IAM="https://iam.googleapis.com/v1/"
PARENT=f"projects/{PROJECT}/locations/{REGION}"
TARGET=PARENT+"/functions/facilitySafety"
SERVICE=PARENT+"/services/facilitysafety"
WITNESS=PARENT+"/functions/managementShirtInventory"
ORIGINS=("https://sandmancombat.com","https://sandman-main.web.app")
BASELINES={'/coaches/safety/facility.html': '535366b3f954813574503240ed4945130fcba9a351c29a6300e4c70c4e40e35d', '/management/logistics/index.html': 'acb382ae694527d2f4009844a432f0a59c9bf24f0f463b816212f5f62aceeb59', '/assets/js/facility-safety.js': None, '/assets/css/facility-safety.css': None, '/assets/js/firebase-init.js': '3b723e8db7f8b5dede2e3580bd3681e40cccd2544491ad75d82becc03713a831', '/coaches/safety/safety.css': 'e95c509d6d3b1ea8742c2495573659c035678f00a9d9ecb2cf7f25a29de87f41', '/management/logistics/logistics.js': 'bb475d84d1d07185f16f751da37aeeb4849a91ff160ed892ba99eb8a5d7723c2', '/management/shared/management-shell.js': '7fe709ef4cc298eaa99ed35efd2cf23f5ab1041de2035c796e7c115dea0a2d81'}
HOSTING={path:r.SOURCE[path] for path in (r.COACH,r.MANAGER,r.JS,r.CSS)}
PERMISSIONS={"cloudfunctions.functions.create","cloudfunctions.functions.get","cloudfunctions.functions.list",
             "cloudfunctions.functions.sourceCodeSet","cloudfunctions.functions.sourceCodeGet","cloudfunctions.operations.get",
             "firebasehosting.sites.get","firebasehosting.sites.update","run.services.get","run.services.update",
             "run.services.setIamPolicy","firebaserules.releases.get","firebaserules.rulesets.get","serviceusage.services.use"}
ROOT=Path(__file__).resolve().parents[3]
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def digest(x):return sha(json.dumps(x,sort_keys=True,separators=(",",":")).encode())
def guard(env):
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REF":"refs/heads/main",
              "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1",
              "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"FACILITY_PHASE":PHASE}
    need(all(env.get(k)==v for k,v in expected.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong protected Facility production read-only context")
def acceptance(raw):
    need(sha(raw)==STAGE_SHA,"Wrong signed-in Facility Safety staging receipt digest")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(z.namelist()==["facility-stage-receipt.jsonl"],"Unexpected Facility Safety receipt")
        rows=[json.loads(x) for x in z.read(z.namelist()[0]).splitlines()]
    return acceptance_rows(rows)
def acceptance_rows(rows):
    need([x.get("event") for x in rows]==["actual-staging-rules-proof-passed","read-only-preflight-passed","prepared-hosting","creating-single-callable","operation","new-callable-verified","signed-in-browser-passed","synthetic-management-coach-passed","synthetic-cleanup-verified","PASS_STAGING_ONLY"],"Incomplete staging receipt")
    need(all(x.get("project")==r.PROJECT and x.get("application")==APP for x in rows),"Wrong staging candidate")
    need(rows[0].get("rulesSha256")=="ac2dc2ad20d61011ede1fdefc00f52837867495a0b1c32338c219b13be774c74"
         and rows[1].get("packageSha256")=="42071273d5528a20d9e2a2706f21692f87243fa2a1704e8c59a33a649a852171"
         and rows[5].get("revision")==STAGE_REV and rows[8].get("temporaryFacilityRecords")==1
         and rows[2].get("version")==STAGE_VERSION and rows[-1].get("hosting")==STAGE_VERSION and rows[-1].get("productionTouched") is False
         and rows[1].get("rollbackHosting",{}).get("version")==rows[-1].get("rollbackVersion"),
         "Staging acceptance did not prove exact package, cleanup and installed version")
    return rows[-1]
def package(out,stage,local_dependencies=None):
    acceptance(stage.read_bytes())
    need(not out.exists(),"Fresh production candidate directory required")
    out.mkdir(parents=True)
    # Same reviewed, isolated compiled Function bytes as staging. Production uses
    # the original #1510 HTML, not the staging-specific older-layout overlay.
    build=out/"build";payload=r.package(build,local_dependencies)
    (build/"source.zip").write_bytes(payload)
    need(r.verify_package(build)==payload,"Minimal package differs")
    for path,h in HOSTING.items():
        raw=r.pinned(path);need(sha(raw)==h,"Approved production asset drift")
        dest=out/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw)
    (out/"source.zip").write_bytes(payload)
    manifest={"application":APP,"stagingReceipt":STAGE_SHA,"stagingRevision":STAGE_REV,"sourceZipSha256":sha(payload),"hosting":HOSTING}
    (out/"candidate.json").write_text(json.dumps(manifest,sort_keys=True,indent=2)+"\n")
    return manifest
def verify_candidate(root):
    manifest=json.loads((root/"candidate.json").read_text());payload=(root/"source.zip").read_bytes()
    need(manifest=={"application":APP,"stagingReceipt":STAGE_SHA,"stagingRevision":STAGE_REV,"sourceZipSha256":sha(payload),"hosting":HOSTING},"Candidate manifest drift")
    need(payload==r.verify_package(root/"build"),"Candidate source package drift")
    for path,h in HOSTING.items():need(sha((root/path).read_bytes())==h,"Production Hosting candidate drift")
    return manifest
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*_args,**_kwargs):return None
def account(email):
    need(re.fullmatch(r"[a-z][a-z0-9-]{3,29}@sandmandashboard\.iam\.gserviceaccount\.com",email or "") or email==NUMBER+"-compute@developer.gserviceaccount.com","No verified production service identity")
    return IAM+f"projects/{PROJECT}/serviceAccounts/"+quote(email,safe="")
def allowed(url,permissions=None):
    u=urlsplit(url)
    if u.scheme!="https" or u.fragment or u.username or u.password:return False
    clean=url.split("?",1)[0]
    if permissions is not None:
        targets={CRM+"projects/"+PROJECT+":testIamPermissions"}
        if clean in targets:return not u.query and set(permissions)<=PERMISSIONS
        if clean.startswith(IAM+f"projects/{PROJECT}/serviceAccounts/") and clean.endswith(":testIamPermissions") and not u.query:
            from urllib.parse import unquote
            email=unquote(clean.removeprefix(IAM+f"projects/{PROJECT}/serviceAccounts/").removesuffix(":testIamPermissions"))
            try:return account(email)+":testIamPermissions"==clean and set(permissions)=={"iam.serviceAccounts.actAs"}
            except RuntimeError:return False
        return False
    exact={CRM+"projects/"+PROJECT,HOST+f"projects/{PROJECT}/sites/{SITE}",
           CF1+f"projects/{PROJECT}/locations/-/functions",CF2+f"projects/{PROJECT}/locations/-/functions",
           CF1+TARGET,CF2+TARGET,CF2+WITNESS,RUN+SERVICE,
           HOST+f"sites/{SITE}/channels/live/releases",RULES+f"projects/{PROJECT}/releases/cloud.firestore"}
    patterns=[re.escape(HOST+f"sites/{SITE}/versions/")+r"[A-Za-z0-9_-]+(?:/files)?",
              re.escape(RULES+f"projects/{PROJECT}/rulesets/")+r"[A-Za-z0-9_-]+"]
    return clean in exact or any(re.fullmatch(x,clean) for x in patterns)
class Reader:
    def __init__(self,token):self.token=token
    def request(self,url,permissions=None):
        need(allowed(url,permissions),"Unexpected or mutating production API route")
        data=None if permissions is None else json.dumps({"permissions":sorted(permissions)}).encode()
        headers={"Authorization":"Bearer "+self.token,"Content-Type":"application/json"}
        with build_opener(NoRedirect()).open(Request(url,data=data,headers=headers,method="GET" if permissions is None else "POST"),timeout=45) as res:return json.load(res)
    def absent(self,url):
        try:self.request(url)
        except HTTPError as e:
            need(e.code==404 and json.load(e).get("error",{}).get("status")=="NOT_FOUND","Absence not verified")
            return True
        raise RuntimeError("Target already exists; no overwrite authorized")
    def list(self,url,key):
        rows=[];page="";seen=set()
        for _ in range(100):
            result=self.request(url+"?"+urlencode({"pageSize":1000,**({"pageToken":page} if page else {})}))
            need(not result.get("unreachable") and not result.get("unreachableLocations"),"API inventory includes unreachable locations")
            rows.extend(result.get(key,[]));page=result.get("nextPageToken","")
            if not page:return rows
            need(page not in seen,"Repeated API page token");seen.add(page)
        raise RuntimeError("Inventory incomplete")
def verify_project(a):
    p=a.request(CRM+"projects/"+PROJECT)
    need(p.get("projectId")==PROJECT and str(p.get("projectNumber"))==NUMBER and p.get("lifecycleState")=="ACTIVE","Wrong production project")
    s=a.request(HOST+f"projects/{PROJECT}/sites/{SITE}")
    need(s.get("name") in {f"projects/{PROJECT}/sites/{SITE}",f"projects/{NUMBER}/sites/{SITE}"},"Wrong production Hosting site")
# Eventarc explicitly defines eventFilters as an unordered conjunction:
# https://docs.cloud.google.com/eventarc/docs/reference/rest/v1/projects.locations.triggers
# Cloud Functions v2 defines the complete filter object and supported operator:
# https://docs.cloud.google.com/functions/docs/reference/rest/v2/projects.locations.functions
# Compare ONLY permutations of complete documented filters; retain every other
# field of every function. No name-by-name exceptions and no production writes.
def unrelated_production_function(name):
    return isinstance(name,str) and bool(re.fullmatch(
        rf"projects/(?:{re.escape(PROJECT)}|{re.escape(NUMBER)})/locations/[a-z0-9-]+/functions/[A-Za-z0-9_-]+",name
    )) and name.rsplit("/",1)[-1] not in {"getCoachSafetyProfile","facilitySafety"}
def canonical_event_filters(row,generation):
    if generation!="v2" or row.get("environment","GEN_2")!="GEN_2" or not unrelated_production_function(row.get("name")):
        return None
    trigger=row.get("eventTrigger")
    filters=trigger.get("eventFilters") if isinstance(trigger,dict) else None
    # Unknown/malformed objects, duplicates, missing fields and unsupported
    # operators remain strict. Explicit empty operator and absent operator are
    # distinct representations; we never normalize values or remove fields.
    if not isinstance(filters,list) or len(filters)<2 or not all(isinstance(f,dict)
        and {"attribute","value"}<=set(f)<={"attribute","value","operator"}
        and all(isinstance(v,str) for v in f.values())
        and f["attribute"] and f.get("operator","") in {"","match-path-pattern"} for f in filters):
        return None
    attrs=[f["attribute"] for f in filters]
    if len(attrs)!=len(set(attrs)):return None
    return sorted(filters,key=lambda f:f["attribute"])
def configuration_digest(row,generation):
    filters=canonical_event_filters(row,generation)
    if filters is None:return digest(row)
    canonical={**row,"eventTrigger":{**row["eventTrigger"],"eventFilters":filters}}
    return digest(canonical)
def field_fingerprints(row,generation):
    """Hash field values (never raw configuration or private map keys)."""
    out={"_rawConfigurationSha256":digest(row)}
    filters=canonical_event_filters(row,generation)
    if filters is not None:out["_unorderedEventFiltersSha256"]=digest(filters)
    for key,value in row.items():
        out[key]=digest(value)
        if key in ("buildConfig","serviceConfig","eventTrigger") and isinstance(value,dict):
            for sub,contents in value.items():
                out[key+"."+sub]=digest(contents)
    return out
def inventory(a,fingerprints=None):
    result={}
    for api in (CF1,CF2):
        rows=a.list(api+f"projects/{PROJECT}/locations/-/functions","functions")
        inv={}
        for row in rows:
            name=row.get("name","")
            need(re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/locations/[a-z0-9-]+/functions/[A-Za-z0-9_-]+",name) and name not in inv,"Unexpected Function inventory row")
            need(not name.endswith("/facilitySafety"),"Facility callable already exists")
            inv[name]={"configurationSha256":configuration_digest(row,"v1" if api==CF1 else "v2"),"revision":row.get("serviceConfig",{}).get("revision"),"updateTime":row.get("updateTime"),"state":row.get("state",row.get("status"))}
            if fingerprints is not None:
                fingerprints.setdefault("v1" if api==CF1 else "v2",{})[name]=field_fingerprints(row,"v1" if api==CF1 else "v2")
        result["v1" if api==CF1 else "v2"]=inv
    need(result["v2"],"Production inventory is empty")
    return result
def drift_report(before,after,host_before,host_after,rule_before,rule_after,fields_before,fields_after):
    """Describe strict mismatches without storing function configuration, secrets or record data."""
    changes={}
    for generation in ("v1","v2"):
        old=before[generation];new=after[generation]
        changed={}
        for name in sorted(old.keys() & new.keys()):
            if old[name]==new[name]:continue
            old_fields=fields_before.get(generation,{}).get(name,{})
            new_fields=fields_after.get(generation,{}).get(name,{})
            changed[name]={"summaryFields":sorted(k for k in old[name].keys()|new[name].keys() if old[name].get(k)!=new[name].get(k)),
                           "configurationFields":sorted(k for k in old_fields.keys()|new_fields.keys() if not k.startswith("_") and old_fields.get(k)!=new_fields.get(k))}
        added=sorted(new.keys()-old.keys());removed=sorted(old.keys()-new.keys())
        if added or removed or changed:changes[generation]={"added":added,"removed":removed,"changed":changed}
    host_fields=sorted(k for k in host_before.keys()|host_after.keys() if host_before.get(k)!=host_after.get(k))
    rule_fields=sorted(k for k in rule_before.keys()|rule_after.keys() if rule_before.get(k)!=rule_after.get(k))
    return {"functions":changes,"hostingFields":host_fields,"rulesFields":rule_fields}
def fail_drift(out,report):
    # A blocked attempt never produces a passing receipt or candidate package artifact.
    out.mkdir(parents=True,exist_ok=False)
    (out/"drift.json").write_text(json.dumps({"status":"BLOCKED_PRODUCTION_BASELINE_DRIFT","project":PROJECT,"application":APP,"cloudWrites":False,"deploymentAuthorized":False,"differences":report},sort_keys=True,indent=2)+"\n")
    print(json.dumps({"status":"BLOCKED_PRODUCTION_BASELINE_DRIFT","differences":report},sort_keys=True),flush=True)
    raise RuntimeError("Production baseline changed during inspection")
def verify_baseline(out,before,after,host,host_after,rule,rule_after,fields_before,fields_after):
    if after!=before or host_after!=host or rule_after!=rule:
        fail_drift(out,drift_report(before,after,host,host_after,rule,rule_after,fields_before,fields_after))
    # A raw hash may differ only when the full canonical configuration AND
    # the canonical complete filter list match, and no other fingerprint differs.
    proof=[]
    for generation in ("v1","v2"):
        for name,old in fields_before.get(generation,{}).items():
            new=fields_after.get(generation,{}).get(name,{})
            if old.get("_rawConfigurationSha256")==new.get("_rawConfigurationSha256"):continue
            changed={k for k in old.keys()|new.keys() if old.get(k)!=new.get(k)}
            filter_proof=old.get("_unorderedEventFiltersSha256")
            if (generation!="v2" or not unrelated_production_function(name)
                or not filter_proof or filter_proof!=new.get("_unorderedEventFiltersSha256")
                or changed!={"_rawConfigurationSha256","eventTrigger","eventTrigger.eventFilters"}):
                fail_drift(out,{"unexplainedRawDifference":{"function":name,"fields":sorted(k for k in changed if not k.startswith("_"))}})
            proof.append({"function":name,"difference":"exact-eventFilters-permutation-only","beforeRawSha256":old["_rawConfigurationSha256"],
                          "afterRawSha256":new["_rawConfigurationSha256"],"canonicalEventFiltersSha256":filter_proof,
                          "canonicalConfigurationSha256":before[generation][name]["configurationSha256"]})
    return proof
def public(origin,path):
    need(origin in ORIGINS and path in BASELINES,"Unexpected public verification")
    req=Request(origin+path+"?preflight=facility1510",headers={"Cache-Control":"no-cache"})
    try:
        with build_opener(NoRedirect()).open(req,timeout=30) as res:return res.status,res.read()
    except HTTPError as exc:
        if exc.code==404:return 404,b""
        raise
def verify_public(get=public):
    for origin in ORIGINS:
        for path,h in BASELINES.items():
            status,raw=get(origin,path)
            need((status==404 if h is None else status==200 and sha(raw)==h),"Production public baseline changed: "+path)
def hosting(a):
    url=HOST+f"sites/{SITE}/channels/live/releases"
    latest=a.request(url+"?pageSize=1").get("releases",[]);need(latest,"Production Hosting has no release")
    row=latest[0];release=row["name"];version=row["version"]["name"]
    need(re.fullmatch(re.escape(f"sites/{SITE}/") + r"(?:channels/live/)?releases/[A-Za-z0-9_-]+",release) and re.fullmatch(re.escape(f"sites/{SITE}/versions/")+r"[A-Za-z0-9_-]+",version),"Invalid rollback pointer")
    config=a.request(HOST+version)
    need(config.get("status")=="FINALIZED" and isinstance(config.get("config"),dict),"Rollback version not finalized")
    files={}
    for f in a.list(HOST+version+"/files","files"):
        path=f.get("path","");h=f.get("hash","")
        need(path.startswith("/") and path not in files and re.fullmatch("[a-f0-9]{64}",h),"Invalid Hosting inventory")
        files[path]=h
    need(len(files)>500 and all((path in files)==(h is not None) for path,h in BASELINES.items()),"Hosting rollback inventory incomplete or new asset already present")
    need(a.request(url+"?pageSize=1")["releases"][0]["name"]==release,"Hosting drift during read")
    return {"release":release,"version":version,"fileCount":len(files),"inventorySha256":digest(files),"configSha256":digest(config["config"]),"targetPriorHashes":{"/"+path.removeprefix("public/"):files.get("/"+path.removeprefix("public/")) for path in HOSTING}},config["config"],files
def rules(a):
    release=a.request(RULES+f"projects/{PROJECT}/releases/cloud.firestore")
    name=release.get("rulesetName","")
    need(re.fullmatch(re.escape(f"projects/{PROJECT}/rulesets/")+r"[A-Za-z0-9_-]+",name),"Wrong active rules pointer")
    files=a.request(RULES+name)["source"]["files"]
    need(len(files)==1 and files[0]["name"]=="firestore.rules","Unexpected active rules format")
    raw=files[0]["content"].encode()
    need(raw and b"rules_version" in raw,"Active Firestore rules source unavailable")
    need(a.request(RULES+f"projects/{PROJECT}/releases/cloud.firestore")["rulesetName"]==name,"Rules drift during read")
    return {"pointer":name,"sha256":sha(raw)},raw
def permissions(a,witness):
    s=witness.get("serviceConfig",{});b=witness.get("buildConfig",{})
    runtime=s.get("serviceAccountEmail","");builder=b.get("serviceAccount","").split("/")[-1] or NUMBER+"-compute@developer.gserviceaccount.com"
    for email in (runtime,builder):account(email)
    granted=set(a.request(CRM+"projects/"+PROJECT+":testIamPermissions",PERMISSIONS).get("permissions",[]))
    missing={"project":sorted(PERMISSIONS-granted)}
    for role,identity in (("runtime",runtime),("builder",builder)):
        found=a.request(account(identity)+":testIamPermissions",{"iam.serviceAccounts.actAs"}).get("permissions",[])
        missing[role]=[] if "iam.serviceAccounts.actAs" in found else ["iam.serviceAccounts.actAs"]
    return {"runtime":runtime,"builder":builder,"witness":WITNESS,"witnessRevision":s.get("revision"),"missing":missing}
def audit(candidate,stage,out):
    guard(os.environ);accepted=acceptance(stage.read_bytes());manifest=verify_candidate(candidate)
    import google.auth
    from google.auth.transport.requests import Request as GoogleRequest
    credentials,_=google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    credentials.refresh(GoogleRequest());a=Reader(credentials.token)
    verify_project(a);fields_before={};before=inventory(a,fields_before)
    for uri in (CF1+TARGET,CF2+TARGET,RUN+SERVICE):a.absent(uri)
    witness=a.request(CF2+WITNESS)
    need(witness.get("name")==WITNESS and witness.get("state")=="ACTIVE" and witness.get("environment")=="GEN_2","Production Management write-callable identity witness unavailable")
    permit=permissions(a,witness)
    host,config,files=hosting(a);rule,raw=rules(a)
    verify_public()
    # Same strict comparisons as before; collect every component independently
    # instead of short-circuiting on the first mismatch. No retry or relaxation.
    fields_after={}
    after=inventory(a,fields_after)
    host_after=hosting(a)[0]
    rule_after=rules(a)[0]
    order_proof=verify_baseline(out,before,after,host,host_after,rule,rule_after,fields_before,fields_after)
    out.mkdir(parents=True,exist_ok=False)
    for fn,obj in (("function-inventory.json",before),("hosting-rollback.json",{"metadata":host,"config":config,"files":files})):
        (out/fn).write_text(json.dumps(obj,sort_keys=True,indent=2)+"\n")
    (out/"active.firestore.rules").write_bytes(raw)
    (out/"source.zip").write_bytes((candidate/"source.zip").read_bytes())
    for path,h in HOSTING.items():
        dest=out/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes((candidate/path).read_bytes())
    ok=not any(permit["missing"].values())
    receipt={"status":"PASS_PRODUCTION_READ_ONLY" if ok else "BLOCKED_PERMISSION","project":PROJECT,"application":APP,
             "candidate":manifest,"stagingReceiptSha256":STAGE_SHA,"stagingSourceRevision":STAGE_REV,
              "functionAbsent":True,"functionInventorySha256":digest(before),"functionCounts":{k:len(v) for k,v in before.items()},
             "functionConfigurationComparison":"strict-v2-production-eventarc-unique-eventFilters-permutation-only-v3",
             "eventFilterOrderingReconciliations":order_proof,
             "hosting":host,"rules":rule,"permissions":permit,"cloudWrites":False,"deploymentAuthorized":False,"localRulesProofRequired":True}
    (out/"receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    print(json.dumps({"status":receipt["status"],"permissionsMissing":permit["missing"],"runtime":permit["runtime"],"builder":permit["builder"],"functionAbsent":True,"cloudWrites":False,"eventFilterOrderingReconciliations":order_proof},sort_keys=True))
    need(ok,"Production release permission check blocked; do not change IAM")
if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[1]=="package":package(Path(sys.argv[2]),Path(sys.argv[3]))
    elif len(sys.argv)==5 and sys.argv[1]=="audit":audit(Path(sys.argv[2]),Path(sys.argv[3]),Path(sys.argv[4]))
    else:raise SystemExit("Unexpected read-only operation")
