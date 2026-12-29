"""Source-only existing Recognition release, with four-file Hosting overlay and no data/IAM writes."""
import copy,gzip,io,json,os,re,subprocess,sys,time,zipfile
from pathlib import Path
from urllib.parse import unquote,urlencode,urlsplit
import production_preflight as p

HERE=Path(__file__).resolve().parent
WORKFLOW=p.REPO+"/.github/workflows/recognition-1520-production.yml@refs/heads/main"
PHASE="APPROVE_RECOGNITION_1520_SOURCE_ONLY"
AUDIT_SHA="cb9dba51998efa48860fa4d60eb86562b3bd9ffa5d8a288f9bf406927fda9a46"
ARCHIVE_SHA="daa5cd1a0d148e37fb8b4aace5e572f4472d1c28f1fa425251aa7e0e26a0c2c4"
MEMBERS_SHA="ea17f3caac0f8986f13a0bba1aa33f7cb9ed3c1c756e2ee06da830d1ef992238"
OLD_REV="testrecognitionqueue-00039-kev"
SOURCE={"bucket":"gcf-v2-sources-889326401061-us-central1","generation":"1790959873911688","object":"testRecognitionQueue/function-source.zip"}
SRC="src/modules/testRecognitionQueue.ts";SOURCE_REPO="functions/"+SRC
OLD_TS_SHA="9c7c65ba365f524e409a2b51ef1481c1de825158a4f933cd217dd016018bdca7"
HOST="https://firebasehosting.googleapis.com/v1beta1/"
CHANNEL="sites/sandman-main/channels/live"
SITE="sites/sandman-main"
UPLOAD_BUCKET="gcf-v2-uploads-889326401061.us-central1.cloudfunctions.appspot.com"
UPLOAD="https://upload-firebasehosting.googleapis.com/upload/"
UPDATE="updateMask=buildConfig.source"
VERSION=re.compile(r"sites/sandman-main/versions/[A-Za-z0-9_-]+")
need,sha,digest=p.need,p.sha,p.digest
def guard(env):
    want={"GITHUB_REPOSITORY":p.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":p.APP,"RECOGNITION_PHASE":PHASE,"CONFIRM_AUDIT":AUDIT_SHA}
    need(all(env.get(k)==v for k,v in want.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong protected production release context")
def bundle(audit,stage):
    p.acceptance(stage.read_bytes());raw=audit.read_bytes();need(sha(raw)==AUDIT_SHA,"Wrong exact production audit")
    files=p.entries(raw);need(set(files)=={"receipt.json","function-inventory.json","hosting-rollback.json","live-recognition-module.js"},"Unexpected audit artifact members")
    r=json.loads(files["receipt.json"]);inv=json.loads(files["function-inventory.json"]);h=json.loads(files["hosting-rollback.json"]);m=p.manifest();f=r["function"];info=f["sourceAnalysis"]
    need(r["status"]=="REVIEW_REQUIRED_READ_ONLY" and r["project"]==p.PROJECT and r["application"]==p.APP and r["stagingRun"]==52618358586 and r["stagingArtifactSha256"]==p.STAGE_SHA and r["cloudWrites"] is False and r["deploymentAuthorized"] is False,"Wrong reviewed read-only receipt")
    need(r["blockers"]==["live package is not verified compiled-only","existing compiled dependencies differ","live lockfile differs"] and info["dependencyDrift"]==["lib/engines/recognition-engine/resolveAthleteStage.js","lib/services/staffAuthorization.js"] and not any(r["permissionsMissing"].values()),"Unexpected audit blocker")
    need(f["revision"]==OLD_REV and f["source"]==SOURCE and f["archiveSha256"]==ARCHIVE_SHA and info["memberHashesSha256"]==MEMBERS_SHA and info["fileCount"]==393 and f["runtime"]=="nodejs22" and info["packageMain"]=="lib/index.js" and sha(files["live-recognition-module.js"])==p.OLD_MODULE_SHA and info["moduleSha256"]==p.OLD_MODULE_SHA,"Live source evidence differs")
    need(r["candidate"]=={"moduleSha256":m["compiled"][p.MODULE],"hosting":m["hosting"]} and digest(inv)==r["functionInventorySha256"] and inv["v2"][p.TARGET]["revision"]==OLD_REV,"Candidate/function inventory drift")
    need(h["metadata"]==r["hostingRollback"] and digest(h["config"])==h["metadata"]["configSha256"] and digest(h["files"])==h["metadata"]["inventorySha256"] and len(h["files"])==h["metadata"]["fileCount"],"Invalid Hosting rollback evidence")
    need(set(r["observedHosting"])==set(p.BASELINES) and all(v=={o:p.BASELINES[k] for o in p.ORIGINS} for k,v in r["observedHosting"].items()),"Audit public baselines drift")
    return r,inv,h,m
def archive_delta(raw,compiled,new_ts,m,info,*,fixture=False):
    before=p.entries(raw)
    if not fixture:
        need(sha(raw)==ARCHIVE_SHA and len(before)==info["fileCount"] and digest({k:sha(v) for k,v in before.items()})==MEMBERS_SHA,"Exact rollback archive mismatch")
    need(sha(before.get(p.MODULE,b""))==p.OLD_MODULE_SHA and sha(compiled)==m["compiled"][p.MODULE] and sha(new_ts)==m["source"][SOURCE_REPO],"Recognition module source mismatch")
    need(sha(before.get("package.json",b""))==info["packageSha256"] and sha(before.get("package-lock.json",b""))==info["lockfileSha256"],"Existing package differs")
    drift=[name for name,value in m["compiled"].items() if name!=p.MODULE and sha(before.get(name,b""))!=value]
    need(drift==info["dependencyDrift"] and all(name in before for name in drift),"Unexpected dependency differences")
    changes={p.MODULE:compiled}
    if SRC in before:
        need(sha(before[SRC])==OLD_TS_SHA,"Live TypeScript differs from reviewed old module")
        changes[SRC]=new_ts
    after={**before,**changes}
    need(set(after)==set(before) and {name for name in after if before[name]!=after[name]}==set(changes),"Archive change beyond Recognition")
    buff=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as old,zipfile.ZipFile(buff,"w") as new:
        for member in old.infolist():
            if member.is_dir():new.writestr(member,b"");continue
            name=member.filename.removeprefix("./")
            new.writestr(member,after[name],compress_type=zipfile.ZIP_DEFLATED)
    result=buff.getvalue()
    need(p.entries(result)==after,"Source ZIP roundtrip differs")
    return result,sorted(changes)
def isolated(root,raw):
    for name,data in p.entries(raw).items():
        at=root/name;at.parent.mkdir(parents=True,exist_ok=True);at.write_bytes(data)
def sandbox_env():
    return {"PATH":os.environ["PATH"],"HOME":os.environ["HOME"],"GCLOUD_PROJECT":"demo-recognition-local","GOOGLE_CLOUD_PROJECT":"demo-recognition-local","FIRESTORE_EMULATOR_HOST":"127.0.0.1:1","FIREBASE_AUTH_EMULATOR_HOST":"127.0.0.1:1","npm_config_ignore_scripts":"true","npm_config_registry":"https://registry.npmjs.org/"}
def build_mode(pkg,files):
    scripts=pkg.get("scripts",{})
    need(isinstance(scripts,dict),"Invalid package scripts")
    allowed={"tsc","tsc -p .","tsc -p tsconfig.json","npm run build"}
    gcp=scripts.get("gcp-build")
    if gcp=="":return False
    chosen=gcp if gcp is not None else scripts.get("build")
    if chosen is None:return False
    need(chosen in allowed and (chosen!="npm run build" or scripts.get("build") in allowed-{"npm run build"}) and "tsconfig.json" in files and SRC in files,"Unproved live build configuration")
    need(not any(k in scripts for k in ("prebuild","postbuild","pregcp-build","postgcp-build")),"Unreviewed build lifecycle hook")
    return True
def compiled_files(root):
    return {str(at.relative_to(root)):sha(at.read_bytes()) for at in (root/"lib").rglob("*.js")}
def verify_live_package(work,original,updated,changes):
    base=work/"original";new=work/"candidate";base.mkdir(parents=True);new.mkdir()
    isolated(base,original);isolated(new,updated)
    old=p.entries(original);after=p.entries(updated);pkg=json.loads(old["package.json"])
    need((base/"package.json").read_bytes()==(new/"package.json").read_bytes() and (base/"package-lock.json").read_bytes()==(new/"package-lock.json").read_bytes(),"Package files changed")
    env=sandbox_env()
    subprocess.run(["npm","ci","--ignore-scripts","--no-audit","--no-fund"],cwd=new,env=env,check=True,stdout=subprocess.DEVNULL)
    (base/"node_modules").symlink_to(new/"node_modules",target_is_directory=True)
    if build_mode(pkg,old):
        for root in (base,new):
            subprocess.run([str(new/"node_modules/.bin/tsc"),"-p","."],cwd=root,env=env,check=True,stdout=subprocess.DEVNULL)
        a,b=compiled_files(base),compiled_files(new)
        need(set(a)==set(b) and {k for k in a if a[k]!=b[k]}=={p.MODULE},"Live package build changes unrelated compiled code")
        need(all(a.get(k)==sha(v) for k,v in old.items() if k.startswith("lib/") and k.endswith(".js")) and all(b.get(k)==sha(v) for k,v in after.items() if k.startswith("lib/") and k.endswith(".js")),"Actual package build does not reproduce archived bytes")
    for name in ("lib/engines/recognition-engine/resolveAthleteStage.js","lib/services/staffAuthorization.js"):
        need((base/name).read_bytes()==(new/name).read_bytes()==old[name],"Live dependency was not preserved")
    subprocess.run(["node","--test",str(HERE/"production-live-package.test.mjs")],env={**env,"RECOGNITION_LIVE_BASE":str(base),"RECOGNITION_LIVE_CANDIDATE":str(new)},check=True)
def hosting_overlay(inv,m):
    files=dict(inv);blobs={}
    paths={"/"+path.removeprefix("public/") for path in m["hosting"]}
    need(paths==set(p.BASELINES) and paths<=set(files),"Wrong four-file Hosting scope")
    for path,expected in m["hosting"].items():
        raw=(p.ROOT/path).read_bytes();need(sha(raw)==expected,"Candidate asset drift")
        blob=gzip.compress(raw,compresslevel=9,mtime=0);h=sha(blob)
        files["/"+path.removeprefix("public/")]=h;blobs[h]=blob
    need(set(files)==set(inv) and all(files[k]==inv[k] for k in inv if k not in paths),"Unrelated Hosting changed")
    return files,blobs
class Writes:
    def __init__(self,api,config,files,blobs,rollback):
        self.api=api;self.config=config;self.files=files;self.blobs=blobs;self.rollback=rollback;self.version=None;self.slot=None;self.address=None;self.uploaded=False;self.pending=None
    def begin(self,raw):
        need(self.pending is None and isinstance(raw,bytes) and len(raw)>0,"Pending source update")
        self.pending=sha(raw);self.slot=None;self.address=None;self.uploaded=False
    def allowed(self,url,method,body,data,signed):
        u=urlsplit(url)
        if u.scheme!="https" or u.fragment or u.username or u.password:return False
        if url==p.CF+p.PARENT+"/functions:generateUploadUrl":return not signed and self.pending is not None and self.slot is None and method=="POST" and body=={"environment":"GEN_2"} and data is None
        if url==self.address:return signed and method=="PUT" and body is None and isinstance(data,bytes) and sha(data)==self.pending and not self.uploaded
        if url==p.CF+p.TARGET+"?"+UPDATE:return not signed and method=="PATCH" and data is None and self.uploaded and body=={"name":p.TARGET,"buildConfig":{"source":{"storageSource":self.slot}}}
        if signed or u.netloc not in {"firebasehosting.googleapis.com","upload-firebasehosting.googleapis.com"}:return False
        if url==HOST+SITE+"/versions":return self.version is None and method=="POST" and body=={"config":self.config} and data is None
        if self.version:
            if url==HOST+self.version+":populateFiles":
                rows=body.get("files") if isinstance(body,dict) and set(body)=={"files"} else None
                return method=="POST" and data is None and isinstance(rows,dict) and 0<len(rows)<=900 and all(self.files.get(k)==v for k,v in rows.items())
            if url==HOST+self.version+"?updateMask=status":return method=="PATCH" and body=={"status":"FINALIZED"} and data is None
            if url in {HOST+CHANNEL+"/releases?"+urlencode({"versionName":v}) for v in (self.version,self.rollback)}:return method=="POST" and body=={} and data is None
            prefix=UPLOAD+self.version+"/files/"
            if url.startswith(prefix):return method=="POST" and body is None and self.blobs.get(url.removeprefix(prefix))==data and data is not None
        return False
    def write(self,url,method="POST",body=None,data=None,signed=False):
        need(self.allowed(url,method,body,data,signed),"Write outside exact approved source/Hosting scope")
        headers={} if signed else dict(self.api.headers)
        if data is not None:headers["Content-Type"]="application/zip" if signed else "application/octet-stream"
        with self.api.session.request(method,url,headers=headers,json=body,data=data,allow_redirects=False,timeout=(10,110)) as r:
            need(r.status_code in (200,201,204),"Approved write HTTP "+str(r.status_code));result=r.json() if r.content and data is None else {}
        if url.endswith("/functions:generateUploadUrl"):
            slot=result["storageSource"];address=result["uploadUrl"];u=urlsplit(address)
            need(set(slot)<={"bucket","object","generation"} and slot["bucket"]==UPLOAD_BUCKET and re.fullmatch(r"[A-Za-z0-9_./-]+",slot["object"]) and ".." not in slot["object"].split("/") and u.scheme=="https" and u.netloc=="storage.googleapis.com" and u.query and not u.fragment and unquote(u.path)=="/"+UPLOAD_BUCKET+"/"+slot["object"],"Wrong source upload slot")
            self.slot,self.address=slot,address
        if signed:self.uploaded=True
        if url==p.CF+p.TARGET+"?"+UPDATE:self.pending=None
        if url==HOST+SITE+"/versions":
            self.version=result["name"];need(VERSION.fullmatch(self.version) and self.version!=self.rollback,"Invalid inactive version")
        return result
def prepare_host(writer,reader,log):
    version=writer.write(HOST+SITE+"/versions",body={"config":writer.config})["name"];log("inactive-hosting-version",version=version)
    rows=sorted(writer.files.items());needed=set()
    for i in range(0,len(rows),900):
        r=writer.write(HOST+version+":populateFiles",body={"files":dict(rows[i:i+900])})
        more=set(r.get("uploadRequiredHashes",[]));need(more<=writer.blobs.keys() and (not more or r.get("uploadUrl")==UPLOAD+version+"/files"),"Unexpected Hosting upload")
        needed.update(more)
    for h in sorted(needed):writer.write(UPLOAD+version+"/files/"+h,data=writer.blobs[h])
    final=writer.write(HOST+version+"?updateMask=status",method="PATCH",body={"status":"FINALIZED"})
    rows=reader.list(HOST+version+"/files","files")
    need(final["status"]=="FINALIZED" and final["config"]==writer.config and len(rows)==len(writer.files) and {x["path"]:x["hash"] for x in rows}==writer.files,"Finalized Hosting differs")
    return version
def strip_iam(policy):return {k:v for k,v in policy.items() if k!="etag"}
def iam_invariants(api):return [strip_iam(api.get(url+":getIamPolicy","Read existing target IAM only")) for url in (p.CF+p.TARGET,p.RUN)]
def config_invariants(row):
    return {k:v for k,v in row["buildConfig"].items() if k not in {"build","source","sourceProvenance","sourceToken"}},{k:v for k,v in row["serviceConfig"].items() if k not in {"revision","uri"}},row.get("labels"),row.get("environment"),row.get("eventTrigger")
def patch(api,pre,writer,expected,raw,log):
    row,_=p.target(pre,api);need(row==expected,"Function changed before uploading")
    writer.begin(raw);slot=writer.write(p.CF+p.PARENT+"/functions:generateUploadUrl",body={"environment":"GEN_2"})
    writer.write(slot["uploadUrl"],method="PUT",data=raw,signed=True)
    need(p.target(pre,api)[0]==expected,"Function changed before source patch")
    operation=writer.write(p.CF+p.TARGET+"?"+UPDATE,method="PATCH",body={"name":p.TARGET,"buildConfig":{"source":{"storageSource":slot["storageSource"]}}})["name"]
    need(re.fullmatch(re.escape(p.PARENT)+r"/operations/[A-Za-z0-9_-]+",operation),"Wrong operation")
    log("function-operation",operation=operation)
    for _ in range(100):
        result=api.get(p.CF+operation,"Read source update operation")
        if result.get("done"):
            need(not result.get("error") and result["response"]["name"]==p.TARGET,"Source update failed")
            row,service=p.target(pre,api)
            need(row["serviceConfig"]["revision"]!=expected["serviceConfig"]["revision"],"New revision missing")
            return row,service
        time.sleep(5)
    raise RuntimeError("Function operation pending; do not retry")
def runtime_invariants(api,row):
    rev=row["serviceConfig"]["revision"]
    version=api.get(p.RUN+"/revisions/"+rev,"Read exact Cloud Run revision")
    need(version["serviceAccount"]==row["serviceConfig"]["serviceAccountEmail"],"Runtime identity differs")
    keys=("scaling","vpcAccess","timeout","serviceAccount","containers","volumes","executionEnvironment","encryptionKey","maxInstanceRequestConcurrency","serviceMesh","sessionAffinity","healthCheckDisabled","nodeSelector")
    config=copy.deepcopy({k:version.get(k) for k in keys})
    need(bool(config["containers"]),"Missing runtime container")
    for container in config["containers"]:
        need(bool(container.pop("image",None)),"Missing runtime source image")
        if isinstance(container.get("buildInfo"),dict):container["buildInfo"].pop("sourceLocation",None)
    return config
def verify_public_new(m,version):
    for path,d in m["hosting"].items():
        for origin in p.ORIGINS:
            for attempt in range(5):
                url=origin+"/"+path.removeprefix("public/")+"?recognition-release="+version.rsplit("/",1)[-1]+f"-{attempt}"
                with p.build_opener(p.NoRedirect()).open(p.Request(url,headers={"Cache-Control":"no-cache"}),timeout=35) as resp:
                    correct=resp.status==200 and sha(resp.read())==d
                if correct:break
                if attempt==4:raise RuntimeError("Live approved Hosting asset differs: "+path)
                time.sleep(3)
    for origin in p.ORIGINS:
        code,b=p.public(origin,"/testRecognitionQueue");need(code==401 and json.loads(b)=={"ok":False,"error":"Authentication required."},"Signed-out Recognition denial failed")
def release(audit,stage,package,work,journal):
    guard(os.environ);r,inv,h,m=bundle(audit,stage);pre,e=p.load_helpers();api=pre.auth();reader=e.Reader(api.headers["Authorization"].removeprefix("Bearer "))
    def log(event,**fields):
        with journal.open("a") as f:f.write(json.dumps({"event":event,"project":p.PROJECT,**fields},sort_keys=True)+"\n")
        print(event,flush=True)
    def check_rules():need(e.rules(reader)[0]==r["rules"],"Firestore rules changed")
    def check_host():need(e.hosting(reader)==(h["metadata"],h["config"],h["files"]),"Hosting baseline changed")
    def check_inventory(expected_target=None):
        actual=p.inventory(e,reader);old=copy.deepcopy(inv)
        if expected_target is not None:old["v2"][p.TARGET]=expected_target
        need(actual==old,"Unrelated Function configuration changed")
    e.verify_project(reader);check_rules();check_host();check_inventory()
    p.verify_public()
    before,service=p.target(pre,api);f=r["function"]
    need(digest(before)==f["configurationSha256"] and before["serviceConfig"]["revision"]==OLD_REV and before["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]==SOURCE and service.get("ingress")==f["ingress"] and service.get("invokerIamDisabled",False)==f["invokerIamDisabled"],"Function moved since read-only audit")
    iam=iam_invariants(api);runtime=runtime_invariants(api,before);need(not any(p.permissions(api,before,e).values()),"Required existing production permissions missing")
    raw=pre.get_archive(api,p.NAME,SOURCE);compiled=(package/"functions"/p.MODULE).read_bytes()
    ts=(p.ROOT/SOURCE_REPO).read_bytes();updated,changed=archive_delta(raw,compiled,ts,m,f["sourceAnalysis"])
    verify_live_package(work,raw,updated,changed)
    check_rules();check_host();check_inventory();need(p.target(pre,api)[0]==before and iam_invariants(api)==iam,"Live target or IAM moved during package compatibility tests")
    log("LIVE_COMPATIBILITY_PROVED",rollbackArchiveSha256=sha(raw),candidateArchiveSha256=sha(updated),changedArchiveMembers=changed)
    files,blobs=hosting_overlay(h["files"],m);writer=Writes(api,h["config"],files,blobs,h["metadata"]["version"])
    version=prepare_host(writer,reader,log)
    check_rules();check_host();check_inventory()
    old_rollback=h["metadata"]["version"];published=None;newrow=None;newentry=None;uncertain="function"
    try:
        log("reconcile_if_interrupted",resource="testRecognitionQueue")
        newrow,newservice=patch(api,pre,writer,before,updated,log)
        newsource=newrow["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
        actual=pre.get_archive(api,p.NAME,newsource)
        need(p.entries(actual)==p.entries(updated) and config_invariants(newrow)==config_invariants(before) and newservice.get("ingress")==service.get("ingress") and newservice.get("invokerIamDisabled",False)==service.get("invokerIamDisabled",False) and runtime_invariants(api,newrow)==runtime and iam_invariants(api)==iam,"New source/runtime/IAM readback differs")
        newentry=p.inventory(e,reader)["v2"][p.TARGET];check_inventory(newentry);uncertain=None
        p.verify_public();check_rules();check_host()
        log("RECOGNITION_FUNCTION_VERIFIED",revision=newrow["serviceConfig"]["revision"],archiveSha256=sha(actual))
        uncertain="hosting";out=writer.write(HOST+CHANNEL+"/releases?"+urlencode({"versionName":version}),body={})
        need(out["version"]["name"]==version,"Hosting publication not verified");published=out["name"]
        for _ in range(12):
            pointer=e.hosting(reader)[0]["release"]
            if pointer==published:break
            need(pointer==h["metadata"]["release"],"Unexpected unrelated Hosting release")
            time.sleep(3)
        else:raise RuntimeError("Hosting pointer not confirmed; stop")
        uncertain=None
        verify_public_new(m,version);final,config,live=e.hosting(reader);check_rules();check_inventory(newentry)
        need(final["version"]==version and final["release"]==published and config==h["config"] and live==files and p.target(pre,api)[0]==newrow and iam_invariants(api)==iam,"Final release drift")
        log("PASS_RECOGNITION_PRODUCTION",hosting=version,release=published,rollback=old_rollback,revision=newrow["serviceConfig"]["revision"],hostingFiles=len(files),hostingAssets=4,recordsWritten=0,iamChanged=False,rulesChanged=False)
    except BaseException:
        # Never retry ambiguous operations. Restore only known, exact prior
        # state after an observed and verified successful candidate transition.
        if uncertain is not None:
            log("STOP_NO_RETRY",uncertainResource=uncertain,previousHosting=old_rollback,previousRevision=OLD_REV,published=published)
            raise
        try:
            check_rules();check_inventory(newentry)
            need(newrow is not None and p.target(pre,api)[0]==newrow and iam_invariants(api)==iam,"Cannot prove rollback target")
            if published:
                need(e.hosting(reader)[0]["release"]==published,"Published Hosting moved; stop")
                restored=writer.write(HOST+CHANNEL+"/releases?"+urlencode({"versionName":old_rollback}),body={})
                need(restored["version"]["name"]==old_rollback and e.hosting(reader)[0]["version"]==old_rollback,"Hosting rollback not confirmed")
                p.verify_public();log("RESTORED_HOSTING_RETAINED_VERIFIED_FUNCTION",release=restored["name"])
            else:
                check_host()
                restored,restoredservice=patch(api,pre,writer,newrow,raw,log)
                restoredsource=restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
                need(p.entries(pre.get_archive(api,p.NAME,restoredsource))==p.entries(raw) and config_invariants(restored)==config_invariants(before) and runtime_invariants(api,restored)==runtime and iam_invariants(api)==iam,"Function rollback verification failed")
                restoredentry=p.inventory(e,reader)["v2"][p.TARGET];check_inventory(restoredentry);check_host();p.verify_public()
                log("RESTORED_FUNCTION",revision=restored["serviceConfig"]["revision"])
        except BaseException:
            log("STOP_NO_RETRY_ROLLBACK_RECONCILE",previousHosting=old_rollback,previousRevision=OLD_REV,published=published)
            raise
        raise
if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[1]=="verify":
        bundle(Path(sys.argv[2]),Path(sys.argv[3]));print("Exact audit and staging evidence verified")
    elif len(sys.argv)==7 and sys.argv[1]=="release":
        release(*(Path(v).resolve() for v in sys.argv[2:]))
    else:raise SystemExit("Unexpected release action")
