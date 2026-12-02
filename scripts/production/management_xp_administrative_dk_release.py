"""Exact-scope protected Administrative DK release."""
import io
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, build_opener
from zipfile import ZipFile

import management_xp_preflight as xp
import management_xp_release as release

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/staging"))
helpers = importlib.import_module("pr614-staging-deploy")
require = xp.require
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = "management-xp-administrative-dk-release.yml"
REVIEWED = "440c26e187091ce0e9e65cd43bc607e38f7f4415"
STAGING = "sandman-combat-staging"
PRODUCTION = "sandmandashboard"
PRODUCTION_EVIDENCE_SHA = "2137807bdea83d25c336dc8ef5ca616945b7161d"
PRODUCTION_RECOVERY_STATE = "20a9c1576276d5ba687f6756d3037e45a641678714b161090fee6c5920bf90c3"
PRODUCTION_SECOND_STATE = "4ede2e380c70d5c98b0467e68acca97c5bb57768170472ad51ea591d7b9449e9"
PRODUCTION_SECOND_REVISION = "resolvemanagementinactivitystate-00001-tec"
PRODUCTION_SECOND_GENERATION = "1796248730745508"
PRODUCTION_RECOVERY_REVISION = "createmanagementxpadjustment-00021-reh"
RECOVERY_SHA = "6b39bfea4f37515c9539c9eef037754eb107956a"
RECOVERY_DIGEST = "1e921e65c7c3d60cd6410cf3238d2d0300966f56a709d16d872a425679dafda1"
RECOVERY_REVISION = "createmanagementxpadjustment-00001-ril"
NAMES = ("createManagementXpAdjustment", "resolveManagementInactivityState")
ASSETS = ("/management/xp-adjustments/index.html", "/management/xp-adjustments/xp-adjustments.js")
SOURCE = ("functions/src/index.ts", "functions/src/management/managementXpTools.ts",
          "functions/src/modules/decay/decayRelaunchPolicy.ts",
          "tests/functions/decay-production-relaunch.test.mjs",
          "tests/functions/management-xp-classification.test.mjs",
          *("public" + asset for asset in ASSETS))
CF = "https://cloudfunctions.googleapis.com/v2/"
RUN = "https://run.googleapis.com/v2/"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
OUTPUT = Path("dk-release.json")


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args]).strip()


def guard(phase, project, sha):
    for key, value in {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": REPO + "/.github/workflows/" + WORKFLOW + "@refs/heads/main",
        "GITHUB_SHA": sha, "CONFIRM_PROJECT": project, "CONFIRM_SHA": sha,
        "RELEASE_APPROVAL": "APPROVE_ADMINISTRATIVE_DK_" + phase.upper().replace("-", "_"),
    }.items():
        require(os.environ.get(key) == value, "Unexpected " + key)
    require(re.fullmatch(r"[0-9a-f]{40}", sha) and git("rev-parse", "HEAD").decode() == sha,
            "Candidate checkout mismatch")
    require(not git("diff", REVIEWED, "HEAD", "--", *SOURCE), "Reviewed DK application files changed")
    changed = git("status", "--porcelain", "--untracked-files=no").decode()
    require(not changed, "Candidate checkout modified:\n" + changed)


def bundle(sha):
    # Reuse the existing compiled, dependency-closure packager with only these exports.
    helpers.SHA = sha
    helpers.FUNCTIONS = dict.fromkeys(NAMES, 2)
    helpers.ENTRY_POINTS = dict.fromkeys(NAMES, "lib/management/managementXpTools.js")
    helpers.guard = lambda _: None  # The DK workflow guard has already run.
    build_root = Path(os.environ["RUNNER_TEMP"]) / "dk-build"
    require(build_root.resolve() == build_root and build_root != ROOT,
            "Expected an isolated DK build worktree")
    subprocess.run(["git", "-C", str(build_root), "diff", "--exit-code", "HEAD",
                    "--", ".", ":!functions/lib"], check=True)
    os.environ["PR614_BUILD_ROOT"] = str(build_root)
    os.environ["CANDIDATE_PACKAGE"] = str(Path(os.environ["RUNNER_TEMP"]) / "dk-functions.zip")
    helpers.package()
    path = Path(os.environ["CANDIDATE_PACKAGE"])
    package = path.read_bytes()
    return package, package_hashes(package, sha)


