"""Protected staging source-only overlay, four existing Functions and nine Hosting assets.
Never signs in as a production user, writes rules, awards XP, or mutates event/athlete records.
"""
import importlib, io, json, os, posixpath, re, sys, zipfile
from pathlib import Path
from urllib.error import HTTPError
import build_stage as b
ROOT=Path(__file__).resolve().parent
REPO="raulsandoval81-maker/SandmanSystem"
PROJECT=b.PROJECT
APP=b.APP
ACTION="competition-flow-1495-stage-install"
WORKFLOW=REPO+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
PARENT=f"projects/{PROJECT}/locations/us-central1"
CF="https://cloudfunctions.googleapis.com/v2/"
RUN="https://run.googleapis.com/v2/"
RULES="https://firebaserules.googleapis.com/v1/"
ORIGIN=f"https://{PROJECT}.web.app"
def guard(env):
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main",
        "GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
        "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"COMPETITION_PHASE":ACTION}
    b.need(all(env.get(k)==v for k,v in expected.items()),"Wrong protected Competition staging context")
def function_url(name):
    b.need(name in b.TARGETS,"Unexpected install target")
    return CF+PARENT+"/functions/"+name
def entries(raw):
    b.need(0<len(raw)<=100_000_000,"Archive exceeds reviewed size")
    out={};info={}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for i in z.infolist():
            if i.is_dir():continue
            p=i.filename.removeprefix("./")
            b.need(not p.startswith("/") and not {"", "..", "."}.intersection(p.split("/")) and p not in out and i.file_size<=100_000_000,"Unsafe source member")
            out[p]=z.read(i);info[p]=i
    return out,info
def overlay(raw,evidence,delta,name):
    b.need(name in b.TARGETS and b.sha(raw)==evidence["archiveSha256"],"Rollback archive differs")
    before,metadata=entries(raw)
    b.need(len(before)==evidence["fileCount"] and b.sha(before["package.json"])==evidence["package"]["packageSha256"],"Archive inventory/package differs")
    for p,h in evidence["modules"].items():b.need(p in before and b.sha(before[p])==h,"Unverified existing module")
    mutable={"lib/competitions/"+name+".js"} if name in b.STAFF else {"lib/modules/"+name+".js","lib/services/authoritativeXpService.js"}
    added={"lib/competitions/competitionParticipationPolicy.js"}
    if name in b.STAFF:added|={"lib/competitions/competitionAttendance.js",*("lib/competitions/"+n+".js" for n in b.HELPERS)}
    b.need(set(delta)==mutable|added and mutable<=set(before) and not (added&set(before)),"Unexpected replacement/addition scope")
    after={**before,**delta}
    b.need({p for p in after if before.get(p)!=after[p]}==set(delta),"Unchanged member modified or redundant delta")
    # Only relative references in the reviewed changed modules; never execute source here.
    for path,data in delta.items():
        for _,ref in re.findall(r"""\brequire\(\s*(['"])(\.[^'"]+)\1\s*\)""",data.decode()):
            target=posixpath.normpath(posixpath.join(posixpath.dirname(path),ref))
            b.need(not target.startswith("../"),"Unsafe relative source reference")
            b.need(any(v in after for v in (target,target+".js",target+".cjs",target+".json",target+"/index.js")),"Missing local module: "+target)
    zbytes=io.BytesIO()
    with zipfile.ZipFile(zbytes,"w",zipfile.ZIP_DEFLATED) as z:
        for p,v in sorted(after.items()):
            entry=metadata.get(p,zipfile.ZipInfo(p,(2026,12,28,0,0,0)))
            z.writestr(entry,v,compress_type=zipfile.ZIP_DEFLATED)
    payload=zbytes.getvalue()
    b.need(entries(payload)[0]==after,"Source overlay readback differs")
    return payload
def rules_closed(raw):
    s=raw.decode()
    # Exact live rules reviewed: no named attendance collection or top-level
    # wildcard except closed default; no alteration of any rule is attempted.
    b.need("competitionEventAttendance" not in s and
           len(re.findall(r"match\s+/\{",s))==1 and
           re.search(r"match\s+/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}",s),
           "Attendance collection is not demonstrably server-only; stop")
