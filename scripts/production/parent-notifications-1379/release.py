"""Protected owner execution for exact #1379. No rules, IAM grants, backfill or test writes."""
import argparse, copy, gzip, hashlib, io, json, os, re, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.parse import urlencode
from urllib.error import HTTPError
import package as pkg

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
sys.path.insert(0,str(ROOT/"scripts/production/communications-1374"))
import owner_release as old
pf=old.pf
PLAN=json.loads((HERE/"baseline.json").read_text())
REPO=old.REPO
PROJECT=old.PROJECT
PARENT=old.PARENT
APPROVAL="APPROVE_PARENT_1379_PRODUCTION"
WORKFLOW=".github/workflows/parent-notifications-1379-production.yml"
TARGETS=tuple(PLAN["existing"])+(PLAN["trigger"],)
NEW=PLAN["trigger"]
ACCOUNT=old.ACCOUNT
old.TARGETS=TARGETS
old.EXISTING=set(PLAN["existing"])
old.NEW={NEW}
REQ=old.REQ
SHA=old.SHA
CHANNEL=old.CHANNEL
RULESET=PLAN["ruleset"]
VERSION=PLAN["hostingVersion"]
FILES=[
 "scripts/production/parent-notifications-1379/baseline.json",
 "scripts/production/parent-notifications-1379/package.py",
 "scripts/production/parent-notifications-1379/release.py",
 "scripts/production/communications-1374/owner_release.py",
 "scripts/production/communications-1374/preflight.py",
 "scripts/production/communications-1374/baseline.json",
 "scripts/production/adult_quest_1325_production_preflight.py",
 "scripts/staging/adult_quest_1325_preflight.py",
 "scripts/staging/adult_quest_1325_preflight.json",
 "scripts/staging/adult_quest_full_staging.py",
]

