#!/usr/bin/env python3
"""Run the approved V1 release from the production operator's authenticated CLI."""
import argparse
import gzip
import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "staging"))
gate = importlib.import_module("command-center-v1-production-release-gate")
staging = importlib.import_module("command-center-862-release")
pf = gate.preflight
REPO = pf.REPO
PROJECT = pf.PROJECT
SITE = pf.SITE
SOURCE = pf.SOURCE
REGION = "us-central1"
ACCOUNT = "889326401061-compute@developer.gserviceaccount.com"
SERVICE_ACCOUNT = f"projects/{PROJECT}/serviceAccounts/{ACCOUNT}"
OPERATOR = "raulsandoval81@gmail.com"
PACKAGE = "e42932782ff921c4610316969358a9fdccf4827e7ccf924b9279d1ec65c47e1e"
APPROVAL_WORKFLOW = ".github/workflows/command-center-v1-production-execution-approval.yml"
PARENT = f"projects/{PROJECT}/locations/{REGION}"
CF = "https://cloudfunctions.googleapis.com/v2/"
RULE_RELEASE = f"projects/{PROJECT}/releases/cloud.firestore"
HOST_SITE = f"sites/{SITE}"
TARGETS = {f"{PARENT}/functions/{entry}" for entry in pf.FUNCTIONS}
require = gate.require


def command(*args):
    return subprocess.check_output(args, text=True, stderr=subprocess.DEVNULL).strip()


def approval(run_id, package, *, resume=False):
    require(run_id.isdecimal(), "Invalid approval run ID")
    run = json.loads(command("gh", "api", f"repos/{REPO}/actions/runs/{run_id}"))
    require(run["path"] == APPROVAL_WORKFLOW and run["event"] == "workflow_dispatch"
            and run["run_attempt"] == 1 and run["head_branch"] == "main"
            and run["status"] == "completed" and run["conclusion"] == "success"
            and run["repository"]["full_name"] == REPO
            and run["head_sha"] == command("git", "rev-parse", "HEAD")
            and not command("git", "status", "--porcelain", "--untracked-files=no"),
            "Production approval does not cover this clean checkout")
    jobs = json.loads(command("gh", "api", f"repos/{REPO}/actions/runs/{run_id}/attempts/1/jobs"))
    require(jobs["total_count"] == 1 and jobs["jobs"][0]["name"] == "approve"
            and jobs["jobs"][0]["conclusion"] == "success", "Protected production approval job did not succeed")
    if resume:
        require(any(step["name"] == "Record protected approval for prepared Rules and Hosting only"
                    and step["conclusion"] == "success" for step in jobs["jobs"][0]["steps"]),
                "Protected run did not approve prepared Rules and Hosting publication")
    require(pf.digest(package) == PACKAGE, "Verified operator package digest mismatch")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(token, url, method="GET", body=None, expected=(200,)):
    endpoint = urlsplit(url)
    require(endpoint.scheme == "https" and endpoint.netloc in {
        "cloudfunctions.googleapis.com", "run.googleapis.com", "firebaserules.googleapis.com",
        "firebasehosting.googleapis.com", "upload-firebasehosting.googleapis.com",
        "cloudresourcemanager.googleapis.com", "iam.googleapis.com",
        "policytroubleshooter.googleapis.com", "cloudbuild.googleapis.com",
    }, "Unapproved Google API")
    binary = isinstance(body, bytes)
    payload = body if binary else (json.dumps(body).encode() if body is not None else None)
    headers = {"Authorization": "Bearer " + token}
    if payload is not None:
        headers["Content-Type"] = "application/octet-stream" if binary else "application/json"
    try:
        with build_opener(NoRedirect).open(Request(url, payload, headers, method=method), timeout=120) as response:
            require(response.status in expected, "Unexpected Google API response status")
            raw = response.read()
            return json.loads(raw) if raw and not binary else {}
    except HTTPError as error:
        raise RuntimeError(f"{method} {endpoint.netloc} failed (HTTP {error.code})") from None


