"""Exact staging-only create, then guarded three-file Hosting publication."""
import gzip
import io
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit, unquote
import urllib.request
import zipfile

api = importlib.import_module("command-center-862-release")
P = "sandman-combat-staging"
PARENT = f"projects/{P}/locations/us-central1"
FUNCTION = f"{PARENT}/functions/getAthleteLeaderboard"
CF = "https://cloudfunctions.googleapis.com/v2/"
SITE = f"sites/{P}"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
PROJECT_IAM = f"https://cloudresourcemanager.googleapis.com/v1/projects/{P}:testIamPermissions"
PLAN = json.loads(Path(__file__).with_name("leaderboard-1092-staging-release.json").read_text())
JOURNAL = Path("leaderboard-staging-release.jsonl")
BEFORE = Path("leaderboard-hosting-before.json")
FAILED_BEFORE = Path("leaderboard-failed-615-before.sha256")
APPROVAL_CREATE = "APPROVE_LEADERBOARD_STAGING_APPLICATION_AUTH_TWO_TEST_ATHLETES"
APPROVAL_REPAIR = "APPROVE_LEADERBOARD_STAGING_615_REPAIR_ONE_ENDPOINT"
APPROVAL_RUNTIME = "APPROVE_LEADERBOARD_STAGING_619_RUNTIME_ACCOUNT_AND_ACCEPTANCE"
APPROVAL_BROWSER = "APPROVE_LEADERBOARD_621_STAGING_BROWSER_TEST_ONLY"
APPROVAL_HOSTING = "APPROVE_LEADERBOARD_623_STAGING_HOSTING_ONLY"
BROWSER_RUN = "47923437061"
BROWSER_SOURCE = "5032455b248d90ae0d3247605d05536fd455e6e0"
BROWSER_ARTIFACT_SHA256 = "d66f35a6702f29c7f41f16b81b5f014592f13121af8389e65848b30c96d76f87"
DEFAULT_STAGING_RUNTIME = "991554514268-compute@developer.gserviceaccount.com"
RUNTIME_BASELINE = Path("leaderboard-runtime-before.json")
require = api.require


