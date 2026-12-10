"""Apply only the staged Spartan/Honor production package; never change scheduling."""
import concurrent.futures
import copy
import importlib
import json
import os
from pathlib import Path
from datetime import datetime, timezone
import re
import subprocess
import sys
import time
from urllib.parse import unquote,urlencode,urlsplit
from urllib.request import urlopen
import zipfile

p=importlib.import_module("release-production-preflight")
art=importlib.import_module("release-package")
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"athlete-os-cleanup-production"))
old_apply=importlib.import_module("athlete-os-cleanup-production.release")
require=p.require
APP=p.APP
PACKAGE_SHA={
 "spartanSessionCall":"00e259b4c28ca8c54c4e23c35782d6c9810d070b46c930b7378bebaa1b5f2ad4",
 "xpHttp":"dfe9d578bbe0a8e99feef77718f9161b4b9d61ecb806955d5762f8f2b44bd095",
 "incrementXp":"3b9aef27518f9dcd57af45b5ab147305756549dff8f6e0878b1ae358644e2b9c",
}
ADULT={
 "public/athletes/arsenal/strength/index.html":"67ee31fea346159e6104e261c99ea24a4651bce19e34411f4cc7f0e13e7876bf",
 "public/athletes/arsenal/strength/strength.app.js":"7e1f13a96aa2bfe5d6b3a4fbafbe72cdb8527f9063e40717f80783b32accfa4f",
}
UPLOAD_BUCKET="gcf-v2-uploads-889326401061.us-central1.cloudfunctions.appspot.com"
CDNS=("https://sandman-main.web.app","https://sandmancombat.com")
PTR=p.RULES+f"projects/{p.PROJECT}/releases/cloud.firestore"
PHASE="HONOR_1129_SPLIT_FUNCTIONS_AND_HOSTING"
RECOVERY_PHASE="HONOR_1129_RESUME_XP_AND_HOSTING"
RULES_CANDIDATE_SHA="cc0afae7af6cb9b15b330c4ece7bd3c60c6dde9d756dece0aaaa6372dd1d4f0a"

def manifest():
 old=json.loads(Path(__file__).with_name("candidate.json").read_text())
 require(old["applicationSha"]=="2004d7abecd6de229a8b9f00300659130d41acaa" and
         set(old["functions"])==set(PACKAGE_SHA) and len(old["hosting"])==22 and set(ADULT)<=old["hosting"].keys(),
         "Reviewed legacy scope differs")
 return {**old["hosting"],**ADULT}

def verify_bundle(root):
 assets=manifest()
 allowed=set(assets)|{f"{n}.zip" for n in PACKAGE_SHA}|{"candidate.firestore.rules","rules.json"}
 require({q.relative_to(root).as_posix() for q in root.rglob("*") if q.is_file()}==allowed,"Unexpected release payload path")
 for k,v in {**assets,**{f"{n}.zip":v for n,v in PACKAGE_SHA.items()}}.items():
  require(p.sha((root/k).read_bytes())==v,"Release byte mismatch: "+k)
 r=json.loads((root/"rules.json").read_text())
 require(p.sha((root/"candidate.firestore.rules").read_bytes())==r["candidateSha256"]==RULES_CANDIDATE_SHA
         and r["rollbackSha256"]==p.RULE_SHA,"Unverified candidate Rules bytes")
 return assets,r

