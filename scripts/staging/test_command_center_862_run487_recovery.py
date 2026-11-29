"""Offline run 487 incident readback checks; no cloud access."""
import importlib.util
from pathlib import Path
from unittest import TestCase

SPEC = importlib.util.spec_from_file_location("cc487", Path(__file__).with_name("command-center-run487-recovery.py"))
r = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(r)


class RecoveryTests(TestCase):
    def fixture(self, extra=(), changed=False):
        old = {f"{r.PARENT}/functions/legacy{i}": {"state": "ACTIVE", "updateTime": "old", "revision": "r1"} for i in range(55)}
        baseline = {"project": r.PROJECT, "status": "PASS_READ_ONLY_PENDING_SEPARATE_RELEASE_APPROVAL", "staging": {
            "functionInventory": old, "firestoreRuleset": "rules", "hostingRelease": "release",
            "hostingVersion": "version", "hostingManifestSha256": "hash"}}
        failed = {"project": r.PROJECT, "status": "STOP_NO_RETRY", "created": [],
                  "lastOperation": "create-only-getCommandCenterSnapshot", "before": old}
        rows = [{"name": name, **value} for name, value in old.items()]
        if changed:
            rows[0]["revision"] = "changed"
        rows.extend({"name": name, "state": "FAILED", "updateTime": "new", "revision": None} for name in extra)
        live = {"project": r.PROJECT, "functions": {"inventory": rows}, "firestore": {"ruleset": "rules"},
                "hosting": {"release": "release", "version": "version", "manifestSha256": "hash"}}
        return baseline, failed, live

    def test_no_creation_and_partial_creation_are_distinguished(self):
        empty = r.reconcile(*self.fixture())
        partial = r.reconcile(*self.fixture([r.TARGETS[0]]))
        self.assertEqual(empty["functionCount"], 55)
        self.assertIsNone(empty["targets"][r.TARGETS[0]])
        self.assertEqual(partial["functionCount"], 56)
        self.assertEqual(partial["targets"][r.TARGETS[0]]["state"], "FAILED")
        self.assertTrue(partial["original55Preserved"])

    def test_unrelated_drift_is_visible(self):
        result = r.reconcile(*self.fixture([r.PARENT + "/functions/unrelated"], True))
        self.assertFalse(result["original55Preserved"])
        self.assertEqual(len(result["unexpectedFunctions"]), 1)

    def test_exact_operation_window_and_target(self):
        row = {"metadata": {"target": r.TARGETS[0], "createTime": "2026-11-29T02:45:10Z"}}
        self.assertTrue(r.matching_operation(row))
        row["metadata"]["target"] = r.TARGETS[1]
        self.assertFalse(r.matching_operation(row))
        row["metadata"]["target"] = r.TARGETS[0]
        row["metadata"]["createTime"] = "2026-11-29T01:00:00Z"
        self.assertFalse(r.matching_operation(row))

    def test_operation_evidence_does_not_capture_request_or_full_response(self):
        name = r.PARENT + "/operations/operation-123"
        op = {"name": name, "done": True, "metadata": {"target": r.TARGETS[0],
              "createTime": "2026-11-29T02:45:10Z", "requestResource": {"private": "omit"}},
              "error": {"code": 13, "message": "build failed"}}
        class Reader:
            def api(self, url, token):
                return {"operations": [op]} if "?" in url else op
        receipt = r.operation_evidence(Reader(), "mock")
        self.assertEqual(receipt["errorCode"], 13)
        self.assertEqual(receipt["errorMessage"], "build failed")
        self.assertNotIn("requestResource", receipt)

    def test_diagnostic_redacts_urls_and_tokens(self):
        result = r.safe_message("build failed https://example.invalid/path?secret=abc token=abc")
        self.assertNotIn("abc", result)
        self.assertNotIn("https://", result)
