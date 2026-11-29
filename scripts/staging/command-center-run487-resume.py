#!/usr/bin/env python3
"""Run 487 corrective staging release, pinned to run 488. No IAM grants or retries."""
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import urllib.parse

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("cc_release", HERE / "command-center-862-release.py")
cc = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(cc)
SPEC = importlib.util.spec_from_file_location("cc_incident", HERE / "command-center-run487-recovery.py")
incident = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(incident)
PARENT = f"projects/{cc.PROJECT}/locations/{cc.REGION}"
API = "https://cloudfunctions.googleapis.com/v2/"
FAILED = cc.target_names()[0]
RECOVERY_SHA = "997ea907a87e31ca54fa396000c3e2458e9c67f75bf3e4046e8f9a3bd9568583"
FAILED_FINGERPRINT = {"revision": None, "state": "FAILED", "updateTime": "2026-11-29T02:45:42.110513744Z"}
ACTION = "command-center-487-resume-deploy"
PREFLIGHT = "command-center-487-resume-preflight"
APPROVAL = "APPROVE_COMMAND_CENTER_RUN487_REPAIR_ONE_CREATE_TWO"
PASS = "PASS_RUN487_REPAIR_ONE_CREATE_TWO"


def guard(mutate=False):
    cc.guard(ACTION if mutate else PREFLIGHT)
    if mutate:
        cc.require(os.environ.get("COMMAND_CENTER_RECOVERY_APPROVAL") == APPROVAL and
                   os.environ.get("COMMAND_CENTER_TRANSPORT_APPROVAL") == cc.TRANSPORT_APPROVAL,
                   "Exact corrective staging approval missing")
    else:
        cc.require(not os.environ.get("COMMAND_CENTER_RECOVERY_APPROVAL") and
                   not os.environ.get("COMMAND_CENTER_TRANSPORT_APPROVAL"),
                   "Recovery preflight received mutation approval")


def approved():
    base = cc.approved_evidence()
    rec = incident.read_pinned(os.environ["COMMAND_CENTER_RECOVERY_JSON"], RECOVERY_SHA)
    live = rec["live"]
    op = rec["operation"]
    old = base["staging"]["functionInventory"]
    cc.require(rec.get("status") == "READ_ONLY_EVIDENCE_CAPTURED_RECOVERY_NOT_AUTHORIZED" and
               rec.get("project") == cc.PROJECT and rec.get("failedRun") == 46216995570 and
               rec.get("deploymentAuthorized") is False and rec.get("productionAuthorized") is False and
               live["original55Preserved"] and live["rulesPreserved"] and live["hostingPreserved"] and
               not live["unexpectedFunctions"] and live["functionCount"] == 56 and
               live["functionInventory"] == {**old, FAILED: FAILED_FINGERPRINT} and
               op["done"] is True and op["errorCode"] == 3 and "TS5057" in op["errorMessage"] and
               op["target"] == FAILED,
               "Unexpected incident recovery evidence")
    return base, live["functionInventory"]


def verify_state(t, base, expected, overlay=True):
    cc.require(cc.inventory(t) == expected, "Live inventory differs from approved recovery state")
    if overlay:
        cc.verify_overlay_baseline(t, base)


CONFIG_EVIDENCE = Path("command-center-run495-config-evidence.json")
CONFIG_RECEIPT = HERE / "fixtures/command-center-run496-config-evidence.json"
CONFIG_RECEIPT_SHA = "9b6d3ca19283696eab30f43092559dcc9d81ad71f0bab9dc6b5e09e9693adc59"
RUNTIME_FIELD = "serviceConfig.serviceAccountEmail"


