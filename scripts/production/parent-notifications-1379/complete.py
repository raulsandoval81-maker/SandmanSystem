"""Finish the exact partial #1379 deployment. Only Bulletin and staged Hosting may change."""
import argparse,base64,fcntl,hashlib,io,json,os,re,subprocess,sys,time,zipfile
from pathlib import Path
from urllib.parse import urlencode

REPO="raulsandoval81-maker/SandmanSystem"
PROJECT="sandmandashboard"
APPROVAL="APPROVE_PARENT_1379_COMPLETION"
WORKFLOW=".github/workflows/parent-notifications-1379-completion.yml"
CODE="scripts/production/parent-notifications-1379/complete.py"
APP="be2bf8325d033b3c0dcfd9dcd7f098813a5d2f33"
ORIGINAL=("51681712187","feaee8035d7ac621c39b51b0b4095241fdeb1de5",17807706430,"sha256:4e9fa83492d14835e2bbb355fc4027d97138549cac8b641c95a859642ae50748")
RECOVERY=("51684009915","5191829b7dc11de7f4f4f994dd04376dcf8be6a2",17808117227,"sha256:02c111d8989c2b6bb874969258b8a8e0ecc4c3263e04e471e3acd1e29279d92a")
BASE=("sites/sandman-main/channels/live/releases/1798150199831000","sites/sandman-main/versions/c7eeeac15d8a530e","projects/sandmandashboard/rulesets/26633522-96da-4e8e-b7b8-7bf425d6c5d2")
STAGED="sites/sandman-main/versions/b7ebb0bf10ce1a7d"
TRIGGER="projects/sandmandashboard/locations/nam5/triggers/schedulechangenotices-935573"
INSTALLED={"getParentInbox":("getparentinbox-00097-duw","3e9e48be8308552eb6f86b599ae707d417a6a8590de0f659d610ad118e034172","projects/sandmandashboard/locations/us-central1/operations/operation-1798154484491-66369774ca68f-12d59757-8492c1b4"),"markParentInboxRead":("markparentinboxread-00091-gaf","1e4e89a881fa7fe2e71eb1c5fb0a853a1db9c8ae654f3ed2c96781c3532edaaa","projects/sandmandashboard/locations/us-central1/operations/operation-1798154541990-663697aba00be-a9cb7005-598f9166")}

def req(ok,msg):
    if not ok:raise RuntimeError(msg)

def gh(path):
    return json.loads(subprocess.check_output(["gh","api",f"repos/{REPO}/{path}"],text=True))

def sha(raw):return hashlib.sha256(raw).hexdigest()

