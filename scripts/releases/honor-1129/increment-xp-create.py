"""One-time, create-only bootstrap. No IAM changes, updates, or deletes."""
import importlib
import json
import os
from pathlib import Path
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
preflight = importlib.import_module("create-permissions")
api = preflight.readiness.api
PROJECT = preflight.PROJECT
PARENT = f"projects/{PROJECT}/locations/us-central1"
CF = preflight.readiness.CF
TARGET = preflight.TARGET
RUNTIME = f"sandman-billing-runtime@{PROJECT}.iam.gserviceaccount.com"
BUILDER = f"sandman-practice-build@{PROJECT}.iam.gserviceaccount.com"
EXPECTED = {"spartanSessionCall": "spartansessioncall-00003-xur", "xpHttp": "xphttp-00003-vig"}
ARCHIVE_SHA = "3b9aef27518f9dcd57af45b5ab147305756549dff8f6e0878b1ae358644e2b9c"
APPROVAL = "CREATE_INCREMENTXP_STAGING_ONLY_ROLLBACK_READY"

def bootstrap(archive, receipt):
    def save(**fields):
        log.update(fields)
        receipt.write_text(json.dumps(log, indent=2) + "\n")

    for key, value in {
        "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1",
        "CONFIRM_PROJECT": PROJECT,
        "BOOTSTRAP_APPROVAL": APPROVAL,
    }.items():
        api.require(os.environ.get(key) == value, f"Refused: unexpected {key}")
    raw = archive.read_bytes()
    api.require(api.sha(raw) == ARCHIVE_SHA, "Archive differs from qualified build")
    log = dict(status="STOP_NO_RETRY", target=TARGET, candidate=preflight.CANDIDATE,
               archiveSha256=ARCHIVE_SHA, runId=os.environ["GITHUB_RUN_ID"])
    save(phase="read-only-checks")
    token = preflight.readiness.account_guard(preflight.DEPLOYER)
    preflight.check(token)
    preflight.readiness.require_permissions(token, preflight.readiness.PROJECT_IAM,
                                           {"cloudfunctions.operations.get"})
    for identity in (RUNTIME, BUILDER):
        preflight.readiness.require_permissions(token,
             f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions",
             {"iam.serviceAccounts.actAs"})

    def neighbors():
        snapshot = {}
        for fn, revision in EXPECTED.items():
            row = api.request(token, f"{CF}{PARENT}/functions/{fn}")
            api.require(row["state"] == "ACTIVE" and row["serviceConfig"]["revision"] == revision,
                        f"Unexpected baseline for {fn}")
            snapshot[fn] = row
        return snapshot

    before = neighbors()
    save(phase="upload", before=EXPECTED, targetBefore="ABSENT")
    upload = api.request(token, f"{CF}{PARENT}/functions:generateUploadUrl", "POST",
                         {"environment": "GEN_2"})
    storage = api.upload_gen2_source(upload, raw)
    preflight.check(token)
    api.require(neighbors() == before, "Existing function configuration changed during preflight")
    save(phase="create-request")
    op = api.request(token, f"{CF}{PARENT}/functions?functionId=incrementXp", "POST", {
        "name": TARGET, "environment": "GEN_2",
        "buildConfig": {"runtime": "nodejs22", "entryPoint": "incrementXp",
                        "source": {"storageSource": storage},
                        "serviceAccount": f"projects/{PROJECT}/serviceAccounts/{BUILDER}"},
        "serviceConfig": {"serviceAccountEmail": RUNTIME, "availableMemory": "256Mi",
                          "availableCpu": "1", "timeoutSeconds": 60, "maxInstanceCount": 20,
                          "maxInstanceRequestConcurrency": 80, "ingressSettings": "ALLOW_ALL"},
        "labels": {"sandman-honor-bootstrap": "1129", "sandman-source-sha": preflight.CANDIDATE},
    })
    save(phase="operation", operation=op["name"])
    api.wait_operation(token, op["name"], TARGET)
    row = api.request(token, CF + TARGET)
    build, service = row["buildConfig"], row["serviceConfig"]
    save(phase="live-verification", revision=service["revision"],
         source=build["sourceProvenance"]["resolvedStorageSource"])
    api.require(row["name"] == TARGET and row["state"] == "ACTIVE"
                and row["environment"] == "GEN_2" and "eventTrigger" not in row
                and build["runtime"] == "nodejs22" and build["entryPoint"] == "incrementXp"
                and build["serviceAccount"] == f"projects/{PROJECT}/serviceAccounts/{BUILDER}"
                and service["serviceAccountEmail"] == RUNTIME, "Live configuration mismatch")
    api.require(neighbors() == before, "Existing function configuration changed")
    req = Request(f"https://us-central1-{PROJECT}.cloudfunctions.net/incrementXp",
                  data=b'{"data":{}}', headers={"Content-Type":"application/json"}, method="POST")
    try:
        with urlopen(req, timeout=30):
            raise RuntimeError("Signed-out probe unexpectedly succeeded")
    except HTTPError as error:
        api.require(error.code == 401, f"Callable did not return Firebase Auth rejection: HTTP {error.code}")
        api.require(json.load(error).get("error", {}).get("status") == "UNAUTHENTICATED",
                    "Signed-out probe did not reach Firebase callable auth")
    save(phase="bootstrap-smoke", status="PASS_BOOTSTRAP_ONLY", signedOutStatus=401)

if __name__ == "__main__":
    bootstrap(*map(Path, sys.argv[1:]))
