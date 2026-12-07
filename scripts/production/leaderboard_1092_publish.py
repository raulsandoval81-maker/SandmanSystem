"""Production Hosting-only overlay for the exact signed-in accepted Leaderboard."""
import gzip, json, os, re, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
import leaderboard_1092_create as fn
import leaderboard_1092_readiness as read

SITE = f"sites/{read.SITE}"
CHANNEL = SITE + "/channels/live"
PRODUCTION_PRINCIPAL = "github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
APPROVAL = "APPROVE_1092_PRODUCTION_THREE_HOSTING_FILES"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/"
RELEASE_PATTERN = re.compile(re.escape(SITE)+r"(?:/channels/live)?/releases/([0-9]+)")
VERSION_PATTERN = re.compile(re.escape(SITE)+r"/versions/[a-zA-Z0-9_-]+")
require = read.require
sha = fn.sha
# Operator reports and transport verification are in the private release review.
# Retain counts/outcomes only, not athlete identifiers, sign-in details or responses.
ACCEPTANCE = {"youthOwnBoard": True,"teenOwnBoard": True,"crossAthleteDenied": True,
              "signedOutDenied": True}
HOST = f"https://sandmancombat.com"

def guard(env):
    repo = "raulsandoval81-maker/SandmanSystem"
    expected={"GITHUB_REPOSITORY":repo,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
              "GITHUB_EVENT_NAME":"workflow_dispatch","CONFIRM_PROJECT":read.PROJECT,"LB_APPROVAL":APPROVAL,
              "GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/leaderboard-production-hosting.yml@refs/heads/main"}
    require(all(env.get(k)==v for k,v in expected.items()) and re.fullmatch(r"[0-9a-f]{40}",env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Exact three-file production Hosting approval required")

def load_assets(candidate):
    output={p:(candidate/"public"/p.lstrip("/")).read_bytes() for p in read.OVERLAY}
    require(len(output)==3 and all(sha(raw)==read.OVERLAY[p] for p,raw in output.items()),"Reviewed Hosting bytes differ")
    return output

def log(stage,**parts):
    line=json.dumps({"stage":stage,**parts},sort_keys=True)
    with Path("leaderboard-production-hosting.jsonl").open("a") as f:
        f.write(line+"\n")
    print(line,flush=True)

def live_identity(row):
    release=RELEASE_PATTERN.fullmatch(row.get("name",""))
    version=row.get("version",{}).get("name","")
    require(release and VERSION_PATTERN.fullmatch(version),"Unrecognized production release record")
    return release.group(1),version

def latest(token):
    return live_identity(read.request(token,read.HOST+CHANNEL+"/releases?pageSize=1")["releases"][0])

def inventory(token,version):
    require(VERSION_PATTERN.fullmatch(version),"Invalid Hosting version")
    files,page={},""
    for _ in range(100):
        result=read.request(token,read.HOST+version+"/files?"+urlencode({"pageSize":1000,**({"pageToken":page} if page else {})}))
        for x in result.get("files",[]):
            p,h=x.get("path"),x.get("hash")
            require(isinstance(p,str) and p.startswith("/") and p not in files
                    and re.fullmatch(r"[0-9a-f]{64}",h or ""),"Invalid Hosting file inventory")
            files[p]=h
        page=result.get("nextPageToken","")
        if not page:
            require(len(files)>500,"Unexpectedly small Hosting inventory")
            return files
    raise RuntimeError("Hosting inventory exceeds expected pagination")

def make_overlay(base,assets):
    require(set(assets)==set(read.OVERLAY) and set(assets)<=set(base),"Only the three reviewed existing paths may change")
    target,blobs=dict(base),{}
    for path,raw in assets.items():
        require(sha(raw)==read.OVERLAY[path],"Unreviewed Hosting bytes")
        data=gzip.compress(raw,compresslevel=9,mtime=0)
        target[path]=sha(data)
        blobs[target[path]]=data
    return target,blobs

def post_host(token,path,body,method="POST"):
    version_path=SITE+r"/versions/[a-zA-Z0-9_-]+"
    publish_pat=re.escape(CHANNEL+r"/releases?versionName=")+re.escape(SITE.replace("/","%2F")+"%2Fversions%2F")+r"[a-zA-Z0-9_-]+"
    allowed=(method=="POST" and (path==SITE+"/versions" or re.fullmatch(version_path+r":populateFiles",path)
            or re.fullmatch(publish_pat,path))) or (method=="PATCH" and re.fullmatch(version_path+r"\?updateMask=status",path))
    require(allowed,"Unexpected Hosting write route")
    url=read.HOST+path
    req=Request(url,data=json.dumps(body).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},method=method)
    with build_opener(read.NoRedirect()).open(req,timeout=55) as r:
        return json.load(r)

def upload(token,version,digest,blob):
    require(VERSION_PATTERN.fullmatch(version) and re.fullmatch(r"[0-9a-f]{64}",digest) and sha(blob)==digest,"Unexpected upload")
    request=Request(UPLOAD+version+"/files/"+digest,data=blob,method="POST",
                    headers={"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream"})
    with build_opener(read.NoRedirect()).open(request,timeout=55) as r:
        require(r.status in (200,201,204),"Hosting upload rejected")

class SameAssetRedirect(HTTPRedirectHandler):
    def __init__(self, paths):
        super().__init__()
        self.paths=paths
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        dst=urlsplit(newurl)
        if dst.scheme!="https" or dst.netloc!="sandmancombat.com" or dst.path not in self.paths:
            return None
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def assert_served(assets,version):
    for path,expected in assets.items():
        allowed={path}
        if path.endswith("/index.html"):
            allowed.add(path.removesuffix("index.html"))
        op=build_opener(SameAssetRedirect(allowed))
        url=HOST+path+"?leaderboardRelease="+version.rsplit("/",1)[-1]
        with op.open(Request(url,headers={"Cache-Control":"no-cache"}),timeout=25) as r:
            parsed=urlsplit(r.geturl())
            require(parsed.scheme=="https" and parsed.netloc=="sandmancombat.com" and parsed.path in allowed
                    and r.read(len(expected)+1)==expected,"Public Hosting bytes differ: "+path)

def check_endpoint(token):
    row=fn.verified_function(token)
    src=fn.deployed_bytes(token,row)
    s=fn.request(token,fn.RUN+fn.SERVICE)
    require(s.get("name") in fn.SERVICE_NAMES and s.get("invokerIamDisabled") is True
            and s.get("ingress")=="INGRESS_TRAFFIC_ALL" and fn.verified_function(token)==row,
            "Production Leaderboard endpoint changed or its browser transport is not ready")
    req=Request(fn.PUBLIC,data=b'{"data":{}}',method="POST",headers={"Origin":HOST,"Content-Type":"application/json"})
    try:
        with build_opener(read.NoRedirect()).open(req,timeout=30):
            raise RuntimeError("Unexpected signed-out success")
    except HTTPError as e:
        require(e.code==401 and json.load(e).get("error",{}).get("status")=="UNAUTHENTICATED","Cannot confirm Firebase signed-out denial")
    return row,src

def reconcile(token,prior,published,version):
    for _ in range(10):
        state=latest(token)
        if state==(published,version):
            return
        require(state==prior,"Unexpected third release after publication; do not retry")
        time.sleep(3)
    raise RuntimeError("New release not confirmed; reconcile Firebase before any retry")

def publish(token,assets):
    read.project_identity(token)
    pinned=read.read_hosting(token)
    expected=(pinned["fileCount"],pinned["inventorySha256"],pinned["configSha256"])
    require(expected==fn.BASELINE,"Production baseline differs from readiness")
    project=read.request(token,read.CRM+f"projects/{read.PROJECT}:testIamPermissions",
                         ("firebasehosting.sites.get","firebasehosting.sites.update"))
    require({"firebasehosting.sites.get","firebasehosting.sites.update"}<=set(project.get("permissions",[])),"Existing deployer lacks Hosting permissions")
    row,_=check_endpoint(token)
    config=read.request(token,read.HOST+read.ROLLBACK)["config"]
    files=inventory(token,read.ROLLBACK)
    require((len(files),read.digest(files),read.digest(config))==fn.BASELINE,"Rollback inventory or config drifted")
    prior=live_identity({"name":read.RELEASE,"version":{"name":read.ROLLBACK}})
    target,blobs=make_overlay(files,assets)
    require(latest(token)==prior,"Live release drifted before candidate creation")
    log("preflight-confirmed",rollback=read.ROLLBACK,acceptance=ACCEPTANCE,files=len(files))
    version=post_host(token,SITE+"/versions",{"config":config})["name"]
    require(VERSION_PATTERN.fullmatch(version) and version!=read.ROLLBACK,"Unexpected candidate version")
    log("inactive-version-created",version=version)
    entries,needed=sorted(target.items()),set()
    for start in range(0,len(entries),900):
        response=post_host(token,version+":populateFiles",{"files":dict(entries[start:start+900])})
        more=set(response.get("uploadRequiredHashes",[]))
        require(more<=blobs.keys() and (not more or response.get("uploadUrl")==UPLOAD+version+"/files"),"Hosting requested an unrelated file")
        needed.update(more)
    for digest in sorted(needed):
        upload(token,version,digest,blobs[digest])
    final=post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(final.get("name")==version and final.get("status")=="FINALIZED" and final.get("config")==config
            and inventory(token,version)==target,"Candidate verification failed")
    require(fn.verified_function(token)==row and latest(token)==prior,"Function or Hosting changed before publication")
    log("publishing",version=version,rollback=read.ROLLBACK)
    created=post_host(token,CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    release_id,actual_version=live_identity(created)
    require(actual_version==version,"Publish response returned a different version")
    log("release-record-returned",releaseId=release_id,version=version)
    reconcile(token,prior,release_id,version)
    for attempt in range(6):
        try:
            assert_served(assets,version)
            break
        except (HTTPError,RuntimeError):
            require(latest(token)==(release_id,version),"Release changed while waiting for Hosting readback")
            if attempt == 5:
                raise
            time.sleep(4)
    require(latest(token)==(release_id,version) and fn.verified_function(token)==row,"Live release drifted during verification")
    log("PASS_PRODUCTION_HOSTING",files=3,release=f"{CHANNEL}/releases/{release_id}",version=version,rollback=read.ROLLBACK)

def main():
    mode,source=sys.argv[1:]
    assets=load_assets(Path(source))
    if mode=="verify":
        print("PASS_OFFLINE_THREE_ASSETS")
        return
    require(mode=="publish","Only verify and publish are implemented")
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request as GoogleRequest
    creds,_=google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    require(getattr(creds,"service_account_email",None)==PRODUCTION_PRINCIPAL,"Wrong production deployer")
    creds.refresh(GoogleRequest())
    publish(creds.token,assets)

if __name__=="__main__":
    try:
        main()
    except HTTPError as e:
        sys.exit(f"STOP_NO_RETRY: HTTP {e.code}")
    except (RuntimeError,ValueError,KeyError,OSError) as e:
        sys.exit("STOP_NO_RETRY: "+(str(e) if isinstance(e,RuntimeError) else type(e).__name__))
