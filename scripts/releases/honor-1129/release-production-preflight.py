"""Protected, read-only preflight for the signed-in-staging-qualified #1129 production scope."""
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import quote
import zipfile
import io

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"staging"))
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from importlib import import_module
base = import_module("athlete-os-cleanup-production.preflight")
signed_source = import_module("sprint3-group-skill-release")
REPO="raulsandoval81-maker/SandmanSystem"
PROJECT="sandmandashboard"
NUMBER="889326401061"
SITE="sites/sandman-main"
PARENT=f"projects/{PROJECT}/locations/us-central1"
CF="https://cloudfunctions.googleapis.com/v2/"
RUN="https://run.googleapis.com/v2/"
RULES="https://firebaserules.googleapis.com/v1/"
ACCOUNT="github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
APP="604ff4fcb6986dce3fa42ca3c334d574f86c20a7"
WORKFLOW=".github/workflows/honor-1129-production.yml"
RECOVERY_WORKFLOW=".github/workflows/honor-1129-split-apply.yml"
RECOVERY_READ_ONLY_PHASE="HONOR_1129_RECOVERY_READ_ONLY"
OLD_ZIP="3434492233b736f10d288c094ff5d6609f30dcdce01c20de62aeb1fae5fd525e"
STAGE_ZIP="e3b1a2801c0af08c05cf1d866ae2d52271eb159cb123ad0fc4c3f836431c027b"
RULE_SHA="d64698dfc0a9845c25fcb990d4cb262ba6184a7fe23e511e0d436b1d9e1bba22"
FUNCTIONS={
 "spartanSessionCall":("spartansessioncall-00001-yec","1796077151032250"),
 "xpHttp":("xphttp-00155-ziv","1796340935184309"),
 "incrementXp":("incrementxp-00146-piv","1790959874082770"),
}
RECOVERY_FUNCTIONS={
 "spartanSessionCall":("spartansessioncall-00003-jic","1796861518341019","00e259b4c28ca8c54c4e23c35782d6c9810d070b46c930b7378bebaa1b5f2ad4"),
 "xpHttp":("xphttp-00156-can","1796861567396578","dfe9d578bbe0a8e99feef77718f9161b4b9d61ecb806955d5762f8f2b44bd095"),
 "incrementXp":("incrementxp-00148-mot","1796861669720057","daa5cd1a0d148e37fb8b4aace5e572f4472d1c28f1fa425251aa7e0e26a0c2c4"),
}
RECOVERY_IMAGE="us-central1-docker.pkg.dev/sandmandashboard/gcf-artifacts/sandmandashboard__us--central1__increment_xp@sha256:37bffa348a074cbe0aa494173900953d42a0d90fe7ca4c0ad6cf83026d6da630"
RECOVERY_BASE="us-central1-docker.pkg.dev/serverless-runtimes/google-22-full/runtimes/nodejs22"
RECOVERY_XP_REVISION=RECOVERY_FUNCTIONS["incrementXp"][0]
RECOVERY_XP_V1_PATH=f"/apis/serving.knative.dev/v1/namespaces/{PROJECT}/revisions/{RECOVERY_XP_REVISION}"
require, sha, canonical=base.require, base.sha, base.canonical