def verify_zip(id_,digest,root):
    raw=subprocess.check_output(["gh","api",f"repos/{REPO}/actions/artifacts/{id_}/zip"])
    req("sha256:"+sha(raw)==digest,"Artifact digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=[i.filename for i in z.infolist() if not i.is_dir()]
        req(len(names)==len(set(names)) and all(not p.startswith("/") and ".." not in Path(p).parts for p in names),"Unsafe archive")
        req(all((root/p).is_file() and (root/p).read_bytes()==z.read(p) for p in names),"Protected artifact bytes differ")

def verify_run(run_id,head,path,jobs):
    v=gh("actions/runs/"+run_id)
    req(v["head_sha"]==head and v["head_branch"]=="main" and v["path"]==path and v["run_attempt"]==1 and v["event"]=="workflow_dispatch" and v["status"]=="completed" and v["conclusion"]=="success" and v["repository"]["full_name"]==REPO,"Protected run mismatch")
    rows=gh("actions/runs/"+run_id+"/attempts/1/jobs")["jobs"]
    req(all(sum(j["name"]==x and j["conclusion"]=="success" for j in rows)==1 for x in jobs),"Missing protected job")

def gate(args,root,prior,kit):
    req(args.approval==APPROVAL and re.fullmatch(r"\d+",args.run) and re.fullmatch(r"[a-f0-9]{40}",args.head),"Exact completion approval required")
    req(gh("git/ref/heads/main")["object"]["sha"]==args.head,"Main moved")
    verify_run(args.run,args.head,WORKFLOW,("protected-completion",))
    arts=[a for a in gh("actions/runs/"+args.run+"/artifacts")["artifacts"] if a["name"]=="parent-1379-completion-"+args.run and not a["expired"]]
    req(len(arts)==1 and re.fullmatch(r"sha256:[a-f0-9]{64}",arts[0]["digest"]),"Completion artifact missing")
    verify_zip(arts[0]["id"],arts[0]["digest"],kit)
    receipt=json.loads((kit/"completion-approval.json").read_text())
    req(receipt=={"run":args.run,"head":args.head,"approval":APPROVAL,"project":PROJECT,"application":APP,"originalArtifact":ORIGINAL[2],"recoveryArtifact":RECOVERY[2],"trigger":TRIGGER,"stagedHosting":STAGED,"remaining":["bulletin","hosting"]},"Completion scope differs")
    f=gh("contents/"+CODE+"?ref="+args.head)
    req(f["encoding"]=="base64" and base64.b64decode(f["content"])==(kit/CODE).read_bytes(),"Completion source differs")
    for info,workflow,jobs,folder in ((ORIGINAL,".github/workflows/parent-notifications-1379-production.yml",("package","protected-owner-release"),root),(RECOVERY,".github/workflows/parent-notifications-1379-recovery.yml",("review","protected-recovery"),prior)):
        run,head,id_,digest=info
        verify_run(run,head,workflow,jobs)
        v=gh("actions/artifacts/"+str(id_))
        req(not v["expired"] and v["digest"]==digest and v["workflow_run"]["id"]==int(run) and v["workflow_run"]["head_sha"]==head,"Prior artifact identity changed")
        verify_zip(id_,digest,folder)

def read_journal(p):
    return [json.loads(x) for x in p.read_text().splitlines() if x] if p.exists() else []

def journal_ok(root):
    head={"stage":"RECOVERY_STARTED","run":RECOVERY[0],"head":RECOVERY[1],"trigger":TRIGGER,"stagedHosting":STAGED}
    req(read_journal(root/"recovery-stopped-before-write.jsonl")==[head],"Prior stopped attempt differs")
    wanted=[head]
    for n,(rev,source,op) in INSTALLED.items():
        wanted += [{"stage":"FUNCTION_PATCH_REQUEST","function":n,"archiveSha":source},{"stage":"FUNCTION_OPERATION","function":n,"operation":op},{"stage":"FUNCTION_VERIFIED","function":n,"revision":rev}]
    req(read_journal(root/"recovery-journal.jsonl")==wanted,"Partial recovery journal differs")

def canonical_iam(p):
    # IAM etags and binding order are not permission changes. Preserve role,
    # member identities, conditional bindings and every other policy field.
    d={k:v for k,v in p.items() if k not in ("etag","bindings")}
    d["bindings"]=sorted([{**b,"members":sorted(b.get("members",[]))} for b in p.get("bindings",[])],key=lambda b:json.dumps(b,sort_keys=True))
    return d

def signature(r,s):
    f,run,fi,ri=s
    b=f["buildConfig"];service=f["serviceConfig"]
    stable=r.old.stable(s)
    stable["functionIam"]=canonical_iam(fi);stable["runIam"]=canonical_iam(ri)
    # Explicit security/config/source identity; no volatile Run status details.
    # snapshot() already checks ACTIVE, readiness and 100% revision traffic.
    return {"name":f["name"],"environment":f["environment"],"state":f["state"],"stable":stable,"build":b.get("build"),"source":b.get("sourceProvenance"),"revision":service["revision"],"eventTrigger":f.get("eventTrigger"),"readyRevision":run.get("latestReadyRevision"),"runtimeImage":[x.get("image") for x in run.get("template",{}).get("containers",[])],"traffic":[(x.get("revision"),x.get("percent")) for x in sorted(run.get("trafficStatuses",[]),key=lambda x:str(x.get("revision")))]}

def configuration(r,s):
    q=r.old.stable(s);q["functionIam"]=canonical_iam(s[2]);q["runIam"]=canonical_iam(s[3])
    return q

def assert_main(args):
    req(gh("git/ref/heads/main")["object"]["sha"]==args.head,"Protected main moved")

def main(args):
    root=Path(args.original).resolve();prior=Path(args.recovery).resolve();kit=Path(__file__).resolve().parents[3]
    gate(args,root,prior,kit)
    # Only import previously sealed, byte-verified scripts.
    sys.path.insert(0,str(root/"scripts/production"))
    sys.path.insert(0,str(root/"scripts/production/parent-notifications-1379"))
    import release as r
    sys.path.insert(0,str(prior/"scripts/production/parent-notifications-1379"))
    import recover as c
    c.check_journal(root);journal_ok(root)
    r.HEAD=args.head
    receipt=r.pkg.verify(root/"package")
    req(r.PLAN["application"]==APP and r.PLAN["safeguardingActivation"] is False and set(r.TARGETS)==set(INSTALLED)|{"bulletin","scheduleChangeNotices"},"Application scope mismatch")
    bundles={n:(root/"package"/(n+".zip")).read_bytes() for n in r.TARGETS}
    assets={p:(root/"package/hosting"/p[1:]).read_bytes() for p in r.PLAN["assets"]}
    for n,(_,h,_) in INSTALLED.items():
        req(sha(bundles[n])==h,"Already installed package differs")
    with (root/"completion.lock").open("a") as lock:
        fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        journal=root/"completion-journal.jsonl"
        history=read_journal(journal)
        start={"stage":"COMPLETION_STARTED","run":args.run,"head":args.head,"trigger":TRIGGER,"stagedHosting":STAGED}
        req(not history or history[0]==start and all(x["stage"] in {"COMPLETION_STARTED","FUNCTION_PATCH_REQUEST","FUNCTION_OPERATION","FUNCTION_VERIFIED","HOSTING_CUTOVER_REQUEST","PASS_PARENT_1379_PRODUCTION"} for x in history),"Unexpected completion journal")
        t=r.old.token()
        actual=r.pointers(t)
        req(actual==BASE or actual[1:]==(STAGED,BASE[2]),"Unexpected live release")
        r.old.safe_disabled(t)
        rules=r.pf.j(r.pf.RULES+BASE[2],t)["source"]["files"]
        req(len(rules)==1 and sha(rules[0]["content"].encode())==r.PLAN["rulesSha"],"Rules bytes changed")
        req(r.pf.j(r.pf.DB,t)["locationId"]=="nam5","Database region moved")
        previous=json.loads((root/"rollback/hosting.json").read_text())
        before=r.old.host_inventory(t,BASE[1])
        config=r.old.api(t,r.pf.HOST+BASE[1])["config"]
        req(previous=={"version":BASE[1],"config":config,"files":before},"Rollback Hosting changed")
        expected=c.overlay(before,assets)
        staged=r.old.api(t,r.pf.HOST+STAGED)
        req(staged["status"]=="FINALIZED" and staged["config"]==config and r.old.host_inventory(t,STAGED)==expected,"Staged Hosting differs")
        old_states={n:json.loads((root/"rollback"/(n+".json")).read_text()) for n in r.PLAN["existing"]}
        for n,pin in r.PLAN["existing"].items():
            req(sha((root/"rollback"/(n+".zip")).read_bytes())==pin["sha"],"Rollback bundle changed")
        inventory=r.old.function_inventory(t)
        signatures={}
        def verify_installed(t):
            for n,(rev,h,_) in INSTALLED.items():
                s=r.old.snapshot(t,n)
                req(s[0]["serviceConfig"]["revision"]==rev and configuration(r,s)==configuration(r,old_states[n]),"Installed callable drift: "+n)
                r.old.archive(t,n,s,h);r.old.public_denial(n)
                sig=signature(r,s)
                if n in signatures:req(sig==signatures[n],"Installed callable moved: "+n)
                else:signatures[n]=sig
            trigger=c.verify_trigger(r,t,bundles[r.NEW])
            sig=signature(r,trigger)
            if r.NEW in signatures:req(sig==signatures[r.NEW],"Trigger security/source/config changed")
            else:signatures[r.NEW]=sig
            r.old.safe_disabled(t)
        verify_installed(t)
        b=r.old.snapshot(t,"bulletin")
        pin=r.PLAN["existing"]["bulletin"]
        req(configuration(r,b)==configuration(r,old_states["bulletin"]),"Bulletin configuration changed")
        old=b[0]["serviceConfig"]["revision"]==pin["revision"]
        if old:
            raw,src=r.old.archive(t,"bulletin",b,pin["sha"])
            req(str(src["generation"])==pin["generation"] and raw==(root/"rollback/bulletin.zip").read_bytes(),"Bulletin prior source mismatch")
            req(actual==BASE and not any(x["stage"]=="FUNCTION_PATCH_REQUEST" for x in history),"Bulletin write status uncertain; stop")
        else:
            req(any(x["stage"]=="FUNCTION_PATCH_REQUEST" and x.get("function")=="bulletin" and x.get("archiveSha")==sha(bundles["bulletin"]) for x in history),"Unexpected Bulletin update")
            r.old.archive(t,"bulletin",b,sha(bundles["bulletin"]))
        r.old.public_denial("bulletin")
        b_sig=signature(r,b)
        if actual==BASE:
            for p,asset_pin in r.PLAN["assets"].items():
                if asset_pin["previous"]:
                    for origin in ("https://sandmancombat.com","https://sandman-main.web.app"):
                        req(r.pkg.git_blob(r.pf.get(origin+p+"?complete1379="+str(time.time_ns())))==asset_pin["previous"],"Original Hosting changed: "+p)
        req(r.pointers(t)==actual,"Live pointer moved")
        assert_main(args)
        r.old.note("PASS_PARENT_1379_COMPLETION_PREFLIGHT",alreadyInstalled=list(INSTALLED),trigger=TRIGGER,bulletinPending=old,stagedHosting=STAGED,safeguardingDisabled=True)
        if not args.apply:return
        if not history:
            with journal.open("x") as f:
                f.write(json.dumps(start)+"\n");f.flush();os.fsync(f.fileno())
        r.old.JOURNAL=journal
        if old:
            verify_installed(t)
            req(r.pointers(t)==BASE and signature(r,r.old.snapshot(t,"bulletin"))==b_sig,"Bulletin/live baseline moved")
            source=r.old.upload(t,bundles["bulletin"])
            req(r.pointers(t)==BASE and signature(r,r.old.snapshot(t,"bulletin"))==b_sig,"Bulletin moved before patch")
            assert_main(args)
            r.old.note("FUNCTION_PATCH_REQUEST",function="bulletin",archiveSha=sha(bundles["bulletin"]))
            path=r.PARENT+"/functions/bulletin"
            op=r.old.api(t,r.pf.CF+path+"?updateMask=buildConfig.source","PATCH",{"name":path,"buildConfig":{"source":{"storageSource":source}}})["name"]
            r.old.wait_operation(t,op,"bulletin")
            b=r.old.snapshot(t,"bulletin")
            req(configuration(r,b)==configuration(r,old_states["bulletin"]) and b[0]["serviceConfig"]["revision"]!=pin["revision"],"Bulletin runtime/security config changed")
            r.old.archive(t,"bulletin",b,sha(bundles["bulletin"]));r.old.public_denial("bulletin")
            r.old.note("FUNCTION_VERIFIED",function="bulletin",revision=b[0]["serviceConfig"]["revision"])
            b_sig=signature(r,b)
        def verify_final(t):
            verify_installed(t)
            current=r.old.snapshot(t,"bulletin")
            req(signature(r,current)==b_sig,"Bulletin security/source/config changed")
            r.old.archive(t,"bulletin",current,sha(bundles["bulletin"]));r.old.public_denial("bulletin")
            current_inventory=r.old.function_inventory(t)
            req(set(current_inventory)==set(inventory) and all(current_inventory[k]==v for k,v in inventory.items() if k not in r.TARGETS),"Unrelated Function changed")
            req(r.old.host_inventory(t,STAGED)==expected and r.old.api(t,r.pf.HOST+STAGED)["config"]==config,"Staged Hosting moved")
        t=r.old.token();verify_final(t);assert_main(args)
        actual=r.pointers(t)
        if actual==BASE:
            req(not any(x["stage"]=="HOSTING_CUTOVER_REQUEST" for x in read_journal(journal)),"Previous Hosting request status uncertain; stop")
            r.old.note("HOSTING_CUTOVER_REQUEST",version=STAGED,rollback=BASE[1])
            released=r.old.api(t,r.pf.HOST+r.old.CHANNEL+"/releases?"+urlencode({"versionName":STAGED}),"POST",{})
            req(released["version"]["name"]==STAGED,"Hosting cutover response differs")
        req(r.pointers(t)[1:]==(STAGED,BASE[2]),"Hosting cutover not verified")
        for p,raw in assets.items():
            for origin in ("https://sandmancombat.com","https://sandman-main.web.app"):
                for attempt in range(8):
                    if r.pf.get(origin+p+"?parent1379="+str(time.time_ns()))==raw:break
                    time.sleep(5)
                else:raise RuntimeError("Public Hosting differs: "+p)
        verify_final(t)
        r.old.note("PASS_PARENT_1379_PRODUCTION",hosting=STAGED,ruleset=BASE[2],functions=list(r.TARGETS),hostingFiles=len(assets),safeguardingDisabled=True,recoveredTrigger=TRIGGER)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    for key in ("run","head","approval","original","recovery"):p.add_argument("--"+key,required=True)
    p.add_argument("--apply",action="store_true")
    try:main(p.parse_args())
    except Exception as e:
        print(json.dumps({"stage":"STOP_NO_RETRY","error":str(e)}),flush=True);raise
