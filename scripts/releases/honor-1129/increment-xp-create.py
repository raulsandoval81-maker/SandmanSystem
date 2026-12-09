"""Guarded staging-only create followed by verified Firebase browser transport."""
import importlib
import json
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
preflight = importlib.import_module("create-permissions")
transport = importlib.import_module("increment-xp-transport")
api = preflight.readiness.api
PROJECT = preflight.PROJECT
PARENT = f"projects/{PROJECT}/locations/us-central1"
CF = preflight.readiness.CF
TARGET = preflight.TARGET
RUNTIME = f"sandman-billing-runtime@{PROJECT}.iam.gserviceaccount.com"
BUILDER = f"sandman-practice-build@{PROJECT}.iam.gserviceaccount.com"
EXPECTED = {"spartanSessionCall": "spartansessioncall-00003-xur", "xpHttp": "xphttp-00003-vig"}
ARCHIVE_SHA = "3b9aef27518f9dcd57af45b5ab147305756549dff8f6e0878b1ae358644e2b9c"
APPROVAL = "RETRY_INCREMENTXP_STAGING_ONLY_FIREBASE_AUTH"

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

    publisher = os.environ.get("HONOR_STAGING_PUBLISHER_TOKEN")
    api.require(bool(publisher), "Protected staging publisher token is missing")
    preflight.readiness.require_permissions(publisher, preflight.readiness.PROJECT_IAM,
                                           transport.PERMISSIONS)
    session = transport.sessions(publisher)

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
    save(phase="configure-firebase-transport")
    transport.configure(publisher, row, api.request, preflight.readiness.require_permissions)
    save(phase="verify-firebase-auth")
    results = transport.verify(session)
    api.require(neighbors() == before, "Existing function configuration changed")
    api.require(api.request(token, CF + TARGET) == row, "Function configuration drift after transport change")
    save(phase="bootstrap-smoke", status="PASS_BOOTSTRAP_ONLY", firebaseChecks=results)

if __name__ == "__main__":
    bootstrap(*map(Path, sys.argv[1:]))
