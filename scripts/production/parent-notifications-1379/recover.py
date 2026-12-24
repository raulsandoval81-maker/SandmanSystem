"""Recover the #1379 owner release stopped after exact trigger creation.
Never create a new trigger/version, grant IAM, change Rules, or write test records.
"""
import argparse,base64,gzip,hashlib,io,json,os,re,subprocess,sys,time,zipfile
from pathlib import Path
from urllib.parse import urlencode

REPO="raulsandoval81-maker/SandmanSystem"
PROJECT="sandmandashboard"
ORIGINAL_RUN="51681712187"
ORIGINAL_HEAD="feaee8035d7ac621c39b51b0b4095241fdeb1de5"
ORIGINAL_ARTIFACT=17807706430
ORIGINAL_DIGEST="sha256:4e9fa83492d14835e2bbb355fc4027d97138549cac8b641c95a859642ae50748"
WORKFLOW=".github/workflows/parent-notifications-1379-recovery.yml"
APPROVAL="APPROVE_PARENT_1379_RECOVERY"
APPLICATION="be2bf8325d033b3c0dcfd9dcd7f098813a5d2f33"
TRIGGER="projects/sandmandashboard/locations/nam5/triggers/schedulechangenotices-935573"
DESTINATION="projects/sandmandashboard/locations/us-central1/functions/scheduleChangeNotices"
STAGED="sites/sandman-main/versions/b7ebb0bf10ce1a7d"
BASELINE=("sites/sandman-main/channels/live/releases/1798150199831000","sites/sandman-main/versions/c7eeeac15d8a530e","projects/sandmandashboard/rulesets/26633522-96da-4e8e-b7b8-7bf425d6c5d2")
ACCOUNT="889326401061-compute@developer.gserviceaccount.com"
CODE="scripts/production/parent-notifications-1379/recover.py"

def req(ok,msg):
    if not ok:raise RuntimeError(msg)

def gh(path):
    return json.loads(subprocess.check_output(["gh","api",f"repos/{REPO}/{path}"],text=True))