def run(stagezip,compzip,dest,journal,candidate=b.DEFAULT_CANDIDATE):
    guard(os.environ)
    # Rebuild from the exact reviewed audit artifacts and merged module sources.
    b.build(stagezip,compzip,candidate,dest)
    stage,r=b.read_artifact(stagezip,b.STAGE_SHA)
    rules_closed(stage["active.firestore.rules"])
    manifest=json.loads((dest/"manifest.json").read_text())
    b.need(set(manifest["functions"])==set(b.TARGETS) and len(manifest["hosting"])==9,"Wrong install manifest")
    sys.path.insert(0,str(ROOT.parent/"honor-1129"))
    install=importlib.import_module("release-staging-install")
    pre,api,ready=install.pre,install.api,install.ready
    principal=ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    publisher=os.environ["COMPETITION_STAGE_PUBLISHER_TOKEN"]
    b.need(bool(publisher),"Missing staging publisher token")
    def log(stage,**fields):
        with journal.open("a") as f:f.write(json.dumps({"stage":stage,**fields},sort_keys=True)+"\n")
        print(stage+(" "+str(fields.get("function")) if fields.get("function") else ""),flush=True)
    ready.require_permissions(principal,ready.PROJECT_IAM,{"cloudfunctions.functions.get","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get"})
    ready.require_permissions(publisher,ready.PROJECT_IAM,{"run.services.get","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.releases.get"})
    def rule_check():
        ptr=api.request(publisher,RULES+f"projects/{PROJECT}/releases/cloud.firestore")["rulesetName"]
        files=api.request(publisher,RULES+ptr)["source"]["files"]
        b.need(ptr==r["rules"]["ruleset"] and len(files)==1 and b.sha(files[0]["content"].encode())==r["rules"]["sha256"],"Stage rules drifted")
    rule_check()
    marker=json.loads(install.http(ORIGIN+"/staging-environment.json"))
    cfg=json.loads(install.http(ORIGIN+"/__/firebase/init.json"))
    b.need(marker.get("projectId")==cfg.get("projectId")==PROJECT and marker.get("syntheticDataOnly") is True,"Wrong staging target")
    old_host=pre.current_hosting(publisher)
    b.need(old_host==r["hostingRollback"],"Staging Hosting rollback changed")
    for path in manifest["hosting"]:
        p=path.removeprefix("public/");evidence=r["hosting"][p]
        try:raw=install.http(ORIGIN+"/"+p+"?competition-before=1495")
        except HTTPError as e:b.need(e.code==404 and evidence["status"]==404,"Unexpected missing stage asset: "+p)
        else:b.need(evidence["status"]==200 and b.sha(raw)==evidence["sha256"],"Staging asset drift: "+p)
    def current(name):return api.request(principal,function_url(name))
    def transport(name,row):
        service=api.request(publisher,RUN+row["serviceConfig"]["service"])
        traffic=service.get("trafficStatuses",[])
        b.need(len(traffic)==1 and traffic[0].get("percent")==100 and traffic[0].get("revision","").split("/")[-1]==row["serviceConfig"]["revision"],"Traffic did not converge: "+name)
        return {"ingress":service.get("ingress"),"invokerIamDisabled":service.get("invokerIamDisabled",False)}
    def read_archive(name,row):
        return install.capture_archive_at((principal,publisher),function_url(name),row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])
    def signed_out():
        for n in b.TARGETS:
            try:install.http(f"https://us-central1-{PROJECT}.cloudfunctions.net/{n}","POST",b'{}' if n=="xpHttp" else b'{"data":{}}')
            except HTTPError as e:b.need(e.code in (401,403),"Signed-out denial differs: "+n)
            else:raise RuntimeError("Signed-out request unexpectedly accepted: "+n)
    originals={};rollback={};payloads={};transports={}
    for name in b.TARGETS:
        e=r["functions"][name];row=current(name)
        b.need(row["name"]==PARENT+"/functions/"+name and row["state"]=="ACTIVE" and row["environment"]=="GEN_2" and
          row["serviceConfig"]["revision"]==e["revision"] and row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]==e["source"] and
          b.sha(json.dumps(row,sort_keys=True).encode())==e["metadataSha256"],"Staging Function baseline drift: "+name)
        for identity in {row["buildConfig"].get("serviceAccount","").split("/")[-1],row["serviceConfig"]["serviceAccountEmail"]}:
            b.need(identity.endswith("@"+PROJECT+".iam.gserviceaccount.com") or identity=="991554514268-compute@developer.gserviceaccount.com","Unexpected existing identity")
            ready.require_permissions(principal,f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions",{"iam.serviceAccounts.actAs"})
        raw=read_archive(name,row)
        delta={k:(dest/"modules"/name/k).read_bytes() for k,h in manifest["functions"][name].items()}
        b.need(all(b.sha(v)==manifest["functions"][name][k] for k,v in delta.items()),"Payload digest differs")
        payloads[name]=overlay(raw,e,delta,name)
        originals[name]=row;rollback[name]=raw;transports[name]=transport(name,row)
        b.need(transports[name]==e["transport"] and current(name)==row,"Staging Function changed during capture")
    before_inventory=api.inventory(principal)
    signed_out()
    log("ROLLBACK_VERIFIED",project=PROJECT,application=APP,hosting=old_host["version"],functions={n:v["serviceConfig"]["revision"] for n,v in originals.items()})
    hm={"applicationSha":APP,"hosting":manifest["hosting"]}
    version=install.make_version(publisher,old_host,hm,dest,log)
    b.need(pre.current_hosting(publisher)==old_host,"Stage Hosting changed")
    rule_check()
    def patch(name,expected,payload):
        # Exact existing stage resource, source-only update; preserve runtime/transport.
        path=function_url(name)
        b.need(current(name)==expected,"Function baseline changed: "+name)
        upload=api.request(principal,CF+PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
        slot=install.source_slot(upload)
        api.upload_gen2_source(upload,payload)
        b.need(current(name)==expected,"Function drift after upload")
        op=api.request(principal,path+"?updateMask=buildConfig.source","PATCH",{"name":expected["name"],"buildConfig":{"source":{"storageSource":slot}}})
        log("function-operation",function=name,operation=op["name"])
        api.wait_operation(principal,op["name"],expected["name"])
        after=current(name)
        b.need(after["state"]=="ACTIVE" and install.stable_function(after)==install.stable_function(expected) and after["serviceConfig"]["revision"]!=expected["serviceConfig"]["revision"],"Staged runtime configuration differs")
        return after
    applied={};published=None;uncertain=False
    try:
        for n in b.TARGETS:
            uncertain=True;log("RECONCILE_IF_INTERRUPTED",resource=n)
            row=patch(n,originals[n],payloads[n])
            applied[n]=row;uncertain=False
            b.need(entries(read_archive(n,row))[0]==entries(payloads[n])[0] and transport(n,row)==transports[n],"Staged archive or transport differs")
            log("VERIFIED_FUNCTION",function=n,revision=row["serviceConfig"]["revision"])
        after_inventory=api.inventory(principal)
        names={v["name"] for v in originals.values()}
        b.need(set(after_inventory)==set(before_inventory) and all(after_inventory[k]==v for k,v in before_inventory.items() if k not in names),"Unrelated Function changed")
        rule_check();signed_out()
        uncertain=True
        published=install.publish_hosting(publisher,old_host["release"],version)
        uncertain=False
        install.verify_hosted(hm,dest);rule_check()
        log("PASS_COMPETITION_STAGING_INSTALL_ONLY",project=PROJECT,application=APP,hostingRelease=published,hostingVersion=version,
            functions={n:v["serviceConfig"]["revision"] for n,v in applied.items()},noRecordWrites=True,productionTouched=False)
    except Exception:
        if uncertain:log("STOP_NO_RETRY_UNCERTAIN_WRITE");raise
        if published:log("HOSTING_ROLLBACK",release=install.publish_hosting(publisher,published,old_host["version"]))
        for n,v in reversed(list(applied.items())):
            restored=patch(n,v,rollback[n])
            b.need(entries(read_archive(n,restored))[0]==entries(rollback[n])[0] and transport(n,restored)==transports[n],"Rollback verification failed")
            log("FUNCTION_ROLLBACK",function=n,revision=restored["serviceConfig"]["revision"])
        log("STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK");raise
if __name__=="__main__":
    b.need(len(sys.argv)==5,"Usage: stage_install.py STAGE_AUDIT COMP_AUDIT DEST JOURNAL")
    run(*(Path(x).resolve() for x in sys.argv[1:]))
