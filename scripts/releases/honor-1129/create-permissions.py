"""Read effective permissions for the pinned Honor staging bootstrap."""
import importlib
import json
import sys
from pathlib import Path
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "staging"))
readiness = importlib.import_module("sprint4-guardian-callable-readiness")
PROJECT = "sandman-combat-staging"
DEPLOYER = f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com"
CANDIDATE = "2004d7abecd6de229a8b9f00300659130d41acaa"
TARGET = f"projects/{PROJECT}/locations/us-central1/functions/incrementXp"
REQUIRED = {"cloudfunctions.functions.create", "cloudfunctions.functions.sourceCodeSet"}


def check(token):
    granted = readiness.api.permission_probe(token, readiness.PROJECT_IAM, REQUIRED)
    if granted != REQUIRED:
        raise RuntimeError("Missing effective permissions: " + ", ".join(sorted(REQUIRED - granted)))
    try:
        readiness.api.request(token, readiness.CF + TARGET)
    except HTTPError as exc:
        if exc.code != 404:
            raise
    else:
        raise RuntimeError("Refusing bootstrap preflight because the exact Function already exists")
    return {
        "status": "PASS_READ_ONLY_CREATE_PREFLIGHT",
        "project": PROJECT, "principal": DEPLOYER, "candidate": CANDIDATE,
        "target": TARGET, "granted": sorted(granted), "targetBefore": "ABSENT",
    }


if __name__ == "__main__":
    receipt = check(readiness.account_guard(DEPLOYER))
    Path(sys.argv[1]).write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps(receipt))
