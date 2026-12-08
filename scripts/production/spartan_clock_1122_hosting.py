"""Spartan clock #1122: exact production Hosting overlay only."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener
import leaderboard_1092_publish as hosting
import leaderboard_1092_readiness as cloud

PLAN=json.loads(Path(__file__).with_suffix(".json").read_text())
APPROVAL="APPROVE_1122_PRODUCTION_ONE_HOSTING_FILE"
ASSET="/athletes/lanes/f4-conditioning/f4-conditioning.js"
ALLOWED={ASSET}
require=cloud.require

def blob_id(raw):
    return hashlib.sha1(f"blob {len(raw)}\0".encode()+raw).hexdigest()

def guard(env):
    repo="raulsandoval81-maker/SandmanSystem"
    expected={"GITHUB_REPOSITORY":repo,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
              "GITHUB_EVENT_NAME":"workflow_dispatch","CONFIRM_PROJECT":cloud.PROJECT,"SPARTAN_1122_APPROVAL":APPROVAL,
              "GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/spartan-clock-1122-production.yml@refs/heads/main"}
    require(all(env.get(k)==v for k,v in expected.items()) and re.fullmatch(r"[0-9a-f]{40}",env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Exact Spartan clock Hosting approval required")

def package(root):
    require(PLAN["candidate"]=="ef5cf98e7193168e25ebd6ed1c7f1c215739ad77" and set(PLAN["paths"])==ALLOWED,
            "Manifest must contain only the pinned Spartan clock file")
    out={}
    for p in sorted(ALLOWED):
        f=root/"public"/p.lstrip("/")
        require(f.is_file() and not f.is_symlink(),"Invalid candidate path")
        raw=f.read_bytes()
        require(blob_id(raw)==PLAN["paths"][p]["candidateBlob"] and hosting.sha(raw)==PLAN["paths"][p]["candidateSha256"],"Reviewed bytes differ: "+p)
        out[p]=raw
    return out

def overlay(old,assets):
    require(set(assets)==ALLOWED and ALLOWED<=set(old), "Unexpected overlay or missing existing Spartan file")
    target,blobs=dict(old),{}
    for p,raw in assets.items():
        require(blob_id(raw)==PLAN["paths"][p]["candidateBlob"] and hosting.sha(raw)==PLAN["paths"][p]["candidateSha256"],"Overlay bytes not reviewed")
        data=gzip.compress(raw,compresslevel=9,mtime=0)
        target[p]=hosting.sha(data)
        blobs[target[p]]=data
    return target,blobs

def log(stage,**info):
    line=json.dumps({"stage":stage,**info},sort_keys=True)
    with Path("spartan-1122-production-hosting.jsonl").open("a") as f:
        f.write(line+"\n")
    print(line,flush=True)

def check_cdn(path, expected, version, origin=hosting.HOST):
    op=build_opener(hosting.SameAssetRedirect({path})) if origin==hosting.HOST else build_opener(cloud.NoRedirect())
    req=Request(origin+path+"?spartan1122="+version,headers={"Cache-Control":"no-cache"})
    with op.open(req,timeout=25) as response:
        dest=urlsplit(response.geturl())
        require(dest.scheme=="https" and dest.netloc==urlsplit(origin).netloc and dest.path==path
                and hosting.sha(response.read(1_000_000))==expected, "Served Spartan bytes differ: "+origin)


def verify_old_cdn():
    check_cdn(ASSET,PLAN["paths"][ASSET]["priorSha256"],PLAN["prior"])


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
    require(len(old)==PLAN["fileCount"] and ALLOWED<=set(old),"Baseline file count or Spartan path differs")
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
    log("PASS_SPARTAN_1122_PRODUCTION_HOSTING",release=f"{hosting.CHANNEL}/releases/{rid}",version=v,rollback=rollback,files=len(assets))

def main():
    mode,root=sys.argv[1:]
    require(subprocess.check_output(["git","-C",root,"rev-parse","HEAD"],text=True).strip()==PLAN["candidate"],"Wrong reviewed source checkout")
    assets=package(Path(root))
    if mode=="verify":
        baseline={ASSET:"retained","/unrelated-file":"untouched"}
        target,blobs=overlay(baseline,assets)
        require(len(blobs)==1 and target.keys()==baseline.keys()
                and target["/unrelated-file"]=="untouched" and target[ASSET]!="retained",
                "Offline one-file preservation check failed")
        for before,files in (({},assets),(baseline,{ASSET:b"modified"}),(baseline,{**assets,"/extra":b"extra"})):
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
        print("PASS_OFFLINE_SPARTAN_1122_ONE_FILE")
        return
    if mode=="verify-public":
        verify_old_cdn()
        check_cdn(ASSET,PLAN["paths"][ASSET]["candidateSha256"],PLAN["staging"]["version"],
                  origin="https://sandman-combat-staging.web.app")
        print("PASS_PRODUCTION_BASELINE_BYTES_AND_STAGING_CLOCK_BYTES")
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
