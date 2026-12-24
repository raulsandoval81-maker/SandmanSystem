"""Exact owner-run communications #1374 release. No IAM grants or data writes.
Protected GitHub approval and immutable package/receipt required. Stop on any drift.
"""
import argparse, base64, copy, gzip, hashlib, io, json, os, re, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, unquote, urlsplit
from urllib.request import Request

import preflight as pf

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
REPO="raulsandoval81-maker/SandmanSystem"
OPERATOR="raulsandoval81@gmail.com"
APPROVAL="APPROVE_COMMUNICATIONS_1374_OWNER_EXECUTION"
GATE_JOB="communications-1374-owner-execution-approval"
WORKFLOW=".github/workflows/competition-disciplines-production.yml"
PROJECT=pf.PROJECT
NUMBER=pf.NUMBER
PARENT=pf.PARENT
ACCOUNT=NUMBER+"-compute@developer.gserviceaccount.com"
BUILD_ACCOUNT=f"projects/{PROJECT}/serviceAccounts/{ACCOUNT}"
TARGETS=("quickMessages","bulletin","safetyReports","getParentInbox","markParentInboxRead")
NEW=set(TARGETS[:3])
EXISTING=set(TARGETS[3:])
CHANNEL="sites/sandman-main/channels/live"
OLD=pf.PLAN["hosting"]
OLD_RULE=pf.PLAN["rules"]["rollbackRuleset"]
RULE_RELEASE=f"projects/{PROJECT}/releases/cloud.firestore"
MISSING={"firebaserules.releases.update","firebaserules.rulesets.create","run.services.setIamPolicy"}
PACKAGE_ID=17789448602
PACKAGE_DIGEST="sha256:1f06adaf8e5e7f20d5f7cb1518eca770f4d281c7805240b1078bc0738a634cdd"
PUBLISHER_RUN=51669357458
PUBLISHER_ID=17802851294
PUBLISHER_DIGEST="sha256:c64d10f507ff3e42ad8193929e210542d2002044608b6896ac80d255657e89fb"
PUBLISHER_HEAD="902ef39273def28ebe5a4249f2c95b8aad91c1f3"
REQ=pf.require
SHA=pf.sha
DIGEST=pf.digest
JOURNAL=None
ALLOW_HOSTS={"cloudfunctions.googleapis.com","run.googleapis.com","firebaserules.googleapis.com","firebasehosting.googleapis.com","upload-firebasehosting.googleapis.com","cloudresourcemanager.googleapis.com","iam.googleapis.com","cloudbuild.googleapis.com"}

def cmd(*a):
    return subprocess.check_output(a,text=True).strip()

def gh(path):
    return json.loads(cmd("gh","api",f"repos/{REPO}/{path}"))

def verify_publisher(receipt,package_digest):
    REQ(receipt["status"]=="STOP_PUBLISHER_PERMISSIONS" and receipt["deploymentAuthorized"] is False and receipt["safeguardingActivation"] is False,"Unexpected publisher receipt")
    REQ(set(receipt["missingPermissions"])==MISSING and set(receipt["ownerChecksRequired"])=={"safeguardingDisabled","parentInboxIndexReady"},"Unexpected owner work")
    REQ(receipt["project"]==PROJECT and receipt["hostingVersion"]==OLD["version"] and receipt["ruleset"]==OLD_RULE,"Publisher baseline differs")
    REQ(receipt["artifactId"]==PACKAGE_ID and receipt["artifactDigest"]==PACKAGE_DIGEST and receipt["packageReceiptSha256"]==package_digest,"Publisher package differs")
    REQ(set(receipt["functions"])==set(TARGETS) and all(receipt["functions"][n]=={"absent":True} for n in NEW),"Publisher scope differs")

