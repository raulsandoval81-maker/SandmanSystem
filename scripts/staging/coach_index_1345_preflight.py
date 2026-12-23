"""Protected Coach curriculum #1345 staging Hosting preparation; read only."""
import gzip
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request
import adult_quest_1325_preflight as pre

PROJECT=pre.PROJECT
TARGET="a70f0632eddcd1d2792b62a135a1283e673ed60d"
PRIOR="a3362d9289ca598dae4c0b1b7112ec4dd5e84031"
VERSION="sites/sandman-combat-staging/versions/2d7d8a94a8121728"
RELEASE="sites/sandman-combat-staging/channels/live/releases/1797965340749000"
INVENTORY="096c1f503f9eddd31f29a77c662cea506fccf826c573ee51c27baa03c29406c0"
CONFIG="b47cc6b1ff332bb0db360bfb891da0f4239eb61cad31d5e2dab1203ccf9dcf6f"
PATHS=(
 "/coaches/cards/index.html","/coaches/cards/master/index.html",
 "/coaches/cards/youth/index.html","/coaches/cards/teen/index.html","/coaches/cards/adult/index.html",
 "/coaches/cards/youth/z2h-wrestling/index.html","/coaches/cards/youth/z2h-boxing/index.html",
 "/coaches/cards/youth/z2h-kickboxing/index.html","/coaches/cards/youth/road2champion-placement-index.js",
 "/coaches/cards/youth/road2champion-placement-index.css",
)
OUT=Path("coach-index-1345-staging-preflight.json")
require=pre.require

def guard(env):
    exact={"GITHUB_REPOSITORY":pre.REPO,"GITHUB_REF":"refs/heads/main",
           "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
           "GITHUB_WORKFLOW_REF":pre.REPO+"/.github/workflows/"+pre.WORKFLOW+"@refs/heads/main",
           "CONFIRM_PROJECT":PROJECT,"CONFIRM_TARGET":TARGET,
           "STAGING_RELEASE":"coach-index-1345","STAGING_ACTION":"coach-index-1345"}
    require(all(env.get(k)==v for k,v in exact.items())
            and re.fullmatch(r"[a-f0-9]{40}",env.get("GITHUB_SHA",""))
            and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"]
            and not env.get("RELEASE_APPROVAL") and not env.get("REVIEWED_RECEIPT"),
            "Wrong protected Coach read-only dispatch")

def head(root):
    return subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()

def local(root,path):
    f=root/"public"/path.lstrip("/")
    require(f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(root.resolve()),"Missing approved index asset")
    return f.read_bytes()

def latest(token):
    h=pre.hosting(token)
    require(h["version"]==VERSION and h["release"]==RELEASE and
            h["inventoryDigest"]==INVENTORY and h["configDigest"]==CONFIG,
            "Staging rollback baseline drifted; do not publish")
    return h

def live(path):
    with pre.OPENER.open(Request(pre.ORIGIN+quote(path,safe="/")+"?coach-index-1345="+os.environ["GITHUB_RUN_ID"],
                          headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"}),timeout=40) as r:
        b=r.read(10_000_001);require(0<len(b)<=10_000_000,"Unexpected live public bytes")
        return b

def select(current,prior,candidate):
    require(prior!=candidate,"Unexpected unchanged asset")
    if current==candidate:return current
    if current==prior:return candidate
    with tempfile.TemporaryDirectory(prefix="coach-index-1345-") as d:
        ps=[Path(d)/x for x in ("live","prior","candidate")]
        for p,b in zip(ps,(current,prior,candidate)):p.write_bytes(b)
        r=subprocess.run(["git","merge-file","-p",*map(str,ps)],capture_output=True,timeout=20)
        require(r.returncode==0 and b"<<<<<<<" not in r.stdout and b">>>>>>>" not in r.stdout,
                "Overlapping live edits need review")
        return r.stdout

def check_script(path, data):
    if path.endswith(".js"):
        scripts=[data]
    elif path.endswith(".html"):
        scripts=re.findall(rb"<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>",data,re.I)
    else:scripts=[]
    for script in scripts:
        r=subprocess.run(["node","--input-type=module","--check"],input=script,capture_output=True,timeout=20)
        require(r.returncode==0,"Reconciled script syntax failed")

def main():
    guard(os.environ)
    if sys.argv[1:]==["--guard-only"]:return
    require(len(sys.argv)==3,"Expected exact target and prior checkouts")
    candidate,prior=map(Path,sys.argv[1:])
    require(head(candidate)==TARGET and head(prior)==PRIOR,"Wrong reviewed source SHA")
    token=os.environ["STAGING_TOKEN"]
    marker=pre.get(pre.ORIGIN+"/staging-environment.json")
    require(marker.get("projectId")==PROJECT and marker.get("environment")=="staging" and marker.get("syntheticDataOnly") is True,"Wrong staging identity")
    h=latest(token); proposed=dict(h["files"]); checks={}; blockers={}
    for path in PATHS:
        before,after=local(prior,path),local(candidate,path)
        try:
            require(path in h["files"],"Reviewed asset missing from live inventory")
            current=live(path)
            checks[path]={"live":pre.sha(current),"prior":pre.sha(before),"candidate":pre.sha(after),"rollbackHostingHash":h["files"][path]}
            selected=select(current,before,after);check_script(path,selected)
            checks[path]["selected"]=pre.sha(selected)
            checks[path]["decision"]="unchanged" if selected==current else ("exact target" if selected==after else "approved delta preserving live edits")
            if selected!=current:proposed[path]=pre.sha(gzip.compress(selected,compresslevel=9,mtime=0))
        except Exception as e:blockers[path]=pre.safe_reason(e)
    require(latest(token)==h,"Hosting changed during read-only preparation")
    changed=sorted(p for p in proposed if proposed[p]!=h["files"].get(p))
    require(set(changed)<=set(PATHS) and set(proposed)==set(h["files"]),"Unexpected Hosting scope")
    d={"status":"REVIEW_REQUIRED" if blockers else "PASS_COACH_INDEX_STAGING_PREPARATION",
       "project":PROJECT,"target":TARGET,"prior":PRIOR,"rollbackHosting":VERSION,"release":RELEASE,
       "priorInventoryDigest":INVENTORY,"configDigest":CONFIG,"fileCount":h["fileCount"],
       "candidateInventoryDigest":pre.digest(proposed) if not blockers else None,
       "changedPaths":changed,"checks":checks,"blockers":blockers,
       "note":"Comparison only. No Hosting version creation, upload, publish, Function, IAM or data operation."}
    d["receiptSha256"]=pre.digest(d);OUT.write_text(json.dumps(d,indent=2,sort_keys=True)+"\n")
    print(json.dumps({"status":d["status"],"receiptSha256":d["receiptSha256"],"changedPaths":changed,"blockers":blockers},sort_keys=True))
if __name__=="__main__":
    try:main()
    except Exception as e:
        if not OUT.exists():OUT.write_text(json.dumps({"status":"STOP_NO_RETRY","reason":pre.safe_reason(e)})+"\n")
        print("STOP_NO_RETRY: inspect read-only Coach index receipt",file=sys.stderr)
        sys.exit(1)