def failed_config_comparison(f):
    """Compare every existing guard condition; only record selected non-secret metadata."""
    def section(key):
        value = f.get(key)
        return value if isinstance(value, dict) else {}
    build = section("buildConfig")
    service = section("serviceConfig")
    labels = section("labels")
    expected = {
        "name": FAILED,
        "state": "FAILED",
        "updateTime": FAILED_FINGERPRINT["updateTime"],
        "environment": "GEN_2",
        "hasEventTrigger": False,
        "buildConfig.entryPoint": cc.FUNCTIONS[0],
        "buildConfig.runtime": "nodejs22",
        "buildConfig.serviceAccount": "projects/" + cc.PROJECT + "/serviceAccounts/" + cc.BUILDER,
        "serviceConfig.serviceAccountEmail": cc.RUNTIME,
        "labels.sandman-source-sha": cc.SOURCE_SHA,
        "labels.sandman-command-center": "v1",
    }
    actual = {
        "name": f.get("name"),
        "state": f.get("state"),
        "updateTime": f.get("updateTime"),
        "environment": f.get("environment"),
        "hasEventTrigger": bool(f.get("eventTrigger")),
        "buildConfig.entryPoint": build.get("entryPoint"),
        "buildConfig.runtime": build.get("runtime"),
        "buildConfig.serviceAccount": build.get("serviceAccount"),
        "serviceConfig.serviceAccountEmail": service.get("serviceAccountEmail"),
        "labels.sandman-source-sha": labels.get("sandman-source-sha"),
        "labels.sandman-command-center": labels.get("sandman-command-center"),
    }
    def safe(value):
        if value is None or isinstance(value, bool):
            return value
        if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_.@:/-]{1,256}", value):
            return value
        return "[unexpected value redacted]"
    return {key: {"expected": value, "actual": safe(actual[key]), "matches": actual[key] == value}
            for key, value in expected.items()}


def pinned_failed_config():
    receipt = incident.read_pinned(CONFIG_RECEIPT, CONFIG_RECEIPT_SHA)
    cc.require(receipt.get("status") == "STOP_NO_RETRY" and receipt.get("runId") == "46221256831" and
               receipt.get("project") == cc.PROJECT and receipt.get("target") == FAILED and
               receipt.get("sourceSha") == cc.SOURCE_SHA and receipt.get("incidentRun") == 46216995570 and
               receipt.get("deploymentAuthorized") is False and receipt.get("productionAuthorized") is False and
               receipt.get("mismatchedFields") == [RUNTIME_FIELD] and
               receipt["fields"][RUNTIME_FIELD] == {"actual": None, "expected": cc.RUNTIME, "matches": False},
               "Unexpected run 496 configuration receipt")
    return receipt["fields"]


def failed_resource(t):
    f = cc.request(t, API + FAILED)
    fields = failed_config_comparison(f)
    mismatches = [key for key, row in fields.items() if not row["matches"]]
    service = f.get("serviceConfig") or {}
    expected_service = function_body(cc.FUNCTIONS[0], {})["serviceConfig"]
    # The pinned FAILED resource has no runtime identity. Never accept another identity,
    # an existing revision, or a conflicting populated approved service setting.
    extra_drift = [key for key, value in expected_service.items()
                   if key != "serviceAccountEmail" and service.get(key) is not None and service[key] != value]
    exact_failed = (fields == pinned_failed_config() and mismatches == [RUNTIME_FIELD] and
                    not service.get("revision") and not extra_drift)
    evidence = {
        "status": "MATCHES_PINNED_RUN496_FAILED_TARGET" if exact_failed else "STOP_NO_RETRY",
        "pinnedConfigReceiptSha256": CONFIG_RECEIPT_SHA,
        "conflictingServiceFields": extra_drift,
        "project": cc.PROJECT,
        "incidentRun": 46216995570,
        "failedPreflightRun": 46219263388,
        "target": FAILED,
        "runId": os.environ.get("GITHUB_RUN_ID"),
        "sourceSha": cc.SOURCE_SHA,
        "fields": fields,
        "mismatchedFields": mismatches,
        "deploymentAuthorized": False,
        "productionAuthorized": False,
    }
    CONFIG_EVIDENCE.write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")
    if not exact_failed:
        print(json.dumps({"status": "STOP_NO_RETRY", "mismatchedFields": mismatches, "conflictingServiceFields": extra_drift}, sort_keys=True))
    cc.require(exact_failed, "Failed Function config differs from pinned run 496 target: " + ", ".join(mismatches + extra_drift))
    return f


