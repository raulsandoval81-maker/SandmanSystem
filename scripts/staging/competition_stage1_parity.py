"""Exact staging-only prerequisite parity; no event writes or IAM changes."""
import gzip
import io
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request
import zipfile
import competition_stage1_create_publication as m

p, legacy = m.p, m.legacy
need, sha = m.need, m.sha
PROJECT, NUMBER, PARENT = m.PROJECT, m.NUMBER, m.PARENT
ACTION = "competition-stage1-parity"
APPROVAL = "APPROVE_STAGE1_PARITY_STAGING_ONLY"
TARGETS = ("listCompetitionEvents", "upsertCompetitionEvent")
PRESERVED = "listMyCompetitionEvents"
PUBLICATION_RUN = "51363535561"
PUBLICATION_REV = "setcompetitionpublication-00003-way"
PUBLICATION_SHA = "0de0a7364e1b7e3015842337884a8c41dfc07421f322b3af2ffac534fcee5ab6"
PUBLICATION_SOURCE = {"bucket":"gcf-v2-sources-991554514268-us-central1","object":"setCompetitionPublication/function-source.zip","generation":"1798044667894161"}
SITE = "sites/"+PROJECT
CHANNEL = SITE+"/channels/live"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/"
NEW = "/assets/js/competition-staff-scope.js"
OUT = Path("competition-stage1-parity-receipt.json")
OP = m.OP

def guard(env):
    need(env.get("ACTION")==ACTION and env.get("CREATE_APPROVAL")==APPROVAL
         and not env.get("TRANSPORT_APPROVAL"), "Exact parity approval required; no transport changes")
    m.guard({**env,"ACTION":m.ACTION,"CREATE_APPROVAL":m.APPROVAL,"TRANSPORT_APPROVAL":m.TRANSPORT})
    data=m.reviewed()
    need(set(data["proposedUpdates"])==set(TARGETS) and PRESERVED in data["preserveUnchanged"],"Wrong parity scope")
    return data

def record(state, **fields):
    state.update(fields)
    temp=OUT.with_suffix(".tmp")
    temp.write_text(json.dumps(state,sort_keys=True,indent=2)+"\n")
    temp.replace(OUT)

def source_overlay(raw, compiled, expected, name):
    need(name in TARGETS,"Unexpected Function update target")
    entries=m.safe_entries(raw)
    for path,digest in expected["sourceFiles"].items():
        need(path in entries and sha(entries[path])==digest,"Prior archive module drift: "+path)
    manifest=json.loads(entries["package.json"])
    need(str(manifest.get("engines",{}).get("node"))=="22" and "package-lock.json" in entries,"Wrong archived runtime")
    scripts=manifest.get("scripts",{})
    need(isinstance(scripts,dict),"Invalid archived build scripts")
    hooks={"preinstall","install","postinstall","prepare","prepublish","prepublishOnly","prepack","postpack","pregcp-build","postgcp-build"}
    need(not any(scripts.get(key) for key in hooks),"Unexpected archived lifecycle scripts")
    changes=("lib/competitions/competitionAcademy.js","lib/competitions/"+name+".js")
    before=dict(entries)
    expected_changes=set(changes)
    # Both reviewed historical archives are precompiled-only, but advertise
    # the obsolete default TypeScript build. Google Cloud's documented
    # empty gcp-build override protects the independently compiled modules.
    # Preserve every other package field, script, and the lockfile.
    if "gcp-build" not in scripts and scripts.get("build"):
        need(scripts["build"]=="tsc -p ." and not scripts.get("prebuild") and not scripts.get("postbuild")
             and manifest.get("main")=="lib/staging.js" and manifest["main"] in entries
             and not any(x.startswith("src/") or re.fullmatch(r"tsconfig(?:\.[^/]+)?\.json",x) for x in entries),
             "Archive is not the reviewed precompiled-only build")
        manifest["scripts"]={**scripts,"gcp-build":""}
        entries["package.json"]=json.dumps(manifest,sort_keys=True).encode()
        expected_changes.add("package.json")
    else:
        need(scripts.get("gcp-build")=="" or ("gcp-build" not in scripts and not scripts.get("build")),
             "Unexpected archived build override")
    need(changes[1] in before,"Missing existing entry module")
    for rel in changes:
        file=Path(compiled)/rel
        need(file.is_file() and not file.is_symlink(),"Missing isolated compiled module")
        entries[rel]=file.read_bytes()
    need({k for k in set(entries)|set(before) if entries.get(k)!=before.get(k)}==expected_changes,"Unexpected archive overlay")
    # Ensure every referenced local module remains in the unchanged archive.
    import posixpath
    pending=list(changes); seen=set()
    while pending:
        path=pending.pop()
        if path in seen:continue
        seen.add(path)
        need(path in entries,"Missing archive dependency: "+path)
        for _,ref in re.findall(r"""\brequire\(\s*(['"])(\.[^'"]+)\1\s*\)""",entries[path].decode("utf-8")):
            target=posixpath.normpath(posixpath.join(posixpath.dirname(path),ref))
            if not target.endswith((".js",".cjs",".json")):target+=".js"
            need(not target.startswith("../") and target in entries,"Missing archive dependency: "+target)
            if target.endswith((".js",".cjs")):pending.append(target)
    buf=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as original, zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as archive:
        metadata={item.filename.removeprefix("./"):item for item in original.infolist() if not item.is_dir()}
        for path,data in sorted(entries.items()):
            archive.writestr(metadata.get(path,zipfile.ZipInfo(path,(2026,12,23,0,0,0))),data,compress_type=zipfile.ZIP_DEFLATED)
    result=buf.getvalue()
    need(0<len(result)<=10_000_000,"Overlay source too large")
    need(m.safe_entries(result)==entries,"Source overlay ZIP integrity mismatch")
    return result