def operator_token():
    require(not any(key.startswith("CLOUDSDK_AUTH_") and value for key, value in os.environ.items()),
            "Cloud SDK credential override is configured")
    for property_name in ("auth/impersonate_service_account", "auth/credential_file_override",
                          "auth/access_token_file", "auth/disable_credentials"):
        require(command("gcloud", "config", "get-value", property_name) in ("", "(unset)", "False", "false"),
                "Cloud SDK authentication override is configured")
    require(command("gcloud", "config", "get-value", "core/account") == OPERATOR,
            "Use the existing approved production operator account")
    return command("gcloud", "auth", "print-access-token", "--account", OPERATOR)


def verify_identities(token):
    iam = f"https://iam.googleapis.com/v1/{SERVICE_ACCOUNT}"
    account = api(token, iam)
    require(account["email"] == ACCOUNT and not account.get("disabled", False), "Approved runtime/build identity unavailable")
    act_as = api(token, iam + ":testIamPermissions", "POST", {"permissions": ["iam.serviceAccounts.actAs"]})
    require(act_as.get("permissions") == ["iam.serviceAccounts.actAs"], "Operator cannot act as approved runtime/build identity")
    required = sorted(set(gate.NEEDED) | {
        "cloudfunctions.functions.get", "cloudfunctions.functions.list",
        "cloudbuild.builds.create", "cloudbuild.builds.get", "run.services.get",
        "run.services.getIamPolicy", "firebaserules.rulesets.get",
        "firebaserules.releases.get",
    })
    result = api(token, f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}:testIamPermissions",
                 "POST", {"permissions": required})
    require(not (missing := set(required) - set(result.get("permissions", []))),
            "Missing operator permissions: " + ", ".join(sorted(missing)))
    verify_runtime_build_policies()


def cloud_json(*args):
    return json.loads(command("gcloud", *args, "--account", OPERATOR, "--format=json", "--quiet"))


def has_unconditional_binding(policy, role, member):
    return any(binding["role"] == role and member in binding["members"] and not binding.get("condition")
               for binding in policy["bindings"])


def verify_runtime_build_policies():
    """Verify the existing direct grants on the standalone production project."""
    project = cloud_json("projects", "describe", PROJECT)
    require(str(project["projectNumber"]) == pf.NUMBER and project["projectId"] == PROJECT,
            "Production project identity differs")
    ancestors = cloud_json("projects", "get-ancestors", PROJECT)
    require(len(ancestors) == 1 and ancestors[0]["type"] == "project"
            and str(ancestors[0]["id"]) in (PROJECT, pf.NUMBER),
            "Unexpected project ancestry; inherited policies require review")
    attachment = f"cloudresourcemanager.googleapis.com/projects/{pf.NUMBER}"
    denies = cloud_json("iam", "policies", "list", "--attachment-point", attachment,
                        "--kind", "denypolicies")
    require(denies in ({}, {"policies": []}, []), "A production deny policy requires review")

    editor = "roles/editor"
    project_policy = cloud_json("projects", "get-iam-policy", PROJECT)
    require(has_unconditional_binding(project_policy, editor, "serviceAccount:" + ACCOUNT),
            "The reviewed runtime/build project grant is absent or conditional")
    database = cloud_json("firestore", "databases", "describe", "--database=(default)", "--project", PROJECT)
    require(database["name"] == f"projects/{PROJECT}/databases/(default)", "Production database differs")
    artifacts = cloud_json("artifacts", "repositories", "describe", "gcf-artifacts", "--location", REGION,
                           "--project", PROJECT)
    require(artifacts["name"] == f"{PARENT}/repositories/gcf-artifacts", "Production artifact repository differs")
    required = {"datastore.entities.get", "datastore.entities.list", "datastore.entities.create",
                "datastore.entities.update", "logging.logEntries.create",
                "artifactregistry.repositories.downloadArtifacts", "artifactregistry.repositories.uploadArtifacts"}
    editor_permissions = set(cloud_json("iam", "roles", "describe", editor)["includedPermissions"])
    require(required <= editor_permissions, "The reviewed project role no longer covers runtime/build permissions")

    name = f"gcf-v2-sources-{pf.NUMBER}-{REGION}"
    bucket = "gs://" + name
    project_buckets = cloud_json("storage", "buckets", "list", "--project", PROJECT, "--filter", "name=" + name)
    require([item["name"] for item in project_buckets] == [name], "Cloud Functions source bucket ownership unverified")
    description = cloud_json("storage", "buckets", "describe", bucket)
    require(description["uniform_bucket_level_access"] is True, "Source bucket access is not IAM-only")
    bucket_policy = cloud_json("storage", "buckets", "get-iam-policy", bucket)
    object_owner = "roles/storage.legacyObjectOwner"
    require(has_unconditional_binding(bucket_policy, object_owner, "projectEditor:" + PROJECT),
            "The reviewed project-editor source bucket grant is absent or conditional")
    object_permissions = cloud_json("iam", "roles", "describe", object_owner)["includedPermissions"]
    require("storage.objects.get" in object_permissions, "Cloud Build source download permission unverified")


