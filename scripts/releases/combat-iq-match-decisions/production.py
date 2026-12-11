"""Publish the exact verified Combat IQ Match Decisions Hosting overlay. No other writes."""
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import sys
import time
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parent
A=Path(sys.argv[2]).resolve()
M=json.loads(Path(sys.argv[3]).read_text())
CDNS=("https://sandmancombat.com","https://sandman-main.web.app")
REPO="raulsandoval81-maker/SandmanSystem"
PROJECT="sandmandashboard"
SITE="sites/sandman-main"

def require(p,m):
    if not p: raise ValueError(m)

def sha(blob):return hashlib.sha256(blob).hexdigest()
def endpoint_ok(url,method):
    u=urlsplit(url)
    if u.scheme!="https" or u.fragment:return False
    if u.netloc=="firebasehosting.googleapis.com" and u.path.startswith("/v1beta1/"+SITE+"/"):
        path=u.path.removeprefix("/v1beta1/" + SITE + "/")
        return (method=="POST" and bool(re.fullmatch(r"versions|releases|versions/[A-Za-z0-9_-]+:populateFiles",path))) or (method=="PATCH" and bool(re.fullmatch(r"versions/[A-Za-z0-9_-]+",path)))
    return u.netloc=="upload-firebasehosting.googleapis.com" and method=="POST" and bool(re.fullmatch(r"/upload/sites/sandman-main/versions/[A-Za-z0-9_-]+/files/[a-f0-9]{64}",u.path))
spec=M["paths"]
paths=set(["/assets/js/combat-iq/foundations-style-packs.mjs","/assets/js/combat-iq/match-decisions-catalog.mjs","/assets/js/combat-iq/match-decisions-panel.mjs","/assets/js/combat-iq/match-decisions-session.mjs","/assets/js/combat-iq/match-decisions.mjs","/assets/js/combat-iq/question-bank.js","/athletes/combat-iq/combat-iq.js","/data/combat-iq/v2/catalog.json","/data/combat-iq/v2/match-decisions-cif-central-hs-folkstyle-2027.json","/data/combat-iq/v2/match-decisions-ifma-youth-core-2026.json","/data/combat-iq/v2/match-decisions-usa-boxing-core-2026.json","/data/combat-iq/v2/match-decisions-usaw-freestyle-iq1-2027.json","/data/combat-iq/v2/match-decisions-usaw-greco-roman-iq1-2027.json","/data/combat-iq/v2/match-decisions-usaw-kids-folkstyle-2027.json","/data/combat-iq/v2/usaw-freestyle-iq1-2027.json","/data/combat-iq/v2/usaw-greco-roman-iq1-2027.json"])
require(M["candidate"]=="8e86071bea35ac86f0a77e491a05411d9e1218e2" and M["staging"]=={"runId":48887265840,"jobId":150344260776,"expectedFixtureCleanups":10},"Wrong staging evidence")
require(set(spec)==paths and len(spec)==16 and sum(v["productionBefore"]==404 for v in spec.values())==11,"Unexpected release scope")
data={}
for route,row in spec.items():
    require(re.fullmatch(r"/(?:assets/js/combat-iq|athletes/combat-iq|data/combat-iq/v2)/[a-zA-Z0-9_.-]+",route),"Out-of-scope package path")
    blob=(A/"public"/route.lstrip("/")).read_bytes()
    require(sha(blob)==row["candidateSha256"],"Wrong reviewed bytes: "+route)
    data[route]=blob
if sys.argv[1]=="verify":
    assert endpoint_ok("https://firebasehosting.googleapis.com/v1beta1/sites/sandman-main/releases","POST")
    assert not endpoint_ok("https://firebasehosting.googleapis.com/v1beta1/sites/sandman-combat-staging/releases","POST")
    assert not endpoint_ok("https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents","POST")
    print("PASS: exact 16-file Match Decisions package and Hosting-only write boundary")
    sys.exit(0)