def package(app,baseline_zip,out):
 require(subprocess.check_output(["git","-C",str(app),"rev-parse","HEAD"],text=True).strip()==APP,"Unexpected application merge")
 out.mkdir()
 assets=manifest()
 for n in PACKAGE_SHA:art.source_archive(app/"functions",n,out/f"{n}.zip")
 for path,sha in assets.items():
  raw=(app/path).read_bytes()
  require(p.sha(raw)==sha,"Wrong pinned Hosting asset: "+path)
  target=out/path
  target.parent.mkdir(parents=True,exist_ok=True)
  target.write_bytes(raw)
 import tempfile
 with tempfile.TemporaryDirectory() as tmp:
  d=Path(tmp)
  with zipfile.ZipFile(baseline_zip) as z:
   require(p.sha(baseline_zip.read_bytes())==p.OLD_ZIP,"Unverified production Rules baseline ZIP")
   (d/"baseline.rules").write_bytes(z.read("rollback.firestore.rules"))
  reconcile=importlib.import_module("reconcile-staging")
  reconcile.prepare(str(app),d/"baseline.rules",d/"rules","production")
  (out/"candidate.firestore.rules").write_bytes((d/"rules/candidate.firestore.rules").read_bytes())
  (out/"rules.json").write_bytes((d/"rules/production-rules-reconciliation.json").read_bytes())
 verify_bundle(out)

class Writes:
 def __init__(self,api,*,xp_only=False):
  self.api=api
  self.functions=('incrementXp',) if xp_only else PACKAGE_SHA
 def __call__(self,url,label,*,method="POST",body=None,data=None,signed=False,mime=None):
  address=urlsplit(url)
  require(address.scheme=="https" and not address.fragment,"Invalid production write endpoint")
  host=address.netloc
  path=address.path
  allowed=(
   host=="cloudfunctions.googleapis.com" and (path=="/v2/"+p.PARENT+"/functions:generateUploadUrl"
         or path in {f"/v2/{p.PARENT}/functions/{n}" for n in self.functions}) or
   host=="firebasehosting.googleapis.com" and path.startswith("/v1beta1/"+p.SITE+"/") or
   host=="upload-firebasehosting.googleapis.com" and path.startswith("/upload/"+p.SITE+"/versions/") or
   signed and host=="storage.googleapis.com" and path.startswith("/"+UPLOAD_BUCKET+"/"))
  require(allowed,"Write path outside production allowlist")
  headers={} if signed else dict(self.api.headers)
  if mime:headers["Content-Type"]=mime
  with self.api.session.request(method,url,headers=headers,json=body,data=data,allow_redirects=False,timeout=(10,110)) as res:
   require(res.status_code in (200,201,204),f"{label}: HTTP {res.status_code}")
   return res.json() if res.content and data is None else {}

def config_invariants(row):
 return ({k:v for k,v in row["buildConfig"].items() if k not in {"build","source","sourceProvenance"}},
         {k:v for k,v in row["serviceConfig"].items() if k not in {"revision","uri"}},
         row.get("labels"),row.get("eventTrigger"),row.get("environment"))

def run_invariants(api,name,row):
 sid=p.PARENT+"/services/"+name.lower()
 service=api.get(p.RUN+sid,"Read Cloud Run transport for "+name)
 require(service["name"]==sid,"Unexpected Cloud Run service")
 version=row["serviceConfig"]["revision"]
 revision=api.get(p.RUN+sid+"/revisions/"+version,"Read Cloud Run runtime for "+name)
 require(revision["name"]==sid+"/revisions/"+version and
         revision["serviceAccount"]==row["serviceConfig"]["serviceAccountEmail"],"Runtime identity differs: "+name)
 keys=("scaling","vpcAccess","timeout","serviceAccount","containers","volumes","executionEnvironment",
       "encryptionKey","maxInstanceRequestConcurrency","serviceMesh","sessionAffinity","healthCheckDisabled","nodeSelector")
 config=copy.deepcopy({k:revision.get(k) for k in keys})
 require(bool(config["containers"]),"Missing Cloud Run runtime")
 for container in config["containers"]:
  require(bool(container.pop("image",None)),"Missing Cloud Run source image")
  if isinstance(container.get("buildInfo"),dict):container["buildInfo"].pop("sourceLocation",None)
 return service.get("ingress"),service.get("invokerIamDisabled",False),config