def check_create_permissions(t):
    need = {"cloudfunctions.functions.create", "cloudfunctions.functions.sourceCodeSet"}
    cc.require(need <= cc.permission_probe(t, "https://cloudresourcemanager.googleapis.com/v1/projects/" +
                                          cc.PROJECT + ":testIamPermissions", need),
               "Create-only deployer permissions missing")
    need = {"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet"}
    cc.require(need <= cc.permission_probe(t, API + FAILED + ":testIamPermissions", need),
               "Existing identity lacks exact failed-target repair permission; no IAM changes")
    for account in (cc.RUNTIME, cc.BUILDER):
        cc.require("iam.serviceAccounts.actAs" in cc.permission_probe(t,
                   "https://iam.googleapis.com/v1/projects/-/serviceAccounts/" + account + ":testIamPermissions",
                   {"iam.serviceAccounts.actAs"}), "Scoped actAs missing")


def verify_baseline(mutate=False):
    guard(mutate)
    base, expected = approved()
    t = cc.token()
    verify_state(t, base, expected)
    failed_resource(t)
    cc.publisher_permissions(t)
    print(json.dumps({"status": "PASS_EXACT_56_RECOVERY_BASELINE_AND_PUBLISHER_PERMISSIONS", "deploymentPerformed": False}))


def preflight():
    guard()
    base, expected = approved()
    t = cc.token()
    verify_state(t, base, expected, overlay=False)
    failed_resource(t)
    check_create_permissions(t)
    print(json.dumps({"status": "PASS_EXACT_TARGET_REPAIR_AND_CREATE_PERMISSIONS", "deploymentAuthorized": False}))


def wait(t, op, target, status):
    name = op.get("name", "")
    cc.require(name.startswith(PARENT + "/operations/"), "Unexpected operation target")
    status["operationName"] = name
    cc.save(status)
    try:
        cc.wait_operation(t, name, target)
    except RuntimeError:
        result = cc.request(t, API + name)
        status["operationResult"] = {"done": result.get("done"), "errorCode": result.get("error", {}).get("code"),
                                     "errorMessage": incident.safe_message(result.get("error", {}).get("message")),
                                     "responseName": result.get("response", {}).get("name")}
        cc.save(status)
        raise


def active_target(t, target):
    f = cc.request(t, API + target)
    cc.require(f.get("name") == target and f.get("state") == "ACTIVE" and
               f.get("serviceConfig", {}).get("revision") and
               f.get("buildConfig", {}).get("entryPoint") == target.rsplit("/", 1)[-1] and
               f.get("serviceConfig", {}).get("serviceAccountEmail") == cc.RUNTIME and
               f.get("environment") == "GEN_2" and not f.get("eventTrigger") and
               f.get("buildConfig", {}).get("runtime") == "nodejs22" and
               f.get("buildConfig", {}).get("serviceAccount") == "projects/" + cc.PROJECT + "/serviceAccounts/" + cc.BUILDER and
               f.get("labels", {}).get("sandman-command-center") == "v1" and
               f.get("labels", {}).get("sandman-source-sha") == cc.SOURCE_SHA and
               all(f.get("serviceConfig", {}).get(key) == value for key, value in
                   function_body(target.rsplit("/", 1)[-1], {})["serviceConfig"].items()),
               "Recovered target not ACTIVE or config differs")
    return {"state": f.get("state"), "updateTime": f.get("updateTime"),
            "revision": f.get("serviceConfig", {}).get("revision")}


def function_body(name, storage):
    return {"name": PARENT + "/functions/" + name, "environment": "GEN_2",
            "buildConfig": {"runtime": "nodejs22", "entryPoint": name, "source": {"storageSource": storage},
                            "serviceAccount": "projects/" + cc.PROJECT + "/serviceAccounts/" + cc.BUILDER},
            "serviceConfig": {"serviceAccountEmail": cc.RUNTIME, "availableMemory": "256Mi", "availableCpu": "1",
                              "timeoutSeconds": 60, "maxInstanceCount": 20,
                              "maxInstanceRequestConcurrency": 80, "ingressSettings": "ALLOW_ALL"},
            "labels": {"sandman-command-center": "v1", "sandman-source-sha": cc.SOURCE_SHA}}


