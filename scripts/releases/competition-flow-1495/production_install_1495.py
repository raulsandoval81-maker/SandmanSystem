"""Protected source-only release of four exact existing Functions and nine Hosting assets.
No database, IAM, rules, Scheduler, or other application writes.
"""
import gzip, importlib, io, json, os, re, sys, time, zipfile
from pathlib import Path
from urllib.parse import unquote,urlencode,urlsplit
import production_readonly as p
HERE=Path(__file__).resolve().parent
WORKFLOW=p.REPO+"/.github/workflows/competition-flow-1495-production.yml@refs/heads/main"
PHASE="APPROVE_COMPETITION_1495_PRODUCTION"
AUDIT_SHA="203d48e8425c0cdabcd6d0fdb11897e90416a932f8b1a32092b570d9fea6c429"
PARENT=f"projects/{p.PROJECT}/locations/us-central1"
SITE="sites/sandman-main"
UPLOAD_BUCKET="gcf-v2-uploads-889326401061.us-central1.cloudfunctions.appspot.com"
ORDER=("xpHttp","incrementXp","listCompetitionEvents","upsertCompetitionEvent")
def guard(e):
    wanted={"GITHUB_REPOSITORY":p.REPO,"GITHUB_ACTOR":p.REPO.split("/")[0],"GITHUB_REF":"refs/heads/main",
       "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":WORKFLOW,
       "CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":p.APP,"COMPETITION_PHASE":PHASE,"CONFIRM_AUDIT":AUDIT_SHA}
    p.need(all(e.get(k)==v for k,v in wanted.items()) and re.fullmatch("[a-f0-9]{40}",e.get("GITHUB_SHA",""))
           and e.get("CONFIRM_HEAD")==e["GITHUB_SHA"],"Wrong protected production release approval")
def bundle(audit_path,accept_path):
    accept=p.acceptance(accept_path)
    raw=audit_path.read_bytes();p.need(p.sha(raw)==AUDIT_SHA,"Wrong production audit artifact bytes")
    files=p.entries(raw)
    r=json.loads(files["receipt.json"]); proof=json.loads(files["rules-proof.json"])
    m=json.loads(files["payload/manifest.json"])
    p.need(r["status"]=="PASS_COMPETITION_PRODUCTION_READ_ONLY" and r["project"]==p.PROJECT and r["application"]==p.APP
           and r["readOnly"] is True and r["deploymentAuthorized"] is False and r["stagingAcceptance"]==accept
           and r["stagingAcceptanceRun"]==52412344981 and r["stagingAcceptanceSha256"]==p.ACCEPT_SHA and r["candidate"]==m,
           "Unqualified staging and production audit")
    p.need(proof["status"]=="PASS_PRODUCTION_RULES_LOCAL_EMULATOR" and proof["productionTouched"] is False
           and proof["rulesSha256"]==p.sha(files["active.firestore.rules"])==r["rules"]["sha256"]
           and set(proof["roles"])=={"athlete","parent","coach","management","admin","outside-coach","signed-out"}
           and all(status==[403]*5 for status in proof["roles"].values()),"Exact active Rules proof incomplete")
    p.rules_closed(files["active.firestore.rules"])
    p.need(set(r["functions"])==set(p.PINS) and set(m["functions"])==set(p.TARGETS)
           and len(m["hosting"])==9 and set(m["hosting"])==set(r["hosting"])
           and sum(map(len,m["functions"].values()))==12,"Unexpected release scope")
    # Compare against original reviewed app hash inventory and the one-line retry change.
    candidate=p.candidate_root()
    old=json.loads((candidate/"candidate-hashes.json").read_text())
    new_hash=p.sha(p.retry_policy((candidate/"competitionParticipationPolicy.js").read_bytes()))
    for n in p.TARGETS:old[n+"/"+p.POLICY]=new_hash
    candidate_paths={n+"/"+k:h for n,rows in m["functions"].items() for k,h in rows.items()}|m["hosting"]
    p.need(candidate_paths==old,"Candidate differs from exact reviewed app and retry safeguard")
    paths={**{"payload/modules/"+n+"/"+k:h for n,rows in m["functions"].items() for k,h in rows.items()},
           **{"payload/"+k:h for k,h in m["hosting"].items()}}
    p.need(set(files)==set(paths)|{"receipt.json","rules-proof.json","active.firestore.rules","payload/manifest.json"}
           and all(p.sha(files[k])==h for k,h in paths.items()),"Invalid candidate ZIP payload")
    for n,e in r["functions"].items():
        p.need((e["revision"],e["archiveSha256"])==p.PINS[n],"Production archive pins differ")
    return r,m,files