def package_hashes(package, sha):
    with ZipFile(io.BytesIO(package)) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)), "Duplicate Function package entries")
        require(archive.read("APPLICATION_SHA") == (sha + "\n").encode(),
                "Packaged application SHA differs")
        return {name: xp.sha(archive.read(name)) for name in names}


def prepare_package(phase, sha):
    require(not any(os.environ.get(key) for key in
                    ("GOOGLE_APPLICATION_CREDENTIALS", "CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE",
                     "GOOGLE_GHA_CREDS_PATH", "FIREBASE_CONFIG")),
            "Prepare and smoke-test the package before cloud authentication")
    package, hashes = bundle(sha)
    if phase != "ci":
        if phase == "staging":
            artifact_path = os.environ["RECOVERY_ARTIFACT"]
            with ZipFile(artifact_path) as artifact:
                receipt = json.loads(artifact.read("dk-release.json"))
            require(receipt["sha"] == RECOVERY_SHA and receipt["project"] == STAGING
                    and receipt["runId"] == "46930586828" and receipt["scope"] == list(NAMES)
                    and receipt["status"] == "STOP_NO_RETRY" and receipt["revisions"] == {}
                    and receipt["lastOperation"] == NAMES[0], "Unexpected staging recovery receipt")
        else:
            artifact_path = os.environ["STAGING_ARTIFACT"]
            receipt = evidence("STAGING", sha)
        with ZipFile(artifact_path) as artifact:
            package = artifact.read("dk-functions.zip")
        recovered = package_hashes(package, RECOVERY_SHA)
        require(xp.sha(package) == RECOVERY_DIGEST == receipt["packageSha256"]
                and sha_json(recovered) == receipt["packageFilesSha256"]
                and {k: v for k, v in recovered.items() if k != "APPLICATION_SHA"}
                    == {k: v for k, v in hashes.items() if k != "APPLICATION_SHA"},
                "Sealed recovery package differs from the verified local build")
    path = ROOT / "dk-functions.zip"
    with path.open("xb") as stream:
        stream.write(package)
    path.chmod(0o444)
    with Path(os.environ["GITHUB_ENV"]).open("a") as stream:
        stream.write("DK_PACKAGE_SHA256=" + xp.sha(package) + "\n")
    print("Verified DK package SHA-256: " + xp.sha(package), flush=True)


def get(url, token):
    return release.json_request("Read " + url, url, "GET", token)


def sha_json(data):
    return xp.sha(json.dumps(data, sort_keys=True, separators=(",", ":")).encode())


def resolved_source(fn, project, token):
    build = fn["buildConfig"]
    pointer = (build.get("sourceProvenance") or {}).get("resolvedStorageSource") or {}
    name = fn["name"].rsplit("/", 1)[-1]
    ref = {key: str(pointer.get(key, "")) for key in ("bucket", "object", "generation")}
    require(ref["object"] == f"{name}/function-source.zip"
            and re.fullmatch(r"[1-9][0-9]*", ref["generation"]),
            "Missing generation-pinned Function source")
    number = "991554514268" if project == STAGING else "889326401061"
    require(ref["bucket"] == f"gcf-v2-sources-{number}-us-central1",
            "Rollback source outside the target project")
    url = ("https://storage.googleapis.com/storage/v1/b/" + ref["bucket"] + "/o/"
           + quote(ref["object"], safe="") + "?" + urlencode({"alt": "media", "generation": ref["generation"]}))
    data = release.request("Read immutable Function archive", url, "GET", token=token)
    with ZipFile(io.BytesIO(data)) as archive:
        hashes = {name: xp.sha(archive.read(name)) for name in archive.namelist() if not name.endswith("/")}
    return {"source": ref, "digest": xp.sha(data)}, hashes