def policy_evidence(token,row):
    name=row["name"]
    service=row["serviceConfig"]["service"]
    need(name in {PARENT+"/functions/"+n for n in (*TARGETS,PRESERVED,m.ENTRY)},"Unreviewed function")
    fn=p.read_json("Read Function IAM",p.FUNCTIONS+name+":getIamPolicy",token)
    run=p.read_json("Read service IAM",legacy.RUN+service+":getIamPolicy",token)
    return p.sha_json(fn),p.sha_json(run)

def transport(token,row):
    s=p.read_json("Read existing service",legacy.RUN+row["serviceConfig"]["service"],token)
    return s.get("invokerIamDisabled") is True

def publication(token):
    row,service,source=m.created_snapshot(token,PUBLICATION_RUN,PUBLICATION_SHA)
    need(row["serviceConfig"]["revision"]==PUBLICATION_REV and source==PUBLICATION_SOURCE
         and service.get("invokerIamDisabled") is True,"Recovered publication tool drifted")
    env=row["serviceConfig"].get("environmentVariables",{})
    need(env.get("GCLOUD_PROJECT")==PROJECT and env.get("GOOGLE_CLOUD_PROJECT",PROJECT)==PROJECT,
         "Recovered publication tool must recognize exact staging project")
    return p.sha_json(row),policy_evidence(token,row)

def call_entry(name,credential,body):
    need(name in (*TARGETS,PRESERVED,m.ENTRY),"Unexpected callable test target")
    return p.read_json("Signed-in competition check "+name,
        f"https://us-central1-{PROJECT}.cloudfunctions.net/{name}",credential,{"data":body}).get("result",{})

def rejects(name,credential,body,expected):
    try: call_entry(name,credential,body)
    except p.Blocked as exc:
        observed=re.search(r"HTTP (\d{3})$",str(exc))
        need(observed is not None and int(observed.group(1))==expected,
             f"Unexpected denial: {name}; expected HTTP {expected}; observed "+(observed.group(1) if observed else "unknown"))
        return
    raise p.Blocked("Unexpectedly accepted invalid or unauthorized request: "+name)

