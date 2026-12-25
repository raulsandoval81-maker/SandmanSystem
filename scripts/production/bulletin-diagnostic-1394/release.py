"""Exact protected #1394 owner release: one source-only callable patch, no Hosting writes."""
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
WORKFLOW = ".github/workflows/bulletin-diagnostic-1394-production.yml"
APPROVAL = "APPROVE_BULLETIN_DIAGNOSTIC_1394_PRODUCTION"
ORIGINS = ("https://sandmancombat.com","https://sandman-main.web.app")
NAME = "bulletin"
CAP = 1_000_000
req = pkg.require
sha = pkg.digest

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def live_bytes(origin,path):
    req(origin in ORIGINS and path==PLAN["observedAsset"]["path"],"Unapproved public path")
    served=path.removesuffix("index.html") if path.endswith("/index.html") else path
    request=Request(origin+served+"?"+urlencode({"diagnostic1394":time.time_ns()}),headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(NoRedirect()).open(request,timeout=35) as response:
        raw=response.read(CAP+1)
        req(0<len(raw)<=CAP,"Unexpected public asset size")
        return raw

def public_check(field):
    jobs=[(origin,PLAN["observedAsset"]["path"]) for origin in ORIGINS]
    def check(pair):
        origin,path=pair
        try:
            got=pkg.git_blob(live_bytes(origin,path))
            return None if got==PLAN["observedAsset"]["sha"] else f"{origin}{path} actual={got} expected={PLAN['observedAsset']['sha']}"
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
    arts=[a for a in gh("actions/runs/"+args.run+"/artifacts")["artifacts"] if a["name"]=="diagnostic-1394-owner-kit-"+args.run and not a["expired"]]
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

def baseline_pointer(old,t):
    ptr=old.pointers(t)
    req(ptr[1:]==(PLAN["hostingVersion"],PLAN["ruleset"]),"Live baseline differs")
    return ptr

def rules_and_safety(old,pf,t):
    req(old.pointers(t)[2]==PLAN["ruleset"],"Rules pointer moved")
    rules=pf.j(pf.RULES+PLAN["ruleset"],t)["source"]["files"]
    req(len(rules)==1 and sha(rules[0]["content"].encode())==PLAN["rulesSha"],"Rules bytes differ")
    old.safe_disabled(t)

def selftest():
    a={"etag":"1","bindings":[{"role":"b","members":["z","a"]},{"role":"a","members":["x"]}]}
    b={"etag":"2","bindings":[{"role":"a","members":["x"]},{"role":"b","members":["a","z"]}]}
    req(canonical_iam(a)==canonical_iam(b),"IAM order not normalized")
    b["bindings"][1]["members"].append("new")
    req(canonical_iam(a)!=canonical_iam(b),"IAM mutation ignored")
    req(PLAN["assets"]=={} and PLAN["safeguardingActivation"] is False and set(pkg.MODULES)=={"bulletin"},"Function-only scope")
    print("PASS_BULLETIN_DIAGNOSTIC_1394_RELEASE_GUARD")

def main(args):
    receipt=gate(args)
    req(PLAN["assets"]=={} and receipt["hosting"]=={} and set(receipt["functions"])=={NAME},"Function-only scope")
    sys.path.insert(0,str(ROOT/"scripts/production"))
    sys.path.insert(0,str(ROOT/"scripts/production/communications-1374"))
    import owner_release as old
    import preflight as pf
    old.TARGETS=(NAME,)
    raw=(ROOT/"package/bulletin.zip").read_bytes()
    req(sha(raw)==receipt["functions"][NAME]["archiveSha256"],"Bulletin package digest")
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
        need={"cloudfunctions.functions.get","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","run.services.get","run.services.getIamPolicy","firebasehosting.sites.get","cloudbuild.builds.get","cloudbuild.builds.create"}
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
            req(version.get("status")=="FINALIZED" and isinstance(version.get("config"),dict),"Hosting baseline not finalized")
            config=version["config"];base=old.host_inventory(t,ptr[1])
            req(len(base)>500 and PLAN["observedAsset"]["path"] in base,"Incomplete Hosting inventory")
            if version.get("fileCount") is not None:req(len(base)==int(version["fileCount"]),"Hosting inventory count")
            build=s[0]["buildConfig"].get("serviceAccount")
            req(build and re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/serviceAccounts/[A-Za-z0-9@._-]+",build),"Unexpected existing build identity")
            can=pf.j("https://iam.googleapis.com/v1/"+build+":testIamPermissions",t,body={"permissions":["iam.serviceAccounts.actAs"]})
            req("iam.serviceAccounts.actAs" in can.get("permissions",[]),"Existing build identity cannot be used")
            assert_main(args.head)
            req(old.pointers(t)==ptr and signature(old,old.snapshot(t,NAME))==before,"Baseline moved during read-only preflight")
            if not args.apply:
                print("PASS_BULLETIN_DIAGNOSTIC_1394_PREFLIGHT_NO_WRITES",flush=True);return
            baseline={"run":args.run,"head":args.head,"application":PLAN["application"],"pointer":ptr,"bulletin":before,"functions":inventory,"hostingConfig":config,"hostingFiles":base}
            (state_dir/"bulletin-rollback.zip").write_bytes(rollback)
            saved.write_text(json.dumps(baseline,sort_keys=True))
            with journal.open("x") as f:f.write(json.dumps({"stage":"RELEASE_STARTED","run":args.run,"head":args.head})+"\n");f.flush();os.fsync(f.fileno())
        old.JOURNAL=journal
        history=lambda:[json.loads(x) for x in journal.read_text().splitlines() if x]
        req(all(x["stage"] in {"RELEASE_STARTED","SOURCE_STAGED","FUNCTION_PATCH_REQUEST","FUNCTION_OPERATION","FUNCTION_VERIFIED","PASS_BULLETIN_DIAGNOSTIC_1394_PRODUCTION"} for x in history()),"Unexpected journal stage")
        def check_hosting(t):
            req(old.pointers(t)==ptr,"Hosting or Rules pointer moved")
            req(old.host_inventory(t,ptr[1])==base and old.api(t,pf.HOST+ptr[1])["config"]==config,"Hosting inventory changed")
        check_hosting(t)
        req(args.apply,"Owner apply required")
        assert_main(args.head);rules_and_safety(old,pf,t)
        requests=[x for x in history() if x["stage"]=="FUNCTION_PATCH_REQUEST"]
        req(len(requests)<=1,"Duplicate callable patch journal")
        if not requests:
            req(signature(old,old.snapshot(t,NAME))==before,"Callable baseline changed")
            old.archive(t,NAME,old.snapshot(t,NAME),PLAN["bulletin"]["sha"])
            src=old.upload(t,raw)
            old.note("SOURCE_STAGED",function=NAME,archiveSha=sha(raw))
            req(old.pointers(t)==ptr and signature(old,old.snapshot(t,NAME))==before,"Baseline moved before patch")
            old.note("FUNCTION_PATCH_REQUEST",function=NAME,archiveSha=sha(raw))
            path=old.PARENT+"/functions/"+NAME
            op=old.api(t,pf.CF+path+"?updateMask=buildConfig.source","PATCH",{"name":path,"buildConfig":{"source":{"storageSource":src}}})["name"]
            old.wait_operation(t,op,NAME)
        elif not any(x["stage"]=="FUNCTION_VERIFIED" for x in history()):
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
        after=old.function_inventory(t)
        req(set(after)==set(inventory) and all(after[n]==inventory[n] for n in inventory if n!=NAME),"Unrelated Function changed")
        rules_and_safety(old,pf,t);assert_main(args.head);check_hosting(t)
        public_check("unchanged")
        req(signature(old,old.snapshot(t,NAME))==installed and old.pointers(t)==ptr,"Live identity changed after verification")
        old.note("PASS_BULLETIN_DIAGNOSTIC_1394_PRODUCTION",hosting=ptr[1],function=NAME,revision=installed["revision"],hostingFiles=0,ruleset=PLAN["ruleset"],safeguardingDisabled=True)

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