def serving_revision(service, fn, run):
    revision = run.get("latestReadyRevision", "")
    prefix = service + "/revisions/"
    short = revision.removeprefix(prefix)
    traffic = run.get("trafficStatuses") or []
    checks = {
        "revisionIdentity": bool(short) and "/" not in short and short == fn["serviceConfig"].get("revision"),
        "reconciled": not run.get("reconciling"),
        "ready": run.get("terminalCondition", {}).get("state") == "CONDITION_SUCCEEDED",
        "allTrafficToReadyRevision": len(traffic) == 1 and traffic[0].get("percent") == 100
        and traffic[0].get("revision") in (short, prefix + short),
    }
    detail = {"checks": checks, "latestReadyRevision": revision,
              "functionRevision": fn["serviceConfig"].get("revision"),
              "traffic": [{"revision": row.get("revision"), "percent": row.get("percent")} for row in traffic]}
    require(all(checks.values()), "Serving-state verification failed: " + json.dumps(detail, sort_keys=True))
    return prefix + short


def snapshot(name, project, token, *, wait_for_reconciliation=False):
    parent = "projects/" + project + "/locations/us-central1"
    f_url = CF + parent + "/functions/" + name
    try:
        fn = get(f_url, token)
    except RuntimeError as error:
        if (project == STAGING or name == NAMES[1]) and str(error).endswith("returned HTTP 404"):
            return None
        raise
    service = parent + "/services/" + name.lower()
    require(fn["name"] == parent + "/functions/" + name and fn["state"] == "ACTIVE"
            and fn["environment"] == "GEN_2" and fn["serviceConfig"]["service"] == service
            and not fn.get("eventTrigger"), name + ": unexpected Function identity or state")
    run = get(RUN + service, token)
    if wait_for_reconciliation:
        # After a completed write, poll reads only while Google reports reconciliation.
        for _ in range(12):
            if not run.get("reconciling") or run.get("terminalCondition", {}).get("state") == "CONDITION_FAILED":
                break
            time.sleep(5)
            fn = get(f_url, token)
            run = get(RUN + service, token)
        require(fn.get("name") == parent + "/functions/" + name and fn.get("state") == "ACTIVE"
                and fn.get("serviceConfig", {}).get("service") == service,
                name + ": Function identity or state drift during reconciliation")
    revision = serving_revision(service, fn, run)
    require(get(RUN + revision, token)["name"] == revision, name + ": rollback revision unavailable")
    return {"function": fn, "run": run, "readyRevision": revision,
            "functionIam": get(f_url + ":getIamPolicy", token),
            "runIam": get(RUN + service + ":getIamPolicy", token)}


def hosting_baseline(project, token):
    helpers.SITE = "sites/" + (STAGING if project == STAGING else "sandman-main")
    active, = get(HOST + helpers.SITE + "/releases?pageSize=1", token)["releases"]
    version = active["version"]["name"]
    require(re.fullmatch(re.escape(helpers.SITE) + r"/versions/[\w-]+", version), "Wrong Hosting target")
    config = get(HOST + version, token)
    require(config["status"] == "FINALIZED", "Hosting rollback version is not finalized")
    manifest = xp.inventory.manifest(lambda url: get(url, token), version)
    require(project == STAGING or set(ASSETS) <= manifest.keys(), "Production XP Management Hosting paths are missing")
    return {"release": active["name"], "version": version, "manifest": manifest, "config": config["config"]}


def capture(project, token):
    states = {name: snapshot(name, project, token) for name in NAMES}
    require(project == STAGING or states[NAMES[0]] is not None, "Existing production XP Function is missing")
    rollback = {}
    for name, state in states.items():
        if state is None:
            service_url = RUN + f"projects/{project}/locations/us-central1/services/" + name.lower()
            try:
                get(service_url, token)
            except RuntimeError as error:
                require(str(error).endswith("returned HTTP 404"), "Cannot verify absent Cloud Run service")
            else:
                raise RuntimeError("Orphaned Cloud Run service at create target")
            rollback[name] = {"operation": "create-only", "priorState": "absent"}
            continue
        fn = state["function"]
        markers = {"SANDMAN_STAGING_ACK", "SANDMAN_STAGING_PROJECT_ID"} & fn["serviceConfig"].get(
            "environmentVariables", {}).keys()
        require(project == STAGING or not markers, "Production Function contains staging configuration")
        archive, _ = resolved_source(fn, project, token)
        rollback[name] = {**archive, "operation": "update-source", "stateSha256": sha_json(state),
                          "revision": state["readyRevision"]}
    hosting = hosting_baseline(project, token)
    return states, hosting, {"functions": rollback, "hosting": {
        "release": hosting["release"], "version": hosting["version"], "sha256": sha_json(hosting)}}