def verify_approval(run_id,head):
    REQ(re.fullmatch(r"[0-9]+",run_id) and re.fullmatch(r"[a-f0-9]{40}",head),"Invalid run or head")
    run=gh("actions/runs/"+run_id)
    REQ(run["path"]==WORKFLOW and run["event"]=="workflow_dispatch" and run["run_attempt"]==1 and run["head_branch"]=="main" and run["head_sha"]==head and run["repository"]["full_name"]==REPO and run["status"]=="completed" and run["conclusion"]=="success","Protected owner approval not successful")
    REQ(gh("git/ref/heads/main")["object"]["sha"]==head,"Main moved after approval; stop")
    jobs=gh("actions/runs/"+run_id+"/attempts/1/jobs")["jobs"]
    active=[j for j in jobs if j.get("name")==GATE_JOB]
    REQ(len(active)==1 and active[0]["conclusion"]=="success" and any(s["name"]=="Seal exact owner release" and s["conclusion"]=="success" for s in active[0]["steps"]),"Protected approval step absent")
    REQ(json.loads((ROOT/"owner-approval.json").read_text())=={"runId":run_id,"head":head,"approval":APPROVAL,"project":PROJECT,"packageId":PACKAGE_ID,"publisherId":PUBLISHER_ID,"safeguardingActivation":False},"Owner approval receipt differs")
    # Verify every executable kit file and manifest against the exact approved main tree.
    names=["scripts/production/communications-1374/"+p for p in ("owner_release.py","preflight.py","baseline.json")]
    names += ["scripts/production/adult_quest_1325_production_preflight.py","scripts/staging/adult_quest_1325_preflight.py","scripts/staging/adult_quest_1325_preflight.json","scripts/staging/adult_quest_full_staging.py"]
    for path in names:
        row=gh("contents/"+path+"?ref="+head)
        REQ(row["encoding"]=="base64" and (ROOT/path).read_bytes()==base64.b64decode(row["content"]),"Approved kit source differs: "+path)
    for id_,digest,expected_run,expected_head in ((PACKAGE_ID,PACKAGE_DIGEST,51638199955,"e0645cea83ccf103ee4e97a918c30af2d54f1b4b"),(PUBLISHER_ID,PUBLISHER_DIGEST,PUBLISHER_RUN,PUBLISHER_HEAD)):
        a=gh("actions/artifacts/"+str(id_))
        REQ(not a["expired"] and a["digest"]==digest and a["workflow_run"]["id"]==expected_run and a["workflow_run"]["head_sha"]==expected_head,"Pinned artifact changed")

