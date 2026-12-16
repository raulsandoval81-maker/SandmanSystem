import importlib
import os
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

stage = importlib.import_module("stage-install")


class InstallerTests(unittest.TestCase):
    def test_server_then_signed_in_acceptance_then_page(self):
        calls = []
        def update():
            calls.append("server")
            return "revision"
        def accept(rev):
            self.assertEqual(rev, "revision")
            calls.append("test")
        def publish():
            calls.append("publish")
            return "release"
        def readback():
            calls.append("verify")
        self.assertEqual(stage.ordered_install(update,accept,publish,readback), ("revision","release"))
        self.assertEqual(calls,["server","test","publish","verify"])

    def test_failed_test_does_not_publish_page(self):
        def fail(_):
            raise ValueError("staging test failed")
        with self.assertRaisesRegex(ValueError,"test failed"):
            stage.ordered_install(lambda: "revision", fail, lambda: self.fail("must not publish"),
                                  lambda: self.fail("no readback after aborted publish"))

    def test_prod_and_wrong_confirmation_rejected_before_any_command(self):
        with patch.object(stage.plan,"cmd",side_effect=AssertionError("must not call any CLI")):
            for project, phrase in (("sandmandashboard",stage.PHASE),(stage.P,"wrong")):
                with self.assertRaisesRegex(ValueError,"Exact staging install"):
                    stage.run([project,phrase,"ignored","ignored","ignored"])

    def test_reviewed_owner_startup_reaches_package_check_without_cloud_writes(self):
        sha = "a" * 40
        with tempfile.TemporaryDirectory(dir="/tmp") as folder, patch.dict(os.environ, {}, clear=True):
            journal = Path(folder) / "install.jsonl"
            with patch.object(stage.plan, "cmd", side_effect=[sha.encode(), sha.encode(), b"", b""]) as cli, \
                 patch.object(stage, "package_at", side_effect=ValueError("reached package validation")) as pkg, \
                 patch.object(stage, "owner_token", side_effect=AssertionError("must not request cloud credentials")):
                with self.assertRaisesRegex(ValueError, "reached package validation"):
                    stage.run([stage.P, stage.PHASE, sha, folder, str(journal)])
                self.assertEqual(cli.call_count, 4)
                pkg.assert_called_once_with(Path(folder))
                self.assertFalse(journal.exists())

    def test_modified_receipt_stops_before_package_read(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as folder:
            p=Path(folder)
            (p/"receipt.json").write_text("{}")
            with self.assertRaisesRegex(ValueError,"reviewed staging preflight"):
                stage.package_at(p)

    def test_receipt_matches_reviewed_scope(self):
        self.assertEqual(stage.PIN["project"],stage.P)
        self.assertEqual(stage.PIN["function"]["changedFiles"],
                         [stage.plan.XP_JS,stage.plan.POLICY_JS])
        self.assertEqual(set(stage.PIN["hostingPackageSha256"]),set(stage.plan.HOSTING))


if __name__ == "__main__":
    unittest.main()
