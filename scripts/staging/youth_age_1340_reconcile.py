"""Read-only, receipt-bound Youth staging delta reconciliation.
Never uploads an archive, mutates a Function, changes Hosting/IAM or reads athlete data.
"""
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile
from urllib.parse import quote
from urllib.request import Request
import youth_age_1340_preflight as scan
import adult_quest_1325_preflight as pre
from adult_quest_full_staging import unpack, overlay

RECEIPT="f8e74cd072d56ba0dcd092e3898444e6bb420d02ebc24ee1227301309ffe29f6"
ZIP_SHA="ae8e93b32f87b80921ee9937c12f1d55ec71b2f24ef58680d07b4dc93ce183d8"
AGE_MERGE="3437df88887ef286caebc35db74f66b28c684965"
OUT=Path("youth-age-1340-reconciliation.json")
require=pre.require
POLICY="policy/f8StrengthHonorAccessPolicy"
HOST1318={
    "/assets/js/f8-strength-honor-access.js",
    "/athletes/arsenal/mini-arsenal.app.js","/athletes/arsenal/mini-arsenal.html",
    "/athletes/arsenal/strength/inseason/session/session.js","/athletes/arsenal/strength/strength.app.js",
    "/athletes/lanes/f8-conditioning/f8-conditioning.js","/athletes/lanes/f8-conditioning/index.html",
    "/athletes/lanes/honor/honor.js","/athletes/lanes/honor/index.html","/athletes/lanes/lanes.js",
    "/athletes/lanes/strength/strength.js",
}
HOST1340={
    "/assets/js/f8-strength-honor-access.js","/assets/js/athlete-nav.js",
    "/assets/js/combat-iq/access-policy.js","/athletes/combat-iq/combat-iq.js",
    "/athletes/arsenal/arsenal.app.js","/athletes/arsenal/mini-arsenal.app.js",
}
def guard(env):
    require(env.get("REVIEWED_RECEIPT")==RECEIPT,"Exact prior read-only receipt required")
    scan.guard({**env,"REVIEWED_RECEIPT":""})

def read_receipt(path):
    raw=path.read_bytes()
    require(pre.sha(raw)==ZIP_SHA,"Sealed inventory archive differs")
    with zipfile.ZipFile(path) as z:
        require(z.namelist()==["youth-age-1340-staging-inventory.json"],"Unexpected inventory members")
        require(z.infolist()[0].file_size<1_000_000,"Oversized inventory")
        d=json.loads(z.read(z.namelist()[0]))
    claimed=d.pop("receiptSha256")
    require(claimed==RECEIPT and pre.digest(d)==RECEIPT,"Inventory receipt digest differs")
    require(d["status"]=="INVENTORY_CAPTURED" and d["project"]==scan.PROJECT and
            d["target"]==scan.TARGET and not d["archiveReadErrors"] and
            set(d["assets"])==set(scan.HOST_PATHS) and set(d["functionInventory"])==set(scan.FUNCTIONS),
            "Inventory is not the reviewed complete staging receipt")
    return d

def delta(live,before,after):
    require(all(isinstance(x,bytes) for x in (live,before,after)),"Add/remove requires separate review")
    if before==after or live==after: return live
    if live==before: return after
    with tempfile.TemporaryDirectory(prefix="youth-delta-") as tmp:
        paths=[Path(tmp)/n for n in ("live","before","after")]
        for p,v in zip(paths,(live,before,after)):p.write_bytes(v)
        r=subprocess.run(["git","merge-file","-p",*map(str,paths)],capture_output=True,timeout=30)
        require(r.returncode==0 and b"<<<<<<<" not in r.stdout and b">>>>>>>" not in r.stdout,
                "Overlapping live edits: explicit reconciliation required")
        return r.stdout

def local(root,p):
    f=root/p
    require(f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(root.resolve()),"Expected reviewed source member missing")
    return f.read_bytes()

