"""Offline tests: no cloud clients or credentials."""
import importlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

m = importlib.import_module("coach-cadence-1151-install")


def zip_bytes(files):
    sink = io.BytesIO()
    with zipfile.ZipFile(sink, "w") as z:
        for key, value in files.items():
            z.writestr(key, value)
    return sink.getvalue()


class InstallTests(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.tmp = Path(self.work.name)
        self.env = {
            "GITHUB_REPOSITORY": m.pre.REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_REF": "refs/heads/main", "GITHUB_WORKFLOW_REF": m.pre.WORKFLOW,
            "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": m.PROJECT, "CONFIRM_PHASE": m.PHASE,
            "HONOR_STAGING_PUBLISHER_TOKEN": "mock-only",
        }
        self.before = {**dict.fromkeys(m.COMPILED, "old code"), "index.cjs": "trusted wrapper"}
        self.after = {**self.before, **dict.fromkeys(m.COMPILED, "new code")}
        self.stage_receipt = {
            "status": "PASS_COACH_CADENCE_STAGING_READ_ONLY", "project": m.PROJECT,
            "applicationSha": m.APP, "candidateFiles": m.CANDIDATE, "schedulerEnabled": False,
            "function": {}, "hosting": {},
        }
        self.receipt = self.tmp / "receipt.json"
        self.journal = self.tmp / "journal.jsonl"

    def test_exact_dispatch_guard(self):
        m.guarded_install(self.env)
        for key, value in {
            "GITHUB_REPOSITORY": "other/repo", "GITHUB_EVENT_NAME": "pull_request",
            "GITHUB_REF": "refs/heads/feature", "GITHUB_WORKFLOW_REF": "other-workflow",
            "GITHUB_RUN_ATTEMPT": "2", "CONFIRM_PROJECT": "sandmandashboard", "CONFIRM_PHASE": m.check.PHASE,
        }.items():
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                m.guarded_install({**self.env, key: value})

    def test_receipt_target_guard(self):
        self.receipt.write_text(json.dumps(self.stage_receipt))
        self.assertEqual(m.snapshot(self.receipt), self.stage_receipt)
        for key, value in {
            "status": "failed", "project": "sandmandashboard", "applicationSha": "foreign",
            "candidateFiles": {}, "schedulerEnabled": True,
        }.items():
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                self.receipt.write_text(json.dumps({**self.stage_receipt, key: value}))
                m.snapshot(self.receipt)

    def test_only_reviewed_compiled_modules_are_permitted(self):
        old = zip_bytes(self.before)
        m.verify_delta(old, zip_bytes(self.after))
        for wrong in [self.before, {**self.after, "new.js": "extra"}, {**self.after, "index.cjs": "changed"}]:
            with self.subTest(wrong=wrong), self.assertRaises(RuntimeError):
                m.verify_delta(old, zip_bytes(wrong))

    def test_inventory_blocks_modified_or_added_bytes(self):
        root = self.tmp / "package"
        for path in m.CANDIDATE:
            item = root / path
            item.parent.mkdir(parents=True, exist_ok=True)
            item.write_bytes(b"test")
        allowed = {path: m.api.sha(b"test") for path in m.CANDIDATE}
        with patch.object(m, "CANDIDATE", allowed):
            m.matches(root)
            (root / "unapproved.js").write_text("extra")
            with self.assertRaises(RuntimeError):
                m.matches(root)
            (root / "unapproved.js").unlink()
            (root / m.ZIP).write_bytes(b"changed")
            with self.assertRaises(RuntimeError):
                m.matches(root)

    def test_drift_stops_before_any_write(self):
        old = {"name": f"{m.ready.PARENT}/functions/{m.NAME}", "state": "ACTIVE"}
        with patch.dict(os.environ, self.env, clear=True), \
             patch.object(m, "matches"), patch.object(m, "snapshot", return_value={
                 **self.stage_receipt, "function": {"configSha256": "known-good"}}), \
             patch.object(m.ready, "account_guard"), patch.object(m.ready, "require_permissions"), \
             patch.object(m.api, "request", return_value=old), patch.object(m.installer, "make_version") as hosting, \
             patch.object(m.installer, "patch") as deploy:
            with self.assertRaisesRegex(RuntimeError, "configuration drifted"):
                m.install(self.tmp, self.receipt, self.journal)
            hosting.assert_not_called()
            deploy.assert_not_called()
            self.assertFalse(self.journal.exists())

    def test_receipt_and_package_verify_before_protected_credentials(self):
        with patch.dict(os.environ, self.env, clear=True), patch.object(m.ready, "account_guard") as auth:
            with self.assertRaises(RuntimeError):
                m.install(self.tmp, self.receipt, self.journal)
            auth.assert_not_called()


if __name__ == "__main__":
    unittest.main()
