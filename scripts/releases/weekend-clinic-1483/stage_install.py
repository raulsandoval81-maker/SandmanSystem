"""Protected staging-only deployment; exact rollback, source-only updates, no records."""
import hashlib, importlib, json, os, sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler
import prepare as p
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"honor-1129"))
install=importlib.import_module("release-staging-install")
pre,api,ready=install.pre,install.api,install.ready
PROJECT="sandman-combat-staging"
WORKFLOW="raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
def guard():
    expected={"GITHUB_REPOSITORY":"raulsandoval81-maker/SandmanSystem","GITHUB_REF":"refs/heads/main",
              "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1",
              "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":p.APP,"CLINIC_PHASE":"weekend-clinic-1483-stage-install"}
    p.require(all(os.environ.get(k)==v for k,v in expected.items()),"Wrong protected staging context")
def verify_preview(root,receipt,manifest):
    p.require(manifest=={"applicationSha":p.APP,"hosting":{**p.HOSTING,"public/coaches/practice/index.html":p.STAGE_PRACTICE_HASH,p.HELPER:p.HELPER_HASH},"environment":"staging"},"Unexpected Hosting scope")
    for path,digest in manifest["hosting"].items():
        p.require(p.sha((root/path).read_bytes())==digest,"Hosting candidate bytes differ")
    old=receipt["hosting"][f"https://{PROJECT}.web.app"]
    for path,entry in old.items():
        try:
            url=f"https://{PROJECT}.web.app/"+path.removeprefix("public/")+"?v=clinic-before"
            raw=install.http(url)
        except HTTPError as exc:
            p.require(path==p.HELPER and exc.code==404 and entry.get("status")=="Read-only request returned HTTP 404","Unexpected missing Hosting baseline")
        else:p.require(p.sha(raw)==entry.get("sha256"),"Staging public baseline drift: "+path)
def row_scope(row,n,evidence):
    b=row["buildConfig"];s=row["serviceConfig"]
    p.require(row["name"]==f"projects/{PROJECT}/locations/us-central1/functions/{n}" and row["state"]=="ACTIVE"
        and row["environment"]=="GEN_2" and b["entryPoint"]==n and b["runtime"]=="nodejs22" and not row.get("eventTrigger")
        and s["revision"]==evidence["revision"] and b["sourceProvenance"]["resolvedStorageSource"]==evidence["source"]
        and p.sha(json.dumps(row,sort_keys=True).encode())==evidence["metadataSha256"],"Staging Function baseline drift: "+n)