def patch(api,write,name,before,payload,save):
 endpoint=p.CF+p.PARENT+"/functions/"+name
 require(p.function(api,name)==before,"Function changed before source upload: "+name)
 slot=write(p.CF+p.PARENT+"/functions:generateUploadUrl","Generate source upload URL",body={"environment":"GEN_2"})
 loc,url=slot["storageSource"],slot["uploadUrl"]
 parsed=urlsplit(url)
 require(set(loc)<={"bucket","object","generation"} and loc["bucket"]==UPLOAD_BUCKET
         and re.fullmatch(r"[A-Za-z0-9_./-]+",loc["object"]) and ".." not in loc["object"].split("/")
         and parsed.netloc=="storage.googleapis.com" and parsed.scheme=="https" and parsed.query
         and unquote(parsed.path)=="/"+UPLOAD_BUCKET+"/"+loc["object"],"Unverified production upload location")
 write(url,"Upload exact approved source",method="PUT",data=payload,signed=True,mime="application/zip")
 require(p.function(api,name)==before,"Function changed during source upload: "+name)
 op=write(endpoint+"?updateMask=buildConfig.source","Update "+name+" source only",method="PATCH",
          body={"name":before["name"],"buildConfig":{"source":{"storageSource":loc}}})["name"]
 require(re.fullmatch(re.escape(p.PARENT)+r"/operations/[A-Za-z0-9_-]+",op),"Unexpected operation name")
 save("function-operation",function=name,operation=op)
 for _ in range(84):
  result=api.get(p.CF+op,"Read operation for "+name)
  if result.get("done"):
   require(not result.get("error") and result["response"]["name"]==before["name"],"Function update rejected: "+name)
   after=p.function(api,name)
   require(after["serviceConfig"]["revision"]==result["response"]["serviceConfig"]["revision"]
           and after["serviceConfig"]["revision"]!=before["serviceConfig"]["revision"],"Unverified new revision: "+name)
   return after
  time.sleep(5)
 raise RuntimeError("Function update outcome uncertain: "+name)

def require_xp_serving(api,row):
 service=api.get(p.RUN+p.PARENT+"/services/incrementxp","Verify live XP traffic")
 traffic=service.get("trafficStatuses",[])
 revision=row["serviceConfig"]["revision"]
 require(not service.get("reconciling") and service["terminalCondition"]["state"]=="CONDITION_SUCCEEDED"
         and len(traffic)==1 and traffic[0].get("percent")==100
         and traffic[0].get("revision","").split("/")[-1]==revision,"XP traffic did not converge to "+revision)

def rules_live(api):
 return api.get(PTR,"Live production Firestore Rules pointer")["rulesetName"]

def publish_hosting(api,write,previous,candidate):
 require(p.base.latest(api.get)[0]==previous,"Production Hosting changed before transition")
 row=write(p.base.HOSTING+p.SITE+"/releases?"+urlencode({"versionName":candidate}),"Publish exact Hosting version",body={})
 require(row["version"]["name"]==candidate and p.base.latest(api.get)==(row["name"],candidate),"New Hosting version failed readback")
 return row["name"]

def verify_hosting(api,assets):
 def read(pair):
  cdn,path,digest=pair
  url=cdn+"/"+path.removeprefix("public/")+"?honor-release="+APP[:12]
  with api.session.get(url,headers={"Cache-Control":"no-cache"},allow_redirects=False,timeout=(10,30)) as r:
   require(r.status_code==200 and p.sha(r.content)==digest,"Hosting content differs: "+path)
 with concurrent.futures.ThreadPoolExecutor(max_workers=6) as tasks:
  list(tasks.map(read,((site,path,digest) for site in CDNS for path,digest in assets.items())))

def signed_out(api):
 for name in PACKAGE_SHA:
  url=f"https://us-central1-{p.PROJECT}.cloudfunctions.net/{name}"
  with api.session.post(url,json={"data":{}} if name!="xpHttp" else {},allow_redirects=False,timeout=(10,30)) as r:
   require(r.status_code in (401,403),"Signed-out request did not get the expected denial: "+name)