def recover(source):
    guard(True)
    base, before = approved()
    t = cc.token()
    verify_state(t, base, before, overlay=False)
    failed_resource(t)
    check_create_permissions(t)
    files = {p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file()}
    cc.require(files == {"package.json", "package-lock.json", "index.cjs", "lib/admin/commandCenter.js",
                         "lib/admin/commandCenterPolicy.js", "lib/services/staffAuthorization.js"},
               "Unexpected compiled package files")
    manifest = json.loads((source / "package.json").read_text())
    cc.require(manifest.get("scripts") == {"gcp-build": ""} and manifest.get("main") == "index.cjs",
               "Unsafe remote build contract")
    payload = cc.zip_source(source)
    original = base["staging"]["functionInventory"]
    expected = dict(before)
    status = {"status": "STOP_NO_RETRY", "project": cc.PROJECT, "sourceSha": cc.SOURCE_SHA,
              "before": original, "recoveryBefore": before, "repaired": [], "created": [],
              "archiveSha256": cc.sha(payload), "lastOperation": "verified-56-recovery-baseline"}
    cc.save(status)
    for name in cc.FUNCTIONS:
        target = PARENT + "/functions/" + name
        verify_state(t, base, expected, overlay=False)
        if target == FAILED:
            failed_resource(t)
        else:
            cc.require(target not in expected, "Create-only target already exists")
        status["lastOperation"] = "upload-source-" + name
        cc.save(status)
        upload = cc.request(t, API + PARENT + "/functions:generateUploadUrl", "POST", {"environment": "GEN_2"})
        storage = cc.upload_gen2_source(upload, payload)
        verify_state(t, base, expected, overlay=False)
        if target == FAILED:
            # Repair the exact failed target's source and reassert ONLY the original
            # approved service settings, including the absent runtime identity.
            failed_resource(t)
            settings = function_body(name, storage)["serviceConfig"]
            mask = ",".join(["buildConfig.source", *["serviceConfig." + key for key in settings]])
            status["lastOperation"] = "repair-source-and-approved-service-" + name
            status["repairUpdateMask"] = mask
            cc.save(status)
            op = cc.request(t, API + target + "?updateMask=" + mask, "PATCH",
                            {"name": target, "buildConfig": {"source": {"storageSource": storage}},
                             "serviceConfig": settings})
        else:
            status["lastOperation"] = "create-only-" + name
            cc.save(status)
            op = cc.request(t, API + PARENT + "/functions?" + urllib.parse.urlencode({"functionId": name}),
                            "POST", function_body(name, storage))
        wait(t, op, target, status)
        expected[target] = active_target(t, target)
        verify_state(t, base, expected, overlay=False)
        status["repaired" if target == FAILED else "created"].append(name)
        cc.save(status)
    cc.require(len(expected) == 58 and all(expected[k] == v for k, v in original.items()) and
               set(expected) - set(original) == set(cc.target_names()), "Recovery inventory mismatch")
    status.update(status=PASS, after=expected, lastOperation="verified-58-active-targets")
    cc.save(status)


def publish():
    guard(True)
    approved()
    receipt = json.loads(cc.EVIDENCE.read_text())
    cc.require(receipt.get("status") == PASS and receipt.get("repaired") == [cc.FUNCTIONS[0]] and
               receipt.get("created") == list(cc.FUNCTIONS[1:]), "Recovery receipt missing")
    cc.publish_verified_receipt(PASS)


if __name__ == "__main__":
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument("mode", choices=("verify-preflight", "preflight", "verify-deploy", "recover", "publish"))
    p.add_argument("--source", type=Path)
    a = p.parse_args()
    if a.mode == "verify-preflight": verify_baseline()
    elif a.mode == "preflight": preflight()
    elif a.mode == "verify-deploy": verify_baseline(True)
    elif a.mode == "recover":
        cc.require(a.source is not None, "Compiled source required")
        recover(a.source)
    else: publish()
