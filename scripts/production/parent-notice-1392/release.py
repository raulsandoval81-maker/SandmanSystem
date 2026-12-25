"""Exact protected #1392 owner release: one source-only callable patch and one Hosting file."""
import argparse, copy, fcntl, gzip, hashlib, io, json, os, re, subprocess, sys, time, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler

sys.dont_write_bytecode = True
import package as pkg

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PLAN = json.loads((HERE/"baseline.json").read_text())
REPO = "raulsandoval81-maker/SandmanSystem"
PROJECT = "sandmandashboard"
WORKFLOW = ".github/workflows/parent-notice-1392-production.yml"
APPROVAL = "APPROVE_PARENT_NOTICE_1392_PRODUCTION"
ORIGINS = ("https://sandmancombat.com","https://sandman-main.web.app")
NAME = "bulletin"
CAP = 1_000_000
req = pkg.require
sha = pkg.digest

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def live_bytes(origin,path):
    req(origin in ORIGINS and path in PLAN["assets"],"Unapproved public path")
    served=path.removesuffix("index.html") if path.endswith("/index.html") else path
    request=Request(origin+served+"?"+urlencode({"notice1392":time.time_ns()}),headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(NoRedirect()).open(request,timeout=35) as response:
        raw=response.read(CAP+1)
        req(0<len(raw)<=CAP,"Unexpected public asset size")
        return raw

def public_check(field):
    jobs=[(origin,path) for origin in ORIGINS for path in PLAN["assets"]]
    def check(pair):
        origin,path=pair
        try:
            got=pkg.git_blob(live_bytes(origin,path))
            return None if got==PLAN["assets"][path][field] else f"{origin}{path} actual={got} expected={PLAN['assets'][path][field]}"
        except Exception as e:
            return f"{origin}{path}: {type(e).__name__}: {e}"
    with ThreadPoolExecutor(max_workers=6) as pool:
        errors=[e for e in pool.map(check,jobs) if e]
    req(not errors,"Public "+field+" mismatch:\n"+"\n".join(errors))
    print("PASS_PUBLIC_"+field.upper(),len(jobs),flush=True)

def gh(path):
    return json.loads(subprocess.check_output(["gh","api",f"repos/{REPO}/{path}"],text=True))

def assert_main(head):
    req(gh("git/ref/heads/main")["object"]["sha"]==head,"Main moved; stop")

def gate(args):
    req(args.approval==APPROVAL and re.fullmatch(r"\d+",args.run) and re.fullmatch(r"[a-f0-9]{40}",args.head),"Exact approval required")
    assert_main(args.head)
    r=gh("actions/runs/"+args.run)
    req(r["path"]==WORKFLOW and r["head_sha"]==args.head and r["head_branch"]=="main" and r["event"]=="workflow_dispatch" and r["run_attempt"]==1 and r["status"]=="completed" and r["conclusion"]=="success" and r["repository"]["full_name"]==REPO,"Protected workflow not successful")
    jobs=gh("actions/runs/"+args.run+"/attempts/1/jobs")["jobs"]
    req(all(sum(j["name"]==n and j["conclusion"]=="success" for j in jobs)==1 for n in ("package","protected-owner-release")),"Missing package or approval job")
    arts=[a for a in gh("actions/runs/"+args.run+"/artifacts")["artifacts"] if a["name"]=="notice-1392-owner-kit-"+args.run and not a["expired"]]
    req(len(arts)==1 and re.fullmatch(r"sha256:[0-9a-f]{64}",arts[0]["digest"]),"Protected kit absent")
    raw=subprocess.check_output(["gh","api",f"repos/{REPO}/actions/artifacts/{arts[0]['id']}/zip"])
    req("sha256:"+sha(raw)==arts[0]["digest"],"Protected artifact digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=[x.filename for x in z.infolist() if not x.is_dir()]
        req(len(names)==len(set(names)) and all(not p.startswith("/") and ".." not in Path(p).parts for p in names),"Unsafe protected artifact")
        actual={p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*") if p.is_file()}
        req(set(names)==actual and all((ROOT/p).read_bytes()==z.read(p) for p in names),"Owner kit bytes differ")
    req(json.loads((ROOT/"owner-approval.json").read_text())=={"run":args.run,"head":args.head,"approval":APPROVAL,"project":PROJECT,"application":PLAN["application"],"safeguardingActivation":False},"Wrong protected receipt")
    return pkg.verify(ROOT/"package")

def canonical_iam(p):
    result={k:v for k,v in p.items() if k not in {"etag","bindings"}}
    result["bindings"]=sorted([{**b,"members":sorted(b.get("members",[]))} for b in p.get("bindings",[])],key=lambda b:json.dumps(b,sort_keys=True))
    return result

def configuration(old,s):
    stable=old.stable(s)
    stable["functionIam"]=canonical_iam(s[2])
    stable["runIam"]=canonical_iam(s[3])
    return stable

def signature(old,s):
    # No volatile Cloud Run status or Eventarc filter metadata comparisons.
    f=s[0]
    return {"configuration":configuration(old,s),"revision":f["serviceConfig"]["revision"],"source":f["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]}

def overlay(base,assets):
    req(set(assets)==set(PLAN["assets"]) and len(assets)==1 and set(assets)<=set(base),"Unexpected Hosting write scope")
    updated=base.copy();uploads={}
    for p,raw in assets.items():
        req(pkg.git_blob(raw)==PLAN["assets"][p]["candidate"],"Unexpected candidate: "+p)
        zipped=gzip.compress(raw,compresslevel=9,mtime=0)
        digest=sha(zipped);updated[p]=digest;uploads[digest]=zipped
    req(set(updated)==set(base) and {p for p in updated if updated[p]!=base[p]}==set(assets),"Unexpected Hosting overlay delta")
    return updated,uploads

def baseline_pointer(old,t):
    ptr=old.pointers(t)
    req(ptr[0].rsplit("/",1)[-1]==PLAN["hostingReleaseId"] and ptr[1:]==(PLAN["hostingVersion"],PLAN["ruleset"]),"Live baseline differs")
    return ptr

def rules_and_safety(old,pf,t):
    req(old.pointers(t)[2]==PLAN["ruleset"],"Rules pointer moved")
    rules=pf.j(pf.RULES+PLAN["ruleset"],t)["source"]["files"]
    req(len(rules)==1 and sha(rules[0]["content"].encode())==PLAN["rulesSha"],"Rules bytes differ")
    old.safe_disabled(t)

def stage(old,pf,t,ptr,config,expected,uploads):
    req(old.pointers(t)==ptr,"Live pointer moved before stage")
    v=old.api(t,pf.HOST+"sites/sandman-main/versions","POST",{"config":config})["name"]
    req(re.fullmatch(r"sites/sandman-main/versions/[A-Za-z0-9_-]+",v) and v!=ptr[1],"Invalid staged version")
    old.note("INACTIVE_HOSTING_CREATED",version=v,rollback=ptr[1])
    needed=set();entries=sorted(expected.items())
    for i in range(0,len(entries),900):
        r=old.api(t,pf.HOST+v+":populateFiles","POST",{"files":dict(entries[i:i+900])})
        missing=set(r.get("uploadRequiredHashes",[]))
        req(missing<=set(uploads) and (not missing or r["uploadUrl"].rstrip("/")=="https://upload-firebasehosting.googleapis.com/upload/"+v+"/files"),"Noncandidate upload requested")
        needed.update(missing)
    for h in sorted(needed):
        old.api(t,"https://upload-firebasehosting.googleapis.com/upload/"+v+"/files/"+h,"POST",uploads[h])
    final=old.api(t,pf.HOST+v+"?update_mask=status","PATCH",{"status":"FINALIZED"})
    req(final["status"]=="FINALIZED" and old.api(t,pf.HOST+v)["config"]==config and old.host_inventory(t,v)==expected,"Staged Hosting drift")
    old.note("INACTIVE_HOSTING_VERIFIED",version=v)
    return v

def selftest():
    a={"etag":"1","bindings":[{"role":"b","members":["z","a"]},{"role":"a","members":["x"]}]}
    b={"etag":"2","bindings":[{"role":"a","members":["x"]},{"role":"b","members":["a","z"]}]}
    req(canonical_iam(a)==canonical_iam(b),"IAM order not normalized")
    b["bindings"][1]["members"].append("new")
    req(canonical_iam(a)!=canonical_iam(b),"IAM mutation ignored")
    req(len(PLAN["assets"])==1 and PLAN["safeguardingActivation"] is False and set(pkg.MODULES)=={"bulletin"},"Plan scope")
    try:overlay({}, {})
    except RuntimeError:pass
    else:raise AssertionError("Unexpected scope accepted")
    print("PASS_PARENT_NOTICE_1392_RELEASE_GUARD")

def main(args):
    receipt=gate(args)
    sys.path.insert(0,str(ROOT/"scripts/production"))
    sys.path.insert(0,str(ROOT/"scripts/production/communications-1374"))
    import owner_release as old
    import preflight as pf
    old.TARGETS=(NAME,)
    raw=(ROOT/"package/bulletin.zip").read_bytes()
    req(sha(raw)==receipt["functions"][NAME]["archiveSha256"],"Bulletin package digest")
    assets={p:(ROOT/"package/hosting"/p[1:]).read_bytes() for p in PLAN["assets"]}
    state_dir=ROOT.parent/(ROOT.name+"-state")
    state_dir.mkdir(exist_ok=True)
    with (state_dir/"release.lock").open("a") as lock:
        fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        journal=state_dir/"journal.jsonl"
        saved=state_dir/"rollback.json"
        t=old.token()
        identity=pf.j("https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT,t)
        req(identity["projectId"]==PROJECT and str(identity["projectNumber"])==old.NUMBER,"Wrong production project")
        rules_and_safety(old,pf,t)
        need={"cloudfunctions.functions.get","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","run.services.get","run.services.getIamPolicy","firebasehosting.sites.get","firebasehosting.sites.update","cloudbuild.builds.get","cloudbuild.builds.create"}
        granted=pf.j("https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT+":testIamPermissions",t,body={"permissions":sorted(need)})
        req(need<=set(granted.get("permissions",[])),"Existing owner permissions insufficient")
        if journal.exists():
            req(args.resume and saved.exists(),"Existing journal; use verified recovery only")
            baseline=json.loads(saved.read_text())
            req(baseline["run"]==args.run and baseline["head"]==args.head and baseline["application"]==PLAN["application"],"Recovery identity differs")
            req(sha((state_dir/"bulletin-rollback.zip").read_bytes())==PLAN["bulletin"]["sha"],"Rollback archive changed")
            ptr=tuple(baseline["pointer"]);before=baseline["bulletin"];inventory=baseline["functions"];config=baseline["hostingConfig"];base=baseline["hostingFiles"]
        else:
            req(not args.resume,"No existing release journal")
            ptr=baseline_pointer(old,t)
            public_check("previous")
            s=old.snapshot(t,NAME)
            req(s[0]["serviceConfig"]["revision"]==PLAN["bulletin"]["revision"],"Bulletin revision differs")
            rollback,_=old.archive(t,NAME,s,PLAN["bulletin"]["sha"])
            old.public_denial(NAME)
            before=signature(old,s);inventory=old.function_inventory(t)
            version=old.api(t,pf.HOST+ptr[1])
            req(version.get("status")=="FINALIZED" and isinstance(version.get("config"),dict),"Rollback Hosting version not finalized")
            config=version["config"];base=old.host_inventory(t,ptr[1])
            req(len(base)>500 and set(assets)<=set(base),"Incomplete rollback inventory")
            if version.get("fileCount") is not None:req(len(base)==int(version["fileCount"]),"Rollback inventory count")
            build=s[0]["buildConfig"].get("serviceAccount")
            req(build and re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/serviceAccounts/[A-Za-z0-9@._-]+",build),"Unexpected existing build identity")
            can=pf.j("https://iam.googleapis.com/v1/"+build+":testIamPermissions",t,body={"permissions":["iam.serviceAccounts.actAs"]})
            req("iam.serviceAccounts.actAs" in can.get("permissions",[]),"Existing build identity cannot be used")
            assert_main(args.head)
            req(old.pointers(t)==ptr and signature(old,old.snapshot(t,NAME))==before,"Baseline moved during read-only preflight")
            if not args.apply:
                print("PASS_PARENT_NOTICE_1392_PREFLIGHT_NO_WRITES",flush=True);return
            baseline={"run":args.run,"head":args.head,"application":PLAN["application"],"pointer":ptr,"bulletin":before,"functions":inventory,"hostingConfig":config,"hostingFiles":base}
            (state_dir/"bulletin-rollback.zip").write_bytes(rollback)
            saved.write_text(json.dumps(baseline,sort_keys=True))
            with journal.open("x") as f:f.write(json.dumps({"stage":"RELEASE_STARTED","run":args.run,"head":args.head})+"\n");f.flush();os.fsync(f.fileno())
        old.JOURNAL=journal
        history=lambda:[json.loads(x) for x in journal.read_text().splitlines() if x]
        req(all(x["stage"] in {"RELEASE_STARTED","INACTIVE_HOSTING_CREATED","INACTIVE_HOSTING_VERIFIED","SOURCE_STAGED","FUNCTION_PATCH_REQUEST","FUNCTION_OPERATION","FUNCTION_VERIFIED","HOSTING_CUTOVER_REQUEST","PASS_PARENT_NOTICE_1392_PRODUCTION"} for x in history()),"Unexpected journal stage")
        expected,uploads=overlay(base,assets)
        req(old.host_inventory(t,ptr[1])==base and old.api(t,pf.HOST+ptr[1])["config"]==config,"Rollback Hosting changed")
        staged=[x["version"] for x in history() if x["stage"]=="INACTIVE_HOSTING_VERIFIED"]
        if staged:
            req(len(set(staged))==1,"Multiple staged versions");v=staged[0]
        else:
            req(args.apply and old.pointers(t)==ptr and not any(x["stage"]=="INACTIVE_HOSTING_CREATED" for x in history()),"Staging state uncertain; no duplicate creation")
            v=stage(old,pf,t,ptr,config,expected,uploads)
        req(old.api(t,pf.HOST+v)["status"]=="FINALIZED" and old.api(t,pf.HOST+v)["config"]==config and old.host_inventory(t,v)==expected,"Staged Hosting changed")
        actual=old.pointers(t)
        req(actual==ptr or actual[1:]==(v,PLAN["ruleset"]),"Unrelated live cutover")
        req(args.apply,"Owner apply required")
        assert_main(args.head);rules_and_safety(old,pf,t)
        requests=[x for x in history() if x["stage"]=="FUNCTION_PATCH_REQUEST"]
        req(len(requests)<=1,"Duplicate callable patch journal")
        if not requests:
            req(actual==ptr and signature(old,old.snapshot(t,NAME))==before,"Callable baseline changed")
            old.archive(t,NAME,old.snapshot(t,NAME),PLAN["bulletin"]["sha"])
            src=old.upload(t,raw)
            old.note("SOURCE_STAGED",function=NAME,archiveSha=sha(raw))
            req(old.pointers(t)==ptr and signature(old,old.snapshot(t,NAME))==before,"Baseline moved before patch")
            old.note("FUNCTION_PATCH_REQUEST",function=NAME,archiveSha=sha(raw))
            path=old.PARENT+"/functions/"+NAME
            op=old.api(t,pf.CF+path+"?updateMask=buildConfig.source","PATCH",{"name":path,"buildConfig":{"source":{"storageSource":src}}})["name"]
            old.wait_operation(t,op,NAME)
        elif not any(x["stage"]=="FUNCTION_VERIFIED" for x in history()):
            # Resume only the already-requested operation; never patch again.
            operations=[x["operation"] for x in history() if x["stage"]=="FUNCTION_OPERATION"]
            if operations:old.wait_operation(t,operations[-1],NAME)
        t=old.token()
        current=old.snapshot(t,NAME)
        req(configuration(old,current)==before["configuration"] and current[0]["serviceConfig"]["revision"]!=before["revision"],"Bulletin config or revision not verified")
        old.archive(t,NAME,current,sha(raw));old.public_denial(NAME)
        installed=signature(old,current)
        verified=[x for x in history() if x["stage"]=="FUNCTION_VERIFIED"]
        if verified:req(all(x["revision"]==installed["revision"] for x in verified),"Installed revision moved")
        else:old.note("FUNCTION_VERIFIED",function=NAME,revision=installed["revision"],archiveSha=sha(raw))
        def check_final(t):
            now=old.snapshot(t,NAME)
            req(signature(old,now)==installed,"Installed callable identity moved")
            old.archive(t,NAME,now,sha(raw));old.public_denial(NAME)
            after=old.function_inventory(t)
            req(set(after)==set(inventory) and all(after[n]==inventory[n] for n in inventory if n!=NAME),"Unrelated Function changed")
            req(old.host_inventory(t,v)==expected and old.api(t,pf.HOST+v)["config"]==config,"Staged Hosting changed")
            rules_and_safety(old,pf,t);assert_main(args.head)
        check_final(t)
        actual=old.pointers(t)
        if actual==ptr:
            req(not any(x["stage"]=="HOSTING_CUTOVER_REQUEST" for x in history()),"Previous Hosting cutover uncertain; no retry")
            old.note("HOSTING_CUTOVER_REQUEST",version=v,rollback=ptr[1])
            released=old.api(t,pf.HOST+old.CHANNEL+"/releases?"+urlencode({"versionName":v}),"POST",{})
            req(released["version"]["name"]==v,"Hosting cutover response differs")
        req(old.pointers(t)[1:]==(v,PLAN["ruleset"]),"Hosting cutover not verified")
        for attempt in range(8):
            try:public_check("candidate");break
            except RuntimeError:
                if attempt==7:raise
                time.sleep(5)
        check_final(t)
        req(old.pointers(t)[1:]==(v,PLAN["ruleset"]),"Live pointer changed")
        old.note("PASS_PARENT_NOTICE_1392_PRODUCTION",hosting=v,rollback=ptr[1],function=NAME,revision=installed["revision"],hostingFiles=len(assets),ruleset=PLAN["ruleset"],safeguardingDisabled=True)

if __name__=="__main__":
    if sys.argv[1:]==["--selftest"]:selftest()
    elif sys.argv[1:]==["--public-baseline"]:public_check("previous")
    else:
        p=argparse.ArgumentParser()
        for k in ("run","head","approval"):p.add_argument("--"+k,required=True)
        p.add_argument("--apply",action="store_true")
        p.add_argument("--resume",action="store_true")
        try:main(p.parse_args())
        except Exception as e:
            print(json.dumps({"stage":"STOP_NO_BLIND_RETRY","error":str(e)}),flush=True)
            raise
