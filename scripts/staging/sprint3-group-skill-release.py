"""Update only the existing Sprint 3 staging callable from the verified receipt."""
import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import zipfile

release = importlib.import_module("command-center-862-release")
PROJECT = release.PROJECT
REGION = release.REGION
SHA = "9248bfc4b25e1da2ad95e7a4cbbc29da05db9ba3"
DIGEST = "1b041275e2a50e3f9f776eff87c2065932e5971e72ce3df832a5f0fa832f6969"
APPROVAL = "APPROVE_SPRINT3_STAGING_SKILL_CHECK_AND_FOUR_HOSTING"
ENTRY = "skillCheckCoachCall"
PARENT = f"projects/{PROJECT}/locations/{REGION}"
NAME = f"{PARENT}/functions/{ENTRY}"
BASE = "https://cloudfunctions.googleapis.com/v2/"
require = release.require
FILES = (
    "lib/config/functionRuntime.js",
    "lib/modules/autoLessonAssemblySource.js",
    "lib/modules/historicalSkillReconciliation.js",
    "lib/modules/skillCheckCoachCall.js",
    "lib/modules/verifiedProgressionResolver.js",
    "lib/services/staffAuthorization.js",
)


def read_receipts(path):
    raw = path.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == DIGEST, "Protected evidence ZIP digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        require(sorted(archive.namelist()) == ["callable.json", "hosting.json"], "Unexpected receipt files")
        fn, host = (json.loads(archive.read(n)) for n in ("callable.json", "hosting.json"))
    require(fn["project"] == PROJECT and fn["sourceSha"] == SHA and fn["target"] == NAME
            and fn["runtime"] == "nodejs22" and fn["entryPoint"] == ENTRY
            and fn["deploymentAuthorized"] is False and fn["missingFunctionPermissions"] == [],
            "Callable receipt does not qualify")
    require(host["candidateSha"] == SHA and host["site"] == f"sites/{PROJECT}"
            and host["baseline"] == host["rollback"] and len(host["rawHashes"]) == 4
            and set(host["changedPaths"]) == set(host["rawHashes"]), "Hosting receipt does not qualify")
    return fn, host


def package(candidate, fn, host, target):
    require(subprocess.check_output(["git", "-C", candidate, "rev-parse", "HEAD"], text=True).strip() == SHA,
            "Wrong application checkout")
    root = candidate / "functions"
    require(release.sha((root / "src/modules/skillCheckCoachCall.ts").read_bytes()) == fn["sourceModuleSha256"],
            "Callable source bytes differ")
    for path, digest in host["rawHashes"].items():
        require(release.sha((candidate / ("public" + path)).read_bytes()) == digest, "Hosting bytes differ")
    entry = ("const admin = require('firebase-admin/app');\n"
             "if (!admin.getApps().length) admin.initializeApp();\n"
             "exports.skillCheckCoachCall = require('./lib/modules/skillCheckCoachCall.js').skillCheckCoachCall;\n")
    with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED) as archive:
        for item in (*FILES, "package-lock.json"):
            archive.write(root / item, item)
        metadata = release.compiled_manifest(json.loads((root / "package.json").read_text()))
        metadata["main"] = "index.cjs"
        archive.writestr("package.json", json.dumps(metadata))
        archive.writestr("index.cjs", entry)
    import tempfile
    with tempfile.TemporaryDirectory() as folder:
        with zipfile.ZipFile(target) as archive:
            archive.extractall(folder)
        env = {**os.environ, "NODE_PATH": str(root.resolve() / "node_modules")}
        subprocess.run(["node", "-e",
                        "const a=require('node:assert/strict'),x=require(process.argv[1]);"
                        "a.deepEqual(Object.keys(x),['skillCheckCoachCall']);"
                        "a.ok(x.skillCheckCoachCall.__endpoint?.callableTrigger);",
                        str(Path(folder) / "index.cjs")], env=env, check=True)


def deploy(fn, archive):
    expected = {"GITHUB_REPOSITORY": release.REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": release.WORKFLOW,
                "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": PROJECT,
                "SPRINT3_ACTION": "sprint3-group-skill-deploy", "SPRINT3_APPROVAL": APPROVAL}
    for key, value in expected.items():
        require(os.environ.get(key) == value, "Release guard failed: " + key)
    token = release.token()

    def configuration(row):
        build, svc = row["buildConfig"], row["serviceConfig"]
        return (build["runtime"], build["entryPoint"], build.get("serviceAccount"), {
            k: v for k, v in svc.items() if k not in ("revision", "uri")
        }, row.get("eventTrigger"), row.get("labels"))

    def write(**fields):
        with Path("sprint3-function-journal.jsonl").open("a") as log:
            log.write(json.dumps(fields) + "\n")

    before_inventory = release.inventory(token)
    before = release.request(token, BASE + NAME)
    build, svc = before["buildConfig"], before["serviceConfig"]
    existing_source = build.get("sourceProvenance", {}).get("resolvedStorageSource") or build["source"]["storageSource"]
    require(before["name"] == NAME and before["state"] == "ACTIVE" and before["environment"] == "GEN_2"
            and before["updateTime"] == fn["updateTime"] and svc["revision"] == fn["revision"]
            and svc["service"] == fn["runService"] and svc["serviceAccountEmail"] == fn["runtimeIdentity"]
            and build.get("serviceAccount") == fn["buildIdentity"] and build["runtime"] == fn["runtime"]
            and build["entryPoint"] == ENTRY and all(existing_source.get(k) == v for k, v in fn["rollbackSource"].items()),
            "Existing callable differs from the approved rollback baseline")
    write(stage="source-upload", target=NAME, rollback=fn["rollbackSource"])
    source = release.upload_gen2_source(
        release.request(token, BASE + PARENT + "/functions:generateUploadUrl", "POST", {"environment": "GEN_2"}),
        archive.read_bytes())
    require(release.request(token, BASE + NAME)["updateTime"] == fn["updateTime"], "Function changed before update")
    write(stage="source-only-update", target=NAME)
    op = release.request(token, BASE + NAME + "?updateMask=buildConfig.source", "PATCH",
                         {"name": NAME, "buildConfig": {"source": {"storageSource": source}}})
    write(operation=op["name"])
    release.wait_operation(token, op["name"], NAME)
    after = release.request(token, BASE + NAME)
    require(after["state"] == "ACTIVE" and configuration(after) == configuration(before),
            "Updated callable changed configuration")
    resolved = after["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    require(all(str(resolved.get(k)) == str(source[k]) for k in ("bucket", "object")),
            "Updated callable source did not resolve to the approved upload")
    inventory = release.inventory(token)
    require(NAME in inventory and set(inventory) == set(before_inventory)
            and all(inventory[k] == v for k, v in before_inventory.items() if k != NAME),
            "Unrelated Functions changed")
    write(stage="function-verified", target=NAME, revision=after["serviceConfig"]["revision"])


if __name__ == "__main__":
    mode, receipt, candidate, bundle = sys.argv[1:]
    fn, host = read_receipts(Path(receipt))
    if mode == "package":
        package(Path(candidate), fn, host, Path(bundle))
    elif mode == "deploy":
        deploy(fn, Path(bundle))
    else:
        raise SystemExit("Unsupported release operation")
