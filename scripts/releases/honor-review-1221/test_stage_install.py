import importlib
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