def verify_permissions(project, states, token):
    needed = {"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet",
              "firebasehosting.sites.update"}
    if any(state is None for state in states.values()):
        needed.update(("cloudfunctions.functions.create", "run.services.update"))
    elif project == PRODUCTION and states[NAMES[1]]["run"].get("invokerIamDisabled") is not True:
        needed.add("run.services.update")
    url = f"https://cloudresourcemanager.googleapis.com/v1/projects/{project}:testIamPermissions"
    granted = release.json_request("Check scoped release permissions", url, "POST", token,
                                   {"permissions": sorted(needed)}).get("permissions", [])
    require(needed <= set(granted), "Missing required permissions: " + ", ".join(sorted(needed - set(granted))))


def deployment_configuration(state):
    config = release.configuration(state)
    # Cloud Run updates these build provenance pointers on source-only deployments.
    # Keep the build identity, image repository, network, runtime and all IAM fields.
    build = config["run"].get("buildConfig", {})
    for key in ("name", "sourceLocation"):
        build.pop(key, None)
    return config


def recover_production_callable(state, token, hashes, before):
    name = NAMES[0]
    require(state is not None and sha_json(state) == PRODUCTION_RECOVERY_STATE
            and state["readyRevision"].endswith("/" + PRODUCTION_RECOVERY_REVISION),
            "Production callable differs from the inspected recovery state")
    archive, actual = resolved_source(state["function"], PRODUCTION, token)
    require(archive["digest"] == RECOVERY_DIGEST and actual == hashes,
            "Existing production callable source differs from the approved ZIP")
    require(get(RUN + before["revision"], token)["name"] == before["revision"],
            "Pinned production rollback revision is unavailable")
    ref = before["source"]
    require(ref["bucket"] == "gcf-v2-sources-889326401061-us-central1"
            and ref["object"] == name + "/function-source.zip"
            and re.fullmatch(r"[1-9][0-9]*", ref["generation"]), "Unexpected rollback source")
    url = ("https://storage.googleapis.com/storage/v1/b/" + ref["bucket"] + "/o/"
           + quote(ref["object"], safe="") + "?" + urlencode({"alt": "media", "generation": ref["generation"]}))
    data = release.request("Verify original immutable production rollback archive", url, "GET", token=token)
    require(xp.sha(data) == before["digest"], "Original production rollback archive differs")
    check_callable_auth(name, PRODUCTION)
    print(json.dumps({"retainedRevision": state["readyRevision"], "source": archive,
                      "originalRollbackRevision": before["revision"]}), flush=True)
    return state["readyRevision"]


def recover_second_production_callable(state, token, hashes):
    name = NAMES[1]
    require(state is not None and sha_json(state) == PRODUCTION_SECOND_STATE
            and state["readyRevision"].endswith("/" + PRODUCTION_SECOND_REVISION),
            "Second production callable differs from the inspected recovery state")
    archive, actual = resolved_source(state["function"], PRODUCTION, token)
    require(archive["source"]["generation"] == PRODUCTION_SECOND_GENERATION
            and archive["digest"] == RECOVERY_DIGEST and actual == hashes,
            "Existing second callable source differs from the approved ZIP")
    print(json.dumps({"retainedSecondRevision": state["readyRevision"], "source": archive}), flush=True)
    require(state["run"].get("invokerIamDisabled") is True
            and not state["runIam"].get("bindings") and not state["functionIam"].get("bindings")
            and snapshot(name, PRODUCTION, token) == state,
            "Operator-configured callable transport or IAM drift")
    check_callable_auth(name, PRODUCTION)
    return state["readyRevision"]