def delta_scope(n):
    p.need(n in p.TARGETS,"Unexpected Function target")
    replace={"lib/competitions/"+n+".js"} if n in p.TARGETS[:2] else {"lib/modules/"+n+".js","lib/services/authoritativeXpService.js"}
    add={p.POLICY}|({"lib/competitions/competitionAttendance.js"} if n in p.TARGETS[:2] else set())
    return replace,add
def overlay(n,raw,e,delta):
    before=p.entries(raw);replace,add=delta_scope(n)
    p.need(p.sha(raw)==e["archiveSha256"] and len(before)==e["fileCount"]
           and p.canonical({k:p.sha(v) for k,v in before.items()})==e["memberHashesSha256"]
           and p.package_info(before)==e["package"],"Production archive rollback differs: "+n)
    p.need(set(delta)==replace|add and replace<=set(before) and not add&set(before),"Invalid archive change inventory")
    after={**before,**delta}
    p.need({k for k in after if before.get(k)!=after[k]}==set(delta),"Archive overlay not exact")
    # Reuse each original ZIP member's metadata; do not rebuild package or other source.
    with zipfile.ZipFile(io.BytesIO(raw)) as old:
        infos={i.filename.removeprefix("./"):i for i in old.infolist() if not i.is_dir()}
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w",zipfile.ZIP_DEFLATED) as z:
        for k,v in sorted(after.items()):
            i=infos.get(k,zipfile.ZipInfo(k,(2026,12,28,0,0,0)))
            z.writestr(i,v,compress_type=zipfile.ZIP_DEFLATED)
    result=b.getvalue()
    p.need(p.entries(result)==after,"Archive payload readback differs")
    return result
def hosting_overlay(inv,assets,files):
    p.need(len(assets)==9 and set(assets)==set(json.loads(files["payload/manifest.json"])["hosting"]),"Wrong Hosting set")
    target=dict(inv);blobs={}
    for path,digest in assets.items():
        k="/"+path.removeprefix("public/")
        p.need((k in inv)==(path!=p.NEW_HOST),"Hosting path baseline mismatch")
        raw=files["payload/"+path];p.need(p.sha(raw)==digest,"Hosting bytes changed")
        gz=gzip.compress(raw,compresslevel=9,mtime=0);h=p.sha(gz)
        target[k]=h;blobs[h]=gz
    changed={"/"+k.removeprefix("public/") for k in assets}
    p.need(set(target)-set(inv)=={"/"+p.NEW_HOST.removeprefix("public/")} and
           all(target[k]==v for k,v in inv.items() if k not in changed),"Unrelated Hosting path changed")
    return target,blobs