def payload(package, baseline):
    require(pf.digest(package) == PACKAGE, "Verified operator package digest mismatch")
    with zipfile.ZipFile(io.BytesIO(package)) as archive:
        contract = json.loads(archive.read("operator-contract.json"))
        require(contract["project"] == PROJECT and contract["site"] == SITE and contract["sourceSha"] == SOURCE
                and contract["deploymentAuthorized"] is False and contract["ownerOperator"] == OPERATOR
                and contract["createOnly"] == list(pf.FUNCTIONS)
                and contract["hostingOverlayRawSha256"] == baseline["hostingOverlayRawSha256"]
                and contract["firestore"] == baseline["firestore"] and contract["hosting"] == baseline["hosting"],
                "Operator package contract differs from approved baseline")
        candidate = archive.read("candidate.firestore.rules")
        require(pf.digest(candidate) == baseline["firestore"]["candidateSha256"], "Rules candidate mismatch")
        assets = {path: archive.read("public" + path) for path in pf.HOSTING}
        require({p: pf.digest(v) for p, v in assets.items()} == baseline["hostingOverlayRawSha256"],
                "Hosting overlay mismatch")
        names = [name for name in archive.namelist() if name.startswith("functions/") and not name.endswith("/")]
        require(len(names) == len(set(names)) and all(re.fullmatch(r"functions/(?:[\w.-]+/)*[\w.-]+", n)
                and not any(part.startswith(".") or part == "node_modules" for part in n.split("/"))
                for n in names), "Invalid callable archive paths")
        require({"functions/index.cjs", "functions/package.json", "functions/package-lock.json"} <= set(names),
                "Compiled callable package incomplete")
        bundle = io.BytesIO()
        with zipfile.ZipFile(bundle, "w", zipfile.ZIP_DEFLATED) as out:
            for name in names:
                out.writestr(name.removeprefix("functions/"), archive.read(name))
    return candidate.decode(), assets, bundle.getvalue()


def inventory(token):
    rows = list(pf.pages(CF + f"projects/{PROJECT}/locations/-/functions", "functions", token, 100))
    result = {row["name"]: row["updateTime"] for row in rows}
    require(len(result) == len(rows), "Duplicate Function name in inventory")
    return result