def guard(env, phase):
 workflow=RECOVERY_WORKFLOW if phase==RECOVERY_READ_ONLY_PHASE else WORKFLOW
 expected={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
           "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":f"{REPO}/{workflow}@refs/heads/main",
           "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"CONFIRM_PHASE":phase}
 require(all(env.get(k)==v for k,v in expected.items()),"Wrong protected production context")

def offline(staging_path,baseline_path):
 require(sha(staging_path.read_bytes())==STAGE_ZIP and sha(baseline_path.read_bytes())==OLD_ZIP,
         "Unverified staging or last production baseline artifact")
 with zipfile.ZipFile(staging_path) as z:
  deployed=json.loads(z.read("honor-adult-deploy.jsonl").splitlines()[-1])
  accepted=json.loads(z.read("honor-adult-acceptance.json"))
  off=json.loads(z.read("honor-adult-schedule.json"))
 require(deployed["applicationSha"]==accepted["source"]==off["source"]==APP
         and deployed["stage"]=="PASS_STAGING_ADULT_DELTA"
         and accepted["status"]=="PASS_AUTHENTICATED_STAGING_SCHEDULE_OFF"
         and accepted["checked"]==["youth","teen","adult"] and accepted["cleanup"] is True
         and off["status"]=="PASS_STAGING_SCHEDULE_INACTIVE"
         and all(x["project"]=="sandman-combat-staging" and x["productionTouched"] is False
                 and x["schedulerInactive" if x is deployed else "scheduleInactive"] is True for x in (deployed,accepted,off)),
         "Staging release, synthetic acceptance or inactive scheduler evidence differs")
 with zipfile.ZipFile(baseline_path) as z:
  baseline=json.loads(z.read("receipt.json"))
  raw=z.read("rollback.firestore.rules")
 require(baseline["project"]==PROJECT and baseline["site"]=="sandman-main"
         and baseline["deploymentAuthorized"] is False and baseline["status"]=="PASS_READ_ONLY_BASELINE"
         and baseline["firestore"]["baselineSha256"]==RULE_SHA==sha(raw),"Previous rollback baseline scope or rules differs")
 return baseline

def auth():
 import google.auth
 from google.auth.transport.requests import Request
 import requests
 path=Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"])
 account=json.loads(path.read_bytes())
 require(account.get("type")=="service_account" and account.get("project_id")==PROJECT
         and account.get("client_email")==ACCOUNT,"Unexpected protected production identity")
 creds,_=google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
 creds.refresh(Request())
 return API(requests.Session(),creds.token)

class API:
 def __init__(self,session,token):
  self.session=session
  self.headers={"Authorization":"Bearer "+token,"Accept-Encoding":"identity"}
 def req(self,url,label,body=None,media=False):
  from urllib.parse import urlsplit
  dest=urlsplit(url)
  standard=dest.netloc in {"firebase.googleapis.com","firestore.googleapis.com",
       "cloudfunctions.googleapis.com","firebaserules.googleapis.com","firebasehosting.googleapis.com",
       "run.googleapis.com","cloudresourcemanager.googleapis.com","iam.googleapis.com","storage.googleapis.com"}
  pinned_xp=(dest.netloc=="us-central1-run.googleapis.com" and dest.path==RECOVERY_XP_V1_PATH
             and not dest.query)
  require(dest.scheme=="https" and (standard or pinned_xp) and not dest.fragment,"Unexpected read-only endpoint")
  if body is not None:
   require(dest.path.endswith((":testIamPermissions",":generateDownloadUrl",":batchGet")),"Unexpected production POST")
  method="GET" if body is None else "POST"
  with self.session.request(method,url,headers=self.headers,json=body,allow_redirects=False,timeout=(10,60),stream=media) as r:
   require(r.status_code==200,f"{label}: HTTP {r.status_code}")
   if not media:return r.json()
   out=bytearray()
   for b in r.iter_content(65536):
    out.extend(b)
    require(len(out)<=150*1024*1024,"Rollback archive exceeds read limit")
   return bytes(out)
 def get(self,url,label):
  return self.req(url,label)
 def permits(self,url,wanted,label):
  present=self.req(url+":testIamPermissions",label,{"permissions":sorted(wanted)}).get("permissions",[])
  require(wanted<=set(present),label+": missing "+", ".join(sorted(wanted-set(present))))

def inactive(api):
 root=f"projects/{PROJECT}/databases/(default)/documents"
 names=[f"{root}/spartanDeliverySettings/{n}" for n in ("system","honor1129StageTestBackup")]
 read=api.req("https://firestore.googleapis.com/v1/"+root+":batchGet","Read scheduler flags only",
              {"documents":names,"mask":{"fieldPaths":["enabled","honor1129TestRun"]}})
 rows={row.get("missing") or row.get("found",{}).get("name"):row for row in read}
 require(set(rows)==set(names) and len(read)==2 and rows[names[1]].get("missing")==names[1],
         "Unknown scheduler or pending rollback marker")
 system=rows[names[0]].get("found",{})
 fields=system.get("fields",{})
 require(fields.get("enabled",{"booleanValue":False})=={"booleanValue":False} and "honor1129TestRun" not in fields,
         "Production shared scheduling is not off")
 return system.get("updateTime")

def function(api,name):
 require(name in FUNCTIONS,"Function not approved")
 resource=f"{PARENT}/functions/{name}"
 row=api.get(CF+resource,"Read "+name)
 require(row["name"]==resource and row["state"]=="ACTIVE" and row["environment"]=="GEN_2"
         and row["buildConfig"]["entryPoint"]==name and row["serviceConfig"].get("allTrafficOnLatestRevision") is True
         and not row.get("eventTrigger"),"Unexpected Function invariants: "+name)
 return row

def get_archive(api,name,source):
 bucket,obj,generation=source["bucket"],source["object"],str(source["generation"])
 require(bucket==f"gcf-v2-sources-{NUMBER}-us-central1" and obj==name+"/function-source.zip" and generation.isdigit(),
         "Source pointer not the exact production object")
 endpoint=f"{CF}{PARENT}/functions/{name}"
 try:
  signed=api.req(endpoint+":generateDownloadUrl","Generate read-only rollback URL for "+name,{})["downloadUrl"]
  raw=signed_source.download_resolved_source(signed,source,require_generation=True)
 except (ValueError,RuntimeError,KeyError):
  raw=api.req(f"https://storage.googleapis.com/storage/v1/b/{bucket}/o/{quote(obj,safe='')}?alt=media&generation={generation}",
              "Read exact rollback archive for "+name,media=True)
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  names=z.namelist()
  require(bool(names) and len(names)==len(set(names)) and z.testzip() is None,"Invalid rollback ZIP")
 return raw

def verify_recovery_xp(api,revision):
 require(revision==RECOVERY_XP_REVISION,"Unexpected XP fallback revision")
 v1=api.get("https://us-central1-run.googleapis.com"+RECOVERY_XP_V1_PATH,"Verify pinned XP image")
 require(v1["status"]["imageDigest"]==RECOVERY_IMAGE,"XP fallback image drift")
 rr=api.get(RUN+PARENT+"/services/incrementxp/revisions/"+revision,"Verify XP fallback runtime")
 c=rr["containers"][0]
 require(c.get("baseImageUri")==RECOVERY_BASE and c.get("buildInfo",{}).get("functionTarget")=="incrementXp",
         "XP fallback runtime drift")

def capture(api,baseline,record,*, split_github=False, recovery=False):
 def phase(s):
  record["lastPhase"]=s
  print(s,flush=True)
 phase("Production project; scheduler verified separately by operator" if split_github else "Production project and shared schedule")
 project=api.get("https://firebase.googleapis.com/v1beta1/projects/"+PROJECT,"Verify production Firebase project")
 require(project["projectId"]==PROJECT and str(project["projectNumber"])==NUMBER,"Wrong production Firebase project")
 if not split_github:
  record["schedulerVersion"]=inactive(api)
 else:
  record["operatorChecksPending"]=["scheduler-off","rules-publish-and-rollback-permissions"]
 phase("Live Hosting rollback version and inventory")
 old=baseline["hosting"]
 release,version=base.latest(api.get)
 require((release,version)==(old["rollbackRelease"],old["rollbackVersion"]),"Production Hosting has advanced from the reviewed baseline")
 state=api.get(base.HOSTING+version,"Read exact Hosting rollback version")
 require(state["status"]=="FINALIZED" and canonical(state["config"])==old["configSha256"],
         "Hosting config drift from the reviewed rollback version")
 inv=base.inventory(api.get,version)
 require(len(inv)==old["fileCount"] and canonical(inv)==old["manifestSha256"],"Hosting inventory drift")
 record["hosting"]={"release":release,"version":version,"inventorySha256":canonical(inv),"configSha256":canonical(state["config"])}
 phase("Live Rules release and exact rollback bytes")
 ptr_url=RULES+f"projects/{PROJECT}/releases/cloud.firestore"
 ptr=api.get(ptr_url,"Verify production Rules pointer")["rulesetName"]
 require(ptr==baseline["firestore"]["rollbackRuleset"],"Production Rules pointer drifted")
 files=api.get(RULES+ptr,"Verify production rollback Rules bytes")["source"]["files"]
 require(len(files)==1 and files[0]["name"]=="firestore.rules" and sha(files[0]["content"].encode())==RULE_SHA,
         "Production Rules rollback fingerprint drifted")
 record["rules"]={"pointer":ptr,"sha256":RULE_SHA}
 records={}
 targets={n:v[:2] for n,v in RECOVERY_FUNCTIONS.items()} if recovery else FUNCTIONS
 for name,(revision,generation) in targets.items():
  phase("Read exact function rollback archive: "+name)
  row=function(api,name)
  source=row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
  require(row["serviceConfig"]["revision"]==revision and str(source["generation"])==generation,"Production revision drift: "+name)
  if name=="spartanSessionCall" and not recovery:
   require(canonical(row)==baseline["functions"]["targets"][name]["configurationSha256"],"Spartan configuration drift")
  raw=get_archive(api,name,source)
  service=api.get(RUN+PARENT+"/services/"+name.lower(),"Read existing transport for "+name)
  require(service["name"]==PARENT+"/services/"+name.lower(),"Wrong Cloud Run service")
  if recovery:
   traffic=service.get("trafficStatuses",[])
   require(not service.get("reconciling") and service["terminalCondition"]["state"]=="CONDITION_SUCCEEDED"
           and len(traffic)==1 and traffic[0].get("percent")==100
           and traffic[0].get("revision","").split("/")[-1]==revision
           and sha(raw)==RECOVERY_FUNCTIONS[name][2],"Live recovery revision or source drift: "+name)
   if name=="incrementXp":
    verify_recovery_xp(api,revision)
  require(function(api,name)==row,"Function changed while verifying rollback")
  records[name]=row
  record["functions"][name]={"revision":revision,"source":source,"sourceSha256":sha(raw),"sourceSize":len(raw),
     "configurationSha256":canonical(row),"transport":{"ingress":service.get("ingress"),"invokerIamDisabled":service.get("invokerIamDisabled",False)}}
 phase("Effective production update and rollback permissions")
 required={"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get",
           "firebasehosting.sites.update"}
 if not split_github:
  required|={"firebaserules.rulesets.create","firebaserules.releases.update"}
 api.permits(f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}",required,"Production permissions")
 for name,row in records.items():
  if recovery and name!='incrementXp': continue
  identities={row["buildConfig"].get("serviceAccount","").split("/")[-1],row["serviceConfig"]["serviceAccountEmail"]}
  for identity in identities:
   require(re.fullmatch(rf"(?:[a-z][a-z0-9-]+@{PROJECT}\.iam\.gserviceaccount\.com|{NUMBER}-compute@developer\.gserviceaccount\.com)",identity),
           "Unsupported existing runtime/build identity: "+name)
   api.permits("https://iam.googleapis.com/v1/projects/-/serviceAccounts/"+identity,{"iam.serviceAccounts.actAs"},"Existing identity permissions: "+name)
 phase("Final read-only drift check")
 require((split_github or inactive(api)==record["schedulerVersion"]) and base.latest(api.get)==(release,version)
         and api.get(ptr_url,"Final Rules pointer")["rulesetName"]==ptr
         and all(function(api,n)==row for n,row in records.items()),"Production drift during preflight")

def main(argv, env):
 phase, staging, baseline_path, output=argv
 baseline=offline(Path(staging),Path(baseline_path))
 if phase=="offline":
  print("PASS: verified exact staging and rollback evidence")
 else:
  require(phase in ("preflight","split-github-preflight","recovery-read-only"),"Unsupported execution mode")
  recovery=phase=="recovery-read-only"
  split_github=phase in ("split-github-preflight","recovery-read-only")
  expected_phase=(RECOVERY_READ_ONLY_PHASE if recovery else
                  "HONOR_1129_SPLIT_GITHUB_READ_ONLY" if split_github else
                  "HONOR_1129_PRODUCTION_READ_ONLY_SCHEDULE_OFF")
  guard(env,expected_phase)
  record={"project":PROJECT,"applicationSha":APP,"status":"STOP_NO_RETRY","readOnly":True,
          "functions":{},"productionTouched":False}
  try:
   capture(auth(),baseline,record,split_github=split_github,recovery=recovery)
   record["status"]=("PASS_RECOVERY_READ_ONLY" if recovery else
                     "PASS_GITHUB_SPLIT_PREFLIGHT_OPERATOR_CHECKS_PENDING" if split_github else
                     "PASS_PRODUCTION_ROLLBACK_AND_PERMISSIONS")
   print(record["status"],flush=True)
  finally:
   Path(output).write_text(json.dumps(record,indent=2,sort_keys=True)+"\n")

if __name__=="__main__":
 main(sys.argv[1:], os.environ)
