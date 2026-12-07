"""Exact staging-only create, then guarded three-file Hosting publication."""
import gzip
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
    require(env.get("ATHLETE_OS_RELEASE_APPROVAL") in {APPROVAL_CREATE, APPROVAL_REPAIR}, "Missing exact staging approval")
    require(re.fullmatch(r"[0-9a-f]{40}", env.get("GITHUB_SHA", "")) and
            env["GITHUB_SHA"] == env.get("ATHLETE_OS_SOURCE"), "Wrong workflow SHA")


def need_permissions(token, url, required):
    require(required <= api.permission_probe(token, url, required),
            "Existing staging identity lacks a required permission")


def asset(name, package):
    return (package / "hosting-overlay" / name.lstrip("/")).read_bytes()


def is_repair():
    return os.environ.get("ATHLETE_OS_RELEASE_APPROVAL") == APPROVAL_REPAIR


def check_package(package):
    expected = PLAN["package"]
    if is_repair():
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
    required_write = "cloudfunctions.functions.update" if is_repair() else "cloudfunctions.functions.create"
    need_permissions(practice, PROJECT_IAM, {required_write,
                     "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get"})
    for account in (api.RUNTIME, api.BUILDER):
        need_permissions(practice, f"https://iam.googleapis.com/v1/projects/{P}/serviceAccounts/{account}:testIamPermissions",
                         {"iam.serviceAccounts.actAs"})
    require(api.RUNTIME.endswith("@" + P + ".iam.gserviceaccount.com") and
            api.BUILDER.endswith("@" + P + ".iam.gserviceaccount.com"), "Unsafe build or runtime identity")
    if is_repair():
        FAILED_BEFORE.write_text(failed_function(host, practice))
    else:
        absent_function(host)
    snapshot = hosting_snapshot(host)
    require(hosting_snapshot(host) == snapshot, "Staging baseline changed during capture")
    BEFORE.write_text(json.dumps(snapshot, sort_keys=True))
    log("PASS_RELEASE_PREFLIGHT", release=snapshot["release"], rollbackVersion=snapshot["version"],
        fileCount=len(snapshot["files"]))


def active(host):
    v = api.request(host, CF + FUNCTION)
    require(v.get("name") == FUNCTION and v.get("state") == "ACTIVE" and v.get("environment") == "GEN_2"
            and v.get("buildConfig", {}).get("entryPoint") == "getAthleteLeaderboard"
            and v["buildConfig"].get("runtime") == "nodejs22"
            and v["serviceConfig"].get("serviceAccountEmail") == api.RUNTIME
            and not v["serviceConfig"].get("secretEnvironmentVariables"),
            "Unexpected callable source/runtime/configuration")
    require(v["labels"].get("sandman-release") == "leaderboard-1092", "Unexpected release label")
    return v


def create(host, practice, package):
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
    service = v["serviceConfig"]["service"]
    require(service in {f"projects/{i}/locations/us-central1/services/getathleteleaderboard"
                        for i in (P, "991554514268")}, "Unexpected Cloud Run service identity")
    require(v["buildConfig"].get("serviceAccount") == f"projects/{P}/serviceAccounts/{api.BUILDER}",
            "Unexpected callable build account")
    log("callable-active", revision=v["serviceConfig"]["revision"])
    subprocess.run(["gcloud", "run", "services", "update", "getathleteleaderboard", "--project=" + P,
                    "--region=us-central1", "--no-invoker-iam-check", "--quiet"],
                   env={**os.environ, "CLOUDSDK_AUTH_ACCESS_TOKEN": host}, check=True, stdout=subprocess.DEVNULL)
    state = api.request(host, "https://run.googleapis.com/v2/" + PARENT + "/services/getathleteleaderboard")
    require(state.get("invokerIamDisabled") is True and state.get("ingress") == "INGRESS_TRAFFIC_ALL",
            "Firebase application-auth transport did not become active")
    log("application-auth-transport-configured")


def publish(host, package):
    check_package(package)
    result = json.loads(Path("leaderboard-staging-acceptance.json").read_text())
    require(result == {"project": P, "run": os.environ["GITHUB_RUN_ID"], "source": os.environ["GITHUB_SHA"],
                       "signedOutDenied": True, "youth": True, "teen": True, "cleanupVerified": True},
            "Signed-in staging acceptance and cleanup are required before Hosting writes")
    old = json.loads(BEFORE.read_text())
    require(hosting_snapshot(host) == old, "Hosting drift before publishing")
    v = active(host)
    target = dict(old["files"])
    blobs = {}
    for path in PLAN["scope"]["hostingOverlay"]:
        gz = gzip.compress(asset(path, package), compresslevel=9, mtime=0)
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
    for path in PLAN["scope"]["hostingOverlay"]:
        with urllib.request.urlopen(f"https://{P}.web.app{path}?release={ver.rsplit('/',1)[1]}", timeout=25) as response:
            require(response.geturl().startswith(f"https://{P}.web.app{path}?") and response.read() == asset(path, package),
                    "Served asset bytes differ: " + path)
    require(active(host) == v, "Callable changed during publication")
    log("PASS_STAGING_RELEASE", release=row["name"], version=ver, rollbackVersion=old["version"], assets=3)


def main():
    guard(os.environ)
    phase, package_dir = sys.argv[1:]
    host = os.environ["LB_HOSTING_TOKEN"]
    package = Path(package_dir)
    if phase == "preflight":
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