def create(token, entry, bundle, receipt, *, labels=None):
    name = f"{PARENT}/functions/{entry}"
    upload = api(token, CF + PARENT + "/functions:generateUploadUrl", "POST", {"environment": "GEN_2"})
    storage = staging.upload_gen2_source(upload, bundle)
    body = {"name": name, "environment": "GEN_2",
            "buildConfig": {"runtime": "nodejs22", "entryPoint": entry, "serviceAccount": SERVICE_ACCOUNT,
                            "source": {"storageSource": storage}},
            "serviceConfig": {"serviceAccountEmail": ACCOUNT, "availableMemory": "256Mi", "availableCpu": "1",
                              "timeoutSeconds": 60, "maxInstanceCount": 20, "maxInstanceRequestConcurrency": 80,
                              "ingressSettings": "ALLOW_ALL"},
            "labels": labels if labels is not None else {"sandman-command-center": "v1", "sandman-source-sha": SOURCE}}
    op = api(token, CF + PARENT + "/functions?" + urlencode({"functionId": entry}), "POST", body)["name"]
    require(re.fullmatch(re.escape(PARENT) + r"/operations/[\w-]+", op), "Unexpected Function operation")
    receipt(operation=op)
    for _ in range(120):
        state = api(token, CF + op)
        if state.get("done"):
            require("error" not in state and state.get("response", {}).get("name") == name, "Function create failed")
            break
        time.sleep(5)
    else:
        raise RuntimeError("Function create timed out")
    function = api(token, CF + name)
    config = function["buildConfig"]
    require(function["state"] == "ACTIVE" and config["runtime"] == "nodejs22" and config["entryPoint"] == entry
            and config["serviceAccount"].endswith("/serviceAccounts/" + ACCOUNT)
            and function["serviceConfig"]["serviceAccountEmail"] == ACCOUNT,
            "Deployed Function configuration differs")
    build = config["build"]
    require(re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/locations/us-central1/builds/[\w-]+", build),
            "Unapproved Cloud Build reference")
    build_info = api(token, "https://cloudbuild.googleapis.com/v1/" + build)
    require(build_info["status"] == "SUCCESS" and build_info["serviceAccount"].endswith("/serviceAccounts/" + ACCOUNT),
            "Actual Cloud Build did not use the approved identity")
    receipt(build=build, stage="configure-transport:" + entry)
    service = function["serviceConfig"]["service"]
    require(service in (f"{PARENT}/services/{entry.lower()}",
                        f"projects/{pf.NUMBER}/locations/{REGION}/services/{entry.lower()}"),
            "Unexpected Cloud Run service")
    command("gcloud", "run", "services", "update", entry.lower(), "--project", PROJECT, "--region", REGION,
            "--account", OPERATOR, "--no-invoker-iam-check", "--quiet")
    run_url = "https://run.googleapis.com/v2/" + service
    require(api(token, run_url).get("invokerIamDisabled") is True, "Application-auth transport is unavailable")
    policy = api(token, run_url + ":getIamPolicy")
    require(not any({"allUsers", "allAuthenticatedUsers"} & set(b["members"]) for b in policy.get("bindings", [])),
            "Unexpected public Cloud Run IAM binding")
    url = function["url"]
    require(url == f"https://{REGION}-{PROJECT}.cloudfunctions.net/{entry}", "Unexpected callable URL")
    try:
        with build_opener(NoRedirect).open(Request(url, b'{"data":{}}', {"Content-Type": "application/json"}), timeout=30):
            raise RuntimeError("Signed-out callable request unexpectedly succeeded")
    except HTTPError as error:
        require(error.code == 401 and json.load(error).get("error", {}).get("status") == "UNAUTHENTICATED",
                "Signed-out callable denial did not reach application authentication")
    receipt(stage="verified:" + entry, verifiedFunction=entry)


PREPARED_RULESET = "projects/sandmandashboard/rulesets/e8d434e4-9ce2-4ec8-b4a1-2273246aa4a3"
PREPARED_VERSION = "sites/sandman-main/versions/ee9ba06b1a0a683e"
PARTIAL_APPROVAL_RUN = 46311270788


def checked_uploads(version, response, allowed):
    requested = response.get("uploadRequiredHashes", [])
    require(isinstance(requested, list) and all(isinstance(value, str) and value in allowed for value in requested),
            "Hosting requested a hash outside the seven approved assets")
    endpoint = "https://upload-firebasehosting.googleapis.com/upload/" + version + "/files"
    if requested:
        require(response.get("uploadUrl", "").rstrip("/") == endpoint,
                "Hosting returned an unexpected upload URL for the approved version")
    return [(endpoint + "/" + value, allowed[value]) for value in requested]