def install_functions_and_hosting(root, baseline, sealed, operator, events, *, recovery=False):
 """Draft: call only from reviewed production workflow after operator and CI gates."""
 age=(datetime.now(timezone.utc)-datetime.fromisoformat(operator["checkedAt"].replace("Z","+00:00"))).total_seconds()
 require(0<=age<=1200,"Stale operator read")
 require(operator.get("status")=="PASS_OPERATOR_READ_ONLY" and operator.get("project")==p.PROJECT
         and operator.get("applicationSha")==APP and operator.get("schedulerEnabled") is False
         and operator.get("rollbackRuleset")==sealed["rules"]["pointer"]
         and operator.get("rollbackRulesSha256")==sealed["rules"]["sha256"],"Operator check not confirmed")
 guards={"GITHUB_REPOSITORY":p.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
         "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":p.REPO+"/.github/workflows/honor-1129-split-apply.yml@refs/heads/main",
         "CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":APP,"CONFIRM_PHASE":RECOVERY_PHASE if recovery else PHASE}
 require(all(os.environ.get(k)==v for k,v in guards.items()),"Wrong protected workflow")
 require(sealed.get("status")=="PASS_GITHUB_SPLIT_PREFLIGHT_OPERATOR_CHECKS_PENDING"
         and sealed.get("project")==p.PROJECT and sealed.get("applicationSha")==APP
         and sealed.get("readOnly") is True and sealed.get("productionTouched") is False,"Wrong GitHub check")
 assets,meta=verify_bundle(root)
 api=p.auth(); write=Writes(api,xp_only=recovery); fresh={"functions":{}}
 if recovery:
  p.capture(api,baseline,fresh,split_github=True,recovery=True)
  require(all(fresh[k]==sealed[k] for k in ("hosting","rules"))
          and all(fresh["functions"][n]["transport"]==sealed["functions"][n]["transport"] for n in PACKAGE_SHA),
          "Live Hosting, Rules or Function access differs from the approved baseline")
 else:
  p.capture(api,baseline,fresh,split_github=True)
  require(all(fresh[k]==sealed[k] for k in ("hosting","rules","functions")),"Production changed since preflight")
 targets=("incrementXp",) if recovery else PACKAGE_SHA
 prior=fresh["hosting"]; rules=fresh["rules"]["pointer"]
 require(meta["rollbackRuleset"]==rules,"Package points to different rollback Rules")
 before={n:p.function(api,n) for n in PACKAGE_SHA}
 old_source={n:p.get_archive(api,n,fresh["functions"][n]["source"]) for n in PACKAGE_SHA}
 require(all(p.sha(old_source[n])==fresh["functions"][n]["sourceSha256"]
             and p.canonical(before[n])==fresh["functions"][n]["configurationSha256"]
             for n in PACKAGE_SHA),"Function rollback evidence changed")
 runtime={n:run_invariants(api,n,row) for n,row in before.items()}
 cfg=api.get(p.base.HOSTING+prior["version"],"Read rollback Hosting")["config"]
 inventory=p.base.inventory(api.get,prior["version"])
 overlay,blobs=old_apply.safe_overlay(inventory,{"/"+k.removeprefix("public/"):v for k,v in assets.items()},root)
 old_apply.save=events
 version=old_apply.prepare_hosting(api.get,write,cfg,overlay,blobs)
 require(p.base.latest(api.get)==(prior["release"],prior["version"]) and rules_live(api)==rules,
         "Live pointer changed before Function rollout")
 deployed={}
 live=None
 def functions_expected(): return {n:deployed.get(n,row) for n,row in before.items()}
 uncertain=None
 try:
  for n in targets:
   uncertain=n
   events("reconcile-if-interrupted",resource=n)
   row=patch(api,write,n,before[n],(root/f"{n}.zip").read_bytes(),events)
   deployed[n]=row
   uncertain=None
   require(config_invariants(row)==config_invariants(before[n]) and run_invariants(api,n,row)==runtime[n],
           "Function configuration changed outside scope")
   source=p.get_archive(api,n,row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
   require(p.sha(source)==PACKAGE_SHA[n],"Published source differs")
   if recovery: require_xp_serving(api,row)
   events("verified-function",name=n,revision=row["serviceConfig"]["revision"],sourceSha256=PACKAGE_SHA[n])
  require(rules_live(api)==rules and all(p.function(api,n)==row for n,row in functions_expected().items()),
          "Live anchors drifted before Hosting")
  signed_out(api)
  uncertain="hosting"
  events("reconcile-if-interrupted",resource="hosting")
  live=publish_hosting(api,write,prior["release"],version)
  uncertain=None
  verify_hosting(api,assets)
  if recovery: require_xp_serving(api,deployed["incrementXp"])
  require(rules_live(api)==rules and p.base.latest(api.get)==(live,version)
          and all(p.function(api,n)==row for n,row in functions_expected().items()),"Final first-stage readback differs")
 except Exception:
  if uncertain or rules_live(api)!=rules:
   events("STOP_NO_RETRY_RECONCILE_LIVE",resource=uncertain)
   raise
  if live:
   events("restored-hosting",release=publish_hosting(api,write,live,prior["version"]))
  else:
   require(p.base.latest(api.get)==(prior["release"],prior["version"]),"Hosting drift before rollback")
  for n,row in reversed(list(deployed.items())):
   restored=patch(api,write,n,row,old_source[n],events)
   actual=p.get_archive(api,n,restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
   require(p.sha(actual)==fresh["functions"][n]["sourceSha256"] and
           config_invariants(restored)==config_invariants(before[n]) and run_invariants(api,n,restored)==runtime[n],
           "Function rollback not verified")
   if recovery: require_xp_serving(api,restored)
   events("restored-function",name=n,revision=restored["serviceConfig"]["revision"])
  events("STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK")
  raise
 published=api.get(p.base.HOSTING+live,"Read verified Hosting release timestamp")["releaseTime"]
 events("PASS_FUNCTIONS_HOSTING_RULES_PENDING",hosting={"release":live,"version":version,"publishedAt":published},
        rules=rules,verifiedAt=datetime.now(timezone.utc).isoformat(),schedulerChanged=False,
        recoveryScope="incrementXp-and-Hosting" if recovery else None,
        xpFallbackSource=fresh["functions"]["incrementXp"]["source"] if recovery else None,
        functions={n:{"revision":row["serviceConfig"]["revision"],"sourceSha256":PACKAGE_SHA[n]}
                   for n,row in functions_expected().items()})

def recover_functions_and_hosting(sealed, operator, rollout, events):
    """Restore only a fully verified first-stage release after prior Rules are live."""
    guard={"GITHUB_REPOSITORY":p.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
           "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":p.REPO+"/.github/workflows/honor-1129-split-apply.yml@refs/heads/main",
           "CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":APP,"CONFIRM_PHASE":"HONOR_1129_SPLIT_RESTORE_FUNCTIONS_HOSTING"}
    require(all(os.environ.get(k)==v for k,v in guard.items()),"Wrong protected rollback context")
    require(operator.get("status")=="PASS_OPERATOR_READ_ONLY" and operator.get("project")==p.PROJECT
            and operator.get("applicationSha")==APP and operator.get("schedulerEnabled") is False
            and operator.get("rollbackRuleset")==sealed["rules"]["pointer"]
            and operator.get("rollbackRulesSha256")==sealed["rules"]["sha256"],"Rules rollback not verified")
    age=(datetime.now(timezone.utc)-datetime.fromisoformat(operator["checkedAt"].replace("Z","+00:00"))).total_seconds()
    require(0<=age<=1200,"Stale operator read")
    require(rollout.get("stage")=="PASS_FUNCTIONS_HOSTING_RULES_PENDING"
            and rollout.get("applicationSha")==APP and rollout.get("project")==p.PROJECT
            and rollout.get("rules")==sealed["rules"]["pointer"] and set(rollout["functions"])==set(PACKAGE_SHA),
            "Wrong first-stage rollback receipt")
    recovery=rollout.get("recoveryScope")=="incrementXp-and-Hosting"
    api=p.auth(); write=Writes(api,xp_only=recovery); prior=sealed["hosting"]; applied=rollout["hosting"]
    require(rules_live(api)==rollout["rules"] and p.base.latest(api.get)==(applied["release"],applied["version"]),
            "Live Hosting or Rules changed")
    old=api.get(p.base.HOSTING+prior["version"],"Read older Hosting")
    require(old["status"]=="FINALIZED" and p.canonical(old["config"])==prior["configSha256"]
            and p.canonical(p.base.inventory(api.get,prior["version"]))==prior["inventorySha256"],"Hosting rollback drift")
    pending={}
    for n,digest in PACKAGE_SHA.items():
        row=p.function(api,n)
        restored=sealed["functions"][n]
        active=p.get_archive(api,n,row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
        require(rollout["functions"][n]=={"revision":row["serviceConfig"]["revision"],"sourceSha256":digest}
                and p.sha(active)==digest,"Function source drift")
        if recovery and n!="incrementXp":
            require(row["serviceConfig"]["revision"]==p.RECOVERY_FUNCTIONS[n][0],"Unchanged Function drift: "+n)
            continue
        if recovery:
            source=rollout["xpFallbackSource"]
            require(str(source["generation"])==p.RECOVERY_FUNCTIONS[n][1],"XP fallback generation drift")
            wanted=p.RECOVERY_FUNCTIONS[n][2]
        else:
            source=restored["source"]; wanted=restored["sourceSha256"]
        archive=p.get_archive(api,n,source)
        require(p.sha(archive)==wanted,"Function rollback source drift")
        pending[n]=(row,archive,run_invariants(api,n,row))
    require(rules_live(api)==rollout["rules"],"Rules pointer changed during rollback preflight")
    events("reconcile-if-interrupted",resource="hosting",direction="rollback")
    restored_host=publish_hosting(api,write,applied["release"],prior["version"])
    for n,(row,archive,runtime) in reversed(list(pending.items())):
        require(rules_live(api)==rollout["rules"],"Rules changed during rollback")
        events("reconcile-if-interrupted",resource=n,direction="rollback")
        restored=patch(api,write,n,row,archive,events)
        raw=p.get_archive(api,n,restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
        require(p.sha(raw)==(p.RECOVERY_FUNCTIONS[n][2] if recovery else sealed["functions"][n]["sourceSha256"]) and config_invariants(restored)==config_invariants(row)
                and run_invariants(api,n,restored)==runtime,"Function rollback not verified")
        if recovery: require_xp_serving(api,restored)
        events("restored-function",name=n,revision=restored["serviceConfig"]["revision"])
    require(p.base.latest(api.get)==(restored_host,prior["version"]) and rules_live(api)==rollout["rules"],
            "Final rollback pointer differs")
    events("PASS_FUNCTIONS_HOSTING_ROLLBACK",hostingRelease=restored_host)

def make_journal(path):
 def record(stage_name, **fields):
  with path.open("a") as f:
   f.write(json.dumps({"stage":stage_name,"project":p.PROJECT,"applicationSha":APP,**fields},sort_keys=True)+"\n")
  print(stage_name,flush=True)
 return record

if __name__ == "__main__":
 mode=sys.argv[1]
 if mode=="package" and len(sys.argv)==5:
  package(*(Path(x) for x in sys.argv[2:]))
 elif mode=="apply" and len(sys.argv)==7:
  stage,baseline,preflight,bundle,journal=map(Path,sys.argv[2:])
  events=make_journal(journal)
  operator=json.loads(os.environ["OPERATOR_RECEIPT"])
  install_functions_and_hosting(bundle,p.offline(stage,baseline),json.loads(preflight.read_bytes()),operator,events,recovery=os.environ.get("CONFIRM_PHASE")==RECOVERY_PHASE)
 elif mode=="restore" and len(sys.argv)==5:
  baseline, rollout, journal=map(Path,sys.argv[2:])
  events=make_journal(journal)
  recover_functions_and_hosting(json.loads(baseline.read_bytes()),json.loads(os.environ["OPERATOR_RECEIPT"]),
                               json.loads(rollout.read_bytes()),events)
 else:
  raise SystemExit("Unsupported arguments")
