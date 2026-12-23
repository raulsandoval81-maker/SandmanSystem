"""Publish only the receipt-backed ten-file Coach curriculum staging Hosting overlay."""
import gzip
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request
import adult_quest_1325_preflight as pre
import coach_index_1345_preflight as prepare

RECEIPT="ff554404d4400d856676ec8093086016db86c095e4ef5d0f130308ac5c2527cf"
APPROVAL="APPROVE_COACH_INDEX_1345_STAGING"
SITE="sites/"+prepare.PROJECT
CHANNEL=SITE+"/channels/live"
UPLOAD="https://upload-firebasehosting.googleapis.com/upload/"
PERMISSION_URL="https://cloudresourcemanager.googleapis.com/v1/projects/"+prepare.PROJECT+":testIamPermissions"
OUT=Path("coach-index-1345-staging-release.json")
require=pre.require
PINS=json.loads(Path(__file__).with_suffix(".json").read_text())
progress={"phase":"before-write","rollbackHosting":prepare.VERSION,"reviewedReceiptSha256":RECEIPT}

def guard(env):
    require(env.get("RELEASE_APPROVAL")==APPROVAL and env.get("REVIEWED_RECEIPT")==RECEIPT,
            "Exact separately approved staging apply and receipt required")
    prepare.guard({**env,"RELEASE_APPROVAL":"","REVIEWED_RECEIPT":""})

def validate_pins():
    body={k:v for k,v in PINS.items() if k!="receiptSha256"}
    require(PINS.get("receiptSha256")==RECEIPT and pre.digest(body)==RECEIPT and
            PINS["status"]=="PASS_COACH_INDEX_STAGING_PREPARATION" and not PINS["blockers"] and
            PINS["project"]==prepare.PROJECT and PINS["target"]==prepare.TARGET and PINS["prior"]==prepare.PRIOR and
            PINS["rollbackHosting"]==prepare.VERSION and PINS["release"]==prepare.RELEASE and
            PINS["priorInventoryDigest"]==prepare.INVENTORY and PINS["configDigest"]==prepare.CONFIG and
            len(PINS["changedPaths"])==10 and set(PINS["changedPaths"])==set(prepare.PATHS)==set(PINS["checks"]),
            "Wrong reviewed preflight pins")
    require(all(x["decision"]=="exact target" and x["selected"]==x["candidate"] for x in PINS["checks"].values()),"Non-exact target not approved")

def save(status,**fields):
    progress.update(fields)
    out={"status":status,**progress}
    OUT.write_text(json.dumps(out,indent=2,sort_keys=True)+"\n")
    print(json.dumps(out,sort_keys=True),flush=True)

def write_allowed(url,method,version):
    if url==PERMISSION_URL:return method=="POST"
    if url==pre.HOST+SITE+"/versions":return method=="POST" and version is None
    if version is None or not version.startswith(SITE+"/versions/") or version==prepare.VERSION:return False
    # The only version operations are populate, upload ten approved blobs,
    # finalize, and publish that exact verified inactive version to staging live.
    if url==pre.HOST+version+":populateFiles":return method=="POST"
    if url==pre.HOST+version+"?updateMask=status":return method=="PATCH"
    if url==pre.HOST+CHANNEL+"/releases?"+urlencode({"versionName":version}):return method=="POST"
    prefix=UPLOAD+version+"/files/"
    return method=="POST" and url.startswith(prefix) and re.fullmatch(r"[a-f0-9]{64}",url[len(prefix):]) is not None

def request(token,url,method,body,version=None):
    require(write_allowed(url,method,version),"Unexpected staging Hosting write destination")
    raw=body if isinstance(body,bytes) else json.dumps(body).encode()
    headers={"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream" if isinstance(body,bytes) else "application/json"}
    try:
        with pre.OPENER.open(Request(url,data=raw,method=method,headers=headers),timeout=90) as r:
            response=r.read(2_000_001)
            require(len(response)<=2_000_000,"Oversized Hosting API response")
            return json.loads(response) if response else {}
    except HTTPError as e:
        raise RuntimeError("Scoped Hosting request denied HTTP "+str(e.code)) from None

def version_files(token,v):
    files={};seen=set();cursor=""
    while True:
        require(cursor not in seen,"Repeated Hosting inventory page");seen.add(cursor)
        args={"pageSize":500,**({"pageToken":cursor} if cursor else {})}
        page=pre.get(pre.HOST+v+"/files?"+urlencode(args),token)
        for row in page["files"]:
            p,h=row["path"],row["hash"]
            require(p.startswith("/") and p not in files and pre.HEX.fullmatch(h),"Unexpected candidate inventory")
            files[p]=h
        cursor=page.get("nextPageToken","")
        if not cursor:break
    return files

def overlay(base,assets):
    require(set(assets)==set(prepare.PATHS),"Only exact ten reviewed files")
    proposed=dict(base);blobs={}
    for p,data in assets.items():
        require(p in base,"No new Hosting path")
        compressed=gzip.compress(data,compresslevel=9,mtime=0)
        h=pre.sha(compressed);proposed[p]=h;blobs[h]=compressed
    require(set(proposed)==set(base) and {p for p in proposed if proposed[p]!=base[p]}==set(prepare.PATHS),
            "Unexpected Hosting change set")
    return proposed,blobs