def apply(name, before, template, project, token, package, file_hashes):
    parent = f"projects/{project}/locations/us-central1"
    collection = CF + parent + "/functions"
    resource = parent + "/functions/" + name
    require(snapshot(name, project, token) == before, name + ": Function baseline drift")
    generated = release.json_request("Generate source upload", collection + ":generateUploadUrl",
                                     "POST", token, {"environment": "GEN_2"})
    storage = release.upload_target(generated)
    release.request("Upload approved Function source", generated["uploadUrl"], "PUT",
                    package, content_type="application/zip")
    require(snapshot(name, project, token) == before, name + ": Function baseline drift before write")
    source = {"storageSource": storage}
    if before:
        build_config = {"source": source}
        url = CF + resource + "?updateMask=buildConfig.source.storageSource"
        result = release.json_request(name + " source-only update", url, "PATCH", token,
                                      {"name": resource, "buildConfig": build_config})
    else:
        if template:
            build = template["function"]["buildConfig"]
            config = template["function"]["serviceConfig"]
        else:
            require(project == STAGING, "Missing production runtime template")
            build = {"runtime": "nodejs22",
                     "serviceAccount": f"projects/{project}/serviceAccounts/sandman-practice-build@{project}.iam.gserviceaccount.com"}
            config = {"serviceAccountEmail": f"sandman-billing-runtime@{project}.iam.gserviceaccount.com",
                      "environmentVariables": {"SANDMAN_STAGING_ACK": STAGING, "SANDMAN_STAGING_PROJECT_ID": STAGING}}
        identity = config["serviceAccountEmail"]
        require(identity.endswith("@" + project + ".iam.gserviceaccount.com")
                or identity == ("991554514268" if project == STAGING else "889326401061")
                + "-compute@developer.gserviceaccount.com", "Unexpected runtime identity")
        build_config = {"runtime": build["runtime"], "entryPoint": name, "source": source}
        for key in ("serviceAccount", "workerPool", "dockerRepository"):
            if key in build:
                build_config[key] = build[key]
        service_config = {key: config[key] for key in (
            "serviceAccountEmail", "ingressSettings", "timeoutSeconds", "availableMemory",
            "availableCpu", "maxInstanceCount", "maxInstanceRequestConcurrency", "vpcConnector",
            "vpcConnectorEgressSettings", "environmentVariables") if key in config}
        if "environmentVariables" in service_config:
            service_config["environmentVariables"] = {
                **service_config["environmentVariables"], "FUNCTION_TARGET": name,
            }
        payload = {"name": resource, "environment": "GEN_2", "buildConfig": build_config,
                   "serviceConfig": service_config}
        result = release.json_request(name + " create-only", collection + "?functionId=" + name,
                                      "POST", token, payload)
    operation = result["name"]
    require(re.fullmatch(re.escape(parent) + r"/operations/[\w-]+", operation), "Unexpected operation")
    print(json.dumps({"function": name, "operation": operation}), flush=True)
    for _ in range(120):
        result = get(CF + operation, token)
        if result.get("done"):
            require(not result.get("error") and result.get("response", {}).get("name") == resource,
                    name + ": Function operation failed")
            break
        time.sleep(5)
    else:
        raise RuntimeError(name + ": Function operation timed out")
    after = snapshot(name, project, token, wait_for_reconciliation=True)
    _, actual = resolved_source(after["function"], project, token)
    require(actual == file_hashes, name + ": deployed archive differs")
    if before:
        require(deployment_configuration(after) == deployment_configuration(before),
                name + ": Function configuration or IAM drift")
    else:
        require(after["function"]["serviceConfig"]["serviceAccountEmail"] == identity,
                name + ": new Function runtime identity differs")
        after = enable_callable_transport(name, project, token, after)
    check_callable_auth(name, project)
    return after["readyRevision"]


def enable_callable_transport(name, project, token, before):
    require(not before["runIam"].get("bindings") and not before["functionIam"].get("bindings"),
            name + ": unexpected callable IAM bindings")
    require(snapshot(name, project, token) == before, name + ": callable drift before transport verification")
    if before["run"].get("invokerIamDisabled") is not True:
        subprocess.run(["gcloud", "run", "services", "update", name.lower(), "--project=" + project,
                        "--region=us-central1", "--no-invoker-iam-check", "--quiet"],
                       check=True, timeout=300)
    after = snapshot(name, project, token, wait_for_reconciliation=True)
    require(after["run"].get("invokerIamDisabled") is True and after["runIam"] == before["runIam"]
            and after["functionIam"] == before["functionIam"]
            and after["readyRevision"] == before["readyRevision"]
            and after["function"]["buildConfig"] == before["function"]["buildConfig"],
            name + ": callable transport or source verification failed")
    return after


