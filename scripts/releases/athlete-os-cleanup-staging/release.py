"""Apply the reviewed cleanup to staging only, with a stop-on-drift receipt."""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
import zipfile

import preflight as p
import readiness

SHA = "0e6ca0e16261f118a31b4845d1aa806d02569919"
RECEIPT_HASH = "395c9db4f9d412bf7cb8d4d41879c058c82ed585ae21afa1989cd89161495d2e"
APPROVAL = "APPROVE_ATHLETE_OS_CLEANUP_STAGING_19_ASSETS_ONE_CALLABLE"
spec = importlib.util.spec_from_file_location("staging_cloud", p.ROOT/"scripts/staging/command-center-862-release.py")
cloud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cloud)
h = p.hosting
require = p.require

def save(**data):
    with Path("athlete-os-cleanup-release.jsonl").open("a") as out:
        out.write(json.dumps(data, sort_keys=True)+"\n")

def checked_source(root):
    sha = subprocess.check_output(["git","-C",root,"rev-parse","HEAD"],text=True).strip()
    require(sha==SHA, "Wrong reviewed application checkout")
    return p.package(root)

def receipt(path, plan):
    data=Path(path).read_bytes()
    require(p.digest(data)==RECEIPT_HASH,"Preflight receipt checksum differs")
    row=json.loads(data)
    require(row.get("project")==p.PROJECT and row.get("candidateSha")==SHA and row.get("readOnly") is True
            and row.get("candidate")==plan["candidate"],"Receipt scope differs")
    return row

def guard(env, head):
    expected={"GITHUB_REPOSITORY":p.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_WORKFLOW_REF":p.WORKFLOW,
              "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":p.PROJECT,
              "ATHLETE_OS_ACTION":"athlete-os-cleanup-publish","ATHLETE_OS_RELEASE_ID":"athlete-os-cleanup-1039",
              "ATHLETE_OS_RELEASE_APPROVAL":APPROVAL,"AVATAR_MODE":"deploy"}
    require(all(env.get(k)==v for k,v in expected.items()),"Wrong protected staging release context")
    require(re.fullmatch(r"[0-9a-f]{40}",head or "") and env.get("ATHLETE_OS_SOURCE")==head
            and env.get("GITHUB_SHA")==head,"Reviewed release SHA differs")

