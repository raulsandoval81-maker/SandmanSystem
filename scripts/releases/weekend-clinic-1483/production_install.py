"""Production clinic-only source overlay. Requires pinned signed-in staging acceptance."""
import importlib,io,json,os,re,sys,zipfile
from pathlib import Path
from urllib.parse import urlsplit
import prepare as p
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"honor-1129"))
pre=importlib.import_module("release-production-preflight")
installer=importlib.import_module("release-split-functions-hosting")
PROJECT="sandmandashboard"
WORKFLOW="raulsandoval81-maker/SandmanSystem/.github/workflows/weekend-clinic-1483-production.yml@refs/heads/main"
ACCEPTANCE_SHA="15037f148da59fb1662770ea204b3e81c43958d9e2548585e0662b7b6140837a"
def guard():
    wanted={"GITHUB_REPOSITORY":"raulsandoval81-maker/SandmanSystem","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
            "GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":p.APP,
            "CLINIC_PHASE":"APPROVE_WEEKEND_CLINIC_1483_PRODUCTION"}
    p.require(all(os.environ.get(k)==v for k,v in wanted.items()),"Wrong protected production release context")
def stage_acceptance(path):
    data=path.read_bytes();p.require(p.sha(data)==ACCEPTANCE_SHA,"Unverified staging acceptance archive")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        p.require(z.namelist()==["clinic-stage-acceptance.json"],"Unexpected acceptance receipt shape")
        s=json.loads(z.read("clinic-stage-acceptance.json"))
    p.require(s["status"]=="PASS_STAGING_CLINIC_ACCEPTANCE" and s["project"]=="sandman-combat-staging"
        and s["application"]==p.APP and s["installedRun"]==52351627731 and s["syntheticRecords"]==5
        and s["cleanupVerified"] is True and s["realAwards"]==0 and s["productionTouched"] is False
        and all(s[k] is True for k in ("approvedVisitor","unauthorizedAndArchivedExcluded","unrelatedCoachDenied","browser")),
        "Signed-in staging acceptance not complete")
class Writes:
    def __init__(self,a):self.api=a
    def __call__(self,url,label,*,method="POST",body=None,data=None,signed=False,mime=None):
        d=urlsplit(url);h,path=d.netloc,d.path
        p.require(d.scheme=="https" and not d.fragment,"Invalid write endpoint")
        targetpaths={f"/v2/{pre.PARENT}/functions/{n}" for n in p.TARGETS}
        site="/v1beta1/"+pre.SITE
        version=re.escape(site)+r"/versions/[A-Za-z0-9_-]+"
        source_only=(path in targetpaths and method=="PATCH" and d.query=="updateMask=buildConfig.source"
            and isinstance(body,dict) and set(body)=={"name","buildConfig"} and body["name"]==path.removeprefix("/v2/")
            and set(body["buildConfig"])=={"source"} and set(body["buildConfig"]["source"])=={"storageSource"})
        hosting_only=(path==site+"/versions" and method=="POST" and isinstance(body,dict) and set(body)=={"config"}
            or re.fullmatch(version+r":populateFiles",path) and method=="POST" and isinstance(body,dict) and set(body)=={"files"}
            or re.fullmatch(version,path) and method=="PATCH" and d.query=="updateMask=status" and body=={"status":"FINALIZED"}
            or path==site+"/releases" and method=="POST" and d.query.startswith("versionName=") and body=={} and re.fullmatch(r"versionName=sites%2Fsandman-main%2Fversions%2F[A-Za-z0-9_-]+",d.query))
        allowed=(
          h=="cloudfunctions.googleapis.com" and (
            path=="/v2/"+pre.PARENT+"/functions:generateUploadUrl" and method=="POST" and body=={"environment":"GEN_2"} or source_only) or
          h=="firebasehosting.googleapis.com" and hosting_only or
          h=="upload-firebasehosting.googleapis.com" and re.fullmatch(re.escape("/upload/"+pre.SITE)+r"/versions/[A-Za-z0-9_-]+/files/[0-9a-f]{64}",path) and method=="POST" or
          signed and h=="storage.googleapis.com" and path.startswith("/"+installer.UPLOAD_BUCKET+"/") and method=="PUT"
        )
        p.require(allowed,"Write outside two Functions and Sandman Hosting")
        headers={} if signed else dict(self.api.headers)
        if mime:headers["Content-Type"]=mime
        with self.api.session.request(method,url,headers=headers,json=body,data=data,allow_redirects=False,timeout=(10,110)) as r:
            p.require(r.status_code in (200,201,204),f"{label}: HTTP {r.status_code}")
            return r.json() if r.content and data is None else {}