require(sys.argv[1]=="production","Wrong release operation")
wanted={"GITHUB_REPOSITORY":REPO,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
"GITHUB_WORKFLOW_REF":REPO+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
"IQ_ACTION":"combat-iq-match-decisions-production","IQ_CONFIRM_PROJECT":"sandman-combat-staging","IQ_APPROVAL":"COMBAT_IQ_MATCH_DECISIONS_PRODUCTION_16_FILES"}
require(all(os.environ.get(k)==v for k,v in wanted.items()),"Incorrect protected context")
sys.path.insert(0,str(ROOT.parent/"honor-1129"))
r=importlib.import_module("release-split-functions-hosting")
p=r.p
api=p.auth()
writer=r.Writes(api)
def write(url,label,**kw):
    require(endpoint_ok(url,kw.get("method","POST")),"Write outside exact production Hosting site")
    return writer(url,label,**kw)
def log(stage,**values):print(json.dumps({"stage":stage,"project":PROJECT,**values},sort_keys=True),flush=True)
def check(expected):
    def one(item):
        cdn,path,value=item
        with api.session.get(cdn+path+"?iqfoundations="+uuid4().hex,headers={"Cache-Control":"no-cache, no-store"},allow_redirects=False,timeout=(10,25)) as res:
            if value==404:require(res.status_code==404,"New path already exists: "+path)
            else:require(res.status_code==200 and sha(res.content)==value,"Hash mismatch: "+cdn+path)
    with ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(one,((c,k,v) for c in CDNS for k,v in expected.items())))
props=api.get("https://firebase.googleapis.com/v1beta1/projects/"+PROJECT,"Verify production project")
require(props["projectId"]==PROJECT and str(props["projectNumber"])==p.NUMBER,"Wrong production project")
before=p.base.latest(api.get)
baseline=api.get(p.base.HOSTING+before[1],"Read exact rollback Hosting version")
inventory=p.base.inventory(api.get,before[1])
require(baseline["name"]==before[1] and baseline["status"]=="FINALIZED" and len(inventory)>100 and len(inventory)==int(baseline["fileCount"]),"Incomplete rollback inventory")
old={k:v["productionBefore"] for k,v in spec.items()}
require(set(data)&set(inventory)=={k for k,v in old.items() if v!=404},"Production scope moved")
check(old)
require(p.base.latest(api.get)==before,"Production changed during preflight")
api.permits("https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT,{"firebasehosting.sites.update"},"Production Hosting publish and rollback")
expected,blobs=r.old_apply.safe_overlay(inventory,{k:v['candidateSha256'] for k,v in spec.items()},A)
require(set(expected)-set(inventory)=={k for k,v in old.items() if v==404},"Unexpected added Hosting paths")
require(all(expected[k]==v for k,v in inventory.items() if k not in data),"Out-of-scope Hosting change")
r.old_apply.save=log
version=r.old_apply.prepare_hosting(api.get,write,baseline["config"],expected,blobs)
require(p.base.latest(api.get)==before,"Production changed before publish")
log("RECONCILE_IF_INTERRUPTED",rollbackVersion=before[1],candidateVersion=version)
released=r.publish_hosting(api,write,before[0],version)
try:
    for delay in (0,3,8,15,25):
        if delay:time.sleep(delay)
        try:
            check({k:v["candidateSha256"] for k,v in spec.items()})
            break
        except (OSError,ValueError):
            if delay==25:raise
    require(p.base.latest(api.get)==(released,version),"Production moved during verification")
except Exception:
    require(p.base.latest(api.get)==(released,version),"Production moved; stop to reconcile")
    restored=r.publish_hosting(api,write,released,before[1])
    check(old)
    log("STOP_NO_RETRY_ROLLBACK_VERIFIED",release=restored,rollbackVersion=before[1])
    raise
log("PASS_COMBAT_IQ_MATCH_DECISIONS_PRODUCTION",release=released,version=version,assets=len(data),tested=M["candidate"])