def live_host(p):
    with pre.OPENER.open(Request(pre.ORIGIN+quote(p,safe="/")+"?youth-delta="+os.environ["GITHUB_RUN_ID"],
                            headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"}),timeout=40) as r:
        b=r.read(25_000_001)
        require(0<len(b)<=25_000_000,"Unexpected Hosting asset size")
        return b

def require_host(token, receipt):
    h=pre.hosting(token)
    require({k:v for k,v in h.items() if k!="files"}==receipt["hosting"],"Hosting drift since inventory")
    return h

def host_reconcile(p,old,roots):
    prior,age,before,target=roots
    b=live_host(p)
    require(pre.sha(b)==old["live"],"Hosted bytes moved since receipt")
    current=b
    if p in HOST1318:
        current=delta(current, local(prior,"public/"+p[1:]),local(age,"public/"+p[1:]))
    if p in HOST1340:
        current=delta(current, local(before,"public/"+p[1:]),local(target,"public/"+p[1:]))
    if p.endswith(".js"):
        result=subprocess.run(["node","--input-type=module","--check"],input=current,capture_output=True,timeout=20)
        require(result.returncode==0,"Reconciled asset fails syntax check")
    return {"old":pre.sha(b),"new":pre.sha(current),"changed":b!=current,
            "selection":"approved-delta-on-live","matchesCandidate":pre.sha(current)==old["candidate"]}

def read_identity(token,name,old):
    p=scan.PARENT+"/functions/"+name
    row=pre.get(pre.CF+p,token)
    require(row and row["state"]=="ACTIVE" and row["environment"]=="GEN_2" and
            row["buildConfig"]["entryPoint"]==name and row["serviceConfig"]["revision"]==old["revision"] and
            pre.digest({"build":row["buildConfig"],"service":row["serviceConfig"]})==old["configDigest"],
            "Function config or revision moved")
    runp=scan.PARENT+"/services/"+name.lower()
    require(pre.digest(pre.get(pre.RUN+runp,token))==old["cloudRunDigest"] and
            pre.digest(pre.get(pre.RUN+runp+":getIamPolicy",token))==old["runIamDigest"] and
            pre.digest(pre.get(pre.CF+p+":getIamPolicy",token))==old["functionIamDigest"],
            "Function/Run policy or state moved")
    return row

def function_reconcile(token,name,old,roots):
    prior,age,before,target=roots
    row=read_identity(token,name,old)
    raw,bucket,key,gen=scan.archive(token,name,row)
    require(pre.sha(raw)==old["archiveSha256"] and (bucket,key,gen)==(old["bucket"],old["object"],old["generation"]),
            "Prior rollback archive differs")
    files=unpack(raw)
    require(pre.sha(files["package-lock.json"])==old["packageLockSha256"],"Package lock moved")
    changes={}; conflicts={}; checked={}
    for stem in scan.MODULES:
        for member in ("lib/"+stem+".js","src/"+stem+".ts"):
            if member not in files: continue
            live=files[member]
            require(old["moduleChecks"][member]["live"]==pre.sha(live),"Live member differs from inventory")
            try:
                if stem==POLICY:
                    # Whole policy is in scope; only replace if exact prior or
                    # merge the approved policy delta. Preserve other modules.
                    if old["moduleChecks"][member]["state"]=="prior":
                        proposed=local(target,"functions/"+member)
                    else:
                        proposed=delta(live,local(prior,"functions/"+member),local(target,"functions/"+member))
                    require(pre.sha(local(target,"functions/"+member))==old["moduleChecks"][member]["candidate"],"Policy candidate bytes drifted")
                else:
                    proposed=delta(live,local(prior,"functions/"+member),local(age,"functions/"+member))
                if member.endswith(".js"):
                    v=subprocess.run(["node","--check"],input=proposed,capture_output=True,timeout=20)
                    require(v.returncode==0,"Reconciled backend syntax failed")
                checked[member]={"old":pre.sha(live),"new":pre.sha(proposed),"changed":live!=proposed}
                if live!=proposed:changes[member]=(live,proposed)
            except Exception as e:
                conflicts[member]=pre.safe_reason(e)
    require(read_identity(token,name,old)==row,"Function moved during reconciliation")
    candidate=None
    if not conflicts:
        candidate=pre.sha(overlay(raw,changes)) if changes else pre.sha(raw)
    return {"revision":old["revision"],"generation":old["generation"],
            "rollbackSha256":old["archiveSha256"],"proposedArchiveSha256":candidate,
            "memberChecks":checked,"changedMembers":sorted(changes),"conflicts":conflicts,
            "note":"Proposed delta only. Inventory inclusion is not a deployment authorization."}

def main():
    guard(os.environ)
    if sys.argv[1:]==["--guard-only"]:return
    require(len(sys.argv)==6,"Expected four checkouts and sealed prior inventory")
    prior,age,before,target,receipt_path=map(Path,sys.argv[1:])
    roots=(prior,age,before,target)
    require(tuple(scan.head(x) for x in roots)==(scan.BEFORE_1318,AGE_MERGE,scan.BEFORE_1340,scan.TARGET),"Wrong reviewed source pins")
    d=read_receipt(receipt_path)
    require(HOST1318|HOST1340==set(scan.HOST_PATHS),"Hosting scope differs")
    token=os.environ["STAGING_TOKEN"]
    marker=pre.get(pre.ORIGIN+"/staging-environment.json")
    require(marker.get("projectId")==scan.PROJECT and marker.get("syntheticDataOnly") is True and marker.get("environment")=="staging","Wrong staging marker")
    h=require_host(token,d); assets={}; errors={}
    for p,old in d["assets"].items():
        try:assets[p]=host_reconcile(p,old,roots)
        except Exception as e:errors[p]=pre.safe_reason(e)
    functions={}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures={pool.submit(function_reconcile,token,n,old,roots):n for n,old in d["functionInventory"].items()}
        for f in concurrent.futures.as_completed(futures):
            n=futures[f]
            try:
                functions[n]=f.result()
                for p,e in functions[n]["conflicts"].items():errors[n+":"+p]=e
            except Exception as e:errors[n]=pre.safe_reason(e)
    require(require_host(token,d)==h,"Hosting moved")
    result={"status":"REVIEW_REQUIRED" if errors else "DELTA_COMPARISON_COMPLETE",
            "project":scan.PROJECT,"target":scan.TARGET,"inventoryReceipt":RECEIPT,
            "assets":assets,"functions":functions,"blockers":errors,
            "note":"Read-only reconciliation. No deployment or award authority. Review exact affected Functions, verify synthetic acceptance and guardian approval before apply."}
    result["receiptSha256"]=pre.digest(result)
    OUT.write_text(json.dumps(result,indent=2,sort_keys=True)+"\n")
    print(json.dumps({"status":result["status"],"receiptSha256":result["receiptSha256"],
          "changedHosting":[p for p,r in assets.items() if r["changed"]],"conflicts":errors,
          "plannedFunctions":[n for n,r in functions.items() if r["changedMembers"] and not r["conflicts"]]},sort_keys=True))
    require(not errors,"Reconciliation requires review; no automatic retry")

if __name__=="__main__":
    try:main()
    except Exception as e:
        if not OUT.exists():OUT.write_text(json.dumps({"status":"STOP_NO_RETRY","reason":pre.safe_reason(e)})+"\n")
        print("STOP_NO_RETRY: inspect reconciliation receipt",file=sys.stderr)
        sys.exit(1)
