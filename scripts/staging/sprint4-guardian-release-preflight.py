"""Bind the tested Sprint 4 rules delta to the exact live staging release."""
import importlib
import json
import os
from pathlib import Path
import subprocess

api = importlib.import_module("command-center-862-release")
PROJECT = "sandman-combat-staging"
RULES = "https://firebaserules.googleapis.com/v1/"
RELEASE = f"projects/{PROJECT}/releases/cloud.firestore"
RULESET = f"projects/{PROJECT}/rulesets/61ef62e7-3562-43db-92d3-61091be05713"
BASELINE_SHA = "2713d263b489fe73645a6d0e824dd7db54edf14453d4eded543c1a185e56c041"
CANDIDATE_SHA = "3eff260992afbe90d5973b50dba51eb51b8ed25370df67c4917fc3844b7df36f"


def main():
    for field, expected in {
        "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
        "GITHUB_WORKFLOW_REF": api.WORKFLOW,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_RUN_ATTEMPT": "1",
        "CONFIRM_PROJECT": PROJECT,
        "GUARDIAN_PREFLIGHT_APPROVAL": "VERIFY_SPRINT4_GUARDIAN_RULES_ONLY",
    }.items():
        api.require(os.environ.get(field) == expected, "Unexpected " + field)
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    api.require(sha == os.environ.get("EXPECTED_MERGE_SHA"), "Unapproved merge SHA")
    candidate = Path("scripts/staging/p0-containment/firestore.rules").read_bytes()
    api.require(api.sha(candidate) == CANDIDATE_SHA, "Emulator candidate bytes differ")
    token = api.token()
    active = api.request(token, RULES + RELEASE)
    api.require(active["rulesetName"] == RULESET, "Live ruleset changed since the approved audit")
    source = api.request(token, RULES + RULESET)["source"]["files"]
    api.require(len(source) == 1 and source[0]["name"] == "firestore.rules" and
                api.sha(source[0]["content"].encode()) == BASELINE_SHA, "Live rollback source differs")
    receipt = {"status": "PASS_READ_ONLY", "project": PROJECT, "sourceSha": sha,
               "ruleset": RULESET, "baselineSha256": BASELINE_SHA, "candidateSha256": CANDIDATE_SHA,
               "auditRun": 46368825493}
    Path("sprint4-guardian-preflight.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps(receipt))


if __name__ == "__main__":
    main()