class Writes:
    """Exact production source and Hosting-only write allowlist, bound to returned slots."""
    def __init__(self,api,config,target,blobs,rollback):
        self.api=api;self.config=config;self.target=target;self.blobs=blobs;self.rollback=rollback
        self.version=None;self.slots={};self.uploaded=set();self.pending=None
    def begin_source(self,n,raw):
        p.need(n in p.TARGETS and self.pending is None and isinstance(raw,bytes) and bool(raw),"Wrong source operation")
        self.pending=(n,p.sha(raw))
    def allowed(self,url,method,body,data,signed):
        u=urlsplit(url);h,path=u.netloc,u.path
        if u.scheme!="https" or u.fragment:return False
        if h=="cloudfunctions.googleapis.com":
            if signed or data is not None:return False
            if path=="/v2/"+PARENT+"/functions:generateUploadUrl":
                return self.pending is not None and method=="POST" and not u.query and body=={"environment":"GEN_2"}
            if path in {"/v2/"+PARENT+"/functions/"+n for n in p.TARGETS}:
                source=body.get("buildConfig",{}).get("source",{}).get("storageSource") if isinstance(body,dict) else None
                return method=="PATCH" and u.query=="updateMask=buildConfig.source" and isinstance(source,dict) and any(
                    self.slots[k]==(self.pending,source) and path=="/v2/"+PARENT+"/functions/"+self.pending[0] for k in self.uploaded if self.pending) and body=={"name":path.removeprefix("/v2/"),"buildConfig":{"source":{"storageSource":source}}}
        if h=="storage.googleapis.com":
            return signed and method=="PUT" and url in self.slots and body is None and isinstance(data,bytes) and 0<len(data)<=150*1024*1024 and self.pending is not None and self.slots[url][0]==self.pending and p.sha(data)==self.pending[1]
        if h=="firebasehosting.googleapis.com" and not signed and data is None:
            base="/v1beta1/"+SITE
            if path==base+"/versions":return self.version is None and method=="POST" and not u.query and body=={"config":self.config}
            if self.version and path=="/v1beta1/"+self.version+":populateFiles":
                rows=body.get("files") if isinstance(body,dict) and set(body)=={"files"} else None
                return method=="POST" and not u.query and isinstance(rows,dict) and 0<len(rows)<=900 and all(self.target.get(k)==v for k,v in rows.items())
            if self.version and path=="/v1beta1/"+self.version:
                return method=="PATCH" and u.query=="updateMask=status" and body=={"status":"FINALIZED"}
            if path==base+"/releases":
                return method=="POST" and body=={} and u.query in {urlencode({"versionName":v}) for v in (self.version,self.rollback) if v}
        if h=="upload-firebasehosting.googleapis.com" and self.version:
            prefix="/upload/"+self.version+"/files/"
            digest=path.removeprefix(prefix)
            return not signed and method=="POST" and not u.query and path.startswith(prefix) and digest in self.blobs and body is None and data==self.blobs[digest]
        return False
    def __call__(self,url,label,*,method="POST",body=None,data=None,signed=False,mime=None):
        p.need(self.allowed(url,method,body,data,signed),"Write outside exact Competition release allowlist")
        headers={} if signed else dict(self.api.headers)
        if mime:headers["Content-Type"]=mime
        with self.api.session.request(method,url,headers=headers,json=body,data=data,allow_redirects=False,timeout=(10,110)) as r:
            p.need(r.status_code in (200,201,204),f"{label}: HTTP {r.status_code}")
            result=r.json() if r.content and data is None else {}
        if url.endswith("/functions:generateUploadUrl"):
            loc=result["storageSource"];address=result["uploadUrl"];u=urlsplit(address)
            p.need(set(loc)<={"bucket","object","generation"} and loc["bucket"]==UPLOAD_BUCKET
                   and re.fullmatch(r"[A-Za-z0-9_./-]+",loc["object"]) and ".." not in loc["object"].split("/")
                   and u.scheme=="https" and u.netloc=="storage.googleapis.com" and not u.fragment and u.query
                   and unquote(u.path)=="/"+UPLOAD_BUCKET+"/"+loc["object"],"Unexpected signed source slot")
            self.slots[address]=(self.pending,loc)
        if signed and method=="PUT":self.uploaded.add(url)
        if method=="PATCH" and urlsplit(url).netloc=="cloudfunctions.googleapis.com":self.pending=None
        if url.endswith("/"+SITE+"/versions"):
            self.version=result["name"]
            p.need(re.fullmatch(re.escape(SITE)+r"/versions/[A-Za-z0-9_-]+",self.version),"Wrong candidate Hosting version")
        return result