def validate_root(root):
    manifest=json.loads((root/"manifest.json").read_text())
    p.require(manifest=={"applicationSha":p.APP,"hosting":p.HOSTING,"environment":"production"},"Wrong production bundle")
    for k,digest in p.HOSTING.items():p.require(p.sha((root/k).read_bytes())==digest,"Production Hosting payload mismatch")
    return manifest
def check_row(row,n,receipt):
    p.require(row["serviceConfig"]["revision"]==receipt["revision"] and row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]==receipt["source"]
        and p.sha(json.dumps(row,sort_keys=True).encode())==receipt["metadataSha256"],"Production Function baseline drift: "+n)
def serving(a,n,row):
    service=a.get(pre.RUN+pre.PARENT+"/services/"+n.lower(),"Verify serving revision for "+n)
    traffic=service.get("trafficStatuses",[])
    p.require(not service.get("reconciling") and service.get("terminalCondition",{}).get("state")=="CONDITION_SUCCEEDED"
        and len(traffic)==1 and traffic[0].get("percent")==100
        and traffic[0].get("revision","").split("/")[-1]==row["serviceConfig"]["revision"],"Function traffic did not converge: "+n)
def signed_out(a):
    for n in p.TARGETS:
        with a.session.post(f"https://us-central1-{PROJECT}.cloudfunctions.net/{n}",json={"data":{}} if n=="incrementXp" else {},allow_redirects=False,timeout=(10,30)) as r:
            p.require(r.status_code in (401,403),"Signed-out denial regression: "+n)