def verify_artifact_bytes(id_,digest,directory):
    raw=subprocess.check_output(["gh","api",f"repos/{REPO}/actions/artifacts/{id_}/zip"])
    REQ("sha256:"+SHA(raw)==digest,"Artifact ZIP digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=[i.filename for i in z.infolist() if not i.is_dir()]
        REQ(len(names)==len(set(names)) and all(not p.startswith("/") and ".." not in Path(p).parts for p in names),"Unsafe artifact archive")
        files={p.relative_to(directory).as_posix() for p in directory.rglob("*") if p.is_file()}
        REQ(files==set(names),"Artifact file set differs")
        REQ(all((directory/p).read_bytes()==z.read(p) for p in names),"Artifact file content differs")

def token():
    REQ(not any(k.startswith("CLOUDSDK_AUTH_") and v for k,v in os.environ.items()),"Credential override configured")
    for key in ("auth/impersonate_service_account","auth/credential_file_override","auth/access_token_file","auth/disable_credentials"):
        REQ(cmd("gcloud","config","get-value",key) in ("","(unset)","False","false"),"Credential override configured")
    REQ(cmd("gcloud","auth","list","--filter=status:ACTIVE","--format=value(account)")==OPERATOR,"Use signed-in owner")
    return cmd("gcloud","auth","print-access-token","--account",OPERATOR)

def note(stage,**kw):
    row={"stage":stage,**kw}
    print(json.dumps(row,sort_keys=True),flush=True)
    if JOURNAL is not None:
        with JOURNAL.open("a") as f:
            f.write(json.dumps(row,sort_keys=True)+"\n")
            f.flush()
            os.fsync(f.fileno())

def api(t,url,method="GET",body=None):
    p=urlsplit(url)
    REQ(p.scheme=="https" and p.netloc in ALLOW_HOSTS and not p.fragment,"Unexpected API")
    binary=isinstance(body,bytes)
    headers={"Authorization":"Bearer "+t}
    if body is not None:headers["Content-Type"]="application/octet-stream" if binary else "application/json"
    data=body if binary else json.dumps(body).encode() if body is not None else None
    try:
        with pf.OP.open(Request(url,data=data,headers=headers,method=method),timeout=90) as r:
            raw=r.read(25_000_001)
            REQ(len(raw)<=25_000_000,"Unexpected response size")
            return json.loads(raw) if raw and not binary else {}
    except HTTPError as e:
        raise RuntimeError(f"{method} {p.netloc} HTTP {e.code}; stop, no retry") from None

def pointers(t):
    r=api(t,pf.HOST+CHANNEL+"/releases?pageSize=1")["releases"][0]
    rules=api(t,pf.RULES+RULE_RELEASE)["rulesetName"]
    return r["name"],r["version"]["name"],rules

def unchanged(t):
    REQ(pointers(t)==(OLD["release"],OLD["version"],OLD_RULE),"Live release moved; stop")

def safe_disabled(t):
    r=pf.j(pf.DB+"/documents:runQuery",t,body={"structuredQuery":{"from":[{"collectionId":"safeguardingRoutes"}],"where":{"fieldFilter":{"field":{"fieldPath":"enabled"},"op":"EQUAL","value":{"booleanValue":True}}},"select":{"fields":[{"fieldPath":"enabled"}]},"limit":1}})
    REQ(not any("document" in x for x in r),"Safeguarding enabled; stop")

def snapshot(t,n):
    REQ(n in TARGETS,"Unexpected target")
    path=PARENT+"/functions/"+n
    r=api(t,pf.CF+path); b=r["buildConfig"]; s=r["serviceConfig"]
    REQ(r["name"] in {path,path.replace(PROJECT,NUMBER,1)} and r["state"]=="ACTIVE" and r["environment"]=="GEN_2" and b["entryPoint"]==n and b["runtime"]=="nodejs22","Unexpected Function: "+n)
    service=s["service"]
    expected=PARENT+"/services/"+n.lower()
    REQ(service in {expected,expected.replace(PROJECT,NUMBER,1)},"Unexpected Cloud Run service")
    run=api(t,pf.RUN+service)
    REQ(not run.get("reconciling") and run.get("latestReadyRevision","").rsplit("/",1)[-1]==s["revision"] and any(x.get("percent")==100 and x.get("revision","").rsplit("/",1)[-1]==s["revision"] for x in run.get("trafficStatuses",[])),"Function traffic not ready: "+n)
    return r,run,api(t,pf.CF+path+":getIamPolicy"),api(t,pf.RUN+service+":getIamPolicy")

def stable(state):
    r,run,fi,ri=state
    b=copy.deepcopy(r["buildConfig"]);s=copy.deepcopy(r["serviceConfig"])
    for k in ("build","source","sourceProvenance","sourceToken"):b.pop(k,None)
    s.pop("revision",None)
    return {"build":b,"service":s,"labels":r.get("labels",{}),"runUid":run["uid"],"ingress":run.get("ingress"),"invokerDisabled":run.get("invokerIamDisabled",False),"runtimeAccount":run.get("template",{}).get("serviceAccount"),"functionIam":{k:v for k,v in fi.items() if k!="etag"},"runIam":{k:v for k,v in ri.items() if k!="etag"}}

def archive(t,n,state,expected):
    from adult_quest_1325_production_preflight import read_archive
    s=state[0]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    REQ(s["bucket"]==f"gcf-v2-sources-{NUMBER}-us-central1" and s["object"]==n+"/function-source.zip" and re.fullmatch("[0-9]{1,20}",str(s["generation"])),"Invalid archive locator")
    raw=read_archive(t,PARENT+"/functions/"+n,s["bucket"],s["object"],str(s["generation"]))
    REQ(SHA(raw)==expected,"Function archive mismatch: "+n)
    return raw,s

def upload(t,raw):
    r=api(t,pf.CF+PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    src=r["storageSource"];url=r["uploadUrl"];p=urlsplit(url)
    REQ(src["bucket"]==f"gcf-v2-uploads-{NUMBER}.us-central1.cloudfunctions.appspot.com" and re.fullmatch(r"[\w./-]+",src["object"]) and ".." not in src["object"].split("/") and p.scheme=="https" and p.netloc=="storage.googleapis.com" and unquote(p.path)=="/"+src["bucket"]+"/"+src["object"] and not p.fragment,"Unverified upload URL")
    with pf.OP.open(Request(url,data=raw,headers={"Content-Type":"application/zip"},method="PUT"),timeout=90) as response:
        REQ(response.status in (200,201,204),"Source upload failed")
    return src

def wait_operation(t,op,n):
    REQ(any(re.fullmatch(re.escape(parent)+r"/operations/[A-Za-z0-9_-]+",op) for parent in (PARENT,PARENT.replace(PROJECT,NUMBER,1))),"Unexpected operation")
    note("FUNCTION_OPERATION",function=n,operation=op)
    for _ in range(150):
        state=api(t,pf.CF+op)
        if state.get("done"):
            REQ("error" not in state and state.get("response",{}).get("name") in {PARENT+"/functions/"+n,PARENT.replace(PROJECT,NUMBER,1)+"/functions/"+n},"Function operation failed; stop")
            return
        time.sleep(4)
    raise RuntimeError("Function operation still pending; stop")

def public_denial(n):
    code,status=(403,"PERMISSION_DENIED") if n in {"bulletin","safetyReports"} else (401,"UNAUTHENTICATED")
    url=f"https://us-central1-{PROJECT}.cloudfunctions.net/{n}"
    try:
        with pf.OP.open(Request(url,data=b'{"data":{}}',headers={"Content-Type":"application/json"},method="POST"),timeout=40):
            raise RuntimeError("Signed-out request unexpectedly succeeded: "+n)
    except HTTPError as e:
        REQ(e.code==code and json.loads(e.read(16385)).get("error",{}).get("status")==status,"Application authentication not verified: "+n)

def host_overlay(base,assets):
    REQ(set(assets)==set(OLD["paths"]) and len(assets)==36,"Unexpected Hosting targets")
    expected=dict(base);blobs={}
    for path,raw in assets.items():
        REQ((path in base)==(OLD["paths"][path]["priorGitBlob"] is not None),"Hosting path existence differs")
        REQ(pf.blob(raw)==OLD["paths"][path]["sourceGitBlob"],"Unexpected Hosting contents")
        compressed=gzip.compress(raw,compresslevel=9,mtime=0);h=SHA(compressed)
        expected[path]=h;blobs[h]=compressed
    REQ(len(expected)==len(base)+8 and all(expected[p]==h for p,h in base.items() if p not in assets),"Unrelated Hosting change")
    return expected,blobs

def host_inventory(t,version):
    rows=pf.pages(pf.HOST+version+"/files",t,"files")
    result={x["path"]:x["hash"] for x in rows}
    REQ(len(rows)==len(result),"Duplicate Hosting inventory paths")
    return result

def prepare_host(t,assets):
    unchanged(t)
    config=api(t,pf.HOST+OLD["version"])["config"]
    base=host_inventory(t,OLD["version"])
    REQ(DIGEST(base)==OLD["inventoryDigest"] and DIGEST(config)==OLD["configDigest"],"Hosting rollback differs")
    expected,blobs=host_overlay(base,assets)
    version=api(t,pf.HOST+"sites/sandman-main/versions","POST",{"config":config})["name"]
    REQ(re.fullmatch(r"sites/sandman-main/versions/[A-Za-z0-9_-]+",version) and version!=OLD["version"],"Unexpected candidate version")
    note("INACTIVE_HOSTING_CREATED",version=version,rollback=OLD["version"])
    needed=set();rows=sorted(expected.items())
    for i in range(0,len(rows),900):
        r=api(t,pf.HOST+version+":populateFiles","POST",{"files":dict(rows[i:i+900])})
        batch=set(r.get("uploadRequiredHashes",[]));REQ(batch<=set(blobs) and (not batch or r["uploadUrl"].rstrip("/")=="https://upload-firebasehosting.googleapis.com/upload/"+version+"/files"),"Unexpected Hosting upload")
        needed |= batch
    for h in sorted(needed):
        api(t,"https://upload-firebasehosting.googleapis.com/upload/"+version+"/files/"+h,"POST",blobs[h])
    r=api(t,pf.HOST+version+"?update_mask=status","PATCH",{"status":"FINALIZED"})
    REQ(r["status"]=="FINALIZED" and api(t,pf.HOST+version)["config"]==config and host_inventory(t,version)==expected,"Inactive Hosting version differs")
    note("INACTIVE_HOSTING_VERIFIED",version=version,manifest=DIGEST(expected))
    return version,expected

def prepare_rules(t,raw):
    unchanged(t)
    REQ(SHA(raw)==pf.PLAN["rules"]["reconciledSha256"],"Rules candidate differs")
    name=api(t,pf.RULES+f"projects/{PROJECT}/rulesets","POST",{"source":{"files":[{"name":"firestore.rules","content":raw.decode()}]}})["name"]
    REQ(re.fullmatch(r"projects/sandmandashboard/rulesets/[A-Za-z0-9_-]+",name) and name!=OLD_RULE,"Invalid staged ruleset")
    s=api(t,pf.RULES+name)["source"]["files"]
    REQ(len(s)==1 and s[0]["name"]=="firestore.rules" and SHA(s[0]["content"].encode())==SHA(raw),"Rules staged bytes differ")
    note("INACTIVE_RULESET_VERIFIED",ruleset=name,rollback=OLD_RULE)
    return name

def install(t,n,raw,before):
    unchanged(t);safe_disabled(t)
    path=PARENT+"/functions/"+n
    if n in EXISTING:
        REQ(snapshot(t,n)==before,"Existing callable moved: "+n)
    else:
        REQ(pf.j(pf.CF+path,t,allow404=True) is None,"New callable already exists: "+n)
    src=upload(t,raw)
    note("SOURCE_STAGED",function=n,archiveSha=SHA(raw))
    unchanged(t)
    if n in EXISTING:
        REQ(snapshot(t,n)==before,"Existing callable moved before patch")
        body={"name":path,"buildConfig":{"source":{"storageSource":src}}}
        note("FUNCTION_PATCH_REQUEST",function=n)
        op=api(t,pf.CF+path+"?updateMask=buildConfig.source","PATCH",body)["name"]
    else:
        REQ(pf.j(pf.CF+path,t,allow404=True) is None,"New callable appeared before create")
        body={"name":path,"environment":"GEN_2","buildConfig":{"runtime":"nodejs22","entryPoint":n,"serviceAccount":BUILD_ACCOUNT,"source":{"storageSource":src}},"serviceConfig":{"serviceAccountEmail":ACCOUNT,"availableMemory":"256Mi","availableCpu":"1","timeoutSeconds":60,"maxInstanceCount":20,"maxInstanceRequestConcurrency":80,"ingressSettings":"ALLOW_ALL"},"labels":{"sandman-communications":"1374","sandman-source-sha":pf.PLAN["reviewedApplication"]}}
        note("FUNCTION_CREATE_REQUEST",function=n)
        op=api(t,pf.CF+PARENT+"/functions?"+urlencode({"functionId":n}),"POST",body)["name"]
    wait_operation(t,op,n)
    state=snapshot(t,n)
    _,source=archive(t,n,state,SHA(raw))
    if n in EXISTING:
        REQ(stable(state)==stable(before) and state[0]["serviceConfig"]["revision"]!=before[0]["serviceConfig"]["revision"],"Existing configuration changed")
    else:
        r,run,fi,ri=state
        REQ(r["buildConfig"]["serviceAccount"].endswith("/serviceAccounts/"+ACCOUNT) and r["serviceConfig"]["serviceAccountEmail"]==ACCOUNT,"Unexpected runtime/build account")
        build=r["buildConfig"]["build"]
        REQ(re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/locations/us-central1/builds/[\w-]+",build),"Unexpected build path")
        b=api(t,"https://cloudbuild.googleapis.com/v1/"+build)
        REQ(b["status"]=="SUCCESS" and b["serviceAccount"].endswith("/serviceAccounts/"+ACCOUNT),"Unexpected build identity")
        # Only the three new callable transports. No IAM binding is granted.
        REQ(not any({"allUsers","allAuthenticatedUsers"} & set(x["members"]) for x in ri.get("bindings",[])),"Unexpected public IAM binding")
        note("ENABLE_APPLICATION_AUTH_TRANSPORT",function=n)
        cmd("gcloud","run","services","update",n.lower(),"--project",PROJECT,"--region","us-central1","--account",OPERATOR,"--no-invoker-iam-check","--quiet")
        state=snapshot(t,n)
        REQ(state[1].get("invokerIamDisabled") is True and not any({"allUsers","allAuthenticatedUsers"} & set(x["members"]) for x in state[3].get("bindings",[])),"Unexpected callable transport IAM")
        archive(t,n,state,SHA(raw))
    public_denial(n)
    note("FUNCTION_VERIFIED",function=n,revision=state[0]["serviceConfig"]["revision"],source=source,archiveSha=SHA(raw))
    return state

def function_inventory(t):
    rows=pf.pages(pf.CF+PARENT+"/functions",t,"functions",{"pageSize":100})
    names={}
    for x in rows:
        path=x["name"]
        REQ(any(path.startswith(p+"/functions/") for p in (PARENT,PARENT.replace(PROJECT,NUMBER,1))),"Unexpected Function inventory scope")
        n=path.rsplit("/",1)[-1]
        REQ(n not in names,"Duplicate Function inventory")
        names[n]=x.get("updateTime")
    return names

def verify_current(t,installed,prior_inventory,bundles):
    after=function_inventory(t)
    targets=set(TARGETS)
    REQ(set(after)==set(prior_inventory)|NEW,"Function inventory changed")
    REQ(all(after[k]==v for k,v in prior_inventory.items() if k not in targets),"Unrelated Function changed")
    for n,state in installed.items():
        now=snapshot(t,n)
        REQ(now==state,"Verified Function moved: "+n)
        archive(t,n,now,SHA(bundles[n])); public_denial(n)

def main(args):
    global JOURNAL
    REQ(args.approval==APPROVAL,"Exact owner execution approval required")
    verify_approval(args.run,args.head)
    pkg=ROOT/"package"
    verify_artifact_bytes(PACKAGE_ID,PACKAGE_DIGEST,pkg)
    verify_artifact_bytes(PUBLISHER_ID,PUBLISHER_DIGEST,ROOT/"publisher")
    digest=pf.verify_package(pkg)
    publisher=json.loads((ROOT/"publisher"/"communications-1374-readiness.json").read_text())
    verify_publisher(publisher,digest)
    t=token()
    before=pf.capture(t,owner=True)
    REQ(before["status"]=="PASS_READ_ONLY_BASELINE" and before["safeguardingDisabled"] is True and before["parentInboxIndexReady"] is True and not before["missingPermissions"],"Owner preflight not complete")
    REQ(before["functions"]==publisher["functions"] and before["functionCount"]==publisher["functionCount"],"Publisher rollback baseline moved")
    extra={"cloudbuild.builds.get","cloudbuild.builds.create"}
    got=pf.j(f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}:testIamPermissions",t,body={"permissions":sorted(extra)})
    REQ(extra<=set(got.get("permissions",[])),"Missing owner build permissions")
    identity=pf.j("https://iam.googleapis.com/v1/"+BUILD_ACCOUNT,t)
    REQ(identity["email"]==ACCOUNT and not identity.get("disabled",False),"Existing build identity unavailable")
    got=pf.j("https://iam.googleapis.com/v1/"+BUILD_ACCOUNT+":testIamPermissions",t,body={"permissions":["iam.serviceAccounts.actAs"]})
    REQ("iam.serviceAccounts.actAs" in got.get("permissions",[]),"Existing build identity actAs unavailable")
    prior_inventory=function_inventory(t)
    REQ(len(prior_inventory)==before["functionCount"],"Inventory count drift")
    states={n:snapshot(t,n) for n in EXISTING}
    for n,state in states.items():
        r=publisher["functions"][n]
        REQ([DIGEST(x) for x in state]==[r["functionDigest"],r["runDigest"],r["functionIamDigest"],r["runIamDigest"]],"Publisher callable config moved")
        public_denial(n)
    assets={p:(pkg/"hosting"/p[1:]).read_bytes() for p in pf.PLAN["hosting"]["paths"]}
    bundles={n:(pkg/(n+".zip")).read_bytes() for n in TARGETS}
    raw=(pkg/"candidate.firestore.rules").read_bytes()
    if not args.apply:
        note("OWNER_PREFLIGHT_PASSED_NO_WRITES")
        return
    # Exclusive journal guards against inadvertent repetition. Retain rollback bundles before mutation.
    JOURNAL=ROOT/"owner-release-journal.jsonl"
    with JOURNAL.open("x") as f:
        f.write(json.dumps({"stage":"OWNER_RELEASE_STARTED","run":args.run,"head":args.head,"rollbackHosting":OLD["version"],"rollbackRules":OLD_RULE,"safeguardingActivation":False})+"\n")
        f.flush();os.fsync(f.fileno())
    rollback=ROOT/"rollback";rollback.mkdir(exist_ok=False)
    for n,state in states.items():
        old,_=archive(t,n,state,pf.PLAN["functions"][n]["archiveSha256"])
        (rollback/(n+".zip")).write_bytes(old)
        (rollback/(n+".json")).write_text(json.dumps(state,indent=2))
    note("ROLLBACK_ARCHIVES_SAVED",directory=str(rollback))
    unchanged(t);safe_disabled(t)
    candidate_rules=prepare_rules(t,raw)
    version,expected=prepare_host(t,assets)
    installed={}
    for n in TARGETS:
        t=token()
        installed[n]=install(t,n,bundles[n],states.get(n))
    t=token();unchanged(t);safe_disabled(t)
    verify_current(t,installed,prior_inventory,bundles)
    # Only after all five exact Functions and both inactive candidates are ready.
    unchanged(t);safe_disabled(t)
    note("RULES_CUTOVER_REQUEST",ruleset=candidate_rules,rollback=OLD_RULE)
    api(t,pf.RULES+RULE_RELEASE,"PATCH",{"release":{"name":RULE_RELEASE,"rulesetName":candidate_rules},"updateMask":"rulesetName"})
    REQ(pointers(t)==(OLD["release"],OLD["version"],candidate_rules),"Rules cutover not verified")
    safe_disabled(t)
    note("HOSTING_CUTOVER_REQUEST",version=version,rollback=OLD["version"])
    release=api(t,pf.HOST+CHANNEL+"/releases?"+urlencode({"versionName":version}),"POST",{})
    actual=pointers(t)
    release_pattern=r"sites/sandman-main(?:/channels/live)?/releases/([0-9]+)"
    created=re.fullmatch(release_pattern,release["name"]); live=re.fullmatch(release_pattern,actual[0])
    REQ(created and live and created.group(1)==live.group(1) and release["version"]["name"]==version and actual[1:]==(version,candidate_rules),"Hosting cutover not verified")
    REQ(host_inventory(t,version)==expected,"Final Hosting inventory differs")
    for path,data in assets.items():
        for origin in ("https://sandmancombat.com","https://sandman-main.web.app"):
            for attempt in range(8):
                if pf.get(origin+path+"?communications1374="+str(time.time_ns()))==data:break
                time.sleep(5)
            else:raise RuntimeError("Public Hosting bytes not verified: "+path)
    safe_disabled(t)
    verify_current(t,installed,prior_inventory,bundles)
    note("PASS_COMMUNICATIONS_1374_PRODUCTION",hosting=version,ruleset=candidate_rules,functions=list(TARGETS),safeguardingDisabled=True,hostingFiles=len(assets))

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--run",required=True)
    p.add_argument("--head",required=True)
    p.add_argument("--approval",required=True)
    p.add_argument("--apply",action="store_true")
    try:main(p.parse_args())
    except Exception as e:
        note("STOP_NO_RETRY",error=str(e))
        raise
