"""Recover #84 with its existing verified callable; one Hosting asset and synthetic reads only."""
import hashlib, importlib, io, json, os, re, subprocess, sys, zipfile
from pathlib import Path
import release as r
ACTION="emergency-safety-1506-recover"
BASE="3aaac83cfa643b6ec50849738626158a23498c11"
ARTIFACT="aedc2dc461c4e672df517199acef523fd8e525c1efaad3110e814acdf63ba0e0"
REVISION="getcoachsafetyprofile-00001-nor"
HOSTHASH="2c1abb25a367e8d1e8f5c3fe80ee8e118669e4f22eb762893225c3797c14cdfc"
OLD_VERSION="sites/sandman-combat-staging/versions/05942faa29c1050e"
OLD_RULES="projects/sandman-combat-staging/rulesets/5972a9cc-aeb9-44fd-960c-9f19f2939ce8"
ROOT=Path(__file__).resolve().parents[3]
HERE=Path(__file__).resolve().parent

def guard(env):
    r.need(env.get("SAFETY_PHASE")==ACTION,"Wrong recovery action")
    return r.guard({**env,"SAFETY_PHASE":r.ACTION})

def receipt(raw):
    r.need(r.sha(raw)==ARTIFACT,"Original failed-run artifact digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        r.need(z.namelist()==["emergency-safety-stage.jsonl"],"Unexpected receipt archive")
        rows=[json.loads(line) for line in z.read(z.namelist()[0]).splitlines()]
    return receipt_rows(rows)

def receipt_rows(rows):
    events=["read-only-preflight-passed","prepared-hosting","creating-single-function","operation","new-callable-verified",
            "synthetic-callable-passed","synthetic-cleanup-verified","hosting-rollback-verified","STOP_NO_RETRY"]
    r.need([x.get("event") for x in rows]==events and all(x.get("project")==r.PROJECT and x.get("application")==r.APP for x in rows),"Original run evidence incomplete")
    r.need(rows[4].get("revision")==REVISION and rows[6].get("temporaryRecords")==4 and
           rows[7].get("retainedNewCallable")==r.NAME and rows[8].get("productionTouched") is False,
           "Original callable/cleanup/rollback not verified")
    old=rows[0]["rollbackHosting"]
    r.need(old.get("version")==OLD_VERSION and rows[0].get("previousRules")==OLD_RULES and
           rows[1].get("rollbackVersion")==OLD_VERSION,"Original rollback baseline not verified")
    return old

def verify_rollback(actual,old):
    r.need(all(actual.get(k)==old.get(k) for k in ("version","configSha256","inventorySha256","fileCount")),"Rollback Hosting version/config/inventory drifted")
def verify_callable(row,run_service):
    b,s=row.get("buildConfig",{}),row.get("serviceConfig",{})
    r.need(row.get("name")==r.TARGET and row.get("state")=="ACTIVE" and row.get("environment")=="GEN_2" and not row.get("eventTrigger")
           and b.get("entryPoint")==r.NAME and b.get("runtime")=="nodejs22"
           and b.get("serviceAccount")==f"projects/{r.PROJECT}/serviceAccounts/{r.BUILDER}" and s.get("serviceAccountEmail")==r.RUNTIME
           and s.get("revision")==REVISION and s.get("service") in {r.PARENT+"/services/getcoachsafetyprofile","projects/991554514268/locations/us-central1/services/getcoachsafetyprofile"},"Existing callable differs from verified #84 revision")
    r.need(run_service.get("latestReadyRevision","").rsplit("/",1)[-1]==REVISION and run_service.get("invokerIamDisabled") is True
           and run_service.get("ingress")=="INGRESS_TRAFFIC_ALL","Existing callable transport differs")
    return b["sourceProvenance"]["resolvedStorageSource"]
def verify_source(raw,expected_pkg):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        r.need(len(names)==len(set(names)) and set(names)==set(r.COMPILED)|{"package.json","package-lock.json","index.cjs"},"Existing callable archive scope differs")
        for path,digest in r.COMPILED.items(): r.need(r.sha(z.read(path))==digest,"Existing compiled module differs")
        r.need(r.sha(z.read("package-lock.json"))==r.SOURCE["functions/package-lock.json"],"Lockfile differs")
        r.need(json.loads(z.read("package.json"))==expected_pkg and z.read("index.cjs")==b"exports.getCoachSafetyProfile = require('./lib/modules/getCoachSafetyProfile.js').getCoachSafetyProfile;\n","Callable entrypoint differs")

def prepare(work,source):
    r.need(not work.exists(),"Fresh recovery work directory required")
    raw=source.read_bytes()
    r.need(r.sha(raw)==HOSTHASH,"Recovery script differs from reviewed hash")
    dest=work/r.HOSTFILE;dest.parent.mkdir(parents=True);dest.write_bytes(raw)

def recover(work,failed_receipt,journal):
    run=guard(os.environ)
    prior=receipt(failed_receipt.read_bytes())
    r.need(r.sha((work/r.HOSTFILE).read_bytes())==HOSTHASH,"Recovery script bytes changed")
    sys.path.insert(0,str(HERE.parent/"honor-1129"))
    helper=importlib.import_module("release-staging-install")
    pre,api,ready=helper.pre,helper.api,helper.ready
    transport=pre.transport
    def log(event,**kw):
        with journal.open("a") as f:f.write(json.dumps({"event":event,"project":r.PROJECT,"application":r.APP,"hostingSha256":HOSTHASH,**kw},sort_keys=True)+"\n")
        print(event,flush=True)
    principal=ready.account_guard(r.DEPLOYER)
    publisher=os.environ.get("SAFETY_PUBLISHER_TOKEN","")
    r.need(bool(publisher),"Staging publisher unavailable")
    ready.require_permissions(principal,ready.PROJECT_IAM,{"cloudfunctions.functions.get","cloudfunctions.functions.list"})
    ready.require_permissions(publisher,ready.PROJECT_IAM,{"run.services.get","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.releases.get","datastore.entities.get","datastore.entities.create","datastore.entities.delete"})
    before=api.inventory(principal)
    r.need(r.TARGET in before,"Verified callable missing; never recreate")
    function=api.request(principal,r.CF+r.TARGET)
    service=api.request(publisher,r.RUN)
    src=verify_callable(function,service)
    pkg=json.loads(subprocess.check_output(["git","show",r.APP+":functions/package.json"],cwd=ROOT))
    pkg["main"]="index.cjs";pkg["scripts"]={"gcp-build":""}
    raw=helper.capture_archive_at((principal,publisher),r.CF+r.TARGET,src)
    verify_source(raw,pkg)
    old=pre.current_hosting(publisher)
    verify_rollback(old,prior)
    r.need(helper.rules_ptr(publisher)==OLD_RULES,"Staging Rules changed; stop")
    r.verify_public(r.BASELINES["/coaches/safety/safety.js"])
    session=transport.sessions(publisher)
    def staff(uid):
        code,row=transport.call(r.DOCS+"/staff/"+uid,token=publisher)
        r.need(code==200 and row.get("fields",{}).get("synthetic",{}).get("booleanValue") is True,"Not a verified synthetic staff record")
        values={k:r.decode(v) for k,v in row["fields"].items() if k in ("locationId","locationIds","locations","role","status")}
        r.need(values.get("role")=="coach" and values.get("status")=="active","Unexpected synthetic staff scope")
        return values
    ids,rows=r.fixture(run,r.scope(staff("staging-coach-wrestling")),r.scope(staff("staging-outsider-coach")),"staging-coach-wrestling")
    def unchanged():
        r.need(api.inventory(principal)==before and api.request(principal,r.CF+r.TARGET)==function and
               api.request(publisher,r.RUN)==service and helper.rules_ptr(publisher)==OLD_RULES,
               "Existing function/transport/rules changed; stop")
    unchanged()
    log("recovery-preflight-verified",sourceRevision=REVISION,rollbackHosting=old,priorReceiptSha256=ARTIFACT)
    version=helper.make_version(publisher,old,{"applicationSha":r.APP,"hosting":{r.HOSTFILE:HOSTHASH}},work,log)
    def browser():
        unchanged()
        r.need(pre.current_hosting(publisher)==old,"Staging Hosting drift before publication")
        helper.publish_hosting(publisher,old["release"],version)
        r.verify_public(HOSTHASH)
        subprocess.run(["node",str(HERE/"recover_browser.mjs")],env={**os.environ,"SAFETY_FIXTURE_IDS":json.dumps(ids)},check=True)
        log("signed-in-browser-passed")
    try:
        r.run_accept(transport,publisher,ids,rows,session,browser,log)
        unchanged()
        r.need(pre.current_hosting(publisher)["version"]==version,"Hosting version differed")
        log("PASS_STAGING_RECOVERY",sourceRevision=REVISION,hosting=version,rollbackVersion=old["version"],productionTouched=False)
    except BaseException:
        latest=pre.current_hosting(publisher)
        if latest["version"]==version:
            helper.publish_hosting(publisher,latest["release"],old["version"])
            r.verify_public(r.BASELINES["/coaches/safety/safety.js"])
            log("hosting-rollback-verified",retainedCallable=r.NAME)
        log("STOP_NO_RETRY",productionTouched=False)
        raise

if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[1]=="prepare":
        guard(os.environ);prepare(Path(sys.argv[2]),Path(sys.argv[3]))
    elif len(sys.argv)==5 and sys.argv[1]=="recover":
        recover(Path(sys.argv[2]),Path(sys.argv[3]),Path(sys.argv[4]))
    else:raise SystemExit("Unexpected recovery operation")