def fixtures(env,token):
    config=p.read_json("Staging Firebase config",p.ORIGIN+"/__/firebase/init.json")
    marker=p.read_json("Staging marker",p.ORIGIN+"/staging-environment.json")
    need(config.get("projectId")==PROJECT and config.get("authDomain")==PROJECT+".firebaseapp.com"
         and marker.get("projectId")==PROJECT and marker.get("syntheticDataOnly") is True,"No synthetic staging marker")
    roles,athlete,password=p.fixture_inputs(env)
    coach=roles.get("coach",{})
    need(re.fullmatch(r"staging-[A-Za-z0-9_-]{1,120}",coach.get("uid","")) and re.fullmatch(r"[^@\s]+@example\.(?:com|org|net|invalid)",coach.get("email",""))
         and coach["uid"] not in {roles[r]["uid"] for r in ("parent","management")},"Wrong Coach fixture")
    p.verify_fixtures(token,config,(roles,athlete,password))
    creds={role:p.sign_in(config["apiKey"],roles[role],password,role) for role in ("coach","management","parent")}
    staff=p.document("Signed-in Coach staff read","staff/"+coach["uid"],creds["coach"])
    locations=set()
    for key in ("locationIds","locations","locationId"):
        values=staff.get(key,[])
        locations.update(x.strip() for x in (values if isinstance(values,list) else [values]) if isinstance(x,str))
    need(staff.get("role")=="coach" and staff.get("status")=="active" and locations=={p.ACADEMY},"Coach fixture lacks exact academy scope")
    # Deliberately invalid payload. Never submit a real or synthetic event.
    invalid={"locationId":p.ACADEMY,"seasonYear":1999,"programScope":"wrestling","publicationStatus":"published"}
    rejects(m.ENTRY,None,invalid,401)
    rejects(m.ENTRY,creds["parent"],invalid,403)
    rejects(m.ENTRY,creds["management"],invalid,400)
    return creds,athlete

def signed_checks(creds,athlete):
    invalid={"locationId":p.ACADEMY,"seasonYear":1999,"programScope":"wrestling","publicationStatus":"published"}
    for role in ("coach","management"):
        credential=creds[role]
        status=call_entry("listCompetitionEvents",credential,{"scopeAction":"status"})
        need(status.get("ok") is True and status.get("scope",{}).get("locationId")==p.ACADEMY,"Staff scope mismatch: "+role)
        result=call_entry("listCompetitionEvents",credential,{"locationId":p.ACADEMY,"disciplineId":"wrestling"})
        need(result.get("ok") is True and isinstance(result.get("events"),list),"Staff read failed: "+role)
        need(all(e.get("synthetic") is True and e.get("locationIds")==[p.ACADEMY] for e in result["events"]),"Staff returned non-synthetic or wrong-academy event")
        rejects("listCompetitionEvents",credential,{"locationId":"__outside__"},403)
        rejects("upsertCompetitionEvent",credential,invalid,400)
        rejects(m.ENTRY,credential,invalid,400)
    for name in (*TARGETS,m.ENTRY):
        rejects(name,None,invalid,401)
        rejects(name,creds["parent"],invalid,403)
    result=call_entry(PRESERVED,creds["parent"],{"athleteId":athlete})
    need(result.get("ok") is True and result.get("athleteId")==athlete and isinstance(result.get("events"),list),"Guardian schedule read failed")
    need(all(e.get("publicationStatus","published")=="published" for e in result["events"]),"Guardian returned an unpublished event")
    return {"coach":"scope/read/denials passed","management":"scope/read/denials passed","parent":"schedule read and staff denial passed","eventWrites":0}

def source_patch(token,name,source):
    need(name in TARGETS,"Unexpected Function update target")
    body={"buildConfig":{"source":{"storageSource":source}}}
    url=p.FUNCTIONS+PARENT+"/functions/"+name+"?updateMask=buildConfig.source"
    try:
        with OP.open(Request(url,method="PATCH",data=json.dumps(body).encode(),
                            headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}),timeout=90) as r:
            return json.load(r)["name"]
    except HTTPError as exc:
        raise p.Blocked("Source-only update rejected HTTP "+str(exc.code)) from None

