"""Athlete OS #1116: exact production Hosting overlay only."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener
import leaderboard_1092_publish as hosting
import leaderboard_1092_readiness as cloud

PLAN=json.loads(Path(__file__).with_suffix(".json").read_text())
APPROVAL="APPROVE_1116_PRODUCTION_THIRTEEN_HOSTING_FILES"
ALLOWED={
    "/assets/css/athlete-lanes.css",
    "/assets/css/athlete-rank-portrait.css",
    "/athletes/lanes/f4-conditioning/f4-conditioning.js",
    "/athletes/lanes/f4-conditioning/index.html",
    "/athletes/lanes/honor/honor.js",
    "/athletes/lanes/honor/index.html",
    "/athletes/profile/adult-profile.html",
    "/athletes/profile/adult-profile.js",
    "/athletes/profile/athlete-profile.html",
    "/athletes/profile/development-progress.js",
    "/athletes/profile/profile.js",
    "/athletes/shadow-trainer/index.html",
    "/athletes/shadow-trainer/lesson-theme.js",
}
DEPENDENCIES={
    "/assets/js/athlete-honor-card-context.js",
    "/assets/js/athlete-shadow-route.js",
    "/assets/js/spartan-first-session.js",
    "/athletes/arsenal/arsenal.app.js",
    "/athletes/arsenal/arsenal.css",
    "/athletes/arsenal/arsenal.html",
    "/athletes/profile/profile.css",
    "/athletes/shadow-trainer/auth-context.js",
    "/athletes/shadow-trainer/bootstrap.js",
    "/athletes/shadow-trainer/pilot-timer-v1.css",
    "/athletes/shadow-trainer/pilot-timer-v1.js",
}
NEW_PATH="/athletes/shadow-trainer/lesson-theme.js"
require=cloud.require

def blob_id(raw):
    return hashlib.sha1(f"blob {len(raw)}\0".encode()+raw).hexdigest()

def guard(env):
    repo="raulsandoval81-maker/SandmanSystem"
    expected={"GITHUB_REPOSITORY":repo,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
              "GITHUB_EVENT_NAME":"workflow_dispatch","CONFIRM_PROJECT":cloud.PROJECT,"ATHLETE_1116_APPROVAL":APPROVAL,
              "GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/athlete-lessons-1116-production.yml@refs/heads/main"}
    require(all(env.get(k)==v for k,v in expected.items()) and re.fullmatch(r"[0-9a-f]{40}",env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Exact My Progress Hosting approval required")

def package(root):
    require(PLAN["candidate"]=="43b212ba11202367dff39856bb8562c8b33e7a80" and set(PLAN["paths"])==ALLOWED
            and set(PLAN["dependencies"])==DEPENDENCIES and not (ALLOWED & DEPENDENCIES)
            and {p for p,v in PLAN["paths"].items() if v["priorSha256"] is None}=={NEW_PATH},
            "Manifest must contain the exact thirteen production paths and eleven preserved dependencies")
    out={}
    for p in sorted(ALLOWED):
        f=root/"public"/p.lstrip("/")
        require(f.is_file() and not f.is_symlink(),"Invalid candidate path")
        raw=f.read_bytes()
        require(blob_id(raw)==PLAN["paths"][p]["candidateBlob"] and hosting.sha(raw)==PLAN["paths"][p]["candidateSha256"],"Reviewed bytes differ: "+p)
        out[p]=raw
    return out

def overlay(old,assets):
    require(set(assets)==ALLOWED and (ALLOWED-{NEW_PATH})<=set(old) and NEW_PATH not in old, "Unexpected overlay or new-file collision")
    target,blobs=dict(old),{}
    for p,raw in assets.items():
        require(blob_id(raw)==PLAN["paths"][p]["candidateBlob"] and hosting.sha(raw)==PLAN["paths"][p]["candidateSha256"],"Overlay bytes not reviewed")
        data=gzip.compress(raw,compresslevel=9,mtime=0)
        target[p]=hosting.sha(data)
        blobs[target[p]]=data
    return target,blobs

def log(stage,**info):
    line=json.dumps({"stage":stage,**info},sort_keys=True)
    with Path("athlete-1116-production-hosting.jsonl").open("a") as f:
        f.write(line+"\n")
    print(line,flush=True)

def check_cdn(path, expected, version):
    allowed={path}
    if path.endswith("/index.html"):
        allowed.add(path.removesuffix("index.html"))
    elif path.endswith(".html"):
        allowed.add(path.removesuffix(".html"))
    op=build_opener(hosting.SameAssetRedirect(allowed))
    req=Request(hosting.HOST+path+"?athlete1116="+version,headers={"Cache-Control":"no-cache"})
    try:
        with op.open(req,timeout=25) as response:
            dest=urlsplit(response.geturl())
            require(dest.scheme=="https" and dest.netloc=="sandmancombat.com" and dest.path in allowed
                    and expected is not None and hosting.sha(response.read(1_000_000))==expected,
                    "Production asset bytes differ: "+path)
    except HTTPError as exc:
        if expected is not None or exc.code!=404:
            raise


def verify_old_cdn():
    for path,hashes in sorted(PLAN["paths"].items()):
        check_cdn(path, hashes["priorSha256"], PLAN["prior"])
    verify_dependencies(PLAN["prior"])


def verify_dependencies(version):
    for path,digest in sorted(PLAN["dependencies"].items()):
        check_cdn(path,digest,version)


def verify_combat_art(inventory):
    art=PLAN["combatArt"]
    path=art["path"]
    require(path=="/assets/img/pillars/combat-hero-en-v1.png" and path in inventory,
            "Existing Combat art is not in the live inventory")
    op=build_opener(hosting.SameAssetRedirect({path}))
    with op.open(Request(hosting.HOST+path+"?combatCollections="+PLAN["prior"],
                         headers={"Cache-Control":"no-cache"}),timeout=35) as r:
        dest=urlsplit(r.geturl())
        data=r.read(art["size"]+1)
        require(dest.scheme=="https" and dest.netloc=="sandmancombat.com" and dest.path==path
                and len(data)==art["size"] and blob_id(data)==art["blob"],
                "Existing Combat artwork bytes differ")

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
    require(len(old)==PLAN["fileCount"] and DEPENDENCIES<=set(old),"Baseline file count or preserved dependencies differ")
    verify_old_cdn()
    verify_combat_art(old)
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
    log("PASS_ATHLETE_1116_HOSTING",release=f"{hosting.CHANNEL}/releases/{rid}",version=v,rollback=rollback,files=len(assets))

def main():
    mode,root=sys.argv[1:]
    require(subprocess.check_output(["git","-C",root,"rev-parse","HEAD"],text=True).strip()==PLAN["candidate"],"Wrong reviewed source checkout")
    assets=package(Path(root))
    if mode=="verify":
        baseline={p:"retained" for p in (ALLOWED-{NEW_PATH})|DEPENDENCIES|{"/unrelated-file"}}
        target,blobs=overlay(baseline,assets)
        require(len(blobs)==13 and target.keys()==baseline.keys()|{NEW_PATH}
                and all(target[p]==baseline[p] for p in DEPENDENCIES|{"/unrelated-file"}),"Offline preservation check failed")
        print("PASS_OFFLINE_ATHLETE_1116_THIRTEEN_FILES")
        return
    if mode=="verify-production-cdn":
        verify_combat_art({PLAN["combatArt"]["path"]})
        verify_old_cdn()
        print("PASS_PRODUCTION_PUBLIC_BASELINE_AND_COMBAT_ART")
        return
    require(mode=="publish","Unknown release operation")
    guard(os.environ)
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
