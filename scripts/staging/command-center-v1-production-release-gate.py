"""Read-only readiness gate for exactly Command Center V1. Has no deploy action."""
import importlib
import io
from itertools import permutations
import json
import os
import re
from pathlib import Path
import subprocess
import sys
from urllib.request import Request, urlopen
import zipfile

preflight = importlib.import_module("command-center-v1-production-preflight")
PROJECT = preflight.PROJECT
PRINCIPAL = "github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
RUN = 46281030653
ARTIFACT = 15317773462
ZIP_SHA = "05f610eb1dc0f70ce348c340818b1748911061e6e8bffef26b1cc549e61ebe6a"
WORKFLOW = ".github/workflows/command-center-v1-production-release-gate.yml"
STATUS = "PASS_READ_ONLY_BASELINE_PENDING_AUTH_AND_RELEASE_REVIEW"
NEEDED = (
    "cloudfunctions.functions.create", "cloudfunctions.functions.sourceCodeSet",
    "run.services.create", "run.services.update", "run.services.setIamPolicy",
    "firebaserules.rulesets.create", "firebaserules.releases.update",
    "firebasehosting.sites.get", "firebasehosting.sites.update",
)
require = preflight.require


def load_contract(blob):
    require(preflight.digest(blob) == ZIP_SHA, "Preflight artifact SHA-256 mismatch")
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        require(sorted(archive.namelist()) == [
            "candidate.firestore.rules", "receipt.json", "rollback.firestore.rules",
        ], "Unexpected preflight artifact files")
        receipt = json.loads(archive.read("receipt.json"))
        baseline = archive.read("rollback.firestore.rules")
        candidate = archive.read("candidate.firestore.rules")
    require(receipt["status"] == STATUS and receipt["deploymentAuthorized"] is False
            and receipt["project"] == PROJECT and receipt["site"] == "sandman-main"
            and receipt["sourceSha"] == preflight.SOURCE and receipt["founderStaffCount"] == 1,
            "Wrong or incomplete preflight receipt")
    targets = receipt["functions"]
    require(targets["count"] == len(targets["fingerprints"]) == 129
            and targets["createOnly"] == list(preflight.FUNCTIONS)
            and not set(preflight.FUNCTIONS).intersection(name.rsplit("/", 1)[-1]
                                                         for name in targets["fingerprints"]),
            "Function baseline or create-only scope differs")
    reviewed, overlay = preflight.validate_source()
    require(overlay == receipt["hostingOverlayRawSha256"], "Hosting source scope or bytes differ")
    rules = receipt["firestore"]
    require(preflight.digest(baseline) == rules["baselineSha256"]
            and preflight.digest(candidate) == rules["candidateSha256"]
            and preflight.additive_rules(baseline.decode(), reviewed).encode() == candidate,
            "Rules are not the reviewed additive candidate")
    require(receipt["hosting"]["osEntrypointsPresent"] == preflight.ENTRYPOINTS,
            "Five-OS baseline differs")
    return receipt


DRIFT_TARGETS = {
    "consumeSubmittedIntakeToken": "created",
    "syncActivatedEnrollmentPlacement": "updated",
    "recordEnrollmentAthleteActivated": "updated",
    "recordEnrollmentIntakeInvite": "created",
    "recordEnrollmentIntakeSubmitted": "written",
    "sendGatekeeperEmailV2": "updated",
}


def proves_event_filter_reordering(row, expected):
    """Try only filter-order permutations; require the original full-object digest."""
    name = row["name"].rsplit("/", 1)[-1]
    event = DRIFT_TARGETS.get(name)
    trigger = row.get("eventTrigger")
    if (not event or not isinstance(trigger, dict)
            or trigger.get("eventType") != f"google.cloud.firestore.document.v1.{event}"):
        return False
    filters = trigger.get("eventFilters")
    if not isinstance(filters, list) or not 2 <= len(filters) <= 6:
        return False
    if any(not isinstance(event_filter, dict) or not isinstance(event_filter.get("attribute"), str)
           for event_filter in filters):
        return False
    if len({event_filter["attribute"] for event_filter in filters}) != len(filters):
        return False
    for order in permutations(filters):
        if list(order) == filters:
            continue
        candidate = {**row, "eventTrigger": {**trigger, "eventFilters": list(order)}}
        if preflight.fingerprint(candidate) == expected:
            return True
    return False


def function_inventory_difference(expected, rows):
    """Compare full fingerprints while retaining only safe diagnostic metadata."""
    current = {}
    for row in rows:
        name = row["name"]
        require(re.fullmatch(rf"projects/{PROJECT}/locations/[a-z0-9-]+/functions/[A-Za-z0-9_-]+", name),
                "Unexpected Function name in inventory")
        require(name not in current, "Duplicate Function in live inventory")
        current[name] = row
    comparable = {name: preflight.fingerprint(row) for name, row in current.items()}
    def summary(name):
        row = current[name]
        update = row.get("updateTime")
        return {
            "name": name,
            "liveFingerprint": comparable[name],
            "updateTime": update if isinstance(update, str)
            and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z", update) else None,
            "state": row.get("state") if row.get("state") in
            ("ACTIVE", "FAILED", "DEPLOYING", "DELETING", "UNKNOWN") else None,
        }
    return {
        "expectedCount": len(expected),
        "liveCount": len(current),
        "added": [summary(name) for name in sorted(current.keys() - expected.keys())],
        "missing": [{"name": name, "baselineFingerprint": expected[name]}
                    for name in sorted(expected.keys() - current.keys())],
        "changed": [dict(summary(name), baselineFingerprint=expected[name],
                         matchesBaselineAfterEventFilterReordering=proves_event_filter_reordering(current[name], expected[name]))
                    for name in sorted(expected.keys() & current.keys()) if expected[name] != comparable[name]],
    }