def build_bundle(root, destination):
    compiled=(root/"functions/lib").resolve()
    wanted=set()
    def visit(file):
        file=file.resolve()
        require(file.is_relative_to(compiled) and file.suffix==".js","Unexpected compiled dependency")
        if file in wanted: return
        wanted.add(file)
        for dep in re.findall(r"""require\(["'](\.[^"']+)["']\)""",file.read_text()):
            visit(file.parent/(dep if dep.endswith(".js") else dep+".js"))
    visit(compiled/"modules/athlete/challengeBlockCall.js")
    files={str(Path("lib")/file.relative_to(compiled)):file.read_bytes() for file in wanted}
    files["package-lock.json"]=(root/"functions/package-lock.json").read_bytes()
    files["package.json"]=json.dumps(cloud.compiled_manifest(json.loads((root/"functions/package.json").read_text()))).encode()
    files["index.cjs"]=b"const a=require('firebase-admin/app'); if(!a.getApps().length)a.initializeApp(); exports.challengeBlockCall=require('./lib/modules/athlete/challengeBlockCall.js').challengeBlockCall;\n"
    with zipfile.ZipFile(destination,"w",zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(files.items()):
            entry=zipfile.ZipInfo(name,date_time=(2000,1,1,0,0,0))
            archive.writestr(entry,data,compress_type=zipfile.ZIP_DEFLATED)
    with TemporaryDirectory() as tmp:
        with zipfile.ZipFile(destination) as archive: archive.extractall(tmp)
        subprocess.run(["node","-e","const a=require('node:assert/strict'),m=require(process.argv[1]);a.deepEqual(Object.keys(m),['challengeBlockCall']);a.ok(m.challengeBlockCall.__endpoint.callableTrigger);",str(Path(tmp)/"index.cjs")],check=True,
            env={**os.environ,"NODE_PATH":str(root/"functions/node_modules")})

def stable_config(row):
    return ({k:v for k,v in row["buildConfig"].items() if k not in {"build","source","sourceProvenance"}},
            {k:v for k,v in row["serviceConfig"].items() if k not in {"revision","uri"}},
            row.get("labels"),row.get("eventTrigger"),row.get("environment"))

def deploy(hosting_token, root, plan, before, bundle, *, function_token):
    require(all(t and not any(c.isspace() for c in t) for t in (hosting_token,function_token))
            and hosting_token!=function_token,"Two distinct staging credentials are required")
    require(p.inspect(hosting_token,plan,SHA)==before,"Staging differs from run #580")
    old=before["hosting"]
    old_release,old_version=old["release"],old["rollbackVersion"]
    callable_url=p.FUNCTIONS+p.CALLABLE
    function_before=cloud.request(function_token,callable_url)
    require(p.function_state(function_token)==before["callable"],"Callable drifted during preflight")
    permissions=readiness.checks(p,function_token,before,function_before)
    needed={"firebasehosting.sites.update"}
    allowed=cloud.permission_probe(hosting_token,
                                  f"https://cloudresourcemanager.googleapis.com/v1/projects/{p.PROJECT}:testIamPermissions",
                                  needed)
    permissions["Staging Hosting update"]=({"status":"pass"} if needed <= allowed else
                                           {"status":"blocked","detail":"Missing firebasehosting.sites.update"})
    save(stage="release-readiness",checks=permissions,
         callablePrincipal="sandman-practice-deployer",hostingPrincipal="sandman-staging-deployer")
    require(readiness.passed(permissions),readiness.summarize(permissions))
    save(stage="rollback-verified",prior=before,packageSha256=p.digest(bundle))
    if h.active(hosting_token)!=(old_release,old_version) or p.function_state(function_token)!=before["callable"]:
        raise ValueError("Staging drifted before source upload")
    parent=p.CALLABLE.rsplit("/functions/",1)[0]
    save(stage="requesting-function-source-upload")
    upload=cloud.request(function_token,p.FUNCTIONS+parent+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"})
    storage=cloud.upload_gen2_source(upload,bundle)
    require(p.function_state(function_token)==before["callable"] and h.active(hosting_token)==(old_release,old_version),
            "Staging changed before callable update")
    save(stage="requesting-source-only-callable-update")
    op=cloud.request(function_token,callable_url+"?updateMask=buildConfig.source","PATCH",
                       {"name":p.CALLABLE,"buildConfig":{"source":{"storageSource":storage}}})
    save(stage="callable-operation",operation=op["name"])
    cloud.wait_operation(function_token,op["name"],p.CALLABLE)
    function_after=cloud.request(function_token,callable_url)
    nextfn=p.function_state(function_token)
    require(nextfn["revision"]!=before["callable"]["revision"] and stable_config(function_after)==stable_config(function_before)
            and all(nextfn["source"].get(k)==storage.get(k) for k in ("bucket","object")),
            "New callable revision or preserved configuration could not be verified")
    save(stage="callable-source-verified",after=nextfn)
    require(h.active(hosting_token)==(old_release,old_version),"Staging Hosting changed before publish")
    baseline=h.api(hosting_token,"GET",old_version)
    inventory=h.files(hosting_token,old_version)
    require(p.canonical_digest(inventory)==old["inventorySha256"] and p.canonical_digest(baseline["config"])==old["configSha256"],
            "Hosting inventory or configuration differs from preflight")
    candidate={path:(root/"public"/path.lstrip("/")).read_bytes() for path in plan["candidate"]}
    target,blobs=h.overlay(inventory,candidate)
    save(stage="creating-hosting-candidate")
    version=h.res(h.api(hosting_token,"POST",f"sites/{p.PROJECT}/versions",{"config":baseline["config"]})["name"],"versions")
    save(stage="hosting-candidate-created",version=version)
    ordered=sorted(target.items()); uploads=set()
    upload_url="https://upload-firebasehosting.googleapis.com/upload/"+version+"/files"
    for i in range(0,len(ordered),900):
        row=h.api(hosting_token,"POST",version+":populateFiles",{"files":dict(ordered[i:i+900])})
        needed=set(row.get("uploadRequiredHashes",[]))
        require(needed<=blobs.keys() and (not needed or row.get("uploadUrl")==upload_url),"Unexpected Hosting upload request")
        uploads.update(needed)
    for digest in sorted(uploads): h.read(upload_url+"/"+digest,"POST",blobs[digest],hosting_token,"application/octet-stream")
    final=h.api(hosting_token,"PATCH",version+"?updateMask=status",{"status":"FINALIZED"})
    require(final.get("status")=="FINALIZED" and final.get("config")==baseline["config"] and h.files(hosting_token,version)==target,
            "Candidate Hosting could not be verified")
    require(h.active(hosting_token)==(old_release,old_version) and p.function_state(function_token)==nextfn,"Staging changed before the final release")
    save(stage="requesting-hosting-publish",version=version)
    release=h.res(h.api(hosting_token,"POST",f"sites/{p.PROJECT}/releases?"+urlencode({"versionName":version}),{})["name"],"releases")
    save(stage="hosting-released",release=release,version=version)
    require(h.active(hosting_token)==(release,version),"New release cannot be verified")
    require(not h.verify_public(plan["candidate"],version),"Staging asset readback mismatch")
    save(stage="pass",release=release,version=version,callable=nextfn["revision"],hostingFiles=len(candidate))
    print("STAGING ONLY: one source-only callable update and nineteen Hosting assets verified.")

if __name__=="__main__":
    try:
        mode, candidate, archive, *rest=sys.argv[1:]
        root=Path(candidate).resolve()
        plan=checked_source(root)
        if mode=="package":
            require(not rest,"Unexpected package arguments")
            build_bundle(root,Path(archive))
            print("Single callable package verified.")
        else:
            require(mode=="deploy" and len(rest)==1,"Unexpected release arguments")
            head=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
            guard(os.environ,head)
            deploy(os.environ.get("ATHLETE_OS_STAGING_TOKEN","").strip(),root,plan,
                   receipt(rest[0],plan),Path(archive).read_bytes(),
                   function_token=os.environ.get("ATHLETE_OS_PRACTICE_TOKEN","").strip())
    except (HTTPError, URLError, OSError, RuntimeError, ValueError, KeyError) as exc:
        if isinstance(exc,HTTPError): message=f"HTTP {exc.code}"
        elif isinstance(exc,URLError): message="Network error"
        else: message=str(exc)
        raise SystemExit(f"STOP_NO_RETRY: {message}") from None
