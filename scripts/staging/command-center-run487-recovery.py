#!/usr/bin/env python3
"""Run 487 incident evidence only. No cloud mutations, no retry, no IAM grants."""
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("cc_readonly", HERE / "command-center-862-readonly.py")
cc = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(cc)
PROJECT = cc.PROJECT
PARENT = f"projects/{PROJECT}/locations/us-central1"
API = "https://cloudfunctions.googleapis.com/v2/"
TARGETS = [f"{PARENT}/functions/{name}" for name in cc.FUNCTIONS]
OUT = Path("command-center-run487-recovery-evidence.json")
BASE_SHA = "1317d7e89a95402ec9d48fa843ee84b75bfeaf653f60696aa0dab6b9868de839"
FAIL_SHA = "d3d32f1ccba81e3fef03c80922dafae527e9644dae50b5697b413b9284929c1f"
ACTION = "command-center-487-recovery-readonly"
START = dt.datetime.fromisoformat("2026-11-29T02:45:06+00:00")
END = dt.datetime.fromisoformat("2026-11-29T02:45:45+00:00")


def guard():
    expected = {"GITHUB_REPOSITORY": cc.REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": cc.WORKFLOW_REF,
                "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": PROJECT,
                "COMMAND_CENTER_ACTION": ACTION}
    for k, v in expected.items():
        cc.require(os.environ.get(k) == v, "Recovery guard mismatch: " + k)
    cc.require(not os.environ.get("COMMAND_CENTER_APPROVAL") and
               not os.environ.get("COMMAND_CENTER_TRANSPORT_APPROVAL"),
               "Read-only recovery cannot receive mutation approval")


def read_pinned(path, digest):
    raw = Path(path).read_bytes()
    cc.require(cc.sha(raw) == digest, "Incident evidence digest mismatch")
    return json.loads(raw)


def reconcile(base, failed, live):
    stage = base["staging"]
    expected = stage["functionInventory"]
    cc.require(base["project"] == failed["project"] == live["project"] == PROJECT and
               base["status"] == "PASS_READ_ONLY_PENDING_SEPARATE_RELEASE_APPROVAL" and
               failed["status"] == "STOP_NO_RETRY" and failed["created"] == [] and
               failed["lastOperation"] == "create-only-getCommandCenterSnapshot" and
               failed["before"] == expected and len(expected) == 55,
               "Unexpected incident provenance")
    current = {row["name"]: {k: row.get(k) for k in ("state", "updateTime", "revision")}
               for row in live["functions"]["inventory"]}
    changed = [name for name, row in expected.items() if current.get(name) != row]
    unexpected = sorted(set(current) - set(expected) - set(TARGETS))
    states = {name: current.get(name) for name in TARGETS}
    return {"functionCount": len(current), "original55Preserved": not changed,
            "changedOrMissingOriginals": changed, "unexpectedFunctions": unexpected,
            "targets": states, "functionInventory": current,
            "rulesPreserved": live["firestore"]["ruleset"] == stage["firestoreRuleset"],
            "hostingPreserved": live["hosting"]["release"] == stage["hostingRelease"] and
                live["hosting"]["version"] == stage["hostingVersion"] and
                live["hosting"]["manifestSha256"] == stage["hostingManifestSha256"]}


def matching_operation(row):
    meta = row.get("metadata", {})
    target = meta.get("target", "").replace("projects/991554514268/", f"projects/{PROJECT}/", 1)
    try:
        when = dt.datetime.fromisoformat(meta["createTime"].replace("Z", "+00:00"))
    except (KeyError, TypeError, ValueError):
        return False
    return target == TARGETS[0] and START <= when <= END


def safe_message(value):
    # Do not retain requestResource, full response, headers, URLs, or build log contents.
    text = str(value or "")[:3000]
    text = re.sub(r"https?://\S+", "[redacted URL]", text)
    text = re.sub(r"(?i)(bearer\s+|(?:token|password|secret|signature|credential|api[_-]?key)\s*[:=]\s*)\S+", r"\1[redacted]", text)
    return text[:1500]


def operation_evidence(s, t):
    rows, cursor, seen = [], "", set()
    while True:
        params = {"pageSize": 100}
        if cursor:
            params["pageToken"] = cursor
        page = s.api(API + PARENT + "/operations?" + urllib.parse.urlencode(params), t)
        rows.extend(row for row in page.get("operations", []) if matching_operation(row))
        cursor = page.get("nextPageToken", "")
        if not cursor:
            break
        cc.require(cursor not in seen, "Repeated operation page token")
        seen.add(cursor)
    cc.require(len(rows) == 1, "Run 487 operation missing or ambiguous")
    name = rows[0]["name"]
    cc.require(re.fullmatch(re.escape(PARENT) + r"/operations/[A-Za-z0-9_-]+", name),
               "Unexpected operation resource")
    op = s.api(API + name, t)
    cc.require(matching_operation(op), "Operation detail does not match incident")
    meta = op.get("metadata", {})
    err = op.get("error", {})
    build = meta.get("buildName", "")
    return {"name": name, "target": meta.get("target"), "createTime": meta.get("createTime"),
            "endTime": meta.get("endTime"), "done": op.get("done") is True,
            "errorCode": err.get("code"), "errorMessage": safe_message(err.get("message")),
            "responseName": op.get("response", {}).get("name"),
            "buildName": build if re.fullmatch(r"projects/[A-Za-z0-9_-]+/locations/[A-Za-z0-9_-]+/builds/[A-Za-z0-9_-]+", build) else None,
            "stages": [{"name": x.get("name"), "state": x.get("state"),
                        "messages": [safe_message(m.get("message")) for m in x.get("stateMessages", [])]}
                       for x in meta.get("stages", [])]}


def main():
    evidence = {"status": "STOP_NO_RETRY", "project": PROJECT, "failedRun": 46216995570,
                "deploymentAuthorized": False, "productionAuthorized": False}
    try:
        guard()
        base = read_pinned(os.environ["COMMAND_CENTER_PREFLIGHT_JSON"], BASE_SHA)
        failed = read_pinned(os.environ["COMMAND_CENTER_FAILURE_JSON"], FAIL_SHA)
        t = subprocess.check_output(["gcloud", "auth", "print-access-token"],
                                    text=True, stderr=subprocess.DEVNULL).strip()
        s = cc.load_snapshot()
        result = reconcile(base, failed, s.snapshot(t))
        evidence["live"] = result
        OUT.write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")
        evidence["operation"] = operation_evidence(s, t)
        # Any unexpected live change or in-flight operation remains a hard stop.
        cc.require(result["original55Preserved"] and not result["unexpectedFunctions"] and
                   result["rulesPreserved"] and result["hostingPreserved"],
                   "Unrelated staging drift detected")
        cc.require(evidence["operation"]["done"], "Operation still running")
        evidence["status"] = "READ_ONLY_EVIDENCE_CAPTURED_RECOVERY_NOT_AUTHORIZED"
    except Exception as error:
        evidence["failureType"] = type(error).__name__
        if isinstance(error, urllib.error.HTTPError):
            evidence["httpStatus"] = error.code
        elif type(error) is RuntimeError:
            evidence["failureReason"] = str(error)
    finally:
        OUT.write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"status": evidence["status"], "failureType": evidence.get("failureType"),
                      "httpStatus": evidence.get("httpStatus"), "deploymentAuthorized": False}))
    if evidence["status"] != "READ_ONLY_EVIDENCE_CAPTURED_RECOVERY_NOT_AUTHORIZED":
        sys.exit("STOP_NO_RETRY — incident evidence incomplete; do not deploy")


if __name__ == "__main__":
    main()
