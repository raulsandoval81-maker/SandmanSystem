"""Create one production Leaderboard callable, verify signed-out denial, never write Hosting."""
import hashlib, io, json, os, re, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, unquote, urlencode, urlsplit
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read

P,N,FN,CF = read.PROJECT,read.NUMBER,read.FUNCTION,read.CF
PARENT = f"projects/{P}/locations/{read.REGION}"
RUN = "https://run.googleapis.com/v2/"
SERVICE = PARENT + "/services/getathleteleaderboard"
SERVICE_NAMES = {SERVICE,SERVICE.replace(f"projects/{P}/",f"projects/{N}/")}
ACCOUNT = N + "-compute@developer.gserviceaccount.com"
BUILDER = f"projects/{P}/serviceAccounts/{ACCOUNT}"
BUCKET = f"gcf-v2-uploads-{N}.{read.REGION}.cloudfunctions.appspot.com"
APPROVAL = "APPROVE_1092_PRODUCTION_SINGLE_FUNCTION"
HASHES = {
 "package.json":"e9e0454401feeb08268e4a5ffcf98375aeb6a00b68054fab4196754e19821036",
 "package-lock.json":"a21380a189e6f11b1bda3c9ca493374f5145f2280107bd9342802405eab5f0d3",
 "lib/modules/athlete/getAthleteLeaderboard.js":"c9ecb0c13f9ece05e8bc8b042953a3e869a04e51cf3bd8b3a58392fa730ed71c",
 "lib/services/athleteLeaderboard.js":"0af20a5ebf8e18b37c2fbaf20ba4c234bc79d1dc580d0fa297b0bbce2052eb86",
 "entry.cjs":"4c95b166b0aea8468db72d471d3749e127a6f33dc204a4f0fa42971b8089216c",
}
BASELINE = (3117,"fe380c047232d0875da4116250da31cde155299b0dcba304deea55192dbce1cd",
            "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a")
require = read.require
sha = lambda data: hashlib.sha256(data).hexdigest()
CREATE = CF + PARENT + "/functions?" + urlencode({"functionId":read.ENDPOINT})
SLOT = CF + PARENT + "/functions:generateUploadUrl"
SOURCE = CF + FN + ":generateDownloadUrl"
PUBLIC = f"https://{read.REGION}-{P}.cloudfunctions.net/{read.ENDPOINT}"