def release(root,receipt_path,acceptance_path,journal):
    guard();stage_acceptance(acceptance_path);receipt=p.receipt_at(receipt_path,"production");manifest=validate_root(root)
    def log(stage,**fields):
        with journal.open("a") as f:f.write(json.dumps({"stage":stage,**fields},sort_keys=True)+"\n")
        print(stage,flush=True)
    a=pre.auth();write=Writes(a)
    needed={"cloudfunctions.functions.get","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","run.services.get","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.releases.get"}
    a.permits(f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}",needed,"Production release permissions")
    old_host=receipt["hostingRollback"]
    p.require(pre.base.latest(a.get)==(old_host["release"],old_host["version"]),"Production Hosting baseline drift")
    cfg=a.get(pre.base.HOSTING+old_host["version"],"Read exact rollback Hosting")["config"]
    p.require(p.sha(json.dumps(cfg,sort_keys=True).encode())==old_host["configSha256"],"Production Hosting configuration drift")
    for origin,rows in receipt["hosting"].items():
        p.require(origin in installer.CDNS,"Unexpected production origin")
        for path,expected in rows.items():
            with a.session.get(origin+"/"+path.removeprefix("public/")+"?clinic-baseline=1483",headers={"Cache-Control":"no-cache"},allow_redirects=False,timeout=(10,30)) as r:
                p.require(r.status_code==200 and p.sha(r.content)==expected["sha256"],"Production CDN baseline changed: "+path)
    rule=installer.rules_live(a)
    before={};rollback={};payload={};transports={}
    for n in p.TARGETS:
        evidence=receipt["functions"][n];row=pre.function(a,n);check_row(row,n,evidence)
        for identity in {row["buildConfig"].get("serviceAccount","").split("/")[-1],row["serviceConfig"]["serviceAccountEmail"]}:
            p.require(identity.endswith("@"+PROJECT+".iam.gserviceaccount.com") or identity=="889326401061-compute@developer.gserviceaccount.com","Unexpected production identity")
            a.permits("https://iam.googleapis.com/v1/projects/-/serviceAccounts/"+identity,{"iam.serviceAccounts.actAs"},"Existing identity permissions")
        raw=pre.get_archive(a,n,evidence["source"])
        changes={k:(root/"modules"/n/k).read_bytes() for k in (f"lib/modules/{n}.js",p.ENGINE,p.ACCESS)}
        p.require(p.sha(changes[p.ENGINE])==p.ENGINE_NEW and p.sha(changes[p.ACCESS])==p.ACCESS_HASH and p.sha(changes[f"lib/modules/{n}.js"])==p.TARGETS[n],"Production payload module mismatch")
        payload[n]=p.overlay_archive(raw,changes,evidence,n)
        before[n]=row;rollback[n]=raw;transports[n]=installer.run_invariants(a,n,row)
        p.require(pre.function(a,n)==row,"Production baseline changed during rollback capture")
    signed_out(a)
    inventory=pre.base.inventory(a.get,old_host["version"])
    target,blobs=installer.old_apply.safe_overlay(inventory,{"/"+k.removeprefix("public/"):v for k,v in manifest["hosting"].items()},root)
    installer.old_apply.save=log
    log("ROLLBACK_VERIFIED",project=PROJECT,application=p.APP,hosting=old_host["version"],functions={n:receipt["functions"][n]["revision"] for n in before})
    version=installer.old_apply.prepare_hosting(a.get,write,cfg,target,blobs)
    p.require(pre.base.latest(a.get)==(old_host["release"],old_host["version"]) and installer.rules_live(a)==rule,"Production pointer drift")
    applied={};published=None;uncertain=None
    try:
        for n in p.TARGETS:
            uncertain=n;log("RECONCILE_IF_INTERRUPTED",resource=n)
            after=installer.patch(a,write,n,before[n],payload[n],log);applied[n]=after;uncertain=None
            actual=pre.get_archive(a,n,after["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
            p.require(p.archive_members(actual)==p.archive_members(payload[n]) and installer.config_invariants(after)==installer.config_invariants(before[n])
                and installer.run_invariants(a,n,after)==transports[n],"Production Function or runtime changed outside reviewed scope")
            serving(a,n,after)
            log("VERIFIED_FUNCTION",function=n,revision=after["serviceConfig"]["revision"],archiveSha256=p.sha(actual))
        signed_out(a)
        p.require(installer.rules_live(a)==rule and pre.base.latest(a.get)==(old_host["release"],old_host["version"])
            and all(pre.function(a,n)==row for n,row in applied.items()),"Live anchors drifted")
        uncertain="hosting";published=installer.publish_hosting(a,write,old_host["release"],version);uncertain=None
        installer.verify_hosting(a,{**manifest["hosting"],p.HELPER:p.HELPER_HASH})
        p.require(installer.rules_live(a)==rule and pre.base.latest(a.get)==(published,version)
            and all(pre.function(a,n)==row for n,row in applied.items()),"Final readback changed")
        log("PASS_PRODUCTION_CLINIC_ONLY",project=PROJECT,application=p.APP,hostingRelease=published,hostingVersion=version,
            functions={n:row["serviceConfig"]["revision"] for n,row in applied.items()},noRecordWrites=True)
    except Exception:
        if uncertain or installer.rules_live(a)!=rule:
            log("STOP_NO_RETRY_RECONCILE_LIVE",resource=uncertain);raise
        if published:log("RESTORED_HOSTING",release=installer.publish_hosting(a,write,published,old_host["version"]))
        else:p.require(pre.base.latest(a.get)==(old_host["release"],old_host["version"]),"Hosting rollback pointer drifted")
        for n,row in reversed(list(applied.items())):
            restored=installer.patch(a,write,n,row,rollback[n],log)
            actual=pre.get_archive(a,n,restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
            p.require(p.archive_members(actual)==p.archive_members(rollback[n]) and installer.config_invariants(restored)==installer.config_invariants(before[n])
                and installer.run_invariants(a,n,restored)==transports[n],"Failed exact Function rollback")
            serving(a,n,restored)
            log("RESTORED_FUNCTION",function=n,revision=restored["serviceConfig"]["revision"])
        log("STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK");raise
if __name__=="__main__":release(*(Path(v).resolve() for v in sys.argv[1:]))