def verify_live(token, receipt, report, inventory_only=False):
    rows = list(preflight.pages(f"https://cloudfunctions.googleapis.com/v2/projects/{PROJECT}/locations/-/functions",
                                "functions", token, 100))
    diff = function_inventory_difference(receipt["functions"]["fingerprints"], rows)
    report["functionInventory"] = diff
    unresolved = [row["name"] for row in diff["changed"]
                  if not row["matchesBaselineAfterEventFilterReordering"]]
    diff["unresolvedFingerprintDrift"] = unresolved
    require(diff["liveCount"] == 129 and not (diff["added"] or diff["missing"] or unresolved),
            "Function inventory drift")
    if inventory_only:
        return
    verify_rollback(token, receipt)


def verify_rollback(token, receipt):
    rules = receipt["firestore"]
    active = preflight.get(f"{preflight.RULES}projects/{PROJECT}/releases/cloud.firestore", token)
    require(active["rulesetName"] == rules["rollbackRuleset"], "Active Rules pointer drift")
    files = preflight.get(preflight.RULES + rules["rollbackRuleset"], token)["source"]["files"]
    require(len(files) == 1 and files[0]["name"] == "firestore.rules"
            and preflight.digest(files[0]["content"].encode()) == rules["baselineSha256"], "Rules byte drift")
    hosting = receipt["hosting"]
    latest = preflight.get(f"{preflight.HOST}sites/sandman-main/releases?pageSize=1", token)["releases"][0]
    version = latest["version"]["name"]
    require(latest["name"] == hosting["rollbackRelease"] and version == hosting["rollbackVersion"],
            "Hosting release drift")
    config = preflight.get(preflight.HOST + version, token)
    require(config["status"] == "FINALIZED"
            and preflight.fingerprint(config["config"]) == hosting["configSha256"], "Hosting config drift")
    rows = list(preflight.pages(preflight.HOST + version + "/files", "files", token, 1000))
    manifest = {row["path"]: row["hash"] for row in rows}
    require(len(rows) == len(manifest) == hosting["fileCount"]
            and all(row["status"] == "ACTIVE" for row in rows)
            and preflight.fingerprint(manifest) == hosting["manifestSha256"], "Hosting manifest drift")


def permission_gate(token):
    url = f"https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}:testIamPermissions"
    request = Request(url, data=json.dumps({"permissions": NEEDED}).encode(),
                      headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    with urlopen(request, timeout=30) as response:
        granted = set(json.load(response).get("permissions", []))
    return sorted(set(NEEDED) - granted)


def run(artifact, offline=False, inventory_only=False):
    receipt = load_contract(Path(artifact).read_bytes())
    if offline:
        print("PASS pinned receipt, 129 Functions, three create-only targets, additive Rules, seven Hosting assets")
        return
    context = {
        "GITHUB_REPOSITORY": preflight.REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": PROJECT,
        "GITHUB_WORKFLOW_REF": f"{preflight.REPO}/{WORKFLOW}@refs/heads/main",
    }
    require(all(os.environ.get(k) == v for k, v in context.items()), "Wrong protected workflow context")
    report = {"status": "STOP_NO_RETRY", "preflightRun": RUN, "preflightArtifact": ARTIFACT,
              "deploymentAuthorized": False, "founderVerificationFromPinnedPreflight": True}
    try:
        path = os.environ["CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE"]
        identity = json.loads(Path(path).read_text())["client_email"]
        require(identity == PRINCIPAL, "Unexpected production credential identity")
        token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True,
                                        stderr=subprocess.DEVNULL).strip()
        if inventory_only:
            # Collect independent read-only results even when the inventory gate stops.
            checks = {}
            for label, check in (
                ("inventory", lambda: verify_live(token, receipt, report, inventory_only=True)),
                ("rollback", lambda: verify_rollback(token, receipt)),
                ("permissions", lambda: report.update(missingProjectPermissions=permission_gate(token))),
            ):
                try:
                    check()
                    checks[label] = "CHECK_COMPLETED"
                except Exception as exc:
                    checks[label] = str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__
            report["readOnlyChecks"] = checks
            require(all(result == "CHECK_COMPLETED" for result in checks.values())
                    and not report.get("missingProjectPermissions"), "Read-only diagnostics found unresolved release blockers")
            report["status"] = "PASS_READ_ONLY_DIAGNOSTICS_ONLY"
            return
        verify_live(token, receipt, report)
        report["verifiedRollbackAndInventory"] = True
        report["principal"] = PRINCIPAL
        report["missingProjectPermissions"] = permission_gate(token)
        require(not report["missingProjectPermissions"], "Required project deployment permissions are missing")
        report["status"] = "PASS_PROJECT_GATE_PENDING_RUNTIME_BUILDER_AND_PROTECTED_DEPLOY_REVIEW"
    except Exception as exc:
        report["reason"] = str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__
        raise
    finally:
        Path("command-center-production-release-gate.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    require(sys.argv[2:] in ([], ["--offline"], ["--inventory-only"]), "Unknown release gate mode")
    run(sys.argv[1], offline=sys.argv[2:] == ["--offline"], inventory_only=sys.argv[2:] == ["--inventory-only"])