def guard(env):
    repo = "raulsandoval81-maker/SandmanSystem"
    keys = {"GITHUB_REPOSITORY":repo,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
            "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/leaderboard-production-function.yml@refs/heads/main",
            "CONFIRM_PROJECT":P,"LB_APPROVAL":APPROVAL}
    require(all(env.get(k)==v for k,v in keys.items()) and re.fullmatch(r"[0-9a-f]{40}",env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Exact production deployment approval required")

def log(stage,**data):
    row=json.dumps({"stage":stage,**data},sort_keys=True)
    with Path("leaderboard-production-function.jsonl").open("a") as f:
        f.write(row+"\n")
    print(row,flush=True)

def request(token,url,payload=None):
    if payload is None and url != RUN+SERVICE:
        return read.request(token,url)
    require((payload is None and url==RUN+SERVICE) or url in {CREATE,SLOT,SOURCE},"Unexpected write route")
    method="GET" if payload is None else "POST"
    h={"Authorization":"Bearer "+token,"Content-Type":"application/json"}
    data=None if payload is None else json.dumps(payload).encode()
    with build_opener(read.NoRedirect()).open(Request(url,data=data,headers=h,method=method),timeout=35) as r:
        return json.load(r)

def verify_files(files):
    require({p:sha(data) for p,data in files.items()}==HASHES,"Exact production package hashes differ")

def package(root):
    files=root/"functions"
    require(not any(p.is_symlink() for p in files.rglob("*"))
            and {str(p.relative_to(files)) for p in files.rglob("*") if p.is_file()}==set(HASHES),"Unexpected callable files")
    payload={k:(files/k).read_bytes() for k in HASHES}
    verify_files(payload)
    for p,h in read.OVERLAY.items():
        require(sha((root/"hosting-overlay"/p.lstrip("/")).read_bytes())==h,"Reviewed Hosting hash mismatch")
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w") as z:
        for k in sorted(payload):
            z.writestr(zipfile.ZipInfo(k,(2026,12,7,0,0,0)),payload[k],compress_type=zipfile.ZIP_DEFLATED)
    return out.getvalue()

def source_url(url,source,buckets):
    q=urlsplit(url)
    obj=source.get("object","")
    require(source.get("bucket") in buckets and re.fullmatch(r"[A-Za-z0-9_./-]+",obj)
            and ".." not in obj.split("/") and q.scheme=="https" and q.netloc=="storage.googleapis.com"
            and not q.fragment and unquote(q.path)=="/"+source["bucket"]+"/"+obj,"Unverified signed source URL")
    return q

def upload(token,data):
    result=request(token,SLOT,{"environment":"GEN_2"})
    url,src=result["uploadUrl"],result["storageSource"]
    source_url(url,src,{BUCKET})
    with build_opener(read.NoRedirect()).open(Request(url,data=data,headers={"Content-Type":"application/zip"},method="PUT"),timeout=90) as r:
        require(r.status in (200,201,204),"Source upload rejected")
    return src

def deployed_bytes(token,row):
    source=row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    url=request(token,SOURCE,{})["downloadUrl"]
    q=source_url(url,source,{BUCKET,f"gcf-v2-sources-{N}-{read.REGION}"})
    generation=str(source.get("generation",""))
    signed_generation=parse_qs(q.query).get("generation",[])
    require(re.fullmatch(r"[0-9]+",generation) and (not signed_generation or signed_generation==[generation]),"Unverified source generation")
    with build_opener(read.NoRedirect()).open(url,timeout=45) as r:
        header=r.headers.get("x-goog-generation")
        require((not header or header==generation) and bool(header or signed_generation),"Source generation unproven")
        buf=r.read(10_000_001)
    require(len(buf)<=10_000_000,"Overlarge source archive")
    with zipfile.ZipFile(io.BytesIO(buf)) as z:
        require(len(z.namelist())==len(HASHES) and set(z.namelist())==set(HASHES)
                and sum(x.file_size for x in z.infolist())<=10_000_000,"Unexpected deployed archive members")
        verify_files({k:z.read(k) for k in z.namelist()})
    return source

def verified_function(token):
    row=request(token,CF+FN)
    b,s=row["buildConfig"],row["serviceConfig"]
    require(row.get("name")==FN and row.get("state")=="ACTIVE" and row.get("environment")=="GEN_2"
            and row.get("labels",{}).get("sandman-release")=="leaderboard-1092"
            and b.get("entryPoint")==read.ENDPOINT and b.get("runtime")=="nodejs22"
            and b.get("serviceAccount") in {BUILDER,f"projects/{N}/serviceAccounts/{ACCOUNT}"}
            and s.get("serviceAccountEmail")==ACCOUNT and s.get("service") in SERVICE_NAMES,"Unexpected production callable configuration")
    return row

def preflight(token):
    read.project_identity(token)
    read.verify_endpoint_absent(token)
    before=read.read_hosting(token)
    require(tuple(before[k] for k in ("fileCount","inventorySha256","configSha256"))==BASELINE,"Production rollback inventory drifted")
    missing=read.missing_permissions(token,ACCOUNT,ACCOUNT)
    extra=read.request(token,read.CRM+f"projects/{P}:testIamPermissions",("cloudfunctions.functions.sourceCodeGet",))
    require(not any(missing.values()) and "cloudfunctions.functions.sourceCodeGet" in extra.get("permissions",[]),
            "Missing production permissions; no fallback or grants")
    return before

def deploy(token,data):
    before=preflight(token)
    log("preflight-passed",rollback=read.ROLLBACK,sourceSha256=sha(data))
    storage=upload(token,data)
    require(read.read_hosting(token)==before,"Production Hosting changed before create")
    read.verify_endpoint_absent(token)
    op=request(token,CREATE,{"name":FN,"environment":"GEN_2","labels":{"sandman-release":"leaderboard-1092"},
        "buildConfig":{"runtime":"nodejs22","entryPoint":read.ENDPOINT,"serviceAccount":BUILDER,"source":{"storageSource":storage}},
        "serviceConfig":{"serviceAccountEmail":ACCOUNT,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,
                         "maxInstanceCount":5,"maxInstanceRequestConcurrency":20,"ingressSettings":"ALLOW_ALL"}})["name"]
    require(re.fullmatch(re.escape(PARENT)+r"/operations/[A-Za-z0-9_-]+",op),"Unexpected production operation target")
    log("create-submitted",operation=op)
    for _ in range(140):
        state=request(token,CF+op)
        if state.get("done"):
            require(not state.get("error") and state.get("response",{}).get("name")==FN,"Function creation did not succeed")
            break
        time.sleep(5)
    else:
        raise RuntimeError("Function creation timed out; reconcile before considering a retry")
    row=verified_function(token)
    src=deployed_bytes(token,row)
    require(verified_function(token)==row and read.read_hosting(token)==before,"Production state drifted before transport check")
    service=request(token,RUN+SERVICE)
    require(service.get("name") in SERVICE_NAMES and service.get("ingress")=="INGRESS_TRAFFIC_ALL","Unexpected transport resource")
    if service.get("invokerIamDisabled") is not True:
        # This one authenticated-at-application callable needs normal Firebase client transport.
        subprocess.run(["gcloud","run","services","update","getathleteleaderboard","--project="+P,
            "--region="+read.REGION,"--no-invoker-iam-check","--quiet"],check=True,stdout=subprocess.DEVNULL,
            env={**os.environ,"CLOUDSDK_AUTH_ACCESS_TOKEN":token})
    s=request(token,RUN+SERVICE)
    require(s.get("name") in SERVICE_NAMES and s.get("invokerIamDisabled") is True,"Callable application-auth transport unavailable")
    after=verified_function(token)
    require(after["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]==src,"Deployed source changed")
    req=Request(PUBLIC,data=b'{"data":{}}',method="POST",headers={"Origin":"https://sandmancombat.com","Content-Type":"application/json"})
    try:
        with build_opener(read.NoRedirect()).open(req,timeout=25):
            raise RuntimeError("Signed-out call unexpectedly succeeded")
    except HTTPError as error:
        require(error.code==401 and json.load(error).get("error",{}).get("status")=="UNAUTHENTICATED","Firebase signed-out rejection not verified")
    require(read.read_hosting(token)==before,"Production Hosting changed during endpoint-only job")
    log("PASS_FUNCTION_ONLY_SIGNED_OUT",function=FN,revision=after["serviceConfig"]["revision"],hostingPublished=False,signedInAcceptance=False)

def main():
    mode,root=sys.argv[1:]
    require(mode in {"verify","create"},"Only package verification and create are implemented")
    if mode=="create":
        guard(os.environ)
    payload=package(Path(root))
    if mode=="verify":
        print("PASS_OFFLINE_PACKAGE "+sha(payload))
        return
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    deploy(token,payload)

if __name__=="__main__":
    try:
        main()
    except HTTPError as exc:
        sys.exit(f"STOP_NO_RETRY: API returned HTTP {exc.code}")
    except (ValueError,RuntimeError,OSError,KeyError,zipfile.BadZipFile,subprocess.SubprocessError) as exc:
        sys.exit("STOP_NO_RETRY: "+(str(exc) if isinstance(exc,RuntimeError) else type(exc).__name__))
