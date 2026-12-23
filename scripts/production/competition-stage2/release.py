"""Protected Stage 2: exact source-only overlays and two Hosting assets.
Read deployed rules only. No Firestore data writes, new functions, IAM or transport changes.
"""
import gzip,json,os,re,subprocess,sys,tempfile,time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request
from patch_stage2 import PINS as POLICY_PINS,NAMES as TARGETS,ROOT,sha,build_archives,unpack,patch_hosting
from private_rules import verify_live_rules
PINS=json.loads((ROOT/"production-pins.json").read_text())
def need(ok,message):
    if not ok:raise RuntimeError(message)

sys.path.insert(0,str(ROOT.parent))
import adult_quest_1325_production_preflight as prior
import adult_quest_1325_production_apply as adult
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host
import leaderboard_1092_create as cloud

PROJECT="sandmandashboard"; NUMBER="889326401061"; PARENT=f"projects/{PROJECT}/locations/us-central1"
REPO="raulsandoval81-maker/SandmanSystem"; WORKFLOW=REPO+"/.github/workflows/competition-disciplines-production.yml@refs/heads/main"
APPROVAL="APPROVE_STAGE2_AUDIENCE_EXACT_PRODUCTION"
RELEASE="competition-stage2-1361"; PRESERVED="setCompetitionPublication"
BASE=(PINS["release"].rsplit("/",1)[-1],PINS["version"])
OUT=Path("competition-stage2-production-receipt.json")
JOURNAL={"project":PROJECT,"candidate":PINS["candidate"],"status":"STOP_NO_RETRY","events":[]}
OP=prior.pre.OPENER
def note(stage,**fields):
    JOURNAL["events"].append({"stage":stage,**fields})
    temp=OUT.with_suffix(".tmp");temp.write_text(json.dumps(JOURNAL,indent=2,sort_keys=True));temp.replace(OUT)
    print(json.dumps({"stage":stage,**fields},sort_keys=True),flush=True)

def checked(label,fn,*args):
    note("READ_ONLY_CHECK",check=label)
    try:
        return fn(*args)
    except HTTPError as error:
        note("READ_ONLY_HTTP_ERROR",check=label,httpStatus=error.code)
        raise RuntimeError(f"{label}: HTTP {error.code}") from None