def check_callable_auth(name, project):
    request = Request(f"https://us-central1-{project}.cloudfunctions.net/{name}",
                      b'{"data":{}}', {"Content-Type": "application/json"})
    try:
        with build_opener(xp.inventory.NoRedirect()).open(request, timeout=30):
            raise RuntimeError(name + ": signed-out request unexpectedly succeeded")
    except HTTPError as error:
        require(error.code == 401 and json.load(error).get("error", {}).get("status") == "UNAUTHENTICATED",
                name + ": signed-out request did not reach the callable auth guard")


def recover_staging_callable(state, token, hashes):
    name = NAMES[0]
    require(state is not None, "The existing staging recovery callable is missing")
    fn = state["function"]
    build, runtime = fn["buildConfig"], fn["serviceConfig"]
    require(state["readyRevision"].rsplit("/", 1)[-1] == RECOVERY_REVISION
            and build["entryPoint"] == name and build["runtime"] == "nodejs22"
            and build["serviceAccount"] == f"projects/{STAGING}/serviceAccounts/sandman-practice-build@{STAGING}.iam.gserviceaccount.com"
            and runtime["serviceAccountEmail"] == f"sandman-billing-runtime@{STAGING}.iam.gserviceaccount.com"
            and state["run"]["template"]["serviceAccount"] == runtime["serviceAccountEmail"],
            "Recovered staging callable revision or identity differs")
    archive, actual = resolved_source(fn, STAGING, token)
    require(archive["digest"] == RECOVERY_DIGEST and actual == hashes,
            "Recovered staging callable source differs from the sealed package")
    print(json.dumps({"recoveredRevision": state["readyRevision"], "source": archive,
                      "runtime": runtime["serviceAccountEmail"], "traffic": state["run"]["trafficStatuses"]}),
          flush=True)
    after = enable_callable_transport(name, STAGING, token, state)
    check_callable_auth(name, STAGING)
    return after["readyRevision"]


def publish(project, before, token):
    require(hosting_baseline(project, token) == before, "Hosting baseline drift")
    expected = dict(before["manifest"])
    bodies = {}
    for asset in ASSETS:
        body = helpers.gzip((ROOT / ("public" + asset)).read_bytes())
        digest = xp.sha(body)
        expected[asset] = digest
        bodies[digest] = body
    version = release.json_request("Create scoped Hosting version", HOST + helpers.SITE + "/versions",
                                   "POST", token, {"config": before["config"]})["name"]
    require(re.fullmatch(re.escape(helpers.SITE) + r"/versions/[\w-]+", version), "Hosting version target differs")
    items = list(expected.items())
    upload_url = "https://upload-firebasehosting.googleapis.com/upload/" + version + "/files"
    for start in range(0, len(items), 900):
        result = release.json_request("Populate scoped Hosting overlay", HOST + version + ":populateFiles",
                                      "POST", token, {"files": dict(items[start:start + 900])})
        require(result.get("uploadUrl") in (None, upload_url), "Unexpected Hosting upload origin")
        for digest in result.get("uploadRequiredHashes", []):
            require(digest in bodies and result.get("uploadUrl") == upload_url,
                    "Hosting requested an unrelated upload")
            release.request("Upload approved XP Management asset", upload_url + "/" + digest,
                            "POST", bodies[digest], token, "application/octet-stream")
    release.json_request("Finalize Hosting version", HOST + version + "?update_mask=status", "PATCH",
                         token, {"status": "FINALIZED"})
    helpers.HOSTING_API = HOST
    helpers.verify_hosting_version(version, before["config"], expected, token)
    require(hosting_baseline(project, token) == before, "Hosting drift before publish")
    url = HOST + helpers.SITE + "/releases?" + urlencode({"versionName": version})
    published = release.json_request("Publish exact XP Management overlay", url, "POST", token, {})["name"]
    after = hosting_baseline(project, token)
    require(after == {"release": published, "version": version, "config": before["config"],
                      "manifest": expected}, "Published Hosting overlay mismatch")
    origin = "https://sandman-combat-staging.web.app" if project == STAGING else "https://sandmancombat.com"
    for asset in ASSETS:
        route = asset.removesuffix("index.html")
        actual = release.request("Verify live XP Management asset", origin + route + "?" +
                                 urlencode({"release": published}), "GET")
        require(actual == (ROOT / ("public" + asset)).read_bytes(), "Live Hosting bytes differ: " + asset)
    return published


