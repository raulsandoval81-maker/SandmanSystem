"""Update only the existing Sprint 3 staging callable from the verified receipt."""
from datetime import datetime
import hashlib
import importlib
import io
import json
import os
import re
from urllib.parse import parse_qs, unquote, urlsplit
from urllib.request import HTTPRedirectHandler, build_opener
from urllib.error import HTTPError, URLError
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


def archive_manifest(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as zip_file:
        names = zip_file.namelist()
        require(len(names) == len(set(names)) and set(names) == {*FILES, "package.json", "package-lock.json", "index.cjs"},
                "Resolved archive file inventory differs from the reviewed package")
        return {name: release.sha(zip_file.read(name)) for name in sorted(names)}


def journal(**fields):
    with Path("sprint3-function-journal.jsonl").open("a") as log:
        log.write(json.dumps(fields) + "\n")
        log.flush()
        os.fsync(log.fileno())


def publication_times_match(operation_time, live_time, baseline_time):
    try:
        parse = lambda value: datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parse(baseline_time) < parse(operation_time) <= parse(live_time)
    except (AttributeError, TypeError, ValueError):
        return False


class NoSourceRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def download_resolved_source(url, source, *, require_generation=False):
    parsed = urlsplit(url)
    expected_path = "/" + source["bucket"] + "/" + source["object"]
    generations = parse_qs(parsed.query).get("generation", [])
    require(parsed.scheme == "https" and parsed.netloc == "storage.googleapis.com"
            and unquote(parsed.path) == expected_path and not parsed.fragment
            and (not generations or generations == [str(source["generation"])]),
            "Signed source URL does not match the resolved staging object")
    try:
        with build_opener(NoSourceRedirect).open(url, timeout=60) as response:
            header = response.headers.get("x-goog-generation")
            require(not header or header == str(source["generation"]), "Downloaded source generation differs")
            require(not require_generation or bool(header or generations), "Downloaded source generation is unproven")
            raw = response.read(10_000_001)
    except (HTTPError, URLError) as error:
        raise RuntimeError("Signed source download failed (HTTP " + str(getattr(error, "code", "unavailable")) + ")") from None
    require(len(raw) <= 10_000_000, "Resolved archive exceeds reviewed source size bound")
    return raw


def verify_operation(token, operation, fn, archive):
    require(re.fullmatch(re.escape(PARENT) + r"/operations/[A-Za-z0-9_-]+", operation),
            "Unexpected operation reference")
    op = release.request(token, BASE + operation)
    require(op.get("done") is True and not op.get("error"), "Function operation did not complete successfully")
    result = op["response"]
    live = release.request(token, BASE + NAME)
    build, svc = live["buildConfig"], live["serviceConfig"]
    result_build, result_service = result.get("buildConfig", {}), result.get("serviceConfig", {})
    checks = {
        "operation.name": (result.get("name"), NAME),
        "live.name": (live.get("name"), NAME),
        "updateTime.order": (publication_times_match(
            result.get("updateTime"), live.get("updateTime"), fn["updateTime"]), True),
        "live.revision.changed": (bool(svc.get("revision")) and svc["revision"] != fn["revision"], True),
        "live.environment": (live.get("environment"), "GEN_2"),
        "live.state": (live.get("state"), "ACTIVE"),
        "live.serviceConfig.service": (svc.get("service"), fn["runService"]),
        "live.serviceConfig.serviceAccountEmail": (svc.get("serviceAccountEmail"), fn["runtimeIdentity"]),
        "live.buildConfig.serviceAccount": (build.get("serviceAccount"), fn["buildIdentity"]),
        "live.buildConfig.runtime": (build.get("runtime"), fn["runtime"]),
        "live.buildConfig.entryPoint": (build.get("entryPoint"), ENTRY),
        "operation.serviceConfig.revision": (result_service.get("revision"), svc.get("revision")),
        "operation.buildConfig.build": (result_build.get("build"), build.get("build")),
    }
    mismatches = {field: {"actual": actual, "expected": expected}
                  for field, (actual, expected) in checks.items() if actual != expected}
    journal(stage="operation-reconciliation", operation=operation,
            operationUpdateTime=result.get("updateTime"), liveUpdateTime=live.get("updateTime"),
            fields={field: {"actual": actual, "expected": expected}
                    for field, (actual, expected) in checks.items()})
    require(not mismatches, "Callable reconciliation mismatch: " + json.dumps(mismatches, sort_keys=True))
    source = build["sourceProvenance"]["resolvedStorageSource"]
    require(source == result["buildConfig"]["sourceProvenance"]["resolvedStorageSource"],
            "Operation source provenance differs from live")
    require(source["bucket"] == fn["rollbackSource"]["bucket"] and
            source["object"] == fn["rollbackSource"]["object"] and
            re.fullmatch(r"[0-9]+", str(source["generation"])) and
            str(source["generation"]) != str(fn["rollbackSource"]["generation"]),
            "Resolved staging archive does not identify a new immutable version of the expected source object")
    journal(stage="operation-completed-pending-source-verification", target=NAME,
            operation=operation, revision=svc["revision"], build=build["build"], resolvedSource=source)
    permissions = release.request(token, BASE + NAME + ":testIamPermissions", "POST",
                                  {"permissions": ["cloudfunctions.functions.sourceCodeGet"]})
    require("cloudfunctions.functions.sourceCodeGet" in permissions.get("permissions", []),
            "Existing staging deployer lacks callable sourceCodeGet; no download attempted")
    signed = release.request(token, BASE + NAME + ":generateDownloadUrl", "POST", {})["downloadUrl"]
    manifest = archive_manifest(download_resolved_source(signed, source))
    require(manifest == archive_manifest(archive.read_bytes()), "Resolved archive content differs from the reviewed Node 22 package")
    require(release.request(token, BASE + NAME)["updateTime"] == live["updateTime"],
            "Callable changed during source verification")
    journal(stage="function-verified", target=NAME, operation=operation, revision=svc["revision"],
            resolvedSource=source, compiledFileSha256=manifest)


def guard(action):
    expected = {"GITHUB_REPOSITORY": release.REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": release.WORKFLOW,
                "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": PROJECT,
                "SPRINT3_ACTION": action,
                "SPRINT3_APPROVAL": "" if action == "sprint3-group-skill-reconcile" else APPROVAL}
    for key, value in expected.items():
        require(os.environ.get(key) == value, "Release guard failed: " + key)


def resume(fn, archive, prior_journal, action):
    guard(action)
    rows = [json.loads(line) for line in prior_journal.read_text().splitlines()]
    require(len(rows) == 3 and rows[0] == {"stage": "source-upload", "target": NAME, "rollback": fn["rollbackSource"]}
            and rows[1] == {"stage": "source-only-update", "target": NAME}
            and set(rows[2]) == {"operation"}, "Prior journal does not match the partial release")
    verify_operation(release.token(), rows[2]["operation"], fn, archive)



def deploy(fn, archive):
    guard("sprint3-group-skill-deploy")
    token = release.token()

    def configuration(row):
        build, svc = row["buildConfig"], row["serviceConfig"]
        return (build["runtime"], build["entryPoint"], build.get("serviceAccount"), {
            k: v for k, v in svc.items() if k not in ("revision", "uri")
        }, row.get("eventTrigger"), row.get("labels"))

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
    journal(stage="source-upload", target=NAME, rollback=fn["rollbackSource"])
    source = release.upload_gen2_source(
        release.request(token, BASE + PARENT + "/functions:generateUploadUrl", "POST", {"environment": "GEN_2"}),
        archive.read_bytes())
    require(release.request(token, BASE + NAME)["updateTime"] == fn["updateTime"], "Function changed before update")
    journal(stage="source-only-update", target=NAME)
    op = release.request(token, BASE + NAME + "?updateMask=buildConfig.source", "PATCH",
                         {"name": NAME, "buildConfig": {"source": {"storageSource": source}}})
    journal(operation=op["name"])
    release.wait_operation(token, op["name"], NAME)
    after = release.request(token, BASE + NAME)
    require(after["state"] == "ACTIVE" and configuration(after) == configuration(before),
            "Updated callable changed configuration")
    verify_operation(token, op["name"], fn, archive)
    inventory = release.inventory(token)
    require(NAME in inventory and set(inventory) == set(before_inventory)
            and all(inventory[k] == v for k, v in before_inventory.items() if k != NAME),
            "Unrelated Functions changed")
    journal(stage="function-inventory-verified", target=NAME)


if __name__ == "__main__":
    mode, receipt, candidate, bundle = sys.argv[1:]
    fn, host = read_receipts(Path(receipt))
    if mode == "package":
        package(Path(candidate), fn, host, Path(bundle))
    elif mode == "deploy":
        deploy(fn, Path(bundle))
    elif mode in ("resume", "reconcile"):
        action = {"resume": "sprint3-group-skill-resume-hosting",
                  "reconcile": "sprint3-group-skill-reconcile"}[mode]
        resume(fn, Path(bundle), Path(candidate), action)
    else:
        raise SystemExit("Unsupported release operation")