def guard(env):
    exact={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_WORKFLOW_REF":WORKFLOW,
           "GITHUB_RUN_ATTEMPT":"1","GITHUB_EVENT_NAME":"workflow_dispatch","CONFIRM_PROJECT":PROJECT,
           "RELEASE_ID":RELEASE,"RELEASE_APPROVAL":APPROVAL}
    need(all(env.get(k)==v for k,v in exact.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA",""))
         and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Exact production approval required")

def snapshot(token,name):
    need(name in (*TARGETS,PRESERVED),"Unreviewed production callable")
    path=PARENT+"/functions/"+name; rp=PARENT+"/services/"+name.lower()
    row=prior.get(read.CF+path,token);run=prior.get(cloud.RUN+rp,token)
    fi=prior.get(read.CF+path+":getIamPolicy",token);ri=prior.get(cloud.RUN+rp+":getIamPolicy",token)
    b,s=row["buildConfig"],row["serviceConfig"];rev=s["revision"]
    need(row["name"] in (path,path.replace(PROJECT,NUMBER,1)) and row["state"]=="ACTIVE" and row["environment"]=="GEN_2"
         and b["entryPoint"]==name and b["runtime"]=="nodejs22","Wrong production callable")
    need(run["name"] in (rp,rp.replace(PROJECT,NUMBER,1)) and run.get("uid") and not run.get("reconciling")
         and run.get("latestReadyRevision","").rsplit("/",1)[-1]==rev
         and any(t.get("percent")==100 and t.get("revision","").rsplit("/",1)[-1]==rev for t in run.get("trafficStatuses",[])),"Production traffic not ready")
    return row,run,fi,ri

def archived(token,name,state,expected=None):
    row=state[0];source=row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    need(source.get("bucket")=="gcf-v2-sources-"+NUMBER+"-us-central1" and source.get("object")==name+"/function-source.zip"
         and re.fullmatch(r"[0-9]{1,20}",str(source.get("generation",""))),"Unexpected production source location")
    if expected is not None:
        need(source==expected["source"] and row["serviceConfig"]["revision"]==expected["revision"],"Production revision changed: "+name)
    raw=prior.read_archive(token,PARENT+"/functions/"+name,source["bucket"],source["object"],str(source["generation"]))
    if expected is not None:need(sha(raw)==expected["archiveSHA"],"Production archive differs: "+name)
    return raw,source

def unsigned(name):
    url=f"https://us-central1-{PROJECT}.cloudfunctions.net/{name}"
    try:
        with OP.open(Request(url,data=b'{"data":{}}',headers={"Content-Type":"application/json"},method="POST"),timeout=35):
            raise RuntimeError("Unsigned-in request unexpectedly accepted: "+name)
    except HTTPError as e:
        try:status=json.loads(e.read(16385)).get("error",{}).get("status")
        except (ValueError,AttributeError):status=None
        need(e.code==401 and status=="UNAUTHENTICATED","Production application auth not confirmed: "+name)
        return e.code,status

def host_baseline(token):
    need(host.latest(token)==BASE,"Live Hosting baseline changed")
    files=host.inventory(token,PINS["version"]); config=prior.get(read.HOST+PINS["version"],token)["config"]
    need(len(files)==PINS["hostingFileCount"] and read.digest(files)==PINS["hostingManifest"]
         and read.digest(config)==PINS["hostingConfig"],"Production Hosting rollback differs")
    for path,pin in PINS["hosting"].items():
        for origin in prior.ORIGINS:
            need(sha(prior.public_bytes(origin,path))==pin["sha256"],"Live asset drift: "+path)
    return files,config

def scope_permissions(token,states):
    checked("production project and Hosting site identity",read.project_identity,token)
    wanted={"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet","cloudfunctions.functions.sourceCodeSet",
            "cloudfunctions.operations.get","run.services.get","firebasehosting.sites.get","firebasehosting.sites.update"}
    # Firebase Hosting uses site-level IAM permissions for version and release writes.
    # https://firebase.google.com/docs/projects/iam/permissions#hosting
    got=checked("production project permissions",read.request,token,read.CRM+"projects/"+PROJECT+":testIamPermissions",sorted(wanted))
    need(wanted<=set(got.get("permissions",[])),"Protected production deploy permissions insufficient; no grants")
    accounts=set()
    for name in TARGETS:
        row=states[name][0]
        accounts.add(row["serviceConfig"]["serviceAccountEmail"])
        builder=row["buildConfig"].get("serviceAccount")
        if builder:accounts.add(builder.rsplit("/",1)[-1])
        override=row["buildConfig"].get("environmentVariables",{}).get("GOOGLE_NODE_RUN_SCRIPTS")
        need(override in (None,"","gcp-build"),"Unexpected production build override")
    for account in sorted(accounts):
        if account==NUMBER+"@cloudbuild.gserviceaccount.com":
            res="https://iam.googleapis.com/v1/projects/"+PROJECT+"/serviceAccounts/"+account
        else:res=read.account_resource(account)
        result=checked("production account actAs: "+account,read.request,token,res+":testIamPermissions",("iam.serviceAccounts.actAs",))
        need("iam.serviceAccounts.actAs" in result.get("permissions",[]),"Existing runtime/build account permission unavailable")

def prepare_host(token,files,config,assets):
    need(host.latest(token)==BASE,"Hosting changed before candidate")
    expected=dict(files);blobs={}
    for path,raw in assets.items():
        need(path in files,"Unexpected new Hosting file")
        data=gzip.compress(raw,compresslevel=9,mtime=0);digest=sha(data);expected[path]=digest;blobs[digest]=data
    need({k for k in files if files[k]!=expected[k]}==set(assets),"Unexpected asset changes")
    version=host.post_host(token,host.SITE+"/versions",{"config":config})["name"]
    need(host.VERSION_PATTERN.fullmatch(version) and version!=PINS["version"],"Invalid inactive candidate")
    note("INACTIVE_HOSTING_CREATED",version=version,rollback=PINS["version"])
    needed=set(); rows=sorted(expected.items())
    for i in range(0,len(rows),900):
        result=host.post_host(token,version+":populateFiles",{"files":dict(rows[i:i+900])})
        more=set(result.get("uploadRequiredHashes",[]))
        need(more<=set(blobs) and (not more or result.get("uploadUrl")==host.UPLOAD+version+"/files"),"Unexpected Hosting upload")
        needed.update(more)
    for h in sorted(needed):host.upload(token,version,h,blobs[h])
    final=host.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    need(final["name"]==version and final["status"]=="FINALIZED" and final["config"]==config and host.inventory(token,version)==expected,
         "Inactive Hosting not exact")
    note("INACTIVE_HOSTING_VERIFIED",version=version,manifest=read.digest(expected))
    return version,expected

def update_source(token,name,archive,baseline):
    need(name in TARGETS and host.latest(token)==BASE,"Unreviewed update or Hosting drift")
    current=snapshot(token,name)
    need(adult.stable_state(current)==adult.stable_state(baseline),"Production configuration changed")
    archived(token,name,current,PINS["functions"][name])
    uploaded=cloud.upload(token,archive)
    need(uploaded.get("bucket")==cloud.BUCKET and set(uploaded)<={"bucket","object","generation"} and uploaded.get("object"),"Invalid production upload locator")
    note("SOURCE_STAGED",function=name,archiveSha=sha(archive))
    again=snapshot(token,name)
    need(adult.stable_state(again)==adult.stable_state(baseline) and again[0]["serviceConfig"]["revision"]==baseline[0]["serviceConfig"]["revision"] and host.latest(token)==BASE,"Production moved before patch")
    path=PARENT+"/functions/"+name
    body={"name":path,"buildConfig":{"source":{"storageSource":uploaded}}}
    note("FUNCTION_PATCH_REQUEST",function=name)
    with OP.open(Request(read.CF+path+"?updateMask=buildConfig.source",data=json.dumps(body).encode(),method="PATCH",headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}),timeout=60) as r:
        operation=adult.operation_name(json.load(r)["name"])
    note("FUNCTION_PATCH_SUBMITTED",function=name,operation=operation)
    for _ in range(120):
        row=prior.get(read.CF+operation,token)
        if row.get("done"):
            need(not row.get("error") and row.get("response",{}).get("name") in (path,path.replace(PROJECT,NUMBER,1)),"Function update failed; do not retry")
            break
        time.sleep(5)
    else:raise RuntimeError("Function update still pending; do not retry")
    after=snapshot(token,name)
    raw,source=archived(token,name,after)
    need(sha(raw)==sha(archive) and source==row["response"]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
         and after[0]["serviceConfig"]["revision"]!=baseline[0]["serviceConfig"]["revision"]
         and adult.stable_state(after)==adult.stable_state(baseline),"Updated production archive or configuration not verified")
    unsigned(name); note("FUNCTION_VERIFIED",function=name,revision=after[0]["serviceConfig"]["revision"],source=source,archiveSha=sha(raw))
    return after

def test_bundle(proposed,assets):
    # The reviewed test suite expects all three distinct entries under one
    # synthetic module root. Use only exact generated candidate bytes.
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp); merged={}
        for name,archive in proposed.items():
            files=unpack(archive)
            needed=["lib/competitions/"+name+".js","lib/competitions/competitionScope.js","lib/competitions/competitionAudience.js","lib/competitions/competitionAudienceService.js","lib/competitions/competitionPolicy.js"]
            for member in needed:
                raw=files[member]
                need(member not in merged or merged[member]==raw,"Shared test dependency differs")
                merged[member]=raw
            for member,raw in files.items():
                if member.endswith((".js",".cjs")) and (member in needed or member=="lib/schedules/crossTrainingPolicy.js"):
                    path=root/name/member;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(raw)
                    subprocess.run(["node","--check",str(path)],check=True)
                    # Every relative dependency must be present in the same real archive.
                    for relative in re.findall(r'require\(["\'](\.[^"\']+)["\']\)',raw.decode()):
                        import posixpath
                        destination=posixpath.normpath(posixpath.join(posixpath.dirname(member),relative))
                        need(any(q in files for q in (destination,destination+".js",destination+".json",destination+"/index.js")),"Missing relative archive dependency: "+destination)
        for member,data in merged.items():
            path=root/member;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
        subprocess.run(["node",str(ROOT/"test_stage2.cjs"),tmp],check=True)
        for path,raw in assets.items():
            target=root/(Path(path).stem+".mjs");target.write_bytes(raw)
            subprocess.run(["node","--check",str(target)],check=True)

