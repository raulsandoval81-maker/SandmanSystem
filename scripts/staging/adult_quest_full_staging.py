"""Review and apply the exact Adult staging overlay; preserve original callable dependencies."""
import gzip, hashlib, io, json, os, re, stat, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit
from urllib.request import Request
import adult_quest_1325_preflight as pre

PROJECT=pre.PROJECT
NUMBER=pre.NUMBER
TARGET=pre.TARGET
BASE="d38a917752f38b6f52989a5527a6d091c1bc9ea2"
SITE=pre.SITE
PARENT=f"projects/{PROJECT}/locations/us-central1"
CHANNEL=SITE+"/channels/live"
ROLLBACK=SITE+"/versions/a9eb80dae53d2a99"
ROLLBACK_RELEASE=CHANNEL+"/releases/1797464821248000"
HOST_DIGEST="db2ce0749288dba53c33055214e8ff32f3b0ac3e9935a5e21a665fe1a9a0f48e"
CONFIG_DIGEST="b47cc6b1ff332bb0db360bfb891da0f4239eb61cad31d5e2dab1203ccf9dcf6f"
AWARDS_ARCHIVE="8188f39054ed05c1d07ffe1ed79591c7bc8bd067c378a8d3f24369b0a61375ba"
AWARDS_REV="collectedathleteawards-00001-tah"
APPROVAL="APPROVE_ADULT_1325_COORDINATED_STAGING"
OUT=Path("adult-quest-full-staging-receipt.json")
UPLOAD="https://upload-firebasehosting.googleapis.com/upload/"
FUNCTIONS={
 "getAthleteSkillsSummary":{
   "archive":"0e33a8b3317b3c377131b34e8fd66314065d8d714735b98253e45abd321ca13d",
   "generation":"1796068713192956","revision":"getathleteskillssummary-00003-rab",
   "config":"47f1038996a09c073e799297705835df49c4d1819b9693bdb03deb19ae13734b",
   "modules":["lib/modules/athlete/getAthleteSkillsSummary.js"]},
 "promoteTier":{
   "archive":"ce9fa74a2ef8cdf7f98e66e973565a86f88872e68099e7838a0d29c5236119c8",
   "generation":"1796484238172667","revision":"promotetier-00001-bil",
   "config":"0142191b9e15198b4590ef1b35b40f8867754530494bc87cb8361716ad3faa55",
   "modules":["lib/modules/promotion/promoteTierAction.js","lib/modules/promotion/rankMeta.js"]},
}
require,sha=pre.require,pre.sha