def current(pre,a,n):
    p.need(n in p.PINS,"Unapproved Function")
    path=PARENT+"/functions/"+n;row=a.get(pre.CF+path,"Read current "+n)
    b=row["buildConfig"];s=row["serviceConfig"]
    p.need(row["name"]==path and row["environment"]=="GEN_2" and row["state"]=="ACTIVE"
           and b["entryPoint"]==n and b["runtime"]=="nodejs22" and s.get("allTrafficOnLatestRevision") is True
           and not row.get("eventTrigger"),"Function runtime configuration unsupported")
    return row
def source(row):return row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
def serving(pre,a,n,row):
    run=a.get(pre.RUN+PARENT+"/services/"+n.lower(),"Verify serving revision")
    t=run.get("trafficStatuses",[])
    p.need(run.get("terminalCondition",{}).get("state")=="CONDITION_SUCCEEDED" and not run.get("reconciling")
           and len(t)==1 and t[0].get("percent")==100 and t[0].get("revision","").split("/")[-1]==row["serviceConfig"]["revision"],"Serving revision mismatch")
    return {"ingress":run.get("ingress"),"invokerIamDisabled":run.get("invokerIamDisabled",False)}
def patch(pre,a,w,n,before,raw,log):
    p.need(n in p.TARGETS and current(pre,a,n)==before,"Function changed before source upload")
    w.begin_source(n,raw)
    slot=w(pre.CF+PARENT+"/functions:generateUploadUrl","Generate exact source slot",body={"environment":"GEN_2"})
    w(slot["uploadUrl"],"Upload approved archive",method="PUT",data=raw,signed=True,mime="application/zip")
    p.need(current(pre,a,n)==before,"Function changed during source upload")
    op=w(pre.CF+PARENT+"/functions/"+n+"?updateMask=buildConfig.source","Update only Function source",method="PATCH",
        body={"name":before["name"],"buildConfig":{"source":{"storageSource":slot["storageSource"]}}})["name"]
    p.need(re.fullmatch(re.escape(PARENT)+r"/operations/[A-Za-z0-9_-]+",op),"Unexpected operation")
    log("function-operation",function=n,operation=op)
    for _ in range(84):
        result=a.get(pre.CF+op,"Read Function operation")
        if result.get("done"):
            p.need(not result.get("error") and result["response"]["name"]==before["name"],"Function update rejected")
            row=current(pre,a,n)
            p.need(row["serviceConfig"]["revision"]==result["response"]["serviceConfig"]["revision"] and row["serviceConfig"]["revision"]!=before["serviceConfig"]["revision"],"New revision not verified")
            return row
        time.sleep(5)
    raise RuntimeError("Function update outcome uncertain: "+n)
def public_check(a,observed,assets=None):
    for path,origins in observed.items():
        for origin,old in origins.items():
            p.need(origin in p.ORIGINS,"Wrong production origin")
            with a.session.get(origin+"/"+path.removeprefix("public/")+("?competition-before=1495" if assets is None else "?competition-release=1495"),headers={"Cache-Control":"no-cache","Accept-Encoding":"identity"},allow_redirects=False,timeout=(10,40)) as resp:
                if assets is None and old["status"]==404:p.need(resp.status_code==404,"New helper unexpectedly present")
                else:p.need(resp.status_code==200 and p.sha(resp.content)==(assets[path] if assets else old["sha256"]),"Hosting content drift: "+path)
def signed_out(a):
    for n in p.TARGETS:
        with a.session.post("https://us-central1-"+p.PROJECT+".cloudfunctions.net/"+n,json={} if n=="xpHttp" else {"data":{}},allow_redirects=False,timeout=(10,30)) as resp:
            p.need(resp.status_code in (401,403),"Signed-out application denial failed: "+n)