def evidence(kind, sha):
    with ZipFile(os.environ[kind + "_ARTIFACT"]) as artifact:
        data = json.loads(artifact.read("dk-release.json"))
        require(data["sha"] == PRODUCTION_EVIDENCE_SHA and data["scope"] == list(NAMES), "Release evidence scope differs")
        if kind == "STAGING":
            acceptance = json.loads(artifact.read("dk-acceptance.json"))
            require(data["status"] == "PASS_STAGING_DEPLOY" and data["project"] == STAGING
                    and set(data["revisions"]) == set(NAMES)
                    and data["hostingRelease"].startswith(f"sites/{STAGING}/releases/")
                    and acceptance.get("ok") is True and acceptance["projectId"] == STAGING
                    and acceptance["runId"] == data["runId"], "Authenticated staging evidence differs")
        else:
            require(data["status"] == "PASS_PRODUCTION_PREFLIGHT" and data["project"] == PRODUCTION,
                    "Production preflight receipt differs")
    return data


def repair_production_target(token):
    name = NAMES[1]
    before = snapshot(name, PRODUCTION, token)
    require(before is not None and sha_json(before) == PRODUCTION_SECOND_STATE,
            "Production callable no longer matches the inspected repair baseline")
    fn = before["function"]
    ref = fn["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    variables = fn["serviceConfig"]["environmentVariables"]
    require(fn["buildConfig"]["entryPoint"] == name
            and variables.get("FUNCTION_TARGET") == NAMES[0]
            and str(ref["generation"]) == PRODUCTION_SECOND_GENERATION
            and before["run"].get("invokerIamDisabled") is True
            and not before["runIam"].get("bindings") and not before["functionIam"].get("bindings"),
            "Unexpected source, runtime target or IAM at repair boundary")
    expected = deployment_configuration(before)
    expected["service"]["environmentVariables"]["FUNCTION_TARGET"] = name
    for container in expected["run"]["template"]["containers"]:
        for env in container.get("env", []):
            if env["name"] == "FUNCTION_TARGET":
                require(env.get("value") == NAMES[0], "Unexpected serving runtime target")
                env["value"] = name
    require(snapshot(name, PRODUCTION, token) == before, "Production callable changed before repair")
    url = CF + fn["name"] + "?updateMask=serviceConfig.environmentVariables"
    result = release.json_request("Repair only the inherited runtime target", url, "PATCH", token, {
        "name": fn["name"], "serviceConfig": {"environmentVariables": {**variables, "FUNCTION_TARGET": name}},
    })
    operation = result["name"]
    require(re.fullmatch(r"projects/sandmandashboard/locations/us-central1/operations/[\w-]+", operation),
            "Unexpected runtime-target repair operation")
    print(json.dumps({"repairOperation": operation, "function": name}), flush=True)
    for _ in range(120):
        result = get(CF + operation, token)
        if result.get("done"):
            require(not result.get("error") and result.get("response", {}).get("name") == fn["name"],
                    "Runtime-target repair operation failed")
            break
        time.sleep(5)
    else:
        raise RuntimeError("Runtime-target repair operation timed out")
    after = snapshot(name, PRODUCTION, token, wait_for_reconciliation=True)
    require(after["function"]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"] == ref
            and after["readyRevision"] != before["readyRevision"]
            and deployment_configuration(after) == expected, "Runtime-target repair or invariant check failed")
    check_callable_auth(name, PRODUCTION)
    OUTPUT.write_text(json.dumps({"status": "PASS_PRODUCTION_TARGET_REPAIR",
                                  "function": name, "revision": after["readyRevision"],
                                  "source": ref, "operation": operation}, indent=2) + "\n")


def cloud_token(project):
    credentials = os.environ.get("CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE", "")
    require(Path(credentials).is_file(), "Protected Google credential file missing")
    token = subprocess.check_output(["gcloud", "auth", "print-access-token", "--quiet",
                                     "--project", project], text=True).strip()
    require(token and not any(char.isspace() for char in token), "Google credential returned no token")
    return token


def main():
    phase = os.environ["PHASE"]
    require(phase in ("staging", "production-preflight", "production-release", "production-target-repair"), "Invalid phase")
    project = STAGING if phase == "staging" else PRODUCTION
    sha = os.environ["CONFIRM_SHA"]
    guard(phase, project, sha)
    if phase == "production-target-repair":
        require(not sys.argv[1:], "Unexpected repair arguments")
        repair_production_target(cloud_token(project))
        return
    if sys.argv[1:] == ["prepare-package"]:
        prepare_package(phase, sha)
        return
    require(not sys.argv[1:], "Unknown release command")
    package = (ROOT / "dk-functions.zip").read_bytes()
    digest = xp.sha(package)
    require(digest == os.environ.get("DK_PACKAGE_SHA256"), "Verified package checksum changed")
    require(digest == RECOVERY_DIGEST, "Unexpected recovery package checksum")
    file_hashes = package_hashes(package, RECOVERY_SHA)
    staged = evidence("STAGING", sha) if project == PRODUCTION else None
    if staged:
        require(digest == staged["packageSha256"] and sha_json(file_hashes) == staged["packageFilesSha256"],
                "Production package differs from authenticated staging")
    preflight = evidence("PREFLIGHT", sha) if phase == "production-release" else None
    token = cloud_token(project)
    states, hosting, baseline = capture(project, token)
    verify_permissions(project, states, token)
    receipt = {"status": "STOP_NO_RETRY", "project": project, "sha": sha, "scope": list(NAMES),
               "runId": os.environ["GITHUB_RUN_ID"], "rollback": baseline,
               "packageSha256": digest, "packageFilesSha256": sha_json(file_hashes), "revisions": {},
               "stagingRun": staged["runId"] if staged else None}

    def save():
        OUTPUT.write_text(json.dumps(receipt, sort_keys=True, indent=2) + "\n")

    save()
    if phase == "production-preflight":
        receipt["status"] = "PASS_PRODUCTION_PREFLIGHT"
        save()
        return
    if preflight:
        require(all(receipt[key] == preflight[key] for key in
                    ("packageSha256", "packageFilesSha256", "stagingRun"))
                and receipt["rollback"]["hosting"] == preflight["rollback"]["hosting"]
                and preflight["rollback"]["functions"][NAMES[1]]
                    == {"operation": "create-only", "priorState": "absent"}
                and baseline["functions"][NAMES[1]].get("stateSha256") == PRODUCTION_SECOND_STATE,
                "Production package, second callable or Hosting baseline drift")
        receipt["originalRollback"] = preflight["rollback"]
    names = NAMES
    if project == STAGING:
        require(states[NAMES[1]] is None, "The second staging callable already exists; inspect before recovery")
        receipt["lastOperation"] = "verify and reconcile existing " + NAMES[0]
        save()
        receipt["revisions"][NAMES[0]] = recover_staging_callable(states[NAMES[0]], token, file_hashes)
        save()
        names = NAMES[1:]
    if phase == "production-release":
        require(preflight["runId"] == "46938153311" and staged["runId"] == "46937067720",
                "Unexpected protected production recovery evidence")
        receipt["lastOperation"] = "verify and retain partially released production callable"
        save()
        receipt["revisions"][NAMES[0]] = recover_production_callable(
            states[NAMES[0]], token, file_hashes, preflight["rollback"]["functions"][NAMES[0]])
        save()
        receipt["lastOperation"] = "verify and retain second production callable"
        save()
        receipt["revisions"][NAMES[1]] = recover_second_production_callable(states[NAMES[1]], token, file_hashes)
        save()
        names = ()
    for name in names:
        receipt["lastOperation"] = name
        save()
        receipt["revisions"][name] = apply(name, states[name], None if project == STAGING else states[NAMES[0]], project, token,
                                           package, file_hashes)
        save()
    receipt["lastOperation"] = "publish two XP Management Hosting assets"
    save()
    receipt["hostingRelease"] = publish(project, hosting, token)
    receipt["status"] = "PASS_STAGING_DEPLOY" if project == STAGING else "PASS_PRODUCTION_RELEASE"
    save()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit("STOP_NO_RETRY: " + xp.safe_error_detail(error))
