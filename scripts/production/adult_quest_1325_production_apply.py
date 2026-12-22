"""Protected Adult-only production deployment of the exact read-only receipt."""
import copy, gzip, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request
import adult_quest_1325_production_preflight as review
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as hosting
import leaderboard_1092_create as cloud

require,sha,digest=review.require,review.sha,review.digest
PROJECT,NUMBER,PARENT=review.PROJECT,review.NUMBER,review.PARENT
RECEIPT="68750bd91220207f8ea041b4b003db0a75b54939b4f1a59312ccf6849bc3bfec"
APPROVAL="APPROVE_ADULT_1325_EXACT_PRODUCTION_RELEASE"
OUT=Path("adult-production-apply-journal.json")
ORDER=("getAthleteSkillsSummary","collectedAthleteAwards","promoteTier")
ARCHIVES={
 "getAthleteSkillsSummary":("ea74cfef1ff92c9b3cbe529f1043124d875e02633ebce4f8f9bae86e2cfa85f9","5139ddba386e34516cb4d7cb53b0a860a3aa38466e41b0130bebd32040fb932a"),
 "collectedAthleteAwards":("460bcac3eab49e6e7629f7f2c854126be485c3ec957ce559a4de787a1eacd0a3","e0beec0e48fd31d5e549e9b7889acecc1a0217c8d2585d9b0e0fd72e7eca74d1"),
 "promoteTier":("5f59b26296bfc01104f35773a6a28510fa9e5d5e11e46ba78bc48e4a5f73b0b5","ea001f021ffdbe630da6f3d3d929a1d9a799883238c4603f3bc36bfd78761188"),
}
CHANGED=set(review.pre.PLAN["changed"])|{"/assets/js/athlete-teen-nutrition-plan.js","/assets/js/teen-nutrition-plan-pane.js"}
journal={"project":PROJECT,"target":review.TARGET,"reviewedReceipt":RECEIPT,"priorHosting":review.VERSION,"events":[]}

def event(stage,**fields):
    journal["events"].append({"stage":stage,**fields});OUT.write_text(json.dumps(journal,indent=2,sort_keys=True))
    print(json.dumps({"stage":stage,**fields},sort_keys=True),flush=True)

def guard(env):
    review.guard(env)
    require(env.get("RELEASE_OPERATION")=="apply" and env.get("REVIEWED_RECEIPT")==RECEIPT and env.get("RELEASE_APPROVAL")==APPROVAL,"Exact reviewed production apply approval required")

def validate_payloads(receipt,payloads):
    require(receipt["receiptSha256"]==RECEIPT and receipt["status"]=="PASS_PRODUCTION_READONLY_PREPARATION" and not receipt["blockers"],
            "Live state no longer matches the approved receipt")
    require(len(CHANGED)==28 and set(receipt["hosting"]["changedPaths"])==CHANGED,
            "Hosting scope differs from reviewed 28 changes")
    h=payloads["hosting"]
    require(set(h["assets"])==CHANGED and digest(h["base"])==receipt["hosting"]["priorInventory"] and digest(h["target"])==receipt["hosting"]["proposedInventory"],
            "Hosting payload differs from reviewed inventory")
    require(set(payloads)==set(ORDER)|{"hosting"},"Unexpected archive payloads")
    for name in ORDER:
        entry=receipt["functions"][name]; old,new=payloads[name]["prior"],payloads[name]["candidate"]
        require(entry["rollbackVerified"] and entry["customBuildScriptsDisabled"] and entry["runtime"]=="nodejs22" and
                (sha(old),sha(new))==ARCHIVES[name] and entry["archiveSha256"]==sha(old) and entry["proposedArchiveSha256"]==sha(new),
                "Function archive/build differs: "+name)
        a,b=review.full.unpack(old),review.full.unpack(new)
        require(set(a)==set(b) and {k for k in a if a[k]!=b[k]}==set(entry["changedMembers"]),
                "Unreviewed archive member change: "+name)

def permissions(token):
    wanted={"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet","cloudfunctions.functions.sourceCodeSet",
            "cloudfunctions.operations.get","run.services.get","firebasehosting.sites.get","firebasehosting.sites.update"}
    got=read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(wanted))
    require(wanted<=set(got.get("permissions",[])),"Existing protected identity lacks required permissions; no grants")
    account=read.request(token,read.account_resource(review.RUNTIME)+":testIamPermissions",("iam.serviceAccounts.actAs",))
    require("iam.serviceAccounts.actAs" in account.get("permissions",[]),"Existing runtime actAs not verified")