def release(audit_path,accept_path,journal):
    guard(os.environ);r,m,files=bundle(audit_path,accept_path)
    sys.path.insert(0,str(HERE.parent/"honor-1129"))
    pre=importlib.import_module("release-production-preflight");installer=importlib.import_module("release-split-functions-hosting")
    a=pre.auth()
    def log(stage,**fields):
        with journal.open("a") as f:f.write(json.dumps({"stage":stage,**fields},sort_keys=True)+"\n")
        print(stage+(" "+str(fields.get("function")) if fields.get("function") else ""),flush=True)
    project=a.get("https://firebase.googleapis.com/v1beta1/projects/"+p.PROJECT,"Verify production project")
    p.need(project["projectId"]==p.PROJECT and str(project["projectNumber"])==p.NUMBER,"Wrong production project")
    needed={"cloudfunctions.functions.get","cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","run.services.get","firebasehosting.sites.get","firebasehosting.sites.update","firebaserules.releases.get"}
    a.permits("https://cloudresourcemanager.googleapis.com/v1/projects/"+p.PROJECT,needed,"Production release permissions")
    old=r["hostingRollback"];rules=r["rules"]
    def check_rules():
        ptr=a.get(pre.RULES+"projects/"+p.PROJECT+"/releases/cloud.firestore","Current Rules pointer")["rulesetName"]
        p.need(ptr==rules["pointer"],"Production Rules pointer drift")
        f=a.get(pre.RULES+ptr,"Current Rules bytes")["source"]["files"]
        p.need(len(f)==1 and p.sha(f[0]["content"].encode())==rules["sha256"],"Production Rules bytes drift")
    def host_live():return pre.base.latest(a.get)
    check_rules()
    p.need(host_live()==(old["release"],old["version"]),"Production Hosting rollover drift")
    cfg=a.get(pre.base.HOSTING+old["version"],"Read approved rollback Hosting")
    inv=pre.base.inventory(a.get,old["version"])
    p.need(cfg["status"]=="FINALIZED" and p.canonical(cfg["config"])==old["configSha256"]
           and p.canonical(inv)==old["inventorySha256"] and len(inv)==old["fileCount"],"Hosting inventory/config rollback drift")
    public_check(a,r["hosting"])
    before={};rollback={};payload={};transports={}
    for n,e in r["functions"].items():
        row=current(pre,a,n)
        p.need(p.canonical(row)==e["metadataSha256"] and source(row)==e["source"] and serving(pre,a,n,row)==e["serving"],"Production source metadata drift: "+n)
        raw=pre.get_archive(a,n,source(row));members=p.entries(raw)
        p.need(p.sha(raw)==e["archiveSha256"] and p.canonical({k:p.sha(v) for k,v in members.items()})==e["memberHashesSha256"],"Exact rollback archive drift")
        before[n]=row
        if n in p.TARGETS:
            for identity in {row["buildConfig"].get("serviceAccount","").split("/")[-1],row["serviceConfig"]["serviceAccountEmail"]}:
                p.need(identity.endswith("@"+p.PROJECT+".iam.gserviceaccount.com") or identity==p.NUMBER+"-compute@developer.gserviceaccount.com","Unexpected production service identity")
                a.permits("https://iam.googleapis.com/v1/projects/-/serviceAccounts/"+identity,{"iam.serviceAccounts.actAs"},"Existing service identity permissions")
            changes={k:files["payload/modules/"+n+"/"+k] for k in m["functions"][n]}
            rollback[n]=raw;payload[n]=overlay(n,raw,e,changes);transports[n]=installer.run_invariants(a,n,row)
        p.need(current(pre,a,n)==row,"Production Function changed during rollback capture")
    def live_functions(expected):p.need(all(current(pre,a,n)==row for n,row in expected.items()),"Live Function anchors drifted")
    signed_out(a);live_functions(before)
    target,blobs=hosting_overlay(inv,m["hosting"],files)
    w=Writes(a,cfg["config"],target,blobs,old["version"])
    check_rules()
    p.need(host_live()==(old["release"],old["version"]),"Hosting pointer changed")
    log("ROLLBACK_VERIFIED",project=p.PROJECT,application=p.APP,hosting=old["version"],functions={n:before[n]["serviceConfig"]["revision"] for n in before})
    installer.old_apply.save=log
    version=installer.old_apply.prepare_hosting(a.get,w,cfg["config"],target,blobs)
    p.need(version==w.version and host_live()==(old["release"],old["version"]),"Inactive Hosting preparation drift")
    applied={};published=None;uncertain=None
    def verify_archive(n,row,expected):
        actual=pre.get_archive(a,n,source(row))
        p.need(p.entries(actual)==p.entries(expected) and installer.config_invariants(row)==installer.config_invariants(before[n])
               and installer.run_invariants(a,n,row)==transports[n],"Runtime/source readback changed beyond exact overlay")
        serving(pre,a,n,row)
        return p.sha(actual)
    try:
        # Put the award guards in place before enabling the new attendance writers.
        for n in ORDER:
            live_functions({**before,**applied});check_rules()
            p.need(host_live()==(old["release"],old["version"]),"Hosting pointer shifted")
            uncertain=n;log("RECONCILE_IF_INTERRUPTED",resource=n)
            row=patch(pre,a,w,n,before[n],payload[n],log);applied[n]=row;uncertain=None
            digest=verify_archive(n,row,payload[n])
            log("VERIFIED_FUNCTION",function=n,revision=row["serviceConfig"]["revision"],archiveSha256=digest)
        signed_out(a);check_rules();live_functions({**before,**applied})
        uncertain="hosting";published=installer.publish_hosting(a,w,old["release"],version);uncertain=None
        public_check(a,r["hosting"],m["hosting"]);check_rules();live_functions({**before,**applied})
        p.need(host_live()==(published,version) and pre.base.inventory(a.get,version)==target,"Final Hosting pointer or inventory differs")
        log("PASS_COMPETITION_1495_PRODUCTION",project=p.PROJECT,application=p.APP,hostingRelease=published,hostingVersion=version,
            functions={n:row["serviceConfig"]["revision"] for n,row in applied.items()},preservedFunctions={n:before[n]["serviceConfig"]["revision"] for n in p.PRESERVED},noRecordWrites=True,rulesUnchanged=True,hostingAssets=9)
    except Exception:
        # Never retry or overwrite a target whose last operation outcome is uncertain.
        if uncertain:
            log("STOP_NO_RETRY_RECONCILE_LIVE",resource=uncertain);raise
        try:
            check_rules();live_functions({**before,**applied})
            if published:
                p.need(host_live()==(published,version),"Published Hosting pointer drifted")
                log("RESTORED_HOSTING",release=installer.publish_hosting(a,w,published,old["version"]))
                # Users could have used the published new flow. Do not remove
                # award guards automatically until operator reconciles activity.
                log("STOP_NO_RETRY_POST_PUBLISH_RECONCILE",functions=list(applied));raise
            p.need(host_live()==(old["release"],old["version"]),"Hosting rollback pointer drifted")
            expected_restore={**before,**applied}
            for n,row in reversed(list(applied.items())):
                check_rules();live_functions(expected_restore)
                restored=patch(pre,a,w,n,row,rollback[n],log)
                verify_archive(n,restored,rollback[n]);expected_restore[n]=restored
                log("RESTORED_FUNCTION",function=n,revision=restored["serviceConfig"]["revision"])
            live_functions(expected_restore);check_rules()
            log("STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK")
        except Exception:
            log("STOP_NO_RETRY_RECONCILE_LIVE",resource="rollback");raise
        raise
if __name__=="__main__":release(*(Path(v).resolve() for v in sys.argv[1:]))
