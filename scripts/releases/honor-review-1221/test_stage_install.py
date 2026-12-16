import importlib
import os
import json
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

    def test_resume_checks_exact_prior_sequence_and_no_fixture_receipt(self):
        pin = stage.PIN
        target = pin["function"]
        with tempfile.TemporaryDirectory(dir="/tmp") as folder:
            prior = Path(folder) / "honor-install.jsonl"
            new = prior.with_name("honor-resume.jsonl")
            rows = [
                {"stage":"STOP_RECONCILE_IF_INTERRUPTED","rollbackSource":target["rollbackSource"],
                 "rollbackRevision":target["revision"],"rollbackHosting":pin["hostingRollback"]["version"],
                 "packageSha256":target["packageSha256"]},
                {"stage":"submitting-function-source"},
                {"stage":"function-operation"},
                {"stage":"HONOR_STAGING_BACKEND_BYTES_VERIFIED","revision":stage.PRIOR_REVISION,
                 "source":"gs://gcf-v2-sources-991554514268-us-central1/xpHttp/function-source.zip#123"},
                {"stage":"START_HONOR_SYNTHETIC_ACCEPTANCE"},
                {"stage":"STOP_HONOR_SYNTHETIC_ACCEPTANCE","phase":"fixture-preflight","failurePhase":"fixture-preflight"},
            ]
            prior.write_text("\n".join(json.dumps(dict(row,project=stage.P,candidate=pin["reviewedCandidate"])) for row in rows))
            with patch.object(stage,"PRIOR_JOURNAL",prior):
                self.assertEqual(stage.read_previous_attempt(prior,new)["revision"],stage.PRIOR_REVISION)
                prior.with_name(prior.name+".acceptance.json").touch()
                with self.assertRaisesRegex(ValueError,"previous test receipt"):
                    stage.read_previous_attempt(prior,new)

    def test_resume_never_calls_install_and_verifies_the_existing_bytes(self):
        prior={"source":"gs://pinned","revision":"already-installed"}
        def no_install():
            self.fail("resume must not install the function")
        seen=[]
        with patch.object(stage.plan,"function_pointer",return_value=("gs://pinned","already-installed")), \
             patch.object(stage,"verify_installed",return_value="already-installed") as verify:
            rev=stage.staged_backend({"live":True},prior,"helper",no_install,b"reviewed",
                                     lambda name,**kw: seen.append((name,kw["revision"])))
            verify.assert_called_once_with("helper",{"live":True},b"reviewed")
            self.assertEqual(rev,"already-installed")
            self.assertEqual(seen,[("HONOR_STAGING_BACKEND_BYTES_VERIFIED","already-installed")])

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