def operation_name(op):
    require(isinstance(op,str) and re.fullmatch(r"projects/(?:"+PROJECT+"|"+NUMBER+r")/locations/us-central1/operations/[A-Za-z0-9_-]+",op),"Unexpected operation name")
    return op

def fetch_state(token,name):
    require(name in ORDER,"Unexpected Function")
    path=PARENT+"/functions/"+name; rp=PARENT+"/services/"+name.lower()
    row=review.get(review.pre.CF+path,token); run=review.get(review.pre.RUN+rp,token)
    fi=review.get(review.pre.CF+path+":getIamPolicy",token); ri=review.get(review.pre.RUN+rp+":getIamPolicy",token)
    require(row.get("name") in (path,path.replace(PROJECT,NUMBER,1)) and row.get("state")=="ACTIVE" and row.get("environment")=="GEN_2" and
            row["buildConfig"].get("entryPoint")==name and row["buildConfig"].get("runtime")=="nodejs22" and
            row["serviceConfig"].get("serviceAccountEmail")==review.RUNTIME,"Wrong or unhealthy Function: "+name)
    require(run.get("name") in (rp,rp.replace(PROJECT,NUMBER,1)) and run.get("uid") and run.get("latestReadyRevision")==run.get("latestCreatedRevision")
            and run.get("reconciling") is not True and run.get("terminalCondition",{}).get("state")=="CONDITION_SUCCEEDED","Cloud Run not ready: "+name)
    return row,run,fi,ri

def stable_state(state):
    row,run,fi,ri=state
    b=copy.deepcopy(row["buildConfig"]);s=copy.deepcopy(row["serviceConfig"])
    for k in ("build","source","sourceProvenance","sourceToken"): b.pop(k,None)
    s.pop("revision",None)
    # Preserve account, runtime/build configuration, ingress, invocation and IAM
    # without confusing revision/image/build identifiers with configuration drift.
    return {"build":b,"service":s,"runUid":run["uid"],"ingress":run.get("ingress"),
        "invokerIamDisabled":run.get("invokerIamDisabled",False),
        "runtimeAccount":run.get("template",{}).get("serviceAccount"),
        "functionIam":{k:v for k,v in fi.items() if k!="etag"},
        "runIam":{k:v for k,v in ri.items() if k!="etag"}}

def source_state(token,name,state,expected):
    row=state[0];b=row["buildConfig"];loc=b["sourceProvenance"]["resolvedStorageSource"]
    gen=str(loc.get("generation",""));key=loc.get("object","");bucket=loc.get("bucket","")
    require(bucket=="gcf-v2-sources-"+NUMBER+"-us-central1" and key==name+"/function-source.zip" and re.fullmatch(r"[0-9]{1,20}",gen),
            "Unverified source locator")
    raw=review.read_archive(token,PARENT+"/functions/"+name,bucket,key,gen)
    require(sha(raw)==expected,"Active source differs from verified archive: "+name)
    return {"revision":row["serviceConfig"]["revision"],"generation":gen,"sourceSha256":expected}

def anonymous(name):
    url="https://us-central1-"+PROJECT+".cloudfunctions.net/"+name
    body=json.dumps({"data":{"athleteId":"Q2M_RELEASE_AUTH_CHECK","uid":"Q2M_RELEASE_AUTH_CHECK","action":"read","discipline":"mma"}}).encode()
    try:
        with review.pre.OPENER.open(Request(url,data=body,headers={"Content-Type":"application/json"},method="POST"),timeout=30):
            raise RuntimeError("Signed-out callable unexpectedly accepted: "+name)
    except HTTPError as e:
        raw=e.read(16385)
        try:status=json.loads(raw).get("error",{}).get("status")
        except Exception:status=None
        require(e.code in (401,403),"Unexpected anonymous response: "+name)
        if name!="promoteTier":require(e.code==401 and status=="UNAUTHENTICATED","Callable application auth not verified: "+name)
        return {"http":e.code,"status":status}

def prior_host_identity():
    # The shared Hosting helper returns the numeric release ID, not resource path.
    return hosting.live_identity({"name":review.RELEASE,"version":{"name":review.VERSION}})

def current_host(token):
    require(hosting.latest(token)==prior_host_identity(),"Live Hosting changed before release")