def run(candidate,prior):
    validate_pins()
    require(prepare.head(candidate)==prepare.TARGET and prepare.head(prior)==prepare.PRIOR,"Wrong pinned source")
    token=os.environ["STAGING_TOKEN"]
    marker=pre.get(pre.ORIGIN+"/staging-environment.json")
    require(marker.get("projectId")==prepare.PROJECT and marker.get("environment")=="staging" and marker.get("syntheticDataOnly") is True,"Wrong staging identity")
    base=prepare.latest(token);require(base["fileCount"]==PINS["fileCount"],"Wrong file count")
    assets={}
    for p in prepare.PATHS:
        x=PINS["checks"][p]
        before=prepare.local(prior,p);after=prepare.local(candidate,p);current=prepare.live(p)
        require(pre.sha(before)==x["prior"] and pre.sha(after)==x["candidate"] and
                pre.sha(current)==x["live"] and base["files"][p]==x["rollbackHostingHash"],
                "Reviewed source or staging bytes moved: "+p)
        prepare.check_script(p,after)
        assets[p]=after
    target,blobs=overlay(base["files"],assets)
    require(pre.digest(target)==PINS["candidateInventoryDigest"],"Candidate manifest does not match reviewed receipt")
    require(prepare.latest(token)==base,"Staging moved before permission probe")
    permissions={"firebasehosting.sites.get","firebasehosting.sites.update"}
    actual=request(token,PERMISSION_URL,"POST",{"permissions":sorted(permissions)})
    require(permissions<=set(actual.get("permissions",[])),"Existing staging Hosting permissions insufficient")
    config=pre.get(pre.HOST+prepare.VERSION,token)["config"]
    require(pre.digest(config)==prepare.CONFIG and prepare.latest(token)==base,"Rollback drift before first write")
    save("STOP_NO_RETRY",phase="before-first-write",changedPaths=list(prepare.PATHS),
         priorInventory=prepare.INVENTORY,candidateInventory=PINS["candidateInventoryDigest"])
    v=request(token,pre.HOST+SITE+"/versions","POST",{"config":config})["name"]
    pre.resource(v,"versions");require(v!=prepare.VERSION,"Wrong inactive version")
    save("STOP_NO_RETRY",phase="inactive-version-created",candidateVersion=v)
    entries=sorted(target.items());needed=set()
    for i in range(0,len(entries),900):
        x=request(token,pre.HOST+v+":populateFiles","POST",{"files":dict(entries[i:i+900])},v)
        more=set(x.get("uploadRequiredHashes",[]))
        require(more<=blobs.keys() and (not more or x.get("uploadUrl")==UPLOAD+v+"/files"),"Unapproved Hosting upload requested")
        needed.update(more)
    for h in sorted(needed):
        request(token,UPLOAD+v+"/files/"+h,"POST",blobs[h],v)
    final=request(token,pre.HOST+v+"?updateMask=status","PATCH",{"status":"FINALIZED"},v)
    require(final["name"]==v and final["status"]=="FINALIZED" and final["config"]==config and
            version_files(token,v)==target,"Inactive version not exact")
    require(prepare.latest(token)==base,"Hosting moved before publication")
    save("STOP_NO_RETRY",phase="inactive-version-verified")
    save("STOP_NO_RETRY",phase="publishing")
    row=request(token,pre.HOST+CHANNEL+"/releases?"+urlencode({"versionName":v}),"POST",{},v)
    require(row["name"].startswith(CHANNEL+"/releases/"),"Wrong release resource")
    save("STOP_NO_RETRY",phase="published-awaiting-byte-verification",publishedVersion=v,release=row["name"])
    for _ in range(6):
        h=pre.hosting(token)
        require(h["version"]==v and h["release"]==row["name"] and h["files"]==target and h["configDigest"]==prepare.CONFIG,
                "Published Hosting inventory mismatch")
        matches=all(pre.get(pre.ORIGIN+quote(p,safe="/")+"?coach-index-release="+v.rsplit("/",1)[-1],
                           cap=10_000_000,hash_only=True)==pre.sha(data) for p,data in assets.items())
        if matches:
            save("PASS_COACH_INDEX_STAGING",phase="verified",fileCount=h["fileCount"],inventoryDigest=h["inventoryDigest"])
            return
        time.sleep(5)
    raise RuntimeError("Published bytes could not be verified; review journal")

if __name__=="__main__":
    try:
        guard(os.environ);validate_pins()
        if sys.argv[1:]==["--guard-only"]:sys.exit(0)
        require(len(sys.argv)==3,"Expected pinned target and prior checkouts")
        run(*map(Path,sys.argv[1:]))
    except Exception as e:
        save("STOP_NO_RETRY",reason=pre.safe_reason(e))
        sys.exit(1)