def gate(args):
    import base64
    REQ(args.approval==APPROVAL and re.fullmatch(r"[0-9]+",args.run) and re.fullmatch(r"[0-9a-f]{40}",args.head),"Exact approval required")
    run=old.gh("actions/runs/"+args.run)
    REQ(run["path"]==WORKFLOW and run["event"]=="workflow_dispatch" and run["run_attempt"]==1 and run["head_branch"]=="main" and run["head_sha"]==args.head and run["repository"]["full_name"]==REPO and run["status"]=="completed" and run["conclusion"]=="success","Protected approval not successful")
    REQ(old.gh("git/ref/heads/main")["object"]["sha"]==args.head,"Main moved")
    jobs=old.gh("actions/runs/"+args.run+"/attempts/1/jobs")["jobs"]
    for name in ("package","protected-owner-release"):
        found=[j for j in jobs if j["name"]==name]
        REQ(len(found)==1 and found[0]["conclusion"]=="success","Missing protected job: "+name)
    art=[a for a in old.gh("actions/runs/"+args.run+"/artifacts")["artifacts"] if a["name"]=="parent-1379-owner-kit-"+args.run]
    REQ(len(art)==1 and not art[0]["expired"] and re.fullmatch(r"sha256:[a-f0-9]{64}",art[0]["digest"]),"Owner kit absent")
    # Verify bytes of the downloaded kit from the successful protected run.
    raw=subprocess.check_output(["gh","api",f"repos/{REPO}/actions/artifacts/{art[0]['id']}/zip"])
    REQ("sha256:"+SHA(raw)==art[0]["digest"],"Artifact digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=[x.filename for x in z.infolist() if not x.is_dir()]
        REQ(len(names)==len(set(names)) and all(not p.startswith("/") and ".." not in Path(p).parts for p in names),"Unsafe artifact")
        REQ(all((ROOT/p).is_file() and (ROOT/p).read_bytes()==z.read(p) for p in names),"Kit differs")
    receipt=json.loads((ROOT/"owner-approval.json").read_text())
    REQ(receipt=={"run":args.run,"head":args.head,"approval":APPROVAL,"project":PROJECT,"application":PLAN["application"],"safeguardingActivation":False},"Wrong gate receipt")
    for path in FILES:
        row=old.gh("contents/"+path+"?ref="+args.head)
        REQ(row["encoding"]=="base64" and (ROOT/path).read_bytes()==base64.b64decode(row["content"]),"Unreviewed helper "+path)
    return pkg.verify(ROOT/"package")

def pointers(t):
    r=old.pointers(t)
    REQ(r[2]==RULESET,"Rules pointer changed")
    return r

def unchanged(t,baseline):
    REQ(pointers(t)==baseline and old.gh("git/ref/heads/main")["object"]["sha"]==HEAD,"Production or reviewed head moved")

def bootstrap(t):
    identity=pf.j("https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT,t)
    REQ(identity["projectId"]==PROJECT and str(identity["projectNumber"])==old.NUMBER,"Wrong project")
    base=pointers(t)
    REQ(base[1]==VERSION,"Hosting baseline moved")
    rules=pf.j(pf.RULES+RULESET,t)["source"]["files"]
    REQ(len(rules)==1 and rules[0]["name"]=="firestore.rules" and SHA(rules[0]["content"].encode())==PLAN["rulesSha"],"Rules bytes differ")
    old.safe_disabled(t)
    REQ(pf.j(pf.DB,t)["locationId"]==PLAN["databaseRegion"],"Database moved")
    service=pf.j("https://iam.googleapis.com/v1/"+old.BUILD_ACCOUNT,t)
    REQ(service["email"]==ACCOUNT and not service.get("disabled",False),"Existing account unavailable")
    got=pf.j("https://iam.googleapis.com/v1/"+old.BUILD_ACCOUNT+":testIamPermissions",t,body={"permissions":["iam.serviceAccounts.actAs"]})
    REQ("iam.serviceAccounts.actAs" in got.get("permissions",[]),"Owner cannot act as existing account")
    # Known valid owner permissions from the previous protected release, plus Eventarc.
    needed={"cloudfunctions.functions.get","cloudfunctions.functions.list","cloudfunctions.functions.create","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","run.services.get","run.services.getIamPolicy","firebasehosting.sites.get","firebasehosting.sites.update","cloudbuild.builds.get","cloudbuild.builds.create","eventarc.triggers.create","eventarc.triggers.get"}
    got=pf.j("https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT+":testIamPermissions",t,body={"permissions":sorted(needed)})
    REQ(needed<=set(got.get("permissions",[])),"Missing owner permission: "+",".join(sorted(needed-set(got.get("permissions",[])))))
    # No IAM grant: require an existing unconditioned event receiver and invoker
    # for this existing identity, verified before any live write.
    policy=json.loads(old.cmd("gcloud","projects","get-iam-policy",PROJECT,"--account",old.OPERATOR,"--format=json"))
    roles={x["role"] for x in policy.get("bindings",[]) if not x.get("condition") and "serviceAccount:"+ACCOUNT in x.get("members",[])}
    REQ("roles/eventarc.eventReceiver" in roles and "roles/run.invoker" in roles,"Existing trigger account needs verified Eventarc receiver and Run invoker permissions; no IAM changes authorized")
    enabled=json.loads(old.cmd("gcloud","services","list","--enabled","--project",PROJECT,"--account",old.OPERATOR,"--format=json"))
    names={x.get("config",{}).get("name") for x in enabled}
    REQ({"eventarc.googleapis.com","pubsub.googleapis.com","cloudfunctions.googleapis.com","run.googleapis.com","cloudbuild.googleapis.com"}<=names,"Required existing APIs not enabled")
    indexes=json.loads(old.cmd("gcloud","firestore","indexes","composite","list","--project",PROJECT,"--database=(default)","--account",old.OPERATOR,"--format=json"))
    REQ(any(x.get("state")=="READY" and "/collectionGroups/parentInbox/" in x.get("name","") and x.get("queryScope")=="COLLECTION" and any(f.get("fieldPath")=="parentUid" for f in x["fields"]) and any(f.get("fieldPath")=="createdAt" and f.get("order")=="DESCENDING" for f in x["fields"]) for x in indexes),"Inbox index not ready")
    # Exercise query shapes read-only, using no private message/athlete content.
    for coll,field,op,value in (("scheduleNotices","locationId","IN",{"arrayValue":{"values":[{"stringValue":"__release_probe__"}]}}),("paraAnnouncements","category","EQUAL",{"stringValue":"Family Resource"})):
        pf.j(pf.DB+"/documents:runQuery",t,body={"structuredQuery":{"from":[{"collectionId":coll}],"where":{"fieldFilter":{"field":{"fieldPath":field},"op":op,"value":value}},"select":{"fields":[{"fieldPath":"__name__"}]},"orderBy":[{"field":{"fieldPath":"__name__"},"direction":"ASCENDING"}],"limit":1}})
    states={}
    archives={}
    inventory=old.function_inventory(t)
    REQ(NEW not in inventory and pf.j(pf.CF+PARENT+"/functions/"+NEW,t,allow404=True) is None,"Trigger already exists")
    for n,pin in PLAN["existing"].items():
        state=old.snapshot(t,n)
        REQ(not state[0].get("eventTrigger") and state[0]["serviceConfig"]["revision"]==pin["revision"],"Callable revision drift: "+n)
        raw,src=old.archive(t,n,state,pin["sha"])
        REQ(str(src["generation"])==pin["generation"],"Archive generation drift")
        old.public_denial(n)
        states[n]=state;archives[n]=raw
    v=old.api(t,pf.HOST+VERSION)
    before=old.host_inventory(t,VERSION)
    REQ(v["status"]=="FINALIZED" and len(before)>500,"Rollback Hosting not available")
    for path,pin in PLAN["assets"].items():
        REQ((path in before)==(pin["previous"] is not None),"Hosting path drift: "+path)
        if pin["previous"]:
            for origin in ("https://sandmancombat.com","https://sandman-main.web.app"):
                REQ(pkg.git_blob(pf.get(origin+path+"?release1379="+str(time.time_ns())))==pin["previous"],"Public baseline drift: "+path)
    REQ(pointers(t)==base,"Baseline moved")
    old.note("PASS_PARENT_1379_READ_ONLY",hosting=VERSION,ruleset=RULESET,functions=len(states),triggerRegion=PLAN["databaseRegion"],safeguardingDisabled=True)
    return base,states,archives,v["config"],before,inventory

def prepare_host(t,base,config,before,assets):
    unchanged(t,base)
    expected=dict(before);blobs={}
    for path,data in assets.items():
        compressed=gzip.compress(data,compresslevel=9,mtime=0);h=SHA(compressed)
        expected[path]=h;blobs[h]=compressed
    REQ(set(expected)==set(before)|set(assets) and all(expected[p]==h for p,h in before.items() if p not in assets),"Unrelated Hosting change")
    version=old.api(t,pf.HOST+"sites/sandman-main/versions","POST",{"config":config})["name"]
    REQ(re.fullmatch(r"sites/sandman-main/versions/[A-Za-z0-9_-]+",version) and version!=VERSION,"Unexpected version")
    old.note("INACTIVE_HOSTING_CREATED",version=version,rollback=VERSION)
    rows=sorted(expected.items());needed=set()
    for i in range(0,len(rows),900):
        r=old.api(t,pf.HOST+version+":populateFiles","POST",{"files":dict(rows[i:i+900])})
        batch=set(r.get("uploadRequiredHashes",[]))
        REQ(batch<=set(blobs) and (not batch or r["uploadUrl"].rstrip("/")=="https://upload-firebasehosting.googleapis.com/upload/"+version+"/files"),"Unexpected upload")
        needed|=batch
    for h in sorted(needed):old.api(t,"https://upload-firebasehosting.googleapis.com/upload/"+version+"/files/"+h,"POST",blobs[h])
    r=old.api(t,pf.HOST+version+"?update_mask=status","PATCH",{"status":"FINALIZED"})
    REQ(r["status"]=="FINALIZED" and old.api(t,pf.HOST+version)["config"]==config and old.host_inventory(t,version)==expected,"Inactive Hosting differs")
    return version,expected

def patch_callable(t,n,raw,before,base):
    unchanged(t,base);old.safe_disabled(t)
    REQ(old.snapshot(t,n)==before,"Callable moved: "+n)
    src=old.upload(t,raw)
    unchanged(t,base)
    REQ(old.snapshot(t,n)==before,"Callable moved after upload")
    path=PARENT+"/functions/"+n
    old.note("FUNCTION_PATCH_REQUEST",function=n,archiveSha=SHA(raw))
    op=old.api(t,pf.CF+path+"?updateMask=buildConfig.source","PATCH",{"name":path,"buildConfig":{"source":{"storageSource":src}}})["name"]
    old.wait_operation(t,op,n)
    now=old.snapshot(t,n)
    REQ(old.stable(now)==old.stable(before) and now[0]["serviceConfig"]["revision"]!=before[0]["serviceConfig"]["revision"],"Callable config changed")
    old.archive(t,n,now,SHA(raw));old.public_denial(n)
    old.note("FUNCTION_VERIFIED",function=n,revision=now[0]["serviceConfig"]["revision"])
    return now

def trigger_spec():
    return {"triggerRegion":PLAN["databaseRegion"],"eventType":"google.cloud.firestore.document.v1.written","eventFilters":[{"attribute":"database","value":"(default)"},{"attribute":"namespace","value":"(default)"},{"attribute":"document","value":"paraSchedule/{locationId}","operator":"match-path-pattern"}],"retryPolicy":"RETRY_POLICY_RETRY","serviceAccountEmail":ACCOUNT}

def verify_trigger(t,raw):
    state=old.snapshot(t,NEW)
    r,run,fi,ri=state
    e=r["eventTrigger"];spec=trigger_spec()
    for k,v in spec.items():
        if k=="eventFilters":
            REQ({(x["attribute"],x["value"],x.get("operator","")) for x in e[k]}=={(x["attribute"],x["value"],x.get("operator","")) for x in v},"Trigger filters differ")
        else:REQ(e[k]==v,"Trigger configuration differs: "+k)
    REQ(r["serviceConfig"]["serviceAccountEmail"]==ACCOUNT and r["buildConfig"]["serviceAccount"].endswith("/serviceAccounts/"+ACCOUNT),"Trigger identity differs")
    REQ(not run.get("invokerIamDisabled",False) and not any({"allUsers","allAuthenticatedUsers"}&set(b.get("members",[])) for b in ri.get("bindings",[])),"Trigger is publicly invokable")
    name=e["trigger"]
    REQ(re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/locations/nam5/triggers/[A-Za-z0-9_-]+",name),"Unexpected Eventarc trigger")
    ev=pf.j("https://eventarc.googleapis.com/v1/"+name,t)
    REQ(ev["serviceAccount"]==ACCOUNT and ev.get("destination",{}).get("cloudRun",{}).get("service")==NEW.lower(),"Eventarc destination differs")
    REQ(all(c.get("code",0)==0 for c in ev.get("conditions",{}).values()),"Eventarc trigger not ready")
    old.archive(t,NEW,state,SHA(raw))
    return state

def create_trigger(t,raw,base):
    unchanged(t,base);old.safe_disabled(t)
    path=PARENT+"/functions/"+NEW
    REQ(pf.j(pf.CF+path,t,allow404=True) is None,"Trigger already exists")
    source=old.upload(t,raw)
    unchanged(t,base)
    REQ(pf.j(pf.CF+path,t,allow404=True) is None,"Trigger appeared")
    body={"name":path,"environment":"GEN_2","buildConfig":{"runtime":"nodejs22","entryPoint":NEW,"serviceAccount":old.BUILD_ACCOUNT,"source":{"storageSource":source}},"serviceConfig":{"serviceAccountEmail":ACCOUNT,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,"maxInstanceCount":20,"maxInstanceRequestConcurrency":80,"ingressSettings":"ALLOW_INTERNAL_ONLY"},"eventTrigger":trigger_spec(),"labels":{"sandman-release":"1379","sandman-source-sha":PLAN["application"]}}
    old.note("TRIGGER_CREATE_REQUEST",function=NEW,eventTrigger=trigger_spec())
    op=old.api(t,pf.CF+PARENT+"/functions?"+urlencode({"functionId":NEW}),"POST",body)["name"]
    old.wait_operation(t,op,NEW)
    # Eventarc may take a short time to become ready. Do not send synthetic events.
    for i in range(12):
        try:
            state=verify_trigger(t,raw);break
        except RuntimeError as e:
            if str(e)!="Eventarc trigger not ready":raise
            if i==11:raise
            time.sleep(5)
    old.note("TRIGGER_VERIFIED",function=NEW,revision=state[0]["serviceConfig"]["revision"])
    return state

def verify_inventory(t,prior,states,bundles):
    after=old.function_inventory(t)
    REQ(set(after)==set(prior)|{NEW} and all(after[k]==v for k,v in prior.items() if k not in TARGETS),"Unrelated Function changed")
    for n,state in states.items():
        if n==NEW:now=verify_trigger(t,bundles[n])
        else:
            now=old.snapshot(t,n);old.archive(t,n,now,SHA(bundles[n]));old.public_denial(n)
        REQ(now==state,"Verified function moved")

def main(args):
    global HEAD
    HEAD=args.head
    gate(args);t=old.token()
    baseline,states,archives,config,before,inventory=bootstrap(t)
    if not args.apply:return
    old.JOURNAL=ROOT/"release-journal.jsonl"
    with old.JOURNAL.open("x") as f:
        f.write(json.dumps({"stage":"START","run":args.run,"head":HEAD,"rollbackHosting":VERSION,"ruleset":RULESET})+"\n");f.flush();os.fsync(f.fileno())
    rollback=ROOT/"rollback";rollback.mkdir(exist_ok=False)
    for n,raw in archives.items():
        (rollback/(n+".zip")).write_bytes(raw)
        (rollback/(n+".json")).write_text(json.dumps(states[n],indent=2))
    (rollback/"hosting.json").write_text(json.dumps({"version":VERSION,"config":config,"files":before},sort_keys=True))
    old.note("ROLLBACK_ARCHIVES_SAVED",directory=str(rollback))
    assets={p:(ROOT/"package/hosting"/p[1:]).read_bytes() for p in PLAN["assets"]}
    bundles={n:(ROOT/"package"/(n+".zip")).read_bytes() for n in TARGETS}
    version,expected=prepare_host(t,baseline,config,before,assets)
    # Qualify the new private trigger before replacing any live callables.
    installed={NEW:create_trigger(old.token(),bundles[NEW],baseline)}
    for n in PLAN["existing"]:
        t=old.token()
        installed[n]=patch_callable(t,n,bundles[n],states[n],baseline)
    t=old.token()
    unchanged(t,baseline);old.safe_disabled(t);verify_inventory(t,inventory,installed,bundles)
    old.note("HOSTING_CUTOVER_REQUEST",version=version,rollback=VERSION)
    release=old.api(t,pf.HOST+CHANNEL+"/releases?"+urlencode({"versionName":version}),"POST",{})
    actual=pointers(t)
    REQ(actual[1:]==(version,RULESET) and release["version"]["name"]==version and old.host_inventory(t,version)==expected,"Hosting cutover differs")
    for p,raw in assets.items():
        for origin in ("https://sandmancombat.com","https://sandman-main.web.app"):
            for attempt in range(8):
                if pf.get(origin+p+"?parent1379="+str(time.time_ns()))==raw:break
                time.sleep(5)
            else:raise RuntimeError("Public Hosting bytes differ: "+p)
    old.safe_disabled(t);verify_inventory(t,inventory,installed,bundles)
    old.note("PASS_PARENT_1379_PRODUCTION",hosting=version,ruleset=RULESET,functions=list(TARGETS),hostingFiles=len(assets),safeguardingDisabled=True)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--run",required=True)
    p.add_argument("--head",required=True)
    p.add_argument("--approval",required=True)
    p.add_argument("--apply",action="store_true")
    try:main(p.parse_args())
    except Exception as e:
        old.note("STOP_NO_RETRY",error=str(e))
        raise
