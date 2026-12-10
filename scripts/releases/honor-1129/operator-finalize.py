"""Operator-side, pinned production Rules switch for Honor #1129."""
import hashlib
import importlib
import json
import sys
import subprocess
from urllib.parse import urlsplit
from datetime import datetime, timezone
from pathlib import Path

helper=importlib.import_module("release-handoff-guard")
trans=importlib.import_module("rules-transition")
op=helper.op
require=op.require

def finalize(candidate_file: Path, artifact_receipt, assets, functions,
             read, read_anchors, fetch_asset, write, journal, now=None):
    # The caller must verify GitHub provenance and that the operator identity is correct.
    now=now or datetime.now(timezone.utc)
    require(artifact_receipt.get("stage")=="PASS_FUNCTIONS_HOSTING_RULES_PENDING","Expected verified protected installer")
    receipt=dict(artifact_receipt, status=artifact_receipt["stage"], verifiedAt=now.isoformat())
    old=op.verify(read)
    require(old["status"]=="PASS_OPERATOR_READ_ONLY","Operator permissions or safety do not match")
    pinned=helper.qualify(receipt,now,assets,functions,read_anchors,fetch_asset)
    raw=candidate_file.read_bytes()
    require(hashlib.sha256(raw).hexdigest()==trans.CANDIDATE_SHA,"Rules file is not the exact tested candidate")
    # Creating an inactive Ruleset does not change the live release.
    out=write(op.R+trans.RULESETS,{"source":{"files":[{"name":"firestore.rules","content":raw.decode("utf8")}]}},method="POST")
    target=out["name"]
    journal("inactive-ruleset",name=target)
    require(read_anchors()==pinned,"Live state changed while preparing Rules")
    require(op.verify(read)["schedulerVersion"] == old["schedulerVersion"],"Scheduler changed before Rules")
    journal("reconcile-if-interrupted",resource="rules")
    result=trans.guarded_transition(read,lambda url,body:write(url,body,method="PATCH"),op.RULE,target)
    journal("rules-pointer-verified",**result)
    final=read_anchors()
    require(final==dict(pinned,rules=target),"Final production readback differs")
    journal("PASS_PRODUCTION_HONOR_SPARTAN_SCHEDULE_OFF", rules=target,hosting=final["hosting"],functions=final["functions"])

def connect():
    p=importlib.import_module("release-production-preflight")
    import requests
    active=subprocess.check_output(["gcloud","auth","list","--filter=status:ACTIVE","--format=value(account)"],text=True).strip()
    require(active==op.OP,"Wrong Cloud Shell identity")
    token=subprocess.check_output(["gcloud","auth","print-access-token",f"--account={op.OP}"],text=True).strip()
    api=p.API(requests.Session(),token)
    def read(url,body=None):
        return api.req(url,"Read production Rules release evidence",body)
    def write(url,body,*,method):
        require((method,url) in {("POST",op.R+trans.RULESETS),("PATCH",op.PTR+"?updateMask=rulesetName")},"Unexpected Rules write")
        with api.session.request(method,url,headers=api.headers,json=body,allow_redirects=False,timeout=(10,45)) as r:
            require(r.status_code in (200,201),"Rules operation not verified; do not retry without reading the live pointer")
            return r.json()
    def fetch_asset(url):
        loc=urlsplit(url)
        require(loc.scheme=="https" and loc.netloc in ("sandmancombat.com","sandman-main.web.app") and not loc.fragment,
                "Unexpected public asset target")
        with api.session.get(url,headers={"Cache-Control":"no-cache"},allow_redirects=False,timeout=(10,30)) as r:
            require(r.status_code==200,"Production asset not available")
            return r.content
    return p,api,read,write,fetch_asset

def main():
    args=sys.argv[1:]
    require(len(args)==5 and args[0] in ("publish","restore-rules"),"Expected mode, rules bytes, release receipt, receipt SHA-256, and explicit confirmation")
    mode, rules_file, receiptfile, digest, phase=args
    require(phase==("HONOR_1129_PUBLISH_EXACT_RULES" if mode=="publish" else "HONOR_1129_RESTORE_EXACT_PRIOR_RULES"),"Wrong confirmation")
    receipt_raw=Path(receiptfile).read_bytes()
    require(hashlib.sha256(receipt_raw).hexdigest()==digest,"Protected production receipt checksum mismatch")
    receipt=json.loads(receipt_raw)
    require(receipt.get("applicationSha")==op.APP and receipt.get("project")==op.P,"Wrong application or project")
    bundle=importlib.import_module("release-split-functions-hosting")
    p,api,read,write,fetch_asset=connect()
    def anchors():
        r,v=p.base.latest(api.get)
        live=api.get(p.base.HOSTING+r,"Read production Hosting release time")
        require(live["name"]==r and live["version"]["name"]==v,"Hosting readback drift")
        rows={}
        for name in bundle.PACKAGE_SHA:
            i=p.function(api,name)
            archive=p.get_archive(api,name,i["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
            rows[name]={"revision":i["serviceConfig"]["revision"],"sourceSha256":p.sha(archive)}
        p.inactive(api)
        return {"rules":read(op.PTR)["rulesetName"],"hosting":{"release":r,"version":v,"publishedAt":live["releaseTime"]},
                "functions":rows,"schedulerEnabled":False}
    def journal(event,**kv):
        print(json.dumps({"stage":event,"project":op.P,"applicationSha":op.APP,**kv},sort_keys=True),flush=True)
    if mode=="publish":
        finalize(Path(rules_file),receipt,bundle.manifest(),bundle.PACKAGE_SHA,read,anchors,fetch_asset,write,journal)
    else:
        require(receipt.get("stage")=="PASS_PRODUCTION_HONOR_SPARTAN_SCHEDULE_OFF","Expected verified live release receipt")
        require(anchors()=={"rules":receipt["rules"],"hosting":receipt["hosting"],"functions":receipt["functions"],"schedulerEnabled":False},
                "Production state differs from the verified rollback scope")
        # First restore Rules, or stop. Hosting and Functions are restored in the protected workflow.
        journal("reconcile-if-interrupted",resource="rules")
        result=trans.guarded_transition(read,lambda u,b:write(u,b,method="PATCH"),receipt["rules"],op.RULE,rollback=True)
        journal("PASS_RULES_ROLLBACK",**result)

if __name__=="__main__":
    try: main()
    except Exception as e:
        raise SystemExit(f"STOP_NO_RETRY: {e}")