def validate_update(token,name,before,before_transport,digest):
    row=p.read_function(token,name); build=row["buildConfig"]; sc=row["serviceConfig"]
    need(row["name"]==before["name"] and row["state"]=="ACTIVE" and row["environment"]=="GEN_2" and sc["revision"]!=before["serviceConfig"]["revision"],"Updated revision not verified")
    prior_build=before["buildConfig"]
    for key in ("entryPoint","runtime","serviceAccount","environmentVariables","dockerRepository","workerPool"):
        need(build.get(key)==prior_build.get(key),"Build configuration changed: "+key)
    # Only generated revision/URI fields may differ; do not alter identity, sizing, env or ingress.
    ignore={"revision","uri"}
    need({k:v for k,v in sc.items() if k not in ignore}=={k:v for k,v in before["serviceConfig"].items() if k not in ignore},
         "Function service configuration changed")
    src=build["sourceProvenance"]["resolvedStorageSource"]
    exact={k:str(src[k]) for k in ("bucket","object","generation")}
    need(sha(m.archive(token,{"source":exact,"sourceSha256":digest},row))==digest,"Updated archive mismatch")
    run=p.read_json("Verify ready service",legacy.RUN+sc["service"],token)
    rev=sc["service"]+"/revisions/"+sc["revision"]
    need(run.get("latestReadyRevision")==rev and any(x.get("percent")==100 and x.get("revision") in (rev,sc["revision"]) for x in run.get("trafficStatuses",[])),"Updated traffic not ready")
    need((run.get("invokerIamDisabled") is True)==before_transport,"Existing browser transport changed")
    return row,exact

def update_function(token,state,name,expected,prior,before_transport,bundle):
    need(m.read_baseline(token,name,expected)==prior,"Function drift before upload")
    record(state,phase="source-upload",target=name)
    source=legacy.upload(token,bundle)
    need(m.read_baseline(token,name,expected)==prior,"Function drift before patch")
    record(state,phase="source-update-request",target=name,uploadedSource=source)
    operation=source_patch(token,name,source)
    record(state,phase="source-update-operation",operation=operation)
    legacy.wait_create(token,operation,PARENT+"/functions/"+name)
    row,src=validate_update(token,name,prior,before_transport,sha(bundle))
    need(policy_evidence(token,row)==(expected["functionIamDigest"],expected["runIamDigest"]),"Function IAM changed")
    updated=dict(state["updatedFunctions"])
    updated[name]={"revision":row["serviceConfig"]["revision"],"source":src,"archiveSha256":sha(bundle)}
    record(state,phase="source-update-verified",updatedFunctions=updated)
    return row

def hosting_files(token,version):
    need(re.fullmatch(SITE+r"/versions/[A-Za-z0-9_-]+",version),"Wrong Hosting version")
    files={}
    for row in p.inventory("Exact Hosting manifest",p.HOST+version+"/files",token,"files"):
        path,h=row["path"],row["hash"]
        need(path.startswith("/") and path not in files and re.fullmatch(r"[0-9a-f]{64}",h),"Invalid Hosting file")
        files[path]=h
    return files

def host_assets(candidate,data):
    paths=set(data["hostingPaths"]); pins=data["candidateFiles"]
    need(len(paths)==5 and NEW in paths,"Wrong reviewed Hosting paths")
    assets={}
    for path in paths:
        rel="public"+path
        f=Path(candidate)/rel
        need(f.is_file() and not f.is_symlink(),"Missing reviewed asset")
        raw=f.read_bytes()
        need(sha(raw)==pins[rel],"Reviewed asset moved: "+path)
        assets[path]=raw
    return assets

def host_overlay(files,assets,data):
    need(set(assets)==set(data["hostingPaths"]) and NEW not in files and all(x in files for x in assets if x!=NEW),"Invalid Hosting overlay scope")
    expected=dict(files); blobs={}
    for path,raw in assets.items():
        blob=gzip.compress(raw,compresslevel=9,mtime=0); digest=sha(blob)
        expected[path]=digest;blobs[digest]=blob
    need(set(expected)==set(files)|{NEW} and {x for x in expected if expected[x]!=files.get(x)}==set(assets),"Unexpected Hosting changes")
    return expected,blobs

