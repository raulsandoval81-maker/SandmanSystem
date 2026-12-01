"""Verify the protected Edge Case V1 staging receipt and production rollback targets."""
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import quote, urlencode
from zipfile import ZipFile

import receipt_intake_inventory as api

ROOT = Path(__file__).resolve().parents[2]
SCOPE = json.loads((ROOT / "scripts/staging/edge-case-v1-release.json").read_text())
SHA = SCOPE["applicationSha"]
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = REPO + "/.github/workflows/edge-case-v1-production-preflight.yml@refs/heads/main"
STAGING_DIGEST = "5e457adbe7035d38e775ef2fa35a63d5912dbd76d23f815bf66b9e928fda4f9c"
CREATE = "executeHistoricalCashDisposition"
HOSTING = "https://firebasehosting.googleapis.com/v1beta1/"
RUN = "https://run.googleapis.com/v2/"
PARENT = f"projects/{api.PROJECT}/locations/us-central1"
FUNCTIONS = f"https://cloudfunctions.googleapis.com/v2/{PARENT}/functions/"
api.FUNCTIONS = SCOPE["functions"]


def verify_staging(path):
    api.require(api.sha(path.read_bytes()) == STAGING_DIGEST, "Staging artifact digest differs")
    with ZipFile(path) as archive:
        deploy = json.loads(archive.read("edge-case-v1-deploy-result.json"))
        api.require(deploy["applicationSha"] == SHA and deploy["status"] == "PASS_STAGING_DEPLOY"
                    and deploy["preflightSha256"] == "7be1a832a431c90724f8f37259c435d4f23533288718b3edd6820410e6d36e84"
                    and set(deploy["revisions"]) == set(SCOPE["functions"])
                    and deploy["hostingRelease"].startswith("sites/sandman-combat-staging/releases/"),
                    "Staging deployment scope or provenance differs")
        for phase in ("transport", "live"):
            receipt = json.loads(archive.read(f"edge-case-v1-{phase}-acceptance.json"))
            api.require(receipt == {"status": "PASS", "project": "sandman-combat-staging",
                                   "phase": phase, "applicationSha": SHA,
                                   "signedOut": [401, "UNAUTHENTICATED"],
                                   "signedIn": [400, "INVALID_ARGUMENT"]},
                        "Authenticated staging result differs")


def baseline(candidate, token, result, *, operator_checkpoint=False):
    def get(url):
        return json.loads(api.request(url, token))

    for name in SCOPE["functions"]:
        url = FUNCTIONS + name
        try:
            function = get(url)
        except RuntimeError as error:
            if name == CREATE and str(error) == f"/v2/{PARENT}/functions/{name}: HTTP 404":
                result["functions"][name] = {"operation": "create-only", "rollback": "absent"}
                continue
            raise
        api.require(function["name"] == PARENT + "/functions/" + name and function["state"] == "ACTIVE",
                    f"{name}: unexpected production Function identity or state")
        runtime = function["serviceConfig"]
        service_name = PARENT + "/services/" + name.lower()
        api.require(runtime["service"] == service_name and not
                    {"SANDMAN_STAGING_ACK", "SANDMAN_STAGING_PROJECT_ID"} & runtime.get("environmentVariables", {}).keys(),
                    f"{name}: unexpected production transport target or staging configuration")
        service = get(RUN + service_name)
        revision = service["latestReadyRevision"]
        api.require(revision.startswith(service_name + "/revisions/"), f"{name}: invalid serving revision")
        # The shared inventory reader permits project-scoped Run service descendants.
        serving = get(RUN + revision)
        api.require(serving["name"] == revision, f"{name}: rollback revision unavailable")
        recovery = api.source(name, 2, function, token)
        ref = recovery["reference"]
        storage = (f"https://storage.googleapis.com/storage/v1/b/{ref['bucket']}/o/"
                   + quote(ref["object"], safe="") + "?" + urlencode({"alt": "media", "generation": ref["generation"]}))
        immutable = api.request(storage, token)
        api.require(api.sha(immutable) == recovery["archiveSha256"], f"{name}: rollback generations differ")
        snapshot = {"function": function, "run": service, "iam": get(url + ":getIamPolicy"),
                    "runIam": get(RUN + service_name + ":getIamPolicy")}
        api.require(get(url) == function and get(RUN + service_name) == service, f"{name}: baseline drift")
        result["functions"][name] = {"operation": "update-source", "configuration": api.sanitize(snapshot),
                                     "recovery": recovery, "rollbackRevision": revision}

    releases_url = HOSTING + api.SITE + "/releases?pageSize=1"
    releases = get(releases_url)["releases"]
    api.require(len(releases) == 1, "Production active Hosting release is ambiguous")
    active = releases[0]
    version = active["version"]["name"]
    api.require(version.startswith(api.SITE + "/versions/"), "Wrong production Hosting site")
    record = get(HOSTING + version)
    api.require(record["status"] == "FINALIZED", "Production Hosting rollback is unavailable")
    before = api.manifest(get, version)
    proposed = dict(before)
    for path, digest in SCOPE["hostingAssets"].items():
        data = (candidate / path).read_bytes()
        api.require(api.sha(data) == digest, "Production candidate asset differs: " + path)
        compressed = subprocess.run(["node", "-e",
            "process.stdout.write(require('node:zlib').gzipSync(require('node:fs').readFileSync(0)))"],
            input=data, capture_output=True, check=True).stdout
        proposed[path.removeprefix("public")] = api.sha(compressed)
    api.require(get(releases_url)["releases"] == releases, "Production Hosting baseline drift")
    result["hosting"] = {"release": active["name"], "rollbackVersion": version, "manifest": before,
                         "proposedManifest": proposed, "config": record["config"]}
    permissions = ["cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet",
                   "firebasehosting.sites.update"]
    if result["functions"][CREATE]["operation"] == "create-only":
        permissions.append("cloudfunctions.functions.create")
        if not operator_checkpoint:
            permissions += ["run.services.update", "run.services.setIamPolicy"]
    granted = json.loads(api.request(f"https://cloudresourcemanager.googleapis.com/v1/projects/{api.PROJECT}:testIamPermissions",
                                     token, {"permissions": permissions}))["permissions"]
    result["missingPermissions"] = sorted(set(permissions) - set(granted))
    api.require(not result["missingPermissions"], "Deployment identity is missing required permissions")


def main():
    for key, value in {"GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
                       "GITHUB_WORKFLOW_REF": WORKFLOW, "CONFIRM_PROJECT": api.PROJECT}.items():
        api.require(os.environ.get(key) == value, "Unexpected " + key)
    candidate = Path("application")
    api.require(subprocess.check_output(["git", "-C", str(candidate), "rev-parse", "HEAD"],
                                       text=True).strip() == SHA, "Production candidate SHA differs")
    verify_staging(Path(os.environ["STAGING_EVIDENCE"]))
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    result = {"status": "STOP_NO_RETRY", "project": api.PROJECT, "applicationSha": SHA,
              "stagingRun": 46544416870, "stagingArtifactSha256": STAGING_DIGEST, "functions": {}}
    try:
        baseline(candidate, token, result)
        result["status"] = "PASS_PRODUCTION_READ_ONLY"
    except RuntimeError as error:
        result["failure"] = str(error)
        raise
    finally:
        out = Path("edge-case-v1-production-preflight.json")
        out.write_text(json.dumps(result, sort_keys=True, indent=2) + "\n")
        print(json.dumps({"status": result["status"], "receiptSha256": api.sha(out.read_bytes())}))


if __name__ == "__main__":
    main()