def hosting_assets(token):
    staff="/coaches/competition-schedule/competition-schedule.js"
    member="/assets/js/competition-events.js"
    assets=patch_hosting(prior.public_bytes(prior.ORIGINS[0],staff),prior.public_bytes(prior.ORIGINS[0],member))
    need(set(assets)==set(POLICY_PINS["candidateHosting"]) and all(sha(v)==POLICY_PINS["candidateHosting"][k] for k,v in assets.items()),"Unreviewed candidate Hosting bytes")
    return {k.removeprefix("public"):v for k,v in assets.items()}

def pinned_candidate(candidate):
    checkout=Path(candidate).resolve()
    need(subprocess.check_output(["git","-C",str(checkout),"rev-parse","HEAD"],text=True).strip()==PINS["candidate"],"Reviewed candidate checkout changed")
    expected=checkout/"scripts/production/competition-stage2"
    for filename in ("patch_stage2.py","stage2-pins.json","competitionAudience.js","competitionAudienceService.js","audienceEditor.js","test_stage2.cjs"):
        need((expected/filename).read_bytes()==(ROOT/filename).read_bytes(),"Reviewed Stage 2 file drift: "+filename)

def run(candidate):
    guard(os.environ)
    pinned_candidate(candidate)
    credential=json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_text())
    need(credential.get("type")=="service_account" and credential.get("project_id")==PROJECT and credential.get("client_email")==prior.PRINCIPAL,"Wrong protected production credential")
    token=subprocess.check_output(["gcloud","auth","print-access-token","--quiet"],text=True).strip()
    need(bool(token),"Missing protected token")
    note("READ_ONLY_PREFLIGHT_STARTED",rollbackHosting=PINS["version"])
    rules=checked("live production Firestore private audience deny",verify_live_rules,token,PROJECT,OP)
    note("PRIVATE_RULES_VERIFIED",ruleset=rules["ruleset"],sourceSha=rules["sourceSha"])
    files,config=checked("prior Hosting baseline",host_baseline,token);assets=hosting_assets(token)
    states={}; archives={}; proposed={}
    for name in (*TARGETS,PRESERVED):
        states[name]=checked("callable configuration and IAM: "+name,snapshot,token,name)
        raw,_=checked("generation-pinned rollback archive: "+name,archived,token,name,states[name],PINS["functions"][name]);checked("unsigned-in denial: "+name,unsigned,name)
        if name in TARGETS:
            archives[name]=raw
    proposed=build_archives(archives)
    test_bundle(proposed,assets)
    scope_permissions(token,states)
    need(checked("final Hosting rollback recheck",host_baseline,token)==(files,config),"Hosting drift before writes")
    for n in (*TARGETS,PRESERVED):
        current=checked("final callable recheck: "+n,snapshot,token,n);need(current==states[n],"Production callable drift before writes")
    need(checked("recheck private rules before writes",verify_live_rules,token,PROJECT,OP)==rules,"Live rules changed before writes")
    note("PREFLIGHT_VERIFIED",functions={n:{"revision":PINS["functions"][n]["revision"],"source":PINS["functions"][n]["source"],"archiveSha":sha(archives[n]),"candidateSha":sha(proposed[n])} for n in TARGETS},hostingPaths=sorted(assets))
    for name in TARGETS:
        backup=cloud.upload(token,archives[name]);need(backup.get("bucket")==cloud.BUCKET and backup.get("object"),"Unexpected rollback upload")
        note("ROLLBACK_SOURCE_STAGED",function=name,storageSource=backup)
    version,expected=prepare_host(token,files,config,assets)
    # Member reads must support private audiences before the writer can become active.
    updated={}
    for n in ("listMyCompetitionEvents","listCompetitionEvents","upsertCompetitionEvent"):
        need(verify_live_rules(token,PROJECT,OP)==rules,"Live rules changed before Function patch")
        updated[n]=update_source(token,n,proposed[n],states[n])
    def verify_functions():
        for n in TARGETS:
            current=snapshot(token,n);raw,_=archived(token,n,current)
            need(current==updated[n] and sha(raw)==sha(proposed[n]),"Updated production callable drift")
            unsigned(n)
        need(snapshot(token,PRESERVED)==states[PRESERVED],"Preserved publication tool changed")
        archived(token,PRESERVED,states[PRESERVED],PINS["functions"][PRESERVED])
    verify_functions();need(verify_live_rules(token,PROJECT,OP)==rules,"Live rules changed before publication");need(host.latest(token)==BASE and host.inventory(token,version)==expected,"Hosting changed before publication")
    note("HOSTING_PUBLISH_REQUEST",version=version)
    reply=host.post_host(token,host.CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    rid,actual=host.live_identity(reply);need(actual==version,"Unexpected live Hosting publication")
    note("HOSTING_PUBLISHED",release=rid,version=actual)
    host.reconcile(token,BASE,rid,version)
    for attempt in range(10):
        need(host.latest(token)==(rid,version) and host.inventory(token,version)==expected,"Published Hosting not exact")
        if all(prior.public_bytes(origin,p)==raw for p,raw in assets.items() for origin in prior.ORIGINS):break
        time.sleep(5)
    else:raise RuntimeError("Published public bytes unverified")
    verify_functions()
    need(verify_live_rules(token,PROJECT,OP)==rules,"Live rules changed after release")
    JOURNAL["status"]="PASS_STAGE2_AUDIENCE_PRODUCTION_CODE"
    note("PASS_STAGE2_AUDIENCE_PRODUCTION_CODE",hostingPaths=len(assets),realEventWrites=0,athleteWrites=0,privateAudienceWrites=0,signedInProductionAcceptance=False)

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--guard-only"]:guard(os.environ)
        else:
            need(len(sys.argv)==2,"Pass exact reviewed candidate checkout")
            run(sys.argv[1])
    except Exception as e:
        # Avoid printing provider responses, credentials or source URLs.
        print("STOP_NO_RETRY",str(e) if type(e) is RuntimeError else ("HTTP "+str(e.code) if isinstance(e,HTTPError) else type(e).__name__),flush=True)
        sys.exit(1)