def guard(mode,env):
    expected={"GITHUB_REPOSITORY":pre.REPO,"GITHUB_REF":"refs/heads/main",
        "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
        "GITHUB_WORKFLOW_REF":pre.REPO+"/.github/workflows/"+pre.WORKFLOW+"@refs/heads/main",
        "CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET,"STAGING_RELEASE":"adult-quest-1325",
        "STAGING_ACTION":"adult-quest-1325-full-"+mode}
    require(mode in ("verify","apply") and all(env.get(k)==v for k,v in expected.items()) and
        re.fullmatch(r"[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],
        "Exact protected staging release guard failed")
    approval=env.get("RELEASE_APPROVAL",""); receipt=env.get("REVIEWED_RECEIPT","")
    require((mode=="verify" and not approval and not receipt) or
            (mode=="apply" and approval==APPROVAL and re.fullmatch(r"[a-f0-9]{64}",receipt)),
            "Separate reviewed baseline and staging apply approval required")

def head(root):
    return subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()

def local(candidate,baseline):
    pre.validate_plan()
    pre.candidate(candidate)
    require(head(baseline)==BASE,"Wrong independently rebuilt prior source")
    modules={}
    for name,spec in FUNCTIONS.items():
        modules[name]={}
        for p in spec["modules"]:
            old=(baseline/"functions"/p).read_bytes()
            new=(candidate/"functions"/p).read_bytes()
            require(old!=new and b"require(" in new,"Wrong compiled overlay member")
            modules[name][p]=(old,new)
    assets={}
    for row in pre.PLAN["compare"]:
        p=row["path"]
        if p in pre.PLAN["excludedFromFutureOverlay"]:
            continue
        assets[p]=None if row["candidate"] is None else (candidate/"public"/p.lstrip("/")).read_bytes()
    require(len(assets)==47 and [p for p,b in assets.items() if b is None]==["/athletes/profile/adult-profile.js"],
            "Unexpected Adult Hosting scope")
    return modules,assets

def unpack(raw):
    require(0<len(raw)<=100_000_000,"Unexpected archive size")
    out={}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        total=0
        for i in z.infolist():
            p=i.filename.removeprefix("./").rstrip("/")
            if i.is_dir(): continue
            total+=i.file_size
            require(p and not p.startswith("/") and "\\" not in p and
                all(x not in ("",".","..") for x in p.split("/")) and p not in out and
                not stat.S_ISLNK(i.external_attr>>16) and total<=220_000_000,
                "Unsafe archive member")
            out[p]=z.read(i)
    require("package.json" in out and "package-lock.json" in out,"Prior archive missing dependency metadata")
    return out

def overlay(raw,module_pairs):
    before=unpack(raw)
    changed=dict(before)
    for p,(old,new) in module_pairs.items():
        require(p in changed and changed[p]==old,"Archived compiled prior module differs: "+p)
        changed[p]=new
    require(set(changed)==set(before) and {p for p in changed if changed[p]!=before[p]}==set(module_pairs),
            "Unexpected callable archive changes")
    result=io.BytesIO()
    with zipfile.ZipFile(result,"w") as z:
        for p,b in sorted(changed.items()):
            z.writestr(zipfile.ZipInfo(p,(2026,12,22,0,0,0)),b,compress_type=zipfile.ZIP_DEFLATED)
    require(unpack(result.getvalue())==changed,"Overlay archive mismatch")
    return result.getvalue()

def archive_bytes(token,name,spec):
    path=PARENT+"/functions/"+name
    row=pre.get(pre.CF+path,token)
    require(row and row.get("state")=="ACTIVE" and row.get("environment")=="GEN_2","Function baseline unhealthy")
    build,service=row["buildConfig"],row["serviceConfig"]
    loc=build.get("sourceProvenance",{}).get("resolvedStorageSource",{})
    bucket,key,generation=loc.get("bucket"),loc.get("object"),str(loc.get("generation"))
    require(pre.digest({"build":build,"service":service})==spec["config"]
            and service.get("revision")==spec["revision"] and generation==spec["generation"]
            and bucket=="gcf-v2-sources-"+NUMBER+"-us-central1"
            and isinstance(key,str) and key==name+"/function-source.zip",
            "Prior callable source/config drift: "+name)
    req=Request(pre.CF+path+":generateDownloadUrl",
                headers={"Authorization":"Bearer "+token},method="POST")
    try:
        with pre.OPENER.open(req,timeout=40) as res:
            body=res.read(32769)
            require(len(body)<=32768,"Oversized response")
            url=json.loads(body)["downloadUrl"]
        u=urlsplit(url); q=parse_qs(u.query,keep_blank_values=True,max_num_fields=32)
        require(u.scheme=="https" and u.netloc=="storage.googleapis.com" and not u.fragment
            and unquote(u.path)=="/"+bucket+"/"+key and
            (("X-Goog-Signature" in q and "X-Goog-Credential" in q) or ("Signature" in q and "GoogleAccessId" in q)),
            "Wrong signed rollback source")
        pinned=q.get("generation")
        require(pinned is None or pinned==[generation],"Wrong source generation")
        with pre.OPENER.open(Request(url,headers={"Accept-Encoding":"identity"},method="GET"),timeout=45) as res:
            g=res.headers.get("x-goog-generation")
            require((g is None or g==generation) and (pinned==[generation] or g==generation),"Unverified rollback generation")
            raw=res.read(100_000_001)
        require(0<len(raw)<=100_000_000 and sha(raw)==spec["archive"],"Prior source archive drift")
        return raw
    except HTTPError as e:
        raise RuntimeError("Verified prior source read denied HTTP "+str(e.code)) from None
    except RuntimeError:
        raise
    except Exception:
        raise RuntimeError("Prior source archive could not be verified") from None

def prior_host(token):
    h=pre.hosting(token)
    require(h["release"]==ROLLBACK_RELEASE and h["version"]==ROLLBACK and
            h["inventoryDigest"]==HOST_DIGEST and h["configDigest"]==CONFIG_DIGEST,
            "Staging Hosting baseline drift")
    return h

def latest_identity(token):
    row=pre.get(pre.HOST+CHANNEL+"/releases?pageSize=1",token)["releases"][0]
    return row["name"],row["version"]["name"]

def host_overlay(base,assets):
    target=dict(base); blobs={}
    for p,b in assets.items():
        if b is None:
            require(p in target,"Expected retired Adult file not present")
            target.pop(p)
        else:
            g=gzip.compress(b,compresslevel=9,mtime=0)
            h=sha(g); target[p]=h; blobs[h]=g
    require({p for p in set(target)|set(base) if target.get(p)!=base.get(p)}<=set(assets),
            "Unexpected Hosting overlay")
    return target,blobs

def check_awards(token):
    item=pre.callable_info("collectedAthleteAwards",token,True)
    require(item.get("state")=="ACTIVE" and item.get("revision")==AWARDS_REV and
            item.get("rollbackVerified") and item.get("sourceArchiveSha256")==AWARDS_ARCHIVE,
            "Private awards callable changed")
    return item

def prepare(reader,modules,assets):
    identity=pre.get(pre.ORIGIN+'/staging-environment.json')
    require(identity.get('projectId')==PROJECT and identity.get('environment')=='staging' and identity.get('syntheticDataOnly') is True,'Staging identity not synthetic-only')
    h=prior_host(reader)
    for row in pre.PLAN["compare"]:
        p=row["path"]
        observed=pre.get(pre.ORIGIN+quote(p,safe="/")+"?adult-baseline="+os.environ["GITHUB_RUN_ID"],
                         cap=25_000_000,hash_only=True)
        require(observed==row["prior"],"Staging public asset baseline drift: "+p)
    awards=check_awards(reader)
    archives={}
    for name,spec in FUNCTIONS.items():
        prior=archive_bytes(reader,name,spec)
        archives[name]=(prior,overlay(prior,modules[name]))
    target,blobs=host_overlay(h["files"],assets)
    require(prior_host(reader)==h,"Hosting moved during preparation")
    receipt={"project":PROJECT,"target":TARGET,"hostingRelease":ROLLBACK_RELEASE,
             "rollbackHosting":ROLLBACK,"priorInventory":HOST_DIGEST,"candidateInventory":pre.digest(target),
             "hostingChangedPaths":sorted(p for p in set(target)|set(h["files"]) if target.get(p)!=h["files"].get(p)),
             "excludedPaths":pre.PLAN["excludedFromFutureOverlay"],
             "functions":{n:{"old":sha(x[0]),"new":sha(x[1]),"changedModules":FUNCTIONS[n]["modules"],
                             "rollbackGeneration":FUNCTIONS[n]["generation"]} for n,x in archives.items()},
             "awardsRevision":awards["revision"],"awardsArchive":awards["sourceArchiveSha256"],
             "applicationTransport":"awards remains private; separate acceptance required"}
    return receipt,h,target,blobs,archives

def save(status,**kw):
    OUT.write_text(json.dumps({"status":status,**kw},indent=2,sort_keys=True)+"\n")
    print(json.dumps({"status":status,**kw},sort_keys=True),flush=True)

def permit(token,url,body):
    return req(token,url,"POST",body)

def req(token,url,method,body=None):
    # No mutation outside this staging project and the two exact source updates.
    require(url.startswith((pre.HOST+SITE+"/",UPLOAD+SITE+"/",pre.CF+PARENT+"/",
        "https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT+":testIamPermissions")),
        "Unexpected staged API destination")
    if method=="PATCH" and url.startswith(pre.CF):
        require(url in {pre.CF+PARENT+"/functions/"+n+"?updateMask=buildConfig.source" for n in FUNCTIONS},
                "Unexpected Function patch")
    data=body if isinstance(body,bytes) else json.dumps(body).encode() if body is not None else None
    headers={"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream" if isinstance(body,bytes) else "application/json"}
    try:
        with pre.OPENER.open(Request(url,data=data,method=method,headers=headers),timeout=90) as res:
            raw=res.read(2_000_001)
            require(len(raw)<=2_000_000,"Oversized API response")
            return json.loads(raw) if raw else {}
    except HTTPError as e: raise RuntimeError("Scoped staging request rejected HTTP "+str(e.code)+"; STOP_NO_RETRY") from None

def probe(token,permissions):
    data=permit(token,"https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT+":testIamPermissions",
                {"permissions":sorted(permissions)})
    got=set(data.get("permissions",[]))
    require(permissions<=got,"Missing staged permissions: "+", ".join(sorted(permissions-got)))

def upload_source(token,data):
    x=req(token,pre.CF+PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    url=x.get("uploadUrl"); source=x.get("storageSource"); u=urlsplit(url) if isinstance(url,str) else None
    require(u and u.scheme=="https" and u.netloc=="storage.googleapis.com" and not u.fragment
            and isinstance(source,dict) and source.get("bucket") and source.get("object"),"Unexpected source upload URL")
    try:
        with pre.OPENER.open(Request(url,data=data,method="PUT",headers={"Content-Type":"application/zip"}),timeout=120) as res:
            require(res.status in (200,201,204),"Source upload failed")
    except HTTPError as e: raise RuntimeError("Source upload rejected HTTP "+str(e.code)+"; STOP_NO_RETRY") from None
    except Exception: raise RuntimeError("Source upload unverified; STOP_NO_RETRY") from None
    return source

def update_function(creator,reader,name,prior,new):
    spec=FUNCTIONS[name]
    require(archive_bytes(reader,name,spec)==prior,"Function moved before update")
    source=upload_source(creator,new)
    require(archive_bytes(reader,name,spec)==prior,"Function moved before source patch")
    result=req(creator,pre.CF+PARENT+"/functions/"+name+"?updateMask=buildConfig.source","PATCH",
               {"buildConfig":{"source":{"storageSource":source}}})
    op=result.get("name","")
    require(op.startswith(PARENT+"/operations/"),"Unexpected operation")
    for _ in range(120):
        x=pre.get(pre.CF+op,creator)
        if x.get("done"):
            require("error" not in x,"Function update failed; STOP_NO_RETRY")
            break
        time.sleep(5)
    else: raise RuntimeError("Function update unverified; STOP_NO_RETRY")
    item=pre.callable_info(name,reader,True)
    require(item.get("state")=="ACTIVE" and item.get("rollbackVerified") and
            item.get("sourceArchiveSha256")==sha(new),"New Function source differs; STOP_NO_RETRY")
    return item

def inactive_host(reader,h,target,blobs):
    prior_host(reader)
    config=pre.get(pre.HOST+ROLLBACK,reader)["config"]
    require(pre.digest(config)==CONFIG_DIGEST,"Wrong Hosting configuration")
    v=req(reader,pre.HOST+SITE+"/versions","POST",{"config":config})["name"]
    pre.resource(v,"versions")
    require(v!=ROLLBACK,"Unexpected inactive version")
    entries=sorted(target.items()); needed=set()
    for i in range(0,len(entries),900):
        result=req(reader,pre.HOST+v+":populateFiles","POST",{"files":dict(entries[i:i+900])})
        more=set(result.get("uploadRequiredHashes",[]))
        require(more<=blobs.keys() and (not more or result.get("uploadUrl")==UPLOAD+v+"/files"),
                "Unrelated Hosting upload requested")
        needed.update(more)
    for hsh in sorted(needed):
        req(reader,UPLOAD+v+"/files/"+hsh,"POST",blobs[hsh])
    final=req(reader,pre.HOST+v+"?updateMask=status","PATCH",{"status":"FINALIZED"})
    require(final["name"]==v and final["status"]=="FINALIZED" and final["config"]==config,"Inactive candidate config differs")
    # Verify exact file inventory, including deliberate deletion.
    files={}; cursor=""; seen=set()
    while True:
        require(cursor not in seen,"Repeated candidate page");seen.add(cursor)
        x=pre.get(pre.HOST+v+"/files?"+urlencode({"pageSize":500,**({"pageToken":cursor} if cursor else {})}),reader)
        for row in x["files"]:
            require(row["path"] not in files,"Repeated candidate file");files[row["path"]]=row["hash"]
        cursor=x.get("nextPageToken","")
        if not cursor:break
    require(files==target,"Inactive Hosting exact inventory mismatch")
    prior_host(reader)
    return v

def execute(mode,candidate,baseline):
    guard(mode,os.environ)
    modules,assets=local(candidate,baseline)
    reader=os.environ.get("STAGING_BASELINE_TOKEN","").strip()
    creator=os.environ.get("STAGING_CREATE_TOKEN","").strip()
    require(reader and creator and reader!=creator,"Existing distinct protected identities required")
    receipt,h,target,blobs,archives=prepare(reader,modules,assets)
    receipt_hash=pre.digest(receipt)
    save("PASS_READONLY_STAGING_CANDIDATE",receipt=receipt,reviewedReceiptSha256=receipt_hash)
    probe(creator,{"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    probe(reader,{"firebasehosting.sites.get","firebasehosting.sites.update"})
    if mode=="verify":
        save("PASS_READONLY_STAGING_CANDIDATE_AND_PERMISSIONS",receipt=receipt,reviewedReceiptSha256=receipt_hash)
        return
    require(receipt_hash==os.environ["REVIEWED_RECEIPT"],"Reviewed receipt drift")
    progress={"receipt":receipt,"reviewedReceiptSha256":receipt_hash,"updated":{},"stagingOnly":True}
    save("STOP_NO_RETRY",phase="before-first-write",**progress)
    v=inactive_host(reader,h,target,blobs)
    progress["inactiveHostingVersion"]=v
    save("STOP_NO_RETRY",phase="inactive-hosting-verified",**progress)
    for name,(prior,new) in archives.items():
        prior_host(reader);check_awards(reader)
        save("STOP_NO_RETRY",phase="updating-"+name,**progress)
        progress["updated"][name]=update_function(creator,reader,name,prior,new)
        save("STOP_NO_RETRY",phase="verified-"+name,**progress)
    prior_host(reader);check_awards(reader)
    save("STOP_NO_RETRY",phase="publishing-exact-hosting",**progress)
    row=req(reader,pre.HOST+CHANNEL+"/releases?"+urlencode({"versionName":v}),"POST",{})
    require(latest_identity(reader)==(row["name"],v),"Publication not verified")
    progress["publishedVersion"]=v;progress["release"]=row["name"]
    save("STOP_NO_RETRY",phase="published-awaiting-cdn-verify",**progress)
    for _ in range(6):
        try:
            matches=all(pre.get(pre.ORIGIN+quote(p,safe="/")+"?adult-release="+v.rsplit("/",1)[-1],
                                      cap=25_000_000,hash_only=True)==(None if b is None else sha(b)) for p,b in assets.items())
        except RuntimeError:matches=False
        require(latest_identity(reader)==(row["name"],v),"Staging release drift")
        if matches:
            save("PASS_ADULT_STAGING_DEPLOYED_ACCEPTANCE_PENDING",**progress)
            return
        time.sleep(5)
    raise RuntimeError("Public staging byte verification pending; STOP_NO_RETRY")

def selftest(candidate,baseline):
    modules,assets=local(candidate,baseline)
    import tempfile
    # Exercise raw archive overlay, exact unrelated member preservation and removal.
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w") as z:
        z.writestr("package.json","{}");z.writestr("package-lock.json","{}")
        z.writestr("lib/untouched.js",b"keep")
        for p,(a,b) in modules["promoteTier"].items():z.writestr(p,a)
    old=buf.getvalue();new=overlay(old,modules["promoteTier"])
    require(unpack(new)["lib/untouched.js"]==b"keep","Unrelated module changed")
    test={"/unrelated":"keep","/athletes/profile/adult-profile.js":"old"}
    out,_=host_overlay(test,assets)
    require(out["/unrelated"]=="keep" and "/athletes/profile/adult-profile.js" not in out,"Bad overlay")
    print("PASS_ADULT_47_PATHS_AND_THREE_COMPILED_MEMBERS")

if __name__=="__main__":
    require(len(sys.argv)==4,"Use selftest, verify, or apply with candidate and baseline checkouts")
    mode,candidate,baseline=sys.argv[1],Path(sys.argv[2]),Path(sys.argv[3])
    if mode=="selftest":selftest(candidate,baseline)
    else:execute(mode,candidate,baseline)