def verify_resume_functions(token, baseline, inventory_before):
    require(set(inventory_before) == set(baseline["functions"]["fingerprints"]) | TARGETS,
            "Resume requires exactly the 129 baseline Functions and the three new targets")
    for target in sorted(TARGETS):
        function = api(token, CF + target)
        build, runtime = function["buildConfig"], function["serviceConfig"]
        require(function["state"] == "ACTIVE" and function["labels"]["sandman-source-sha"] == SOURCE
                and build["runtime"] == "nodejs22" and build["entryPoint"] == target.rsplit("/", 1)[-1]
                and build["serviceAccount"].endswith("/serviceAccounts/" + ACCOUNT)
                and runtime["serviceAccountEmail"] == ACCOUNT,
                "Existing Command Center Function differs from the approved release")
        service = runtime["service"]
        require(service in (f"{PARENT}/services/{build['entryPoint'].lower()}",
                            f"projects/{pf.NUMBER}/locations/{REGION}/services/{build['entryPoint'].lower()}"),
                "Existing Command Center Function points to an unexpected Cloud Run service")
        require(api(token, "https://run.googleapis.com/v2/" + service)["invokerIamDisabled"] is True,
                "Existing Command Center transport differs from the approved release")


def validate_publication_name(name, resource):
    pattern = {
        "ruleset": rf"projects/{PROJECT}/rulesets/[A-Za-z0-9_-]+",
        "version": rf"sites/{SITE}/versions/[A-Za-z0-9_-]+",
    }[resource]
    require(isinstance(name, str) and re.fullmatch(pattern, name), "Unexpected " + resource + " name")
    return name


