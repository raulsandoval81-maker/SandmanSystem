"""Qualify callable transport, execution identity and rollback without publishing."""
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError

api = importlib.import_module("command-center-862-release")
package = importlib.import_module("sprint4-guardian-package")
P = "sandman-combat-staging"
PARENT = f"projects/{P}/locations/us-central1"
CF = "https://cloudfunctions.googleapis.com/v2/"
RULES = "https://firebaserules.googleapis.com/v1/"
EXISTING = {
    "getAthleteProfileFeed": "getathleteprofilefeed-00001-six",
    "getAthleteSkillsSummary": "getathleteskillssummary-00001-tar",
    "spartanSessionCall": "spartansessioncall-00001-fat",
}
PROJECT_IAM = f"https://cloudresourcemanager.googleapis.com/v1/projects/{P}:testIamPermissions"
APPROVAL = "VERIFY_SPRINT4_GUARDIAN_CALLABLE_PERMISSIONS_AND_ROLLBACK"


def require_permissions(token, endpoint, expected):
    missing = expected - api.permission_probe(token, endpoint, expected)
    api.require(not missing, "Missing permissions: " + ", ".join(sorted(missing)))


def account_guard(expected):
    account = subprocess.check_output(
        ["gcloud", "auth", "list", "--filter=status:ACTIVE", "--format=value(account)"], text=True,
    ).strip()
    api.require(account == expected, "Unexpected staging identity")
    return api.token()


def verify_existing(token, body, name):
    api.require(body["name"] == f"{PARENT}/functions/{name}" and body["environment"] == "GEN_2"
                and body["state"] == "ACTIVE", "Unexpected existing Function state: " + name)
    build, service = body["buildConfig"], body["serviceConfig"]
    api.require(build["entryPoint"] == name and service["revision"] == EXISTING[name],
                "Unexpected Function revision: " + name)
    source = build.get("sourceProvenance", {}).get("resolvedStorageSource", {})
    bucket, obj, generation = source.get("bucket", ""), source.get("object", ""), str(source.get("generation", ""))
    api.require(re.fullmatch(r"gcf-v2-(sources|uploads)-991554514268-us-central1", bucket)
                and re.fullmatch(r"[A-Za-z0-9_./-]+", obj) and ".." not in obj.split("/")
                and generation.isdigit() and int(generation) > 0, "Missing pinned rollback archive: " + name)
    uri = f"gs://{bucket}/{obj}#{generation}"
    blob = json.loads(subprocess.check_output(
        ["gcloud", "storage", "objects", "describe", uri, "--format=json"], text=True,
    ))
    api.require(str(blob.get("generation")) == generation and int(blob.get("size", 0)) > 0,
                "Rollback archive generation not available: " + name)
    # Keep runtime/build identities, source, and content hash. Do not export environment variables.
    return {"revision": service["revision"], "runtime": build.get("runtime"),
            "runtimeIdentity": service.get("serviceAccountEmail"),
            "buildIdentity": build.get("serviceAccount"), "source": source,
            "archiveSize": str(blob["size"]), "archiveCrc32c": blob.get("crc32c_hash") or blob.get("crc32c"),
            "configurationSha256": api.sha(json.dumps(body, sort_keys=True).encode())}


def deployer():
    token = account_guard(f"sandman-practice-deployer@{P}.iam.gserviceaccount.com")
    require_permissions(token, PROJECT_IAM, {
        "cloudfunctions.functions.get", "cloudfunctions.functions.create",
        "cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet",
        "cloudfunctions.operations.get",
    })
    candidates = {}
    for name in package.TARGETS:
        try:
            body = api.request(token, CF + f"{PARENT}/functions/{name}")
        except HTTPError as error:
            if error.code != 404 or name in EXISTING:
                raise
            candidates[name] = {"operation": "create"}
            continue
        api.require(name in EXISTING, "Unexpected pre-existing Function: " + name)
        candidates[name] = {"operation": "update", "rollback": verify_existing(token, body, name)}
    identities = {api.RUNTIME, api.BUILDER}
    for row in candidates.values():
        if "rollback" not in row:
            continue
        for key in ("runtimeIdentity", "buildIdentity"):
            account = row["rollback"].get(key)
            api.require(isinstance(account, str), "Existing deployment identity unavailable")
            identities.add(account.rsplit("/", 1)[-1])
    for account in sorted(identities):
        api.require(re.fullmatch(rf"[a-z0-9-]+@{P}\.iam\.gserviceaccount\.com", account),
                    "Unapproved build or runtime identity")
        require_permissions(token, f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{account}:testIamPermissions",
                            {"iam.serviceAccounts.actAs"})
    Path("guardian-callable-rollback.json").write_text(json.dumps(candidates, indent=2) + "\n")


def publisher():
    token = account_guard(f"sandman-staging-deployer@{P}.iam.gserviceaccount.com")
    require_permissions(token, PROJECT_IAM, {"firebaserules.rulesets.create", "firebaserules.releases.update",
                                            "run.services.get", "run.services.update", "run.services.setIamPolicy"})
    release = api.request(token, RULES + f"projects/{P}/releases/cloud.firestore")
    api.require(release["rulesetName"] == package.RECEIPT["ruleset"], "Approved Rules baseline drifted")
    rollback = json.loads(Path("guardian-callable-rollback.json").read_text())
    local = json.loads(Path("sprint4-guardian-package.json").read_text())
    api.require(local["status"] == "PACKAGE_VERIFIED" and local["sourceSha"] == package.SOURCE
                and set(rollback) == set(package.TARGETS), "Readiness prerequisites missing")
    receipt = {"status": "PASS_READ_ONLY", "project": P, "sourceSha": package.SOURCE,
               "rulesPreflightRun": 46444509334, "rulesPreflightArtifact": 15390817669,
               "rulesBaseline": release["rulesetName"], "package": local, "callables": rollback}
    Path("guardian-callable-readiness.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print("PASS_READ_ONLY: six callable changes, scoped permissions and pinned rollback")


if __name__ == "__main__":
    for key, expected in {
        "GITHUB_REPOSITORY": api.REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": api.WORKFLOW, "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": P, "GUARDIAN_READINESS_APPROVAL": APPROVAL,
    }.items():
        api.require(os.environ.get(key) == expected, "Unexpected " + key)
    {"deployer": deployer, "publisher": publisher}[sys.argv[1]]()