def hosting_request(token,url,method,body,version=None):
    baseline=m.reviewed()["hostingBaseline"]["version"]
    if version is None:
        allowed=method=="POST" and url==p.HOST+SITE+"/versions"
    else:
        need(re.fullmatch(SITE+r"/versions/[A-Za-z0-9_-]+",version) and version!=baseline,"Wrong inactive Hosting version")
        allowed=(method=="POST" and url in (p.HOST+version+":populateFiles",p.HOST+CHANNEL+"/releases?"+urlencode({"versionName":version}))) or (method=="PATCH" and url==p.HOST+version+"?updateMask=status") or (method=="POST" and re.fullmatch(re.escape(UPLOAD+version+"/files/")+r"[a-f0-9]{64}",url))
    need(allowed,"Unapproved Hosting write")
    raw=body if isinstance(body,bytes) else json.dumps(body).encode()
    try:
        with OP.open(Request(url,data=raw,method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream" if isinstance(body,bytes) else "application/json"}),timeout=90) as res:
            result=res.read(2_000_001);need(len(result)<=2_000_000,"Oversized Hosting response")
            return json.loads(result) if result else {}
    except HTTPError as exc:
        raise p.Blocked("Scoped Hosting request HTTP "+str(exc.code)) from None

def host_baseline(token,data):
    spec=data["hostingBaseline"]
    m.host_baseline(token,spec)
    files=hosting_files(token,spec["version"])
    need(len(files)==spec["fileCount"] and p.sha_json(files)==spec["manifestDigest"],"Hosting manifest changed")
    for path,pin in spec["paths"].items():
        need(files.get(path)==pin["manifestHash"],"Reviewed path manifest mismatch")
        if pin["servedSha256"] is not None:
            with p.request("Read exact live asset",p.ORIGIN+quote(path,safe="/")+"?stage1-parity="+str(time.time_ns())) as r:
                need(sha(r.read(10_000_001))==pin["servedSha256"],"Live asset drift: "+path)
    config=p.read_json("Read Hosting configuration",p.HOST+spec["version"],token)["config"]
    need(p.sha_json(config)==spec["configDigest"] and p.active_hosting(token)==(spec["release"],spec["version"]),"Hosting rollback changed")
    return files,config

def install_host(token,state,data,files,config,assets):
    expected,blobs=host_overlay(files,assets,data)
    need(host_baseline(token,data)==(files,config),"Hosting drift before overlay")
    record(state,phase="hosting-create-request",candidateManifest=p.sha_json(expected))
    version=hosting_request(token,p.HOST+SITE+"/versions","POST",{"config":config})["name"]
    need(re.fullmatch(SITE+r"/versions/[A-Za-z0-9_-]+",version) and version!=data["hostingBaseline"]["version"],"Unexpected inactive version")
    record(state,phase="hosting-inactive-created",candidateVersion=version)
    needed=set(); entries=sorted(expected.items())
    for i in range(0,len(entries),900):
        row=hosting_request(token,p.HOST+version+":populateFiles","POST",{"files":dict(entries[i:i+900])},version)
        more=set(row.get("uploadRequiredHashes",[]))
        need(more<=blobs.keys() and (not more or row.get("uploadUrl")==UPLOAD+version+"/files"),"Unapproved Hosting upload")
        needed.update(more)
    for h in sorted(needed):hosting_request(token,UPLOAD+version+"/files/"+h,"POST",blobs[h],version)
    final=hosting_request(token,p.HOST+version+"?updateMask=status","PATCH",{"status":"FINALIZED"},version)
    need(final["name"]==version and final["status"]=="FINALIZED" and final["config"]==config and hosting_files(token,version)==expected,"Inactive candidate not exact")
    need(host_baseline(token,data)==(files,config),"Hosting changed before publication")
    record(state,phase="hosting-publish-request")
    release=hosting_request(token,p.HOST+CHANNEL+"/releases?"+urlencode({"versionName":version}),"POST",{},version)["name"]
    record(state,phase="hosting-published-awaiting-verification",release=release)
    for _ in range(12):
        need(p.active_hosting(token)==(release,version) and hosting_files(token,version)==expected,"Published manifest changed")
        detail=p.read_json("Verify live Hosting config",p.HOST+version,token)
        need(detail.get("config")==config,"Published config changed")
        valid=True
        for path,raw in assets.items():
            with p.request("Verify served candidate asset",p.ORIGIN+quote(path,safe="/")+"?stage1="+version.rsplit("/",1)[-1]) as response:
                valid=valid and sha(response.read(10_000_001))==sha(raw)
        if valid:return version
        time.sleep(5)
    raise p.Blocked("Published Hosting bytes unverified")

def release(env,compiled,candidate):
    data=guard(env);token=env.get("STAGING_TOKEN")
    need(bool(token),"Protected staging identity required")
    state={"status":"STOP_NO_RETRY","phase":"read-only-preflight","candidate":m.CANDIDATE,"project":PROJECT,"runId":env["GITHUB_RUN_ID"],"updatedFunctions":{},"rollbackHosting":data["hostingBaseline"]["version"]}
    record(state)
    assets=host_assets(candidate,data);files,config=host_baseline(token,data)
    baseline=data["functionBaseline"]
    rows={name:m.read_baseline(token,name,baseline[name]) for name in (*TARGETS,PRESERVED)}
    pub=publication(token)
    creds,athlete=fixtures(env,token)
    transport_before={name:transport(token,rows[name]) for name in TARGETS}
    # Existing UI-facing callables must already have the working browser transport;
    # don't change their IAM or invocation settings in this installer.
    for name in TARGETS:
        if not transport_before[name]:
            # Some older callables legitimately use an existing allUsers invoker binding.
            pol=p.read_json("Inspect existing callable transport",legacy.RUN+rows[name]["serviceConfig"]["service"]+":getIamPolicy",token)
            need(any(x.get("role")=="roles/run.invoker" and "allUsers" in x.get("members",[]) and not x.get("condition") for x in pol.get("bindings",[])),"Existing browser transport missing: "+name)
    for name in TARGETS:
        override=rows[name]["buildConfig"].get("environmentVariables",{}).get("GOOGLE_NODE_RUN_SCRIPTS")
        need(override in (None,"","gcp-build"),"Archived build environment could override guarded package: "+name)
    bundles={n:source_overlay(m.archive(token,baseline[n],rows[n]),compiled,baseline[n],n) for n in TARGETS}
    expected,_=host_overlay(files,assets,data)
    permissions={"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet","firebasehosting.sites.get","firebasehosting.sites.update"}
    got=p.read_json("Check existing staging permissions","https://cloudresourcemanager.googleapis.com/v1/projects/"+PROJECT+":testIamPermissions",token,{"permissions":sorted(permissions)})
    need(permissions<=set(got.get("permissions",[])),"Existing staging deployment permissions insufficient")
    for name in TARGETS:
        runtime,builder=legacy.staging_accounts(rows[name])
        for account in {runtime,builder.rsplit("/",1)[-1]}:
            result=p.read_json("Check existing account use permission","https://iam.googleapis.com/v1/projects/"+PROJECT+"/serviceAccounts/"+quote(account,safe="")+":testIamPermissions",token,{"permissions":["iam.serviceAccounts.actAs"]})
            need("iam.serviceAccounts.actAs" in result.get("permissions",[]),"Existing account use permission missing")
    need(host_baseline(token,data)==(files,config) and publication(token)==pub,"Prerequisite drift before writes")
    record(state,phase="preflight-verified",rollbackFunctions={n:baseline[n]["source"] for n in TARGETS},candidateArchives={n:sha(b) for n,b in bundles.items()},candidateManifest=p.sha_json(expected))
    for name in TARGETS:
        update_function(token,state,name,baseline[name],rows[name],transport_before[name],bundles[name])
    need(m.read_baseline(token,PRESERVED,baseline[PRESERVED])==rows[PRESERVED] and publication(token)==pub,"Preserved callable changed")
    # Check active callables with synthetic signed-in identities before exposing new screens.
    creds,athlete=fixtures(env,token)
    checks=signed_checks(creds,athlete)
    record(state,phase="signed-in-callables-verified",checks=checks)
    version=install_host(token,state,data,files,config,assets)
    need(m.read_baseline(token,PRESERVED,baseline[PRESERVED])==rows[PRESERVED] and publication(token)==pub,"Preserved callable changed after Hosting")
    for name in TARGETS:
        row,_=validate_update(token,name,rows[name],transport_before[name],sha(bundles[name]))
        need(policy_evidence(token,row)==(baseline[name]["functionIamDigest"],baseline[name]["runIamDigest"]),"IAM drift after Hosting")
    record(state,status="PASS_STAGE1_PREREQUISITE_PARITY",phase="verified",publishedVersion=version,checks=signed_checks(creds,athlete))
    print(state["status"])

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--guard-only"]:guard(os.environ)
        else:
            need(len(sys.argv)==3,"Pass isolated compiled directory and pinned candidate assets")
            release(os.environ,*sys.argv[1:])
    except Exception as exc:
        print("STOP_NO_RETRY",str(exc) if isinstance(exc,p.Blocked) else type(exc).__name__,file=sys.stderr)
        sys.exit(1)