def log(stage, **kw):
    row = json.dumps({"stage": stage, **kw}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(row + "\n")
    print(row, flush=True)


def guard(env):
    for key, val in {
        "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
        "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": P,
        "ATHLETE_OS_RELEASE_ID": "leaderboard-1092", "ATHLETE_OS_ACTION": "leaderboard-staging-deploy",
    }.items():
        require(env.get(key) == val, f"Staging guard mismatch: {key}")
    require(env.get("ATHLETE_OS_RELEASE_APPROVAL") in {APPROVAL_CREATE, APPROVAL_REPAIR, APPROVAL_RUNTIME, APPROVAL_BROWSER, APPROVAL_HOSTING}, "Missing exact staging approval")
    require(re.fullmatch(r"[0-9a-f]{40}", env.get("GITHUB_SHA", "")) and
            env["GITHUB_SHA"] == env.get("ATHLETE_OS_SOURCE"), "Wrong workflow SHA")


def need_permissions(token, url, required):
    require(required <= api.permission_probe(token, url, required),
            "Existing staging identity lacks a required permission")


def asset(name, package):
    return (package / "hosting-overlay" / name.lstrip("/")).read_bytes()


def is_repair():
    return os.environ.get("ATHLETE_OS_RELEASE_APPROVAL") == APPROVAL_REPAIR


def is_runtime_resume():
    return os.environ.get("ATHLETE_OS_RELEASE_APPROVAL") == APPROVAL_RUNTIME


def browser_only():
    return os.environ.get("ATHLETE_OS_RELEASE_APPROVAL") == APPROVAL_BROWSER


def check_package(package):
    expected = PLAN["package"]
    if is_repair() or is_runtime_resume() or browser_only():
        pinned = PLAN["repair615"]
        require(expected["files"]["functions/entry.cjs"] == pinned["priorEntrySha256"], "Original package pin differs")
        expected = {**expected, "files": {**expected["files"], "functions/entry.cjs": pinned["entrySha256"]}}
    require(json.loads((package / "receipt.json").read_text()) == expected, "Package receipt differs")
    actual = {}
    for entry in package.rglob("*"):
        require(not entry.is_symlink(), "Unexpected package symlink")
        if entry.is_file() and entry != package / "receipt.json":
            actual[str(entry.relative_to(package))] = api.sha(entry.read_bytes())
    require(actual == expected["files"], "Exact eight-file package hashes differ")


def hosting_snapshot(token):
    row = api.request(token, HOST + SITE + "/channels/live/releases?pageSize=1")["releases"][0]
    version = row["version"]["name"]
    require((row["name"], version) == (PLAN["baseline"]["release"], PLAN["baseline"]["rollbackVersion"]),
            "Staging Hosting rollback baseline drifted")
    meta = api.request(token, HOST + version)
    require(meta["name"] == version and meta["status"] == "FINALIZED" and isinstance(meta.get("config"), dict),
            "Unverified staging Hosting version")
    files = api.manifest(token, version)
    require(len(files) > 500 and all(re.fullmatch(r"[0-9a-f]{64}", v) for v in files.values()),
            "Unverified staging Hosting inventory")
    return {"version": version, "release": row["name"], "config": meta["config"], "files": files}


def absent_function(token):
    try:
        api.request(token, CF + FUNCTION)
    except HTTPError as e:
        require(e.code == 404 and json.load(e).get("error", {}).get("status") == "NOT_FOUND",
                "Function absence not verified")
        return
    raise RuntimeError("Callable already exists; no update or retry allowed")


def failed_function(host, practice):
    pinned = PLAN["repair615"]
    op = api.request(practice, CF + pinned["failedOperation"])
    require(op.get("name") == pinned["failedOperation"] and op.get("done") is True
            and op.get("error", {}).get("code") == 3, "Original failed create operation differs")
    row = api.request(host, CF + FUNCTION)
    require(row.get("name") == FUNCTION and row.get("state") == "FAILED"
            and row.get("labels", {}).get("sandman-release") == "leaderboard-1092"
            and row.get("buildConfig", {}).get("build") == pinned["build"],
            "Refusing to patch anything except the exact failed #615 endpoint")
    try:
        api.request(host, "https://run.googleapis.com/v2/" + PARENT + "/services/getathleteleaderboard")
    except HTTPError as exc:
        require(exc.code == 404 and json.load(exc).get("error", {}).get("status") == "NOT_FOUND",
                "Prior Cloud Run service absence not verified")
    else:
        raise RuntimeError("Refusing to overwrite an existing Cloud Run service")
    return api.sha(json.dumps(row, sort_keys=True).encode())


def preflight(host, practice, package):
    check_package(package)
    need_permissions(host, PROJECT_IAM, {"run.services.get", "run.services.update", "run.services.setIamPolicy",
                                         "firebasehosting.sites.get", "firebasehosting.sites.update"})
    if browser_only():
        need_permissions(practice, PROJECT_IAM, {"cloudfunctions.operations.get"})
    else:
        required_write = "cloudfunctions.functions.update" if is_repair() or is_runtime_resume() else "cloudfunctions.functions.create"
        required = {required_write, "cloudfunctions.operations.get"}
        if not is_runtime_resume():
            required.add("cloudfunctions.functions.sourceCodeSet")
        need_permissions(practice, PROJECT_IAM, required)
        for account in (api.RUNTIME, api.BUILDER):
            need_permissions(practice, f"https://iam.googleapis.com/v1/projects/{P}/serviceAccounts/{account}:testIamPermissions",
                             {"iam.serviceAccounts.actAs"})
    require(api.RUNTIME.endswith("@" + P + ".iam.gserviceaccount.com") and
            api.BUILDER.endswith("@" + P + ".iam.gserviceaccount.com"), "Unsafe build or runtime identity")
    if browser_only():
        report=compare_621(host,practice)
        require(report["sourceBytesMatchReviewed"] is True, "Existing staged source does not match the reviewed package")
    elif is_runtime_resume():
        RUNTIME_BASELINE.write_text(json.dumps(verified_runtime_baseline(host, practice), sort_keys=True))
    elif is_repair():
        FAILED_BEFORE.write_text(failed_function(host, practice))
    else:
        absent_function(host)
    snapshot = hosting_snapshot(host)
    require(hosting_snapshot(host) == snapshot, "Staging baseline changed during capture")
    BEFORE.write_text(json.dumps(snapshot, sort_keys=True))
    log("PASS_RELEASE_PREFLIGHT", release=snapshot["release"], rollbackVersion=snapshot["version"],
        fileCount=len(snapshot["files"]))


def live_callable(host, runtime):
    v = api.request(host, CF + FUNCTION)
    build, svc = v.get("buildConfig", {}), v.get("serviceConfig", {})
    checks = {
        "name": v.get("name") == FUNCTION, "state": v.get("state") == "ACTIVE",
        "generation": v.get("environment") == "GEN_2", "entryPoint": build.get("entryPoint") == "getAthleteLeaderboard",
        "nodeRuntime": build.get("runtime") == "nodejs22", "runtimeAccount": svc.get("serviceAccountEmail") == runtime,
        "noRuntimeSecrets": not svc.get("secretEnvironmentVariables"),
        "releaseLabel": v.get("labels", {}).get("sandman-release") == "leaderboard-1092",
        "buildAccount": build.get("serviceAccount") == f"projects/{P}/serviceAccounts/{api.BUILDER}",
    }
    require(all(checks.values()), "Callable did not match: " + ", ".join(k for k,v in checks.items() if not v))
    return v


def active(host):
    return live_callable(host, api.RUNTIME)


def source_identity(row):
    source = row["buildConfig"].get("sourceProvenance", {}).get("resolvedStorageSource", {})
    require(source.get("bucket") in {"gcf-v2-sources-991554514268-us-central1",
               "gcf-v2-uploads-991554514268.us-central1.cloudfunctions.appspot.com"}
            and re.fullmatch(r"[A-Za-z0-9_./-]+", source.get("object",""))
            and ".." not in source.get("object","").split("/")
            and re.fullmatch(r"[0-9]+", str(source.get("generation",""))), "Unverified staging source generation")
    return source


def verify_deployed_source(host, row):
    source = source_identity(row)
    permissions = api.request(host, CF+FUNCTION+":testIamPermissions","POST",{"permissions":["cloudfunctions.functions.sourceCodeGet"]})
    require("cloudfunctions.functions.sourceCodeGet" in permissions.get("permissions",[]), "Existing staging account cannot verify the staged source")
    signed = api.request(host, CF+FUNCTION+":generateDownloadUrl","POST",{})["downloadUrl"]
    downloader=importlib.import_module("sprint3-group-skill-release")
    raw=downloader.download_resolved_source(signed,source,require_generation=True)
    expected = {k.removeprefix("functions/"):v for k,v in PLAN["package"]["files"].items() if k.startswith("functions/")}
    expected["entry.cjs"]=PLAN["repair615"]["entrySha256"]
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names=archive.namelist()
        require(len(names)==len(expected) and set(names)==set(expected), "Staging callable archive inventory differs")
        require(all(api.sha(archive.read(n))==expected[n] for n in names), "Staging callable archive hashes differ")
    return source


def verified_runtime_baseline(host, practice):
    p=PLAN["runtimeResume619"]
    prior=api.request(practice,CF+p["operation"])
    require(prior.get("name")==p["operation"] and prior.get("done") is True and not prior.get("error")
            and prior.get("response",{}).get("name")==FUNCTION
            and prior.get("response",{}).get("buildConfig",{}).get("build")==p["build"], "Run #619 operation differs")
    row=live_callable(host,DEFAULT_STAGING_RUNTIME)
    require(row["buildConfig"].get("build")==p["build"], "Existing build is not the exact repaired #619 build")
    service=row["serviceConfig"].get("service")
    allowed={f"projects/{i}/locations/us-central1/services/getathleteleaderboard" for i in (P,"991554514268")}
    require(service in allowed, "Unexpected staging Cloud Run service")
    transport=api.request(host,"https://run.googleapis.com/v2/"+PARENT+"/services/getathleteleaderboard")
    require(transport.get("name") in allowed and transport.get("invokerIamDisabled", False) is False,
            "Existing Cloud Run transport differs from the reviewed baseline")
    source=verify_deployed_source(host,row)
    require(live_callable(host,DEFAULT_STAGING_RUNTIME)==row, "Callable drifted during source verification")
    return {"configuration":api.sha(json.dumps(row,sort_keys=True).encode()), "source":source,"service":service,
            "revision":row["serviceConfig"]["revision"]}


def resume_runtime(host,practice,package):
    require(is_runtime_resume(), "Runtime-only repair not approved")
    check_package(package)
    require(hosting_snapshot(host)==json.loads(BEFORE.read_text()), "Staging Hosting drifted before account switch")
    before=json.loads(RUNTIME_BASELINE.read_text())
    require(verified_runtime_baseline(host,practice)==before, "Runtime baseline drift before account switch")
    log("submitting-runtime-account-only-update")
    operation=api.request(practice,CF+FUNCTION+"?updateMask=serviceConfig.serviceAccountEmail","PATCH",{
        "name":FUNCTION,"serviceConfig":{"serviceAccountEmail":api.RUNTIME}
    })
    log("runtime-account-update-submitted",operation=operation["name"])
    api.wait_operation(practice,operation["name"],FUNCTION)
    row=active(host)
    require(row["serviceConfig"]["service"]==before["service"] and
            source_identity(row)==before["source"] and row["buildConfig"]["build"]==PLAN["runtimeResume619"]["build"],
            "After account switch, branch or service source changed; no Hosting publish allowed")
    log("runtime-account-verified",revision=row["serviceConfig"]["revision"],sourceUnchanged=True)
    configure_transport(host,row)


def resume_browser(host, practice, package):
    require(browser_only(), "Only the staged browser check is authorized")
    check_package(package)
    require(hosting_snapshot(host)==json.loads(BEFORE.read_text()), "Staging Hosting drifted before browser check")
    current=active(host)
    report=compare_621(host,practice)
    require(report["sourceBytesMatchReviewed"] is True and active(host)==current,
            "Verified staged code or account changed")
    if not report["firebaseBrowserTransportReady"]:
        configure_transport(host,current)
    ready=active(host)
    require(ready["buildConfig"]["build"]==current["buildConfig"]["build"]
            and source_identity(ready)==source_identity(current)
            and ready["serviceConfig"]["service"]==current["serviceConfig"]["service"],
            "Function source changed while preparing browser sign-in")
    log("staging-browser-transport-verified",sourceUnchanged=True)


def create(host, practice, package):
    if browser_only():
        resume_browser(host,practice,package)
        return
    if is_runtime_resume():
        resume_runtime(host,practice,package)
        return
    check_package(package)
    require(hosting_snapshot(host) == json.loads(BEFORE.read_text()), "Staging Hosting drifted before Function create")
    if is_repair():
        require(failed_function(host, practice) == FAILED_BEFORE.read_text(), "Failed target drifted before upload")
    else:
        absent_function(host)
    upload = api.request(practice, CF + PARENT + "/functions:generateUploadUrl", "POST", {"environment": "GEN_2"})
    expected = upload.get("storageSource", {})
    upload_url = urlsplit(upload.get("uploadUrl", ""))
    require(expected.get("bucket") == "gcf-v2-uploads-991554514268.us-central1.cloudfunctions.appspot.com"
            and isinstance(expected.get("object"), str)
            and bool(expected["object"])
            and upload_url.scheme == "https" and upload_url.hostname == "storage.googleapis.com"
            and unquote(upload_url.path) == "/" + expected["bucket"] + "/" + expected["object"],
            "Unexpected staging source upload destination")
    storage = api.upload_gen2_source(upload, api.zip_source(package / "functions"))
    if is_repair():
        require(failed_function(host, practice) == FAILED_BEFORE.read_text(), "Failed target drifted before source update")
        require(hosting_snapshot(host) == json.loads(BEFORE.read_text()), "Hosting changed before repair")
        log("submitting-source-only-repair")
        op = api.request(practice, CF + FUNCTION + "?updateMask=buildConfig.source", "PATCH",
                         {"name": FUNCTION, "buildConfig": {"source": {"storageSource": storage}}})
        log("callable-repair-submitted", operation=op["name"])
    else:
        log("submitting-create-only-callable")
        op = api.request(practice, CF + PARENT + "/functions?functionId=getAthleteLeaderboard", "POST", {
            "name": FUNCTION, "environment": "GEN_2", "labels": {"sandman-release": "leaderboard-1092"},
            "buildConfig": {"runtime": "nodejs22", "entryPoint": "getAthleteLeaderboard",
                           "source": {"storageSource": storage},
                           "serviceAccount": f"projects/{P}/serviceAccounts/{api.BUILDER}"},
            "serviceConfig": {"serviceAccountEmail": api.RUNTIME, "availableMemory": "256Mi",
                              "availableCpu": "1", "timeoutSeconds": 60, "maxInstanceCount": 5,
                              "maxInstanceRequestConcurrency": 20, "ingressSettings": "ALLOW_ALL"}})
        log("callable-create-submitted", operation=op["name"])
    api.wait_operation(practice, op["name"], FUNCTION)
    v = active(host)
    log("callable-active", revision=v["serviceConfig"]["revision"])
    configure_transport(host,v)


def configure_transport(host, v):
    service = v["serviceConfig"]["service"]
    require(service in {f"projects/{i}/locations/us-central1/services/getathleteleaderboard"
                        for i in (P, "991554514268")}, "Unexpected Cloud Run service identity")
    require(v["buildConfig"].get("serviceAccount") == f"projects/{P}/serviceAccounts/{api.BUILDER}",
            "Unexpected callable build account")
    subprocess.run(["gcloud", "run", "services", "update", "getathleteleaderboard", "--project=" + P,
                    "--region=us-central1", "--no-invoker-iam-check", "--quiet"],
                   env={**os.environ, "CLOUDSDK_AUTH_ACCESS_TOKEN": host}, check=True, stdout=subprocess.DEVNULL)
    state = api.request(host, "https://run.googleapis.com/v2/" + PARENT + "/services/getathleteleaderboard")
    require(state.get("invokerIamDisabled") is True and state.get("ingress") == "INGRESS_TRAFFIC_ALL",
            "Firebase application-auth transport did not become active")
    log("application-auth-transport-configured")


def publish(host, package):
    require(not is_runtime_resume() and not browser_only(), "This mode does not authorize Hosting publication")
    check_package(package)
    result = json.loads(Path("leaderboard-staging-acceptance.json").read_text())
    require(result == {"project": P, "run": os.environ["GITHUB_RUN_ID"], "source": os.environ["GITHUB_SHA"],
                       "signedOutDenied": True, "youth": True, "teen": True, "cleanupVerified": True},
            "Signed-in staging acceptance and cleanup are required before Hosting writes")
    old = json.loads(BEFORE.read_text())
    require(hosting_snapshot(host) == old, "Hosting drift before publishing")
    publish_overlay(host, {p: asset(p, package) for p in PLAN["scope"]["hostingOverlay"]}, old, active(host))


def reviewed_browser_receipt(run, raw):
    require(run.get("id") == int(BROWSER_RUN) and run.get("head_sha") == BROWSER_SOURCE
            and run.get("head_branch") == "main" and run.get("event") == "workflow_dispatch"
            and run.get("path") == ".github/workflows/staging-exact-sha-release.yml"
            and run.get("conclusion") == "success" and run.get("run_attempt") == 1,
            "Exact successful staging browser run was not confirmed")
    require(api.sha(raw) == BROWSER_ARTIFACT_SHA256, "Staging browser evidence archive digest differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        receipt = json.loads(archive.read("leaderboard-staging-acceptance.json"))
    require(receipt == {"project": P, "run": BROWSER_RUN, "source": BROWSER_SOURCE, "signedOutDenied": True,
                        "youth": True, "teen": True, "cleanupVerified": True},
            "Staging acceptance and cleanup were not confirmed")


def publish_hosting_only(host, candidate, run, raw):
    guard(os.environ)
    require(os.environ["ATHLETE_OS_RELEASE_APPROVAL"] == APPROVAL_HOSTING, "Missing Hosting-only approval")
    reviewed_browser_receipt(run, raw)
    paths = PLAN["scope"]["hostingOverlay"]
    require(len(paths) == 3 and len(set(paths)) == 3, "Expected exactly three Hosting assets")
    assets = {p: (candidate / "public" / p.lstrip("/")).read_bytes() for p in paths}
    require(all(api.sha(data) == PLAN["package"]["files"]["hosting-overlay" + p] for p, data in assets.items()),
            "Reviewed Hosting asset hashes differ")
    old = hosting_snapshot(host)
    v = active(host)
    verify_deployed_source(host, v)
    transport = api.request(host, "https://run.googleapis.com/v2/" + PARENT + "/services/getathleteleaderboard")
    require(transport.get("name") in {f"projects/{i}/locations/us-central1/services/getathleteleaderboard"
                                    for i in (P, "991554514268")}
            and transport.get("invokerIamDisabled") is True and active(host) == v,
            "Staging browser transport or callable no longer matches")
    require(hosting_snapshot(host) == old, "Staging Hosting drifted during preflight")
    log("staging-hosting-only-preflight", browserRun=BROWSER_RUN, rollbackVersion=old["version"], assets=3)
    publish_overlay(host, assets, old, v)


def publish_overlay(host, assets, old, v):
    target = dict(old["files"])
    blobs = {}
    for path, data in assets.items():
        gz = gzip.compress(data, compresslevel=9, mtime=0)
        digest = api.sha(gz)
        target[path] = digest
        blobs[digest] = gz
    ver = api.request(host, HOST + SITE + "/versions", "POST", {"config": old["config"]})["name"]
    require(re.fullmatch(r"sites/sandman-combat-staging/versions/[a-zA-Z0-9_-]+", ver), "Unexpected Hosting version")
    log("hosting-candidate-created", version=ver, rollbackVersion=old["version"])
    allowed_upload = "https://upload-firebasehosting.googleapis.com/upload/" + ver + "/files"
    pending = set()
    entries = sorted(target.items())
    for start in range(0, len(entries), 900):
        out = api.request(host, HOST + ver + ":populateFiles", "POST", {"files": dict(entries[start:start+900])})
        needed = set(out.get("uploadRequiredHashes", []))
        require(needed <= blobs.keys() and (not needed or out.get("uploadUrl") == allowed_upload),
                "Unexpected upload requested for unrelated Hosting content")
        pending.update(needed)
    for digest in sorted(pending):
        api.request(host, allowed_upload + "/" + digest, "POST", blobs[digest], True)
    final = api.request(host, HOST + ver + "?updateMask=status", "PATCH", {"status": "FINALIZED"})
    require(final.get("status") == "FINALIZED" and final.get("config") == old["config"]
            and api.manifest(host, ver) == target, "Final candidate inventory differs")
    require(hosting_snapshot(host) == old and active(host) == v, "Service or Hosting drifted before publication")
    log("requesting-hosting-release", version=ver, rollbackVersion=old["version"])
    row = api.request(host, HOST + SITE + "/releases?" + urlencode({"versionName": ver}), "POST", {})
    latest = api.request(host, HOST + SITE + "/channels/live/releases?pageSize=1")["releases"][0]
    require(latest["name"] == row["name"] and latest["version"]["name"] == ver, "Live staging Hosting version differs")
    for path, data in assets.items():
        with urllib.request.urlopen(f"https://{P}.web.app{path}?release={ver.rsplit('/',1)[1]}", timeout=25) as response:
            require(response.geturl().startswith(f"https://{P}.web.app{path}?") and response.read() == data,
                    "Served asset bytes differ: " + path)
    require(active(host) == v, "Callable changed during publication")
    log("PASS_STAGING_RELEASE", release=row["name"], version=ver, rollbackVersion=old["version"], assets=3)


def compare_621(host, practice):
    prior_op = PLAN["runtimeResume619"]["operation"]
    new_op = PARENT + "/operations/operation-1796678488937-66211cf1bd388-11acd50a-1f37d509"

    def op_read(resource):
        row = api.request(practice, CF+resource)
        require(row.get("name")==resource and row.get("done") is True and not row.get("error")
                and row.get("response",{}).get("name")==FUNCTION, "Exact staging operation not confirmed")
        return row["response"]

    past = op_read(prior_op)
    update = op_read(new_op)
    live = active(host)
    live_build = live["buildConfig"].get("build")
    live_service = live["serviceConfig"].get("service")
    pinned = {f"projects/{p}/locations/us-central1/services/getathleteleaderboard" for p in (P,"991554514268")}
    require(live_service in pinned, "Current staging Cloud Run service name not verified")
    require(update["buildConfig"].get("build")==live_build
            and update["serviceConfig"].get("revision")==live["serviceConfig"].get("revision")
            and update["serviceConfig"].get("serviceAccountEmail")==api.RUNTIME
            and source_identity(update)==source_identity(live), "Current staging endpoint differs from exact #621 operation")
    runtime = api.request(host,"https://run.googleapis.com/v2/"+PARENT+"/services/getathleteleaderboard")
    require(runtime.get("name") in pinned, "Cloud Run resource not verified")
    require(past["buildConfig"].get("build")==PLAN["runtimeResume619"]["build"], "Previous staging build mismatch")
    # The signed generation download is verified against the pinned five-file callable manifest.
    try:
        source = verify_deployed_source(host,live)
    except (RuntimeError, ValueError, zipfile.BadZipFile) as exc:
        if str(exc) not in {"Staging callable archive inventory differs","Staging callable archive hashes differ"}:
            raise
        source = source_identity(live)
        bytes_match = False
    else:
        bytes_match = True
    require(active(host)==live, "Endpoint changed while comparing source")
    report = {
        "result": "LEADERBOARD_621_SOURCE_COMPARISON",
        "callableFilesVerified": 5 if bytes_match else 0, "sourceBytesMatchReviewed": bytes_match,
        "buildChanged": live_build!=past["buildConfig"].get("build"),
        "sourceReferenceChanged": source!=source_identity(past),
        "serviceReferenceChanged": live_service!=past["serviceConfig"].get("service"),
        "runtimeAccountMatches": True,
        "firebaseBrowserTransportReady": runtime.get("invokerIamDisabled") is True,
        "signedInChecksRan": False, "deployOrPublish": False,
    }
    print(json.dumps(report,sort_keys=True))
    return report


def guard_comparison(env):
    expected = {
        "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
        "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": P,
        "ATHLETE_OS_RELEASE_ID": "leaderboard-ready", "ATHLETE_OS_ACTION": "athlete-os-compare-readonly",
    }
    require(all(env.get(k)==v for k,v in expected.items()) and
            re.fullmatch(r"[0-9a-f]{40}", env.get("GITHUB_SHA","")) and env["GITHUB_SHA"]==env.get("ATHLETE_OS_SOURCE"),
            "Wrong protected read-only comparison scope")


def main():
    if sys.argv[1:]==["--compare-621-readonly"]:
        guard_comparison(os.environ)
        compare_621(os.environ["LB_COMPARE_HOST_TOKEN"], os.environ["LB_COMPARE_PRACTICE_TOKEN"])
        return
    guard(os.environ)
    phase, package_dir = sys.argv[1:]
    host = os.environ["LB_HOSTING_TOKEN"]
    package = Path(package_dir)
    if os.environ["ATHLETE_OS_RELEASE_APPROVAL"] == APPROVAL_HOSTING:
        require(phase == "publish-reviewed", "Hosting-only mode prohibits all other phases")
        evidence = Path(os.environ["LB_REVIEWED_EVIDENCE"])
        publish_hosting_only(host, package, json.loads((evidence / "run.json").read_text()), (evidence / "receipt.zip").read_bytes())
    elif phase == "preflight":
        preflight(host, os.environ["LB_PRACTICE_TOKEN"], package)
    elif phase == "create":
        create(host, os.environ["LB_PRACTICE_TOKEN"], package)
    elif phase == "publish":
        publish(host, package)
    else:
        raise RuntimeError("Unknown staging release phase")


if __name__ == "__main__":
    try:
        main()
    except HTTPError as exc:
        raise SystemExit(f"STOP_NO_RETRY: API returned HTTP {exc.code}") from None
    except (ValueError, KeyError, OSError, RuntimeError, subprocess.SubprocessError) as exc:
        raise SystemExit("STOP_NO_RETRY: " + (str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__)) from None