def stage_host(token,receipt,payload):
    current_host(token);config=review.get(review.pre.HOST+review.VERSION,token)["config"]
    require(digest(config)==receipt["hosting"]["configDigest"] and hosting.inventory(token,review.VERSION)==payload["base"],"Production rollback Hosting drift")
    version=hosting.post_host(token,hosting.SITE+"/versions",{"config":config})["name"]
    require(hosting.VERSION_PATTERN.fullmatch(version) and version!=review.VERSION,"Unexpected Hosting candidate")
    event("INACTIVE_HOSTING_CANDIDATE",version=version,rollback=review.VERSION)
    blobs={}
    for p,raw in payload["assets"].items():
        if raw is not None:
            zipped=gzip.compress(raw,compresslevel=9,mtime=0); h=sha(zipped)
            require(payload["target"][p]==h,"Candidate gzip digest mismatch");blobs[h]=zipped
    entries=sorted(payload["target"].items());needed=set()
    for i in range(0,len(entries),900):
        rsp=hosting.post_host(token,version+":populateFiles",{"files":dict(entries[i:i+900])})
        more=set(rsp.get("uploadRequiredHashes",[]))
        require(more<=blobs.keys() and (not more or rsp.get("uploadUrl")==hosting.UPLOAD+version+"/files"),"Unrelated Hosting upload requested")
        needed.update(more)
    for h in sorted(needed):hosting.upload(token,version,h,blobs[h])
    final=hosting.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(final.get("name")==version and final.get("status")=="FINALIZED" and final.get("config")==config and hosting.inventory(token,version)==payload["target"],"Inactive Hosting inventory/config mismatch")
    current_host(token);event("INACTIVE_HOSTING_VERIFIED",version=version,inventory=digest(payload["target"]))
    return version

def patch_function(token,name,archive,expected_prior):
    require(name in ORDER,"Unexpected Function update")
    storage=cloud.upload(token,archive)
    event("SOURCE_STAGED",function=name,archiveSha256=sha(archive))
    # upload slot is scoped to the existing production functions upload bucket.
    require(storage.get("bucket")==cloud.BUCKET,"Unexpected production upload bucket")
    require(set(storage)<= {"bucket","object","generation"} and isinstance(storage.get("object"),str) and
            re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_./-]+",storage["object"]) and not any(x in ("",".","..") for x in storage["object"].split("/")),"Invalid upload source")
    path=PARENT+"/functions/"+name
    current_host(token)
    require(review.source_identity(token,name)==expected_prior,"Function changed between source upload and patch")
    body=json.dumps({"name":path,"buildConfig":{"source":{"storageSource":storage}}}).encode()
    event("FUNCTION_UPDATE_ATTEMPT",function=name,expectedArchive=sha(archive))
    with review.pre.OPENER.open(Request(review.pre.CF+path+"?updateMask=buildConfig.source",data=body,method="PATCH",headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}),timeout=60) as r:
        op=operation_name(json.load(r).get("name"))
    event("FUNCTION_UPDATE_SUBMITTED",function=name,operation=op)
    for _ in range(120):
        result=review.get(review.pre.CF+op,token)
        require(operation_name(result["name"]).split("/")[-1]==op.split("/")[-1],"Wrong operation response")
        if result.get("done"):
            require(not result.get("error") and result.get("response",{}).get("name") in (path,path.replace(PROJECT,NUMBER,1)),"Function operation failed; STOP_NO_RETRY")
            return result["response"]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
        time.sleep(5)
    raise RuntimeError("Function update unresolved; STOP_NO_RETRY")