def publish(token, baseline, candidate, assets, receipt, verify_preserved, *, resume=False, prepared_ruleset=None):
    hosting_root = pf.HOST + HOST_SITE
    old = baseline["hosting"]["rollbackVersion"]
    config = api(token, pf.HOST + old)["config"]

    def manifest(version):
        return {row["path"]: row["hash"] for row in pf.pages(pf.HOST + version + "/files", "files", token, 1000)}

    proposed = manifest(old)
    uploads = {}
    for path, raw in assets.items():
        compressed = gzip.compress(raw, mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        uploads[digest] = compressed
        proposed[path] = digest

    require(not (resume and prepared_ruleset is not None), "Conflicting publication modes")
    if resume:
        ruleset, version = PREPARED_RULESET, PREPARED_VERSION
        prepared = api(token, pf.HOST + version)
        require(prepared["status"] == "CREATED" and prepared["config"] == config,
                "Prepared Hosting version does not match the approved baseline configuration")
    elif prepared_ruleset is not None:
        ruleset = validate_publication_name(prepared_ruleset, "ruleset")
    else:
        receipt(stage="prepare-firestore-ruleset")
        ruleset = api(token, pf.RULES + f"projects/{PROJECT}/rulesets", "POST",
                      {"source": {"files": [{"name": "firestore.rules", "content": candidate}]}}, (200, 201))["name"]
        validate_publication_name(ruleset, "ruleset")

    stored = api(token, pf.RULES + ruleset)["source"]["files"]
    require(stored == [{"name": "firestore.rules", "content": candidate}], "Prepared ruleset bytes differ")
    if not resume:
        receipt(stage="prepare-hosting-version", preparedRuleset=ruleset)
        version = api(token, hosting_root + "/versions", "POST", {"config": config}, (200, 201))["name"]
        validate_publication_name(version, "version")
    receipt(preparedRuleset=ruleset, preparedHostingVersion=version)
    rows = list(pf.pages(pf.HOST + version + "/files", "files", token, 1000)) if resume else []
    require(len(rows) == len({row["path"] for row in rows})
            and all(proposed.get(row["path"]) == row["hash"] for row in rows),
            "Prepared Hosting version contains unapproved paths or hashes")
    active = {row["path"] for row in rows if row["status"] == "ACTIVE"}
    entries = [(path, digest) for path, digest in proposed.items() if path not in active]
    for start in range(0, len(entries), 900):
        batch = dict(entries[start:start + 900])
        populated = api(token, pf.HOST + version + ":populateFiles", "POST", {"files": batch})
        approved_batch = {digest: uploads[digest] for path, digest in batch.items()
                          if path in assets and digest in uploads}
        for url, content in checked_uploads(version, populated, approved_batch):
            api(token, url, "POST", content, (200, 201, 204))
    require(manifest(version) == proposed, "Prepared Hosting manifest differs")
    finalized = api(token, pf.HOST + version + "?update_mask=status", "PATCH", {"status": "FINALIZED"})
    require(finalized["status"] == "FINALIZED" and api(token, pf.HOST + version)["config"] == config
            and manifest(version) == proposed, "Finalized Hosting config or manifest differs")
    gate.verify_rollback(token, baseline)
    verify_preserved()
    receipt(stage="activate-additive-rules")
    active = api(token, pf.RULES + RULE_RELEASE, "PATCH",
                 {"release": {"name": RULE_RELEASE, "rulesetName": ruleset}, "updateMask": "rulesetName"})
    require(active["rulesetName"] == ruleset, "Approved ruleset did not activate")
    receipt(stage="activate-hosting-overlay")
    release = api(token, hosting_root + "/releases?" + urlencode({"versionName": version}), "POST", {}, (200, 201))
    latest = api(token, hosting_root + "/releases?pageSize=1")["releases"][0]
    require(latest["name"] == release["name"] and latest["version"]["name"] == version
            and api(token, pf.RULES + RULE_RELEASE)["rulesetName"] == ruleset
            and manifest(version) == proposed, "Published Rules or Hosting verification failed")
    receipt(firestoreRuleset=ruleset, hostingRelease=latest["name"], hostingVersion=version)


def execute(args):
    package = args.package.read_bytes()
    baseline = gate.load_contract(args.baseline.read_bytes())
    candidate, assets, bundle = payload(package, baseline)
    resume = getattr(args, "resume_publication", False)
    if resume:
        require(args.deploy and args.deploy.isdecimal() and int(args.deploy) > PARTIAL_APPROVAL_RUN,
                "Resume requires a fresh protected approval run")
    if args.deploy:
        if resume:
            approval(args.deploy, package, resume=True)
        else:
            approval(args.deploy, package)
    with args.evidence.open("x") as evidence:
        def receipt(**record):
            evidence.write(json.dumps(record, sort_keys=True) + "\n")
            evidence.flush()
            os.fsync(evidence.fileno())

        receipt(status="STOP_NO_RETRY", sourceSha=SOURCE, approvalRun=args.deploy,
                rollbackRuleset=baseline["firestore"]["rollbackRuleset"],
                rollbackHostingVersion=baseline["hosting"]["rollbackVersion"])
        token = operator_token()
        verify_identities(token)
        gate.verify_rollback(token, baseline)
        before = inventory(token)
        if resume:
            verify_resume_functions(token, baseline, before)
        else:
            require(set(before) == set(baseline["functions"]["fingerprints"]) and not TARGETS.intersection(before),
                    "The 129-Function inventory no longer matches the approved baseline")
        def verify_preserved():
            after = inventory(token)
            require(set(after) == set(before) | TARGETS and all(after[k] == v for k, v in before.items()),
                    "An existing Function changed or unexpected Function appeared")

        require(pf.founder_count(token, operator_quota_project=True) == 1, "Founder authorization verification failed")
        receipt(stage="operator-preflight-passed", runtime=ACCOUNT, builder=ACCOUNT, existingFunctions=len(before))
        if not args.deploy:
            return
        if resume:
            receipt(stage="resume-prepared-publication", existingFunctions=132)
            publish(token, baseline, candidate, assets, receipt, verify_preserved, resume=True)
        else:
            for entry in pf.FUNCTIONS:
                receipt(stage="create-only:" + entry)
                create(token, entry, bundle, receipt)
            verify_preserved()
            publish(token, baseline, candidate, assets, receipt, verify_preserved)
        verify_preserved()
        receipt(status="DEPLOYED_PENDING_AUTHENTICATED_ACCEPTANCE", functionCount=132)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--package", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--deploy", metavar="PROTECTED_APPROVAL_RUN_ID")
    parser.add_argument("--resume-publication", action="store_true")
    execute(parser.parse_args())
