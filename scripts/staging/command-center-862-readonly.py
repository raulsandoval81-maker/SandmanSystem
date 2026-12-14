#!/usr/bin/env python3
"""Command Center #862 read-only staging inventory and release-candidate assessment.

No cloud mutation, no IAM grants, no customer data reads and no deployment.
Reconciles the completed Athlete Sprint 1 and Settings overlays against
verified release receipts. It is NOT an authorization to deploy Command Center.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "sandman-combat-staging"
REPO = "raulsandoval81-maker/SandmanSystem"
MERGED_SHA = "23b910d9c1a2d7ddf6c829be505725a4d16862b6"
WORKFLOW_REF = REPO + "/.github/workflows/staging-exact-sha-release.yml@refs/heads/main"
ACTION = "command-center-862-readonly-preflight"
OUT = Path("command-center-862-readonly-evidence.json")
FUNCTIONS = ("getCommandCenterSnapshot", "saveCommandCenterProject", "archiveCommandCenterProject")
# Verified staging receipts, pinned to exact release pointers (not arbitrary latest).
# Sprint 1 Rules/Hosting artifact 15250195736; Sprint 2 Settings artifact 15269241959.
EXPECTED_RULESET = "projects/sandman-combat-staging/rulesets/cf266a8f-828d-43e1-a52b-9d5918165f99"
EXPECTED_HOSTING_RELEASE = "sites/sandman-combat-staging/releases/1795879315345000"
EXPECTED_HOSTING_VERSION = "sites/sandman-combat-staging/versions/390ae5120d3f4f5e"
EXPECTED_HOSTING_COUNT = 3079
BASELINE_COUNT = 55
PROFILE = f"projects/{PROJECT}/locations/us-central1/functions/getAthleteProfileFeed"
SKILLS = f"projects/{PROJECT}/locations/us-central1/functions/getAthleteSkillsSummary"
RULE_START = "    /* --------------------------------------\n       Owner Command Center (server-only)\n"
RULE_ANCHOR = "    /* --------------------------------------\n       DEFAULT CLOSED\n"
PRIVATE_INVENTORY_PATH = "/admin/command-center/reconciliation-inventory.v1.json"
HOSTING = (
    "/admin/command-center/command-center.css",
    "/admin/command-center/command-center.js",
    "/admin/command-center/command-center.service.js",
    "/admin/command-center/index.html",
    "/admin/hub/dashboard.html",
    "/assets/js/admin-nav.js",
    "/assets/js/admin-owner-guard.js",
)
CHANGED = (
    "firestore.rules",
    "functions/src/admin/commandCenter.ts",
    "functions/src/admin/commandCenterPolicy.ts",
    "functions/src/index.ts",
    "functions/tests/commandCenterPolicy.test.cjs",
    *(("public" + p) for p in HOSTING),
    "tests/emulator/command-center.e2e.test.mjs",
    "tests/firestore/command-center.rules.test.mjs",
    "tests/functions/command-center-v1.test.mjs",
)
FIRESTORE_API = f"https://firebaserules.googleapis.com/v1/projects/{PROJECT}/"
HOSTING_API = f"https://firebasehosting.googleapis.com/v1beta1/sites/{PROJECT}/"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], stderr=subprocess.DEVNULL)


def guard():
    expected = {
        "GITHUB_REPOSITORY": REPO,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_WORKFLOW_REF": WORKFLOW_REF,
        "GITHUB_RUN_ATTEMPT": "1",
        "CONFIRM_PROJECT": PROJECT,
        "COMMAND_CENTER_ACTION": ACTION,
    }
    for key, value in expected.items():
        require(os.environ.get(key) == value, "Trusted read-only dispatch mismatch: " + key)
    require(not os.environ.get("COMMAND_CENTER_APPROVAL"),
            "Read-only Command Center preflight cannot receive deployment approval")


# #898 appended exactly two independent exports after the reviewed #870 index.
# The isolated Command Center package still builds from the original application SHA.
APPROVED_INDEX_SUFFIX = (
    b'\nexport { spartanSessionCall } from "./modules/athlete/spartanSessionCall";\n'
    b'\nexport { challengeBlockCall } from "./modules/athlete/challengeBlockCall";\n'
)


# #953 adds one reviewed billing export at its exact canonical location.
# Keep byte-for-byte checks for every other shared-index change.
APPROVED_EDGE_CASE_INDEX_ANCHOR = (
    b'} from "./billing/recordHistoricalCashDisposition";\n'
)
APPROVED_EDGE_CASE_INDEX_EXPORT = (
    b'export { executeHistoricalCashDisposition } from "./billing/executeHistoricalCashDisposition";\n'
)


# #970 added one reviewed export in the existing Management XP export block.
APPROVED_DK_INDEX_ANCHOR = (
    b'  createManagementXpAdjustment,\n'
    b'} from "./management/managementXpTools";\n'
)
APPROVED_DK_INDEX_EXPORT = b'  resolveManagementInactivityState,\n'


def index_source_matches(reviewed, current):
    spartan = reviewed + APPROVED_INDEX_SUFFIX
    if current in (reviewed, spartan):
        return True
    anchor = APPROVED_EDGE_CASE_INDEX_ANCHOR
    if spartan.count(anchor) != 1:
        return False
    approved = spartan.replace(anchor, anchor + APPROVED_EDGE_CASE_INDEX_EXPORT, 1)
    if current == approved:
        return True
    if approved.count(APPROVED_DK_INDEX_ANCHOR) != 1:
        return False
    with_dk = approved.replace(
        APPROVED_DK_INDEX_ANCHOR,
        b'  createManagementXpAdjustment,\n' + APPROVED_DK_INDEX_EXPORT
        + b'} from "./management/managementXpTools";\n',
        1,
    )
    # #1200 appended one export at EOF to the previously accepted index.
    with_teen_nutrition = with_dk + (
        b'\nexport { teenNutritionPlanCall } from '
        b'"./modules/athlete/teenNutritionPlanCall";\n'
    )
    return current in (with_dk, with_teen_nutrition)


def source():
    require(subprocess.run(["git", "-C", str(ROOT), "merge-base", "--is-ancestor",
                            MERGED_SHA, "HEAD"], check=False).returncode == 0,
            "Reviewed #870 merge no longer an ancestor")
    require(not (ROOT / ("public" + PRIVATE_INVENTORY_PATH)).exists(),
            "Confidential inventory must not be a public Hosting asset")
    fingerprints = {}
    for p in CHANGED:
        reviewed = git("show", MERGED_SHA + ":" + p)
        current = (ROOT / p).read_bytes()
        if p == "firestore.rules":
            require(rule_block(current.decode()) == rule_block(reviewed.decode()),
                    "Command Center reviewed rules block drift")
        elif p == "functions/src/index.ts":
            require(index_source_matches(reviewed, current),
                    "Command Center shared index contains unreviewed changes")
        else:
            require(current == reviewed, "Command Center reviewed source drift: " + p)
        fingerprints[p] = sha(reviewed)
    require(len(CHANGED) == 15 and len(set(CHANGED)) == 15,
            "Command Center source allowlist drift")
    return fingerprints


def load_snapshot():
    path = ROOT / "scripts/staging/athlete-sprint1-readonly-preflight.py"
    spec = importlib.util.spec_from_file_location("cc_staging_snapshot", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def baseline():
    m = json.loads((ROOT / "scripts/staging/athlete-sprint1-release/release-manifest.json").read_text())
    raw = Path(os.environ["SPRINT1_BASELINE_JSON"]).read_bytes()
    require(sha(raw) == m["preflight"]["evidenceSha256"],
            "Signed original staging baseline mismatch")
    b = json.loads(raw)
    require(b["status"] == "PASS_READ_ONLY" and b["snapshot"]["project"] == PROJECT,
            "Unexpected baseline provenance")
    return b["snapshot"]


def rules_candidate(live_source, reviewed):
    """In-memory additive Rules candidate, never activated or deployed."""
    start = "    /* --------------------------------------\n       Owner Command Center (server-only)\n"
    anchor = "    /* --------------------------------------\n       DEFAULT CLOSED\n"
    require(reviewed.count(start) == 1 and reviewed.count(anchor) == 1,
            "Reviewed Command Center rule anchors changed")
    part = reviewed[reviewed.index(start):reviewed.index(anchor, reviewed.index(start))]
    require(part.count("match /adminCommandCenterProjects/{projectId}") == 1
            and part.count("allow read, write: if false;") == 2
            and "allow read, write: if true;" not in part
            and "match /history/{historyId}" in part,
            "Server-only Command Center rule contract changed")
    require(live_source.count(anchor) == 1
            and "match /adminCommandCenterProjects/{projectId}" not in live_source,
            "Live staging Firestore rules unexpected or already contain Command Center")
    candidate = live_source.replace(anchor, part + anchor, 1)
    require(candidate.replace(part, "", 1) == live_source,
            "Candidate Firestore patch touches unrelated rules")
    return {"reviewedRuleSha256": sha(part.encode()),
            "inMemoryCandidateSha256": sha(candidate.encode()),
            "liveRuleSha256": sha(live_source.encode())}


def rule_block(reviewed):
    require(reviewed.count(RULE_START) == 1 and reviewed.count(RULE_ANCHOR) == 1,
            "Reviewed Command Center rule anchors changed")
    return reviewed[reviewed.index(RULE_START):reviewed.index(RULE_ANCHOR, reviewed.index(RULE_START))]


def reconcile_inventory(base, live):
    old = {r["name"]: r for r in base["functions"]["inventory"]}
    now = {r["name"]: r for r in live["functions"]["inventory"]}
    require(len(old) == 53 and len(now) == BASELINE_COUNT
            and all(now.get(k) == v for k, v in old.items())
            and set(now) - set(old) == {PROFILE, SKILLS}
            and all(now[p]["state"] == "ACTIVE" and now[p].get("revision")
                    and now[p].get("updateTime") for p in (PROFILE, SKILLS)),
            "Original Functions or completed Athlete release diverged; do not overwrite")
    expected = {f"projects/{PROJECT}/locations/us-central1/functions/{f}" for f in FUNCTIONS}
    require(not expected.intersection(now), "One or more Command Center Functions already exist")
    return {k: {field: row.get(field) for field in ("state", "updateTime", "revision")}
            for k, row in now.items()}


def reconcile_release_pointers(live):
    require(live["firestore"]["ruleset"] == EXPECTED_RULESET
            and live["hosting"]["release"] == EXPECTED_HOSTING_RELEASE
            and live["hosting"]["version"] == EXPECTED_HOSTING_VERSION
            and live["hosting"]["fileCount"] == EXPECTED_HOSTING_COUNT,
            "Unrecognized staging release; protect unrelated releases")


def live_state(t, base, source_hashes):
    s = load_snapshot()
    live = s.snapshot(t)
    require(live["project"] == PROJECT
            and live["projectNumber"] == "991554514268", "Wrong live project")
    reconcile_release_pointers(live)
    now = reconcile_inventory(base, live)

    release = s.api(FIRESTORE_API + "releases/cloud.firestore", t)
    require(release.get("rulesetName") == live["firestore"]["ruleset"],
            "Firestore release changed while inspecting")
    rules = s.api("https://firebaserules.googleapis.com/v1/" + release["rulesetName"], t)
    files = rules.get("source", {}).get("files", [])
    require(len(files) == 1 and isinstance(files[0].get("content"), str),
            "Unexpected active Firestore rules files")
    reviewed = git("show", MERGED_SHA + ":firestore.rules").decode()
    candidate = rules_candidate(files[0]["content"], reviewed)
    version = live["hosting"]["version"]
    all_files = s.paged("https://firebasehosting.googleapis.com/v1beta1/"
                        + version + "/files", "files", t)
    current = {item["path"]: item["hash"] for item in all_files}
    require(len(current) == live["hosting"]["fileCount"],
            "Unexpected Hosting manifest count")
    require(PRIVATE_INVENTORY_PATH not in current,
            "Confidential inventory unexpectedly exists in live Hosting")
    changed = {p: {"existingHash": current.get(p),
                   "reviewedSha256": source_hashes["public" + p]}
               for p in HOSTING}
    require(len(changed) == 7 and all(re.fullmatch(r"[0-9a-f]{64}", d["reviewedSha256"])
                                       for d in changed.values()),
            "Hosting review allowlist invalid")
    # Recheck release pointers: no concurrent mutation tolerated.
    require(s.api(FIRESTORE_API + "releases/cloud.firestore", t).get("rulesetName")
            == release["rulesetName"], "Firestore changed during read-only check")
    latest = s.api(HOSTING_API + "releases?pageSize=1", t).get("releases", [])
    require(latest and latest[0]["name"] == live["hosting"]["release"],
            "Hosting changed during read-only check")
    return {
        "originalFunctionsPreserved": 53,
        "completedAthleteFunctionsPreserved": [PROFILE, SKILLS],
        "functionInventory": now,
        "functionCount": BASELINE_COUNT,
        "commandCenterFunctionsAbsent": list(FUNCTIONS),
        "firestoreRelease": release["name"],
        "firestoreRuleset": release["rulesetName"],
        "rulesCandidate": candidate,
        "hostingRelease": live["hosting"]["release"],
        "hostingVersion": version,
        "hostingManifestSha256": live["hosting"]["manifestSha256"],
        "reviewedHostingAllowlist": changed,
    }


def main():
    record = {"status": "STOP_NO_RETRY", "project": PROJECT,
              "sourceMergeSha": MERGED_SHA, "mode": "GET_ONLY_NO_MUTATION",
              "deploymentAuthorized": False, "productionAuthorized": False}
    try:
        guard()
        hashes = source()
        record["reviewedSourceFiles"] = {p: hashes[p] for p in CHANGED}
        base = baseline()
        t = subprocess.check_output(["gcloud", "auth", "print-access-token"],
                                    text=True, stderr=subprocess.DEVNULL).strip()
        record["staging"] = live_state(t, base, hashes)
        record["status"] = "PASS_READ_ONLY_PENDING_SEPARATE_RELEASE_APPROVAL"
    except Exception as error:
        # Never leak provider response bodies or credentials into evidence.
        record["failureType"] = type(error).__name__
        record["failureReason"] = str(error) if type(error) is RuntimeError else "Sanitized failure"
    finally:
        OUT.write_text(json.dumps(record, sort_keys=True, indent=2) + "\n")
    print(json.dumps({"status": record["status"], "project": PROJECT,
                      "failureType": record.get("failureType"),
                      "failureReason": record.get("failureReason"),
                      "deploymentAuthorized": False}))
    if record["status"] != "PASS_READ_ONLY_PENDING_SEPARATE_RELEASE_APPROVAL":
        sys.exit("STOP_NO_RETRY — Command Center staging read-only verification failed")


if __name__ == "__main__":
    main()