def publish(token,version,payload,receipt):
    current_host(token)
    event("HOSTING_PUBLISH_ATTEMPT",version=version,rollback=review.VERSION)
    row=hosting.post_host(token,hosting.CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    rid,v=hosting.live_identity(row)
    require(v==version,"Unexpected Hosting publish result")
    event("HOSTING_PUBLISHED",release=rid,version=v)
    hosting.reconcile(token,prior_host_identity(),rid,version)
    require(hosting.latest(token)==(rid,version) and hosting.inventory(token,version)==payload["target"],"Published Hosting inventory mismatch")
    expected={x["path"]:x["observed"][0] for x in receipt["hosting"]["comparisons"]}
    for p,raw in payload["assets"].items():expected[p]=sha(raw) if raw is not None else None
    for attempt in range(6):
        good=True
        for p,h in expected.items():
            for o in review.ORIGINS:
                raw=review.public_bytes(o,p)
                if (sha(raw) if raw is not None else None)!=h:good=False
        if good:break
        require(hosting.latest(token)==(rid,version),"Concurrent live Hosting change")
        if attempt==5:raise RuntimeError("Published bytes not verified; inspect journal")
        time.sleep(4)
    return rid,v

def apply():
    guard(os.environ)
    payloads={};receipt,token=review.preflight(payloads)
    validate_payloads(receipt,payloads);permissions(token)
    baselines={}; auth={}
    for name in ORDER:
        item=receipt["functions"][name]
        identity=review.source_identity(token,name)
        require(identity=={k:item[k] for k in identity},"Production callable drift")
        a=fetch_state(token,name);baselines[name]=a
        source_state(token,name,a,ARCHIVES[name][0]);auth[name]=anonymous(name)
    event("REVIEWED_BASELINE_VERIFIED",receipt=RECEIPT,hosting=review.VERSION,rollback={n:{"revision":receipt["functions"][n]["revision"],"generation":receipt["functions"][n]["generation"],"sourceSha256":ARCHIVES[n][0]} for n in ORDER})
    # Stage verified rollback bytes in the existing private Functions upload bucket.
    # Never upload source archives to GitHub (repository is public).
    for name in ORDER:
        current_host(token)
        rollback=cloud.upload(token,payloads[name]["prior"])
        require(rollback.get("bucket")==cloud.BUCKET and rollback.get("object"),"Unexpected rollback upload locator")
        event("ROLLBACK_SOURCE_STAGED",function=name,storageSource=rollback,sourceSha256=ARCHIVES[name][0])
    version=stage_host(token,receipt,payloads["hosting"])
    updated={}
    for name in ORDER:
        current_host(token); old=fetch_state(token,name)
        require(stable_state(old)==stable_state(baselines[name]) and source_state(token,name,old,ARCHIVES[name][0])["generation"]==receipt["functions"][name]["generation"],"Function drift before update: "+name)
        resolved=patch_function(token,name,payloads[name]["candidate"],review.source_identity(token,name))
        new=fetch_state(token,name)
        require(new[0]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]==resolved,"Operation source differs from live state")
        require(stable_state(new)==stable_state(baselines[name]),"Function non-source configuration changed: "+name)
        require(anonymous(name)==auth[name],"Anonymous authorization changed: "+name)
        updated[name]=source_state(token,name,new,ARCHIVES[name][1])
        event("FUNCTION_SOURCE_VERIFIED",function=name,**updated[name])
    for n in ORDER:
        now=fetch_state(token,n)
        require(stable_state(now)==stable_state(baselines[n]) and source_state(token,n,now,ARCHIVES[n][1])==updated[n],"Callable drift before publish")
    rid,v=publish(token,version,payloads["hosting"],receipt)
    for n in ORDER:
        now=fetch_state(token,n)
        require(stable_state(now)==stable_state(baselines[n]) and source_state(token,n,now,ARCHIVES[n][1])==updated[n] and anonymous(n)==auth[n],"Callable verification after publish failed")
    require(hosting.latest(token)==(rid,v),"Hosting moved after verification")
    event("PASS_ADULT_1325_PRODUCTION",release=rid,version=v,functions=updated,hostingPaths=len(CHANGED),signedInProductionAcceptance=False,athleteRecordsWritten=False)

if __name__=="__main__":
    try:
        if sys.argv[1:]==["verify"]:
            require(len(CHANGED)==28 and set(ARCHIVES)==set(ORDER) and all(re.fullmatch(r"[a-f0-9]{64}",h) for p in ARCHIVES.values() for h in p),"Unexpected release scope")
            require(operation_name("projects/"+PROJECT+"/locations/us-central1/operations/test").endswith("/test"),"operation guard")
            require(prior_host_identity()==("1797928520054000",review.VERSION),"Hosting release identity normalization")
            require(hosting.live_identity({"name":"sites/sandman-main/releases/1797928520054000","version":{"name":review.VERSION}})==prior_host_identity(),"Hosting ID alias normalization")
            print("PASS: offline exact Adult production release scope and Hosting release identity normalization")
        else:
            require(sys.argv[1:]==["apply"],"Unexpected mode")
            apply()
    except Exception as e:
        # No blind retries, no automatic rollback of an unsettled operation.
        # The journal is always retained; rollback generations are pinned.
        event("STOP_NO_RETRY",reason=review.safe(e),note="Inspect exact journal and live revisions before any recovery.")
        sys.exit(1)
