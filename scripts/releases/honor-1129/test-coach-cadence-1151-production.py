"""Production target, identity boundary, and failure-path tests (no live traffic)."""
import importlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

m = importlib.import_module("coach-cadence-1151-production")


class ProductionTest(unittest.TestCase):
    def setUp(self):
        self.env = {
            "GITHUB_REPOSITORY": m.p.REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": f"{m.p.REPO}/{m.WORKFLOW}@refs/heads/main",
            "CONFIRM_PROJECT": m.p.PROJECT, "CONFIRM_APPLICATION": m.APP, "CONFIRM_PHASE": m.PHASE,
        }
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root = Path(t.name)
        self.receipt, self.journal = self.root / "stage.json", self.root / "journal"
        self.stage = {"stage": "PASS_COACH_CADENCE_STAGING_INSTALL_ONLY", "applicationSha": m.HEAD,
                      "project": m.sealed.PROJECT, "schedulerInactive": True, "productionTouched": False}

    def test_guard_rejects_other_target_or_rerun(self):
        m.guard(self.env)
        for key, value in {
            "CONFIRM_PROJECT": m.sealed.PROJECT, "GITHUB_RUN_ATTEMPT": "2",
            "GITHUB_REF": "refs/heads/feature", "GITHUB_REPOSITORY": "other/repo",
            "CONFIRM_PHASE": "HONOR_1129_RESUME_XP_AND_HOSTING", "CONFIRM_APPLICATION": m.HEAD,
            "GITHUB_EVENT_NAME": "pull_request", "GITHUB_WORKFLOW_REF": "unprotected",
        }.items():
            with self.subTest(key=key), self.assertRaises(ValueError):
                m.guard({**self.env, key: value})

    def test_receipt_rejects_nonpassing_wrong_scope(self):
        with patch.object(m.sealed, "matches"):
            self.receipt.write_text(json.dumps(self.stage))
            m.verify_staging(self.root, self.receipt)
            for key, value in {"stage": "failed", "applicationSha": m.APP, "project": m.p.PROJECT,
                               "schedulerInactive": False, "productionTouched": True}.items():
                with self.subTest(key=key), self.assertRaises(ValueError):
                    self.receipt.write_text(json.dumps({**self.stage, key: value}))
                    m.verify_staging(self.root, self.receipt)

    def test_writer_rejects_rules_other_functions_and_staging(self):
        api = Mock()
        w = m.CoachWrites(api)
        for url in [m.p.CF + m.p.PARENT + "/functions/" + n for n in ("xpHttp", "incrementXp")] + [
            m.p.RULES + m.RULES, "https://firebasehosting.googleapis.com/v1beta1/sites/sandman-combat-staging/versions",
            "https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents",
        ]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                w(url, "blocked")
        api.session.request.assert_not_called()

    def test_read_only_failure_never_prepares_hosting_or_patches_function(self):
        (self.root / m.sealed.ZIP).write_bytes(b"mock package")
        with patch.dict(os.environ, self.env, clear=True), patch.object(m, "verify_staging"), \
             patch.object(m.p, "auth"), patch.object(m, "baseline", side_effect=RuntimeError("scheduler unverified")), \
             patch.object(m.release.old_apply, "prepare_hosting") as hosting, patch.object(m.release, "patch") as function:
            with self.assertRaisesRegex(RuntimeError, "scheduler unverified"):
                m.install(self.root, self.receipt, self.journal)
            hosting.assert_not_called()
            function.assert_not_called()
            self.assertFalse(self.journal.exists())


if __name__ == "__main__":
    unittest.main()
