"""Capture staging 1208 rollback pointers, without deploying or touching Firestore."""
import importlib
import json
import os
from pathlib import Path
import sys

check = importlib.import_module("release-staging-preflight")
api, ready = check.api, check.ready
REPO = "raulsandoval81-maker/SandmanSystem"
PROJECT = "sandman-combat-staging"
CANDIDATE = "b4ae9ab45b8a73e40eb5b086e13f6d7882be7225"
WORKFLOW = f"{REPO}/.github/workflows/session-xp-1208-staging.yml@refs/heads/main"

TRUSTED_WORKFLOW = f"{REPO}/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"


def guard(env):
    expected = {"GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": PROJECT}
    for key, value in expected.items():
        api.require(env.get(key) == value, "Unverified " + key)
    workflow = env.get("GITHUB_WORKFLOW_REF")
    api.require(workflow == WORKFLOW or (
        workflow == TRUSTED_WORKFLOW and env.get("SESSION_XP_PHASE") == "SESSION_XP_1208_READ_ONLY"
    ), "Unverified staging workflow or phase")
    api.require(ready.P == PROJECT == check.P, "Staging helper target differs")

def main(output):
    guard(os.environ)
    publisher = os.environ.get("SESSION_XP_HOSTING_TOKEN", "")
    api.require(bool(publisher), "Protected Hosting identity unavailable")
    deployer = ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    api.require(ready.PARENT == f"projects/{PROJECT}/locations/us-central1", "Unexpected function scope")
    target = {}
    for name in ("spartanSessionCall", "xpHttp"):
        url = ready.CF + ready.PARENT + "/functions/" + name
        row = api.request(deployer, url)
        svc, build = row.get("serviceConfig", {}), row.get("buildConfig", {})
        source = build.get("sourceProvenance", {}).get("resolvedStorageSource", {})
        api.require(row.get("name") == ready.PARENT + "/functions/" + name
                    and row.get("state") == "ACTIVE" and row.get("environment") == "GEN_2"
                    and build.get("entryPoint") == name and build.get("runtime") == "nodejs22"
                    and not row.get("eventTrigger") and bool(svc.get("revision"))
                    and source.get("bucket") == "gcf-v2-sources-991554514268-us-central1"
                    and str(source.get("generation", "")).isdigit(),
                    "Unexpected staging function shape: " + name)
        target[name] = {"revision": svc["revision"], "source": source,
                        "configSha256": api.sha(json.dumps(row, sort_keys=True).encode())}
    found = api.request(deployer, ready.CF + ready.PARENT + "/functions?pageSize=1000")
    api.require(not found.get("nextPageToken"), "Incomplete staging function inventory")
    timer = [row["name"] for row in found.get("functions", [])
             if row.get("name", "").endswith("/stagingSessionAutoAwards")]
    api.require(not timer, "Timer already present; reconcile instead of installing over it")
    hosting = check.current_hosting(publisher)
    body = {"status": "STAGING_1208_ROLLBACK_POINTERS_CAPTURED", "project": PROJECT,
            "candidate": CANDIDATE, "functions": target, "hosting": hosting,
            "timerAlreadyInstalled": False, "deploymentPerformed": False,
            "note": "Source archive bytes, scheduler permissions, and install remain separate gates."}
    with output.open("x") as handle:
        json.dump(body, handle, sort_keys=True, indent=2)
    print(body["status"], flush=True)

if __name__ == "__main__":
    main(Path(sys.argv[1]))
