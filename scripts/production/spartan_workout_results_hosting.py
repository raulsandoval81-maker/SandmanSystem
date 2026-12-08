"""Spartan workout summaries and local voice reps: exact production Hosting overlay only."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener
import leaderboard_1092_publish as hosting
import leaderboard_1092_readiness as cloud

PLAN=json.loads(Path(__file__).with_suffix(".json").read_text())
APPROVAL="APPROVE_SPARTAN_WORKOUT_RESULTS_PRODUCTION_NINE_HOSTING_FILES"
CLOCK="/athletes/lanes/f4-conditioning/f4-conditioning.js"
NEW_PATHS={
    "/assets/js/spartan-workout-clock.js",
    "/assets/js/spartan-workout-results.js",
}
ALLOWED={
    "/assets/css/spartan-workout-clock.css",
    "/assets/js/spartan-workout-clock.js",
    "/assets/js/spartan-workout-results.js",
    "/athletes/arsenal/arsenal.app.js",
    "/athletes/arsenal/arsenal.html",
    "/athletes/lanes/f4-conditioning/f4-conditioning.js",
    "/athletes/lanes/f4-conditioning/index.html",
    "/athletes/lanes/f8-conditioning/f8-conditioning.js",
    "/athletes/lanes/f8-conditioning/index.html",
}
require=cloud.require

def guard(env):
    repo="raulsandoval81-maker/SandmanSystem"
    expected={"GITHUB_REPOSITORY":repo,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
              "GITHUB_EVENT_NAME":"workflow_dispatch","CONFIRM_PROJECT":cloud.PROJECT,"SPARTAN_WORKOUT_RESULTS_APPROVAL":APPROVAL,
              "GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/spartan-workout-results-production.yml@refs/heads/main"}
    require(all(env.get(k)==v for k,v in expected.items()) and re.fullmatch(r"[0-9a-f]{40}",env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Exact Spartan workout-results Hosting approval required")

def package(root):
    require(set(PLAN["paths"])==ALLOWED, "Manifest must contain exactly the nine review assets")
    assets={}
    for path in sorted(ALLOWED):
        f=root/"public"/path.lstrip("/")
        require(f.is_file() and not f.is_symlink(),"Invalid candidate path")
        raw=f.read_bytes()
        require(hosting.sha(raw)==PLAN["paths"][path],"Reviewed bytes differ: "+path)
        assets[path]=raw
    return assets


def overlay(old,assets):
    require(set(assets)==ALLOWED and (ALLOWED-NEW_PATHS)<=set(old)
            and not (NEW_PATHS & old.keys()), "Unexpected overlay, missing path, or new asset already present")
    target,blobs=dict(old),{}
    for path,raw in assets.items():
        require(hosting.sha(raw)==PLAN["paths"][path],"Unreviewed bytes")
        data=gzip.compress(raw,compresslevel=9,mtime=0)
        target[path]=hosting.sha(data)
        blobs[target[path]]=data
    return target,blobs


def log(stage,**info):
    line=json.dumps({"stage":stage,**info},sort_keys=True)
    with Path("spartan-workout-results-production-hosting.jsonl").open("a") as f:
        f.write(line+"\n")
    print(line,flush=True)

def check_cdn(path, expected, version):
    allowed={path}
    if path.endswith("/index.html"):
        allowed.add(path.removesuffix("index.html"))
    elif path.endswith(".html"):
        allowed.add(path.removesuffix(".html"))
    op=build_opener(hosting.SameAssetRedirect(allowed))
    req=Request(hosting.HOST+path+"?spartanResults="+version,headers={"Cache-Control":"no-cache"})
    with op.open(req,timeout=25) as response:
        dest=urlsplit(response.geturl())
        require(dest.scheme=="https" and dest.netloc=="sandmancombat.com" and dest.path in allowed
                and hosting.sha(response.read(1_000_000))==expected,"Served asset bytes differ: "+path)


def verify_old_cdn():
    require(set(PLAN["priorHashes"])==ALLOWED-NEW_PATHS,"Prior asset pins are incomplete")
    for path,digest in sorted(PLAN["priorHashes"].items()):
        check_cdn(path,digest,PLAN["prior"])


def publish(token,assets):
    cloud.project_identity(token)
    permissions={"firebasehosting.sites.get","firebasehosting.sites.update"}
    reply=cloud.request(token,cloud.CRM+f"projects/{cloud.PROJECT}:testIamPermissions",sorted(permissions))
    require(permissions<=set(reply.get("permissions",[])),"Existing deployer lacks Hosting permission")
    prior=(PLAN["prior"],PLAN["priorVersion"])
    require(hosting.latest(token)==prior,"Production release changed before preflight")
    rollback=prior[1]
    meta=cloud.request(token,cloud.HOST+rollback)
    require(meta.get("name")==rollback and meta.get("status")=="FINALIZED"
            and cloud.digest(meta.get("config"))==PLAN["configSha256"],"Baseline config differs")
    old=hosting.inventory(token,rollback)
    require(len(old)==PLAN["fileCount"],"Baseline file count differs")
    verify_old_cdn()
    target,blobs=overlay(old,assets)
    require(hosting.latest(token)==prior,"Production release changed before candidate creation")
    log("rollback-verified",rollback=rollback,inventorySha256=cloud.digest(old))
    v=hosting.post_host(token,hosting.SITE+"/versions",{"config":meta["config"]})["name"]
    require(hosting.VERSION_PATTERN.fullmatch(v) and v!=rollback,"Unexpected candidate version")
    entries=sorted(target.items())
    needs=set()
    for offset in range(0,len(entries),900):
        result=hosting.post_host(token,v+":populateFiles",{"files":dict(entries[offset:offset+900])})
        more=set(result.get("uploadRequiredHashes",[]))
        require(more<=blobs.keys() and (not more or result.get("uploadUrl")==hosting.UPLOAD+v+"/files"),"Hosting requested an unrelated blob")
        needs.update(more)
    for digest in sorted(needs):
        hosting.upload(token,v,digest,blobs[digest])
    final=hosting.post_host(token,v+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(final.get("name")==v and final.get("status")=="FINALIZED" and final.get("config")==meta["config"]
            and hosting.inventory(token,v)==target,"Inactive candidate verification failed")
    require(hosting.latest(token)==prior,"Production release changed before publication")
    log("publishing",version=v,rollback=rollback)
    result=hosting.post_host(token,hosting.CHANNEL+"/releases?"+urlencode({"versionName":v}),{})
    rid,actual=hosting.live_identity(result)
    require(actual==v,"Publish response returned a different version")
    log("release-record-returned",releaseId=rid,version=v)
    hosting.reconcile(token,prior,rid,v)
    for attempt in range(6):
        try:
            for path,raw in assets.items():
                check_cdn(path, hosting.sha(raw), v.rsplit('/',1)[1])
            break
        except (RuntimeError,HTTPError):
            require(hosting.latest(token)==(rid,v),"Release changed during public verification")
            if attempt==5:
                raise
            time.sleep(4)
    require(hosting.latest(token)==(rid,v),"Production drifted during verification")
    log("PASS_SPARTAN_WORKOUT_RESULTS_PRODUCTION_HOSTING",release=f"{hosting.CHANNEL}/releases/{rid}",version=v,rollback=rollback,files=len(assets))

def main():
    mode,root=sys.argv[1:]
    assets=package(Path(root))
    if mode=="verify":
        baseline={p:"retained" for p in (ALLOWED-NEW_PATHS)|{"/unrelated-file"}}
        target,blobs=overlay(baseline,assets)
        require(len(blobs)==9 and target.keys()==baseline.keys()|NEW_PATHS
                and target["/unrelated-file"]=="retained", "Offline overlay preservation check failed")
        for before,files in (({},assets),({**baseline,**dict.fromkeys(NEW_PATHS,"collision")},assets),
                             (baseline,{**assets,CLOCK:b"tampered"}),(baseline,{**assets,"/extra":b"extra"})):
            try:
                overlay(before,files)
            except RuntimeError:
                continue
            raise RuntimeError("Unapproved overlay accepted")
        try:
            guard({})
        except RuntimeError:
            pass
        else:
            raise RuntimeError("Unguarded publish accepted")
        print("PASS_OFFLINE_SPARTAN_WORKOUT_RESULTS_NINE_FILES")
        return
    if mode=="verify-public":
        verify_old_cdn()
        print("PASS_PRIOR_PRODUCTION_SPARTAN_ASSET_BYTES")
        return
    require(mode=="publish","Unknown release operation")
    guard(os.environ)
    require(subprocess.check_output(["git","-C",root,"rev-parse","HEAD"],text=True).strip()==os.environ["GITHUB_SHA"],"Wrong reviewed checkout")
    import google.auth
    from google.auth.transport.requests import Request as GoogleRequest
    creds,_=google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    require(getattr(creds,"service_account_email","")==hosting.PRODUCTION_PRINCIPAL,"Unexpected production principal")
    creds.refresh(GoogleRequest())
    publish(creds.token,assets)

if __name__=="__main__":
    try:
        main()
    except HTTPError as err:
        sys.exit(f"STOP_NO_RETRY: HTTP {err.code}")
    except (RuntimeError,OSError,ValueError,KeyError) as err:
        sys.exit("STOP_NO_RETRY: "+(str(err) if isinstance(err,RuntimeError) else type(err).__name__))