def stage(root,receipt_path,journal):
    guard();receipt=p.receipt_at(receipt_path,"staging");manifest=json.loads((root/"manifest.json").read_text())
    def log(stage,**fields):
        with journal.open("a") as f:f.write(json.dumps({"stage":stage,**fields},sort_keys=True)+"\n")
        print(stage,flush=True)
    principal=ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    publisher=os.environ["CLINIC_STAGING_PUBLISHER_TOKEN"]
    ready.require_permissions(principal,ready.PROJECT_IAM,{"cloudfunctions.functions.get","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    ready.require_permissions(publisher,ready.PROJECT_IAM,{"run.services.get","firebasehosting.sites.get","firebasehosting.sites.update"})
    # Existing synthetic role accounts only. No fabricated awards or new fixtures.
    auth=pre.transport.sessions(publisher)
    pre.transport.verify(auth);install.verify_xp_http(auth)
    old_host=pre.current_hosting(publisher)
    p.require(all(old_host[k]==receipt["hostingRollback"][k] for k in ("release","version","configSha256")),"Hosting rollback baseline drift")
    verify_preview(root,receipt,manifest)
    originals={};rollback={};payloads={};ingress={}
    def transport_state(n):
        row=api.request(publisher,"https://run.googleapis.com/v2/"+ready.PARENT+"/services/"+n.lower())
        return row.get("ingress"),row.get("invokerIamDisabled",False)
    for n in p.TARGETS:
        evidence=receipt["functions"][n];row=api.request(principal,pre.function_url(n));row_scope(row,n,evidence)
        for identity in {row["buildConfig"].get("serviceAccount","").split("/")[-1],row["serviceConfig"]["serviceAccountEmail"]}:
            p.require(identity.endswith("@"+PROJECT+".iam.gserviceaccount.com") or identity=="991554514268-compute@developer.gserviceaccount.com","Unexpected staging identity")
            ready.require_permissions(principal,f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions",{"iam.serviceAccounts.actAs"})
        raw=install.capture_archive((principal,publisher),n,evidence["source"])
        changes={k:(root/"modules"/n/k).read_bytes() for k in (f"lib/modules/{n}.js",p.ENGINE,p.ACCESS)}
        wanted=p.STAGE_ENGINE_NEW if n=="xpHttp" else p.ENGINE_NEW
        p.require(p.sha(changes[p.ENGINE])==wanted and p.sha(changes[p.ACCESS])==p.ACCESS_HASH and p.sha(changes[f"lib/modules/{n}.js"])==p.TARGETS[n],"Wrong exact staged compiled module")
        payloads[n]=p.overlay_archive(raw,changes,evidence,n)
        originals[n]=row;rollback[n]=raw;ingress[n]=transport_state(n)
        p.require(api.request(principal,pre.function_url(n))==row,"Live baseline changed")
    inventory=api.inventory(principal)
    log("ROLLBACK_VERIFIED",project=PROJECT,application=p.APP,hosting=old_host["version"],functions={n:receipt["functions"][n]["revision"] for n in originals})
    # Existing inactive-version creation and full-inventory preservation.
    version=install.make_version(publisher,old_host,manifest,root,log)
    applied={};published=None;uncertain=False
    try:
        for n in p.TARGETS:
            uncertain=True
            after=install.patch(principal,n,originals[n],payloads[n],log)
            applied[n]=after;uncertain=False
            actual=install.capture_archive((principal,publisher),n,after["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
            p.require(p.archive_members(actual)==p.archive_members(payloads[n]) and transport_state(n)==ingress[n],"Staged archive or transport changed unexpectedly")
            log("VERIFIED_FUNCTION",function=n,revision=after["serviceConfig"]["revision"],archiveSha256=p.sha(actual))
        current=api.inventory(principal);targets={originals[n]["name"] for n in originals}
        p.require(set(current)==set(inventory) and all(current[k]==v for k,v in inventory.items() if k not in targets),"Unrelated Function changed")
        pre.transport.verify(auth);install.verify_xp_http(auth)
        # The roster action can be checked without awarding XP; the actual
        # signed-in UI and crossover fixtures remain a separate acceptance gate.
        uncertain=True
        published=install.publish_hosting(publisher,old_host["release"],version);uncertain=False
        install.verify_hosted(manifest,root)
        log("PASS_STAGING_INSTALL_ONLY",project=PROJECT,application=p.APP,hostingRelease=published,
            functions={n:row["serviceConfig"]["revision"] for n,row in applied.items()},noRecordWrites=True)
    except Exception:
        if uncertain:log("STOP_NO_RETRY_UNCERTAIN_WRITE");raise
        if published:
            rel=install.publish_hosting(publisher,published,old_host["version"])
            log("HOSTING_ROLLBACK",release=rel)
        for n,row in reversed(list(applied.items())):
            restored=install.patch(principal,n,row,rollback[n],log)
            actual=install.capture_archive((principal,publisher),n,restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
            p.require(p.archive_members(actual)==p.archive_members(rollback[n]) and transport_state(n)==ingress[n],"Rollback verification failed")
            log("FUNCTION_ROLLBACK",function=n,revision=restored["serviceConfig"]["revision"])
        log("STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK");raise
if __name__=="__main__":stage(*(Path(v).resolve() for v in sys.argv[1:]))