def verify_artifact(id_, digest, root):
    raw=subprocess.check_output(["gh","api",f"repos/{REPO}/actions/artifacts/{id_}/zip"])
    req("sha256:"+hashlib.sha256(raw).hexdigest()==digest,"Artifact SHA mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=[i.filename for i in z.infolist() if not i.is_dir()]
        req(len(names)==len(set(names)) and all(not p.startswith("/") and ".." not in Path(p).parts for p in names),"Unsafe artifact")
        req(all((root/p).is_file() and (root/p).read_bytes()==z.read(p) for p in names),"Kit bytes changed")

def verify_run(id_, head, workflow, jobs):
    run=gh("actions/runs/"+str(id_))
    req(run["path"]==workflow and run["head_branch"]=="main" and run["head_sha"]==head and run["event"]=="workflow_dispatch" and run["run_attempt"]==1 and run["status"]=="completed" and run["conclusion"]=="success" and run["repository"]["full_name"]==REPO,"Protected run not verified")
    rows=gh("actions/runs/"+str(id_)+"/attempts/1/jobs")["jobs"]
    req(all(len([j for j in rows if j["name"]==name and j["conclusion"]=="success"])==1 for name in jobs),"Protected job absent")

def gate(args,root,kit):
    req(args.approval==APPROVAL and re.fullmatch(r"[0-9]+",args.run) and re.fullmatch(r"[a-f0-9]{40}",args.head),"Recovery approval required")
    req(gh("git/ref/heads/main")["object"]["sha"]==args.head,"Main moved")
    verify_run(args.run,args.head,WORKFLOW,("protected-recovery",))
    rec=gh("actions/runs/"+args.run+"/artifacts")["artifacts"]
    a=[x for x in rec if x["name"]=="parent-1379-recovery-"+args.run and not x["expired"]]
    req(len(a)==1 and re.fullmatch(r"sha256:[a-f0-9]{64}",a[0]["digest"]),"Recovery artifact unavailable")
    verify_artifact(a[0]["id"],a[0]["digest"],kit)
    req(json.loads((kit/"recovery-approval.json").read_text())=={"run":args.run,"head":args.head,"approval":APPROVAL,"originalRun":ORIGINAL_RUN,"originalArtifact":ORIGINAL_ARTIFACT,"originalDigest":ORIGINAL_DIGEST,"project":PROJECT,"application":APPLICATION,"trigger":TRIGGER,"stagedHosting":STAGED},"Wrong recovery scope")
    file=gh("contents/"+CODE+"?ref="+args.head)
    req(file["encoding"]=="base64" and (kit/CODE).read_bytes()==base64.b64decode(file["content"]),"Unreviewed recovery code")
    verify_run(ORIGINAL_RUN,ORIGINAL_HEAD,".github/workflows/parent-notifications-1379-production.yml",("package","protected-owner-release"))
    art=gh("actions/artifacts/"+str(ORIGINAL_ARTIFACT))
    req(not art["expired"] and art["digest"]==ORIGINAL_DIGEST and art["workflow_run"]["id"]==int(ORIGINAL_RUN) and art["workflow_run"]["head_sha"]==ORIGINAL_HEAD,"Original kit moved")
    verify_artifact(ORIGINAL_ARTIFACT,ORIGINAL_DIGEST,root)
    req(json.loads((root/"owner-approval.json").read_text())=={"run":ORIGINAL_RUN,"head":ORIGINAL_HEAD,"approval":"APPROVE_PARENT_1379_PRODUCTION","project":PROJECT,"application":APPLICATION,"safeguardingActivation":False},"Original approval differs")

def check_journal(root):
    rows=[json.loads(x) for x in (root/"release-journal.jsonl").read_text().splitlines() if x]
    req([x["stage"] for x in rows]==["START","ROLLBACK_ARCHIVES_SAVED","INACTIVE_HOSTING_CREATED","TRIGGER_CREATE_REQUEST","FUNCTION_OPERATION","STOP_NO_RETRY"],"Unexpected partial release journal")
    req(rows[0]=={"stage":"START","run":ORIGINAL_RUN,"head":ORIGINAL_HEAD,"rollbackHosting":BASELINE[1],"ruleset":BASELINE[2]},"Original journal identity")
    req(rows[1]["directory"]==str(root/"rollback") and rows[2]["version"]==STAGED and rows[2]["rollback"]==BASELINE[1] and rows[3]["function"]=="scheduleChangeNotices" and rows[4]["function"]=="scheduleChangeNotices" and rows[4]["operation"]=="projects/sandmandashboard/locations/us-central1/operations/operation-1798153349044-66369339f18d3-3af89cf1-046d4c11" and rows[5]["error"]=="Eventarc destination differs","Unexpected recovery state")
    return rows

def destination_ok(e):
    return e.get("destination")=={"cloudFunction":DESTINATION} and e.get("serviceAccount")==ACCOUNT and all(c.get("code",0) in (0,"OK") for c in (e.get("conditions") or {}).values())

def verify_trigger(r,t,raw):
    s=r.old.snapshot(t,r.NEW)
    f,run,_,iam=s
    event=f["eventTrigger"]
    expected=r.trigger_spec()
    for k,v in expected.items():
        if k=="eventFilters":
            req({(x["attribute"],x["value"],x.get("operator","")) for x in event[k]}=={(x["attribute"],x["value"],x.get("operator","")) for x in v},"Function event filter differs")
        else:req(event[k]==v,"Function event configuration differs: "+k)
    req(event["trigger"]==TRIGGER and event["pubsubTopic"]=="projects/sandmandashboard/topics/eventarc-nam5-schedulechangenotices-935573-840","New trigger identity changed")
    req(f["serviceConfig"]["serviceAccountEmail"]==ACCOUNT and f["buildConfig"]["serviceAccount"].endswith("/serviceAccounts/"+ACCOUNT),"Trigger identities differ")
    req(not run.get("invokerIamDisabled",False) and not any({"allUsers","allAuthenticatedUsers"}&set(b.get("members",[])) for b in iam.get("bindings",[])),"Trigger not private")
    actual=r.pf.j("https://eventarc.googleapis.com/v1/"+TRIGGER,t)
    req(destination_ok(actual),"Eventarc destination/identity/readiness differs")
    filters={(x["attribute"],x["value"],x.get("operator","")) for x in actual["eventFilters"]}
    req(filters=={("type","google.cloud.firestore.document.v1.written",""),("database","(default)",""),("namespace","(default)",""),("document","paraSchedule/{locationId}","match-path-pattern")},"Actual Eventarc filters differ")
    r.old.archive(t,r.NEW,s,r.SHA(raw))
    return s

def overlay(before, assets):
    result=dict(before)
    for p,raw in assets.items():
        result[p]=hashlib.sha256(gzip.compress(raw,compresslevel=9,mtime=0)).hexdigest()
    req(set(result)==set(before)|set(assets) and all(result[p]==v for p,v in before.items() if p not in assets),"Unrelated Hosting change")
    return result

def main(args):
    root=Path(args.original).resolve()
    kit=Path(__file__).resolve().parents[3]
    gate(args,root,kit)
    rows=check_journal(root)
    sys.path.insert(0,str(root/"scripts/production/parent-notifications-1379"))
    sys.path.insert(0,str(root/"scripts/production"))
    import release as r
    r.HEAD=args.head
    receipt=r.pkg.verify(root/"package")
    req(r.PLAN["application"]==APPLICATION and set(r.TARGETS)=={"getParentInbox","markParentInboxRead","bulletin","scheduleChangeNotices"},"Release application/scope differs")
    req(rows[3]["eventTrigger"]==r.trigger_spec(),"Journal trigger request differs")
    t=r.old.token()
    req(r.pointers(t)==BASELINE,"Live pointers changed")
    r.old.safe_disabled(t)
    rules=r.pf.j(r.pf.RULES+BASELINE[2],t)["source"]["files"]
    req(len(rules)==1 and r.SHA(rules[0]["content"].encode())==r.PLAN["rulesSha"],"Rules bytes changed")
    req(r.pf.j(r.pf.DB,t)["locationId"]=="nam5","Database region changed")
    assets={p:(root/"package/hosting"/p[1:]).read_bytes() for p in r.PLAN["assets"]}
    bundles={n:(root/"package"/(n+".zip")).read_bytes() for n in r.TARGETS}
    prior=r.old.function_inventory(t)
    states={}
    for n,pin in r.PLAN["existing"].items():
        prior_state=json.loads((root/"rollback"/(n+".json")).read_text())
        now=r.old.snapshot(t,n)
        req(list(now)==prior_state and now[0]["serviceConfig"]["revision"]==pin["revision"],"Original callable moved: "+n)
        raw,src=r.old.archive(t,n,now,pin["sha"])
        req(str(src["generation"])==pin["generation"] and raw==(root/"rollback"/(n+".zip")).read_bytes(),"Rollback archive differs")
        r.old.public_denial(n)
        states[n]=now
    trigger=verify_trigger(r,t,bundles[r.NEW])
    previous=json.loads((root/"rollback/hosting.json").read_text())
    before=r.old.host_inventory(t,BASELINE[1])
    old_config=r.old.api(t,r.pf.HOST+BASELINE[1])["config"]
    req(previous=={"version":BASELINE[1],"config":old_config,"files":before},"Rollback Hosting changed")
    expected=overlay(before,assets)
    staged=r.old.api(t,r.pf.HOST+STAGED)
    req(staged["status"]=="FINALIZED" and staged["config"]==old_config and r.old.host_inventory(t,STAGED)==expected,"Staged Hosting mismatch")
    for p,pin in r.PLAN["assets"].items():
        if pin["previous"]:
            for origin in ("https://sandmancombat.com","https://sandman-main.web.app"):
                req(r.pkg.git_blob(r.pf.get(origin+p+"?recover1379="+str(time.time_ns())))==pin["previous"],"Live Hosting asset moved: "+p)
    r.unchanged(t,BASELINE)
    r.old.note("PASS_PARENT_1379_RECOVERY_PREFLIGHT",trigger=TRIGGER,hosting=STAGED,safeguardingDisabled=True)
    if not args.apply:return
    r.old.JOURNAL=root/"recovery-journal.jsonl"
    with r.old.JOURNAL.open("x") as f:
        f.write(json.dumps({"stage":"RECOVERY_STARTED","run":args.run,"head":args.head,"trigger":TRIGGER,"stagedHosting":STAGED})+"\n");f.flush();os.fsync(f.fileno())
    installed={r.NEW:trigger}
    for n in r.PLAN["existing"]:
        t=r.old.token()
        req(verify_trigger(r,t,bundles[r.NEW])==trigger,"Trigger moved")
        installed[n]=r.patch_callable(t,n,bundles[n],states[n],BASELINE)
    def verify(t):
        now=r.old.function_inventory(t)
        req(set(now)==set(prior) and all(now[k]==v for k,v in prior.items() if k not in r.TARGETS),"Unrelated Function changed")
        req(verify_trigger(r,t,bundles[r.NEW])==trigger,"Trigger moved")
        for n in r.PLAN["existing"]:
            state=r.old.snapshot(t,n)
            req(state==installed[n],"Verified callable moved")
            r.old.archive(t,n,state,r.SHA(bundles[n]));r.old.public_denial(n)
        r.old.safe_disabled(t)
    t=r.old.token()
    r.unchanged(t,BASELINE);verify(t)
    req(r.old.host_inventory(t,STAGED)==expected,"Staged Hosting changed")
    r.old.note("HOSTING_CUTOVER_REQUEST",version=STAGED,rollback=BASELINE[1])
    release=r.old.api(t,r.pf.HOST+r.old.CHANNEL+"/releases?"+urlencode({"versionName":STAGED}),"POST",{})
    actual=r.pointers(t)
    req(actual[1:]==(STAGED,BASELINE[2]) and release["version"]["name"]==STAGED and r.old.host_inventory(t,STAGED)==expected,"Hosting release mismatch")
    for p,raw in assets.items():
        for origin in ("https://sandmancombat.com","https://sandman-main.web.app"):
            for attempt in range(8):
                if r.pf.get(origin+p+"?parent1379="+str(time.time_ns()))==raw:break
                time.sleep(5)
            else:raise RuntimeError("Public Hosting bytes differ: "+p)
    verify(t)
    r.old.note("PASS_PARENT_1379_PRODUCTION",hosting=STAGED,ruleset=BASELINE[2],functions=list(r.TARGETS),hostingFiles=len(assets),safeguardingDisabled=True,recoveredTrigger=TRIGGER)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--run",required=True);p.add_argument("--head",required=True);p.add_argument("--approval",required=True)
    p.add_argument("--original",required=True);p.add_argument("--apply",action="store_true")
    try:main(p.parse_args())
    except Exception as e:
        print(json.dumps({"stage":"STOP_NO_RETRY","error":str(e)}),flush=True)
        raise
