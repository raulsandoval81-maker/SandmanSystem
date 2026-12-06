from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock, Mock, patch
import release as r


class ReleaseTests(unittest.TestCase):
    def test_non_manual_wrong_head_and_attempt_cannot_deploy(self):
        head = "1" * 40
        guard = {"GITHUB_REPOSITORY": r.p.REPO, "GITHUB_REF": "refs/heads/main",
                 "GITHUB_WORKFLOW_REF": f"{r.p.REPO}/{r.WORKFLOW}@refs/heads/main",
                 "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                 "CONFIRM_PROJECT": r.p.PROJECT, "CONFIRM_HEAD": head, "GITHUB_SHA": head,
                 "CONFIRM_APPROVAL": r.APPROVAL}
        r.guard(guard, head)
        for key in ("GITHUB_EVENT_NAME", "GITHUB_RUN_ATTEMPT", "CONFIRM_PROJECT", "CONFIRM_HEAD", "CONFIRM_APPROVAL"):
            with self.assertRaises(ValueError):
                r.guard(dict(guard, **{key: "wrong"}), head)

    def test_baseline_drift_stops_before_permission_or_write(self):
        api = Mock()
        with patch.object(r.p, "inspect", return_value={"project": r.p.PROJECT, "drift": True}):
            with self.assertRaisesRegex(ValueError, "differs"):
                r.deploy(api, {"project": r.p.PROJECT}, {}, b"unused", Mock())
        api.write.assert_not_called()

    def test_signed_upload_never_attaches_auth_and_never_redirects(self):
        session = MagicMock()
        cm = session.request.return_value.__enter__.return_value
        cm.status_code = 204
        cm.content = b""
        api = r.ReleaseAPI(session, "secret")
        api.write("https://storage.googleapis.com/reviewed", "source upload", method="PUT", data=b"zip",
                  signed=True, mime="application/zip")
        call = session.request.call_args
        self.assertNotIn("Authorization", call.kwargs["headers"])
        self.assertFalse(call.kwargs["allow_redirects"])
        with self.assertRaises(ValueError):
            api.write("https://storage.googleapis.com.example/reviewed", "untrusted", signed=True)

    def test_overlay_preserves_unrelated_assets(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            (root / "public").mkdir()
            (root / "public" / "test.js").write_bytes(b"new")
            row, blobs = r.safe_overlay({"/old.js": "old", "/test.js": "old-copy"},
                                        {"/test.js": r.p.sha(b"new")}, root)
            self.assertEqual(row["/old.js"], "old")
            self.assertEqual(set(blobs), {row["/test.js"]})
            with self.assertRaisesRegex(ValueError, "Asset changed"):
                r.safe_overlay(row, {"/test.js": "wrong"}, root)

    def test_source_patch_only_accepts_production_upload_slot(self):
        storage = {"bucket": "gcf-v2-uploads-889326401061-us-central1", "object": "temp.zip"}
        self.assertEqual(r.patch_payload(storage),
                         {"name": r.p.FUNCTION, "buildConfig": {"source": {"storageSource": storage}}})
        with self.assertRaises(ValueError):
            r.patch_payload(dict(storage, bucket="gcf-v2-uploads-991554514268-us-central1"))

    def test_runtime_comparison_only_masks_image_and_documented_build_source(self):
        name = f"{r.SID}/services/challengeblockcall/revisions/x"
        identity = "prod"
        def runtime(image, location, arg):
            return r.runtime_settings({"name": name, "serviceAccount": identity, "containers": [
                {"image": image, "args": [arg], "buildInfo": {"sourceLocation": location, "other": 1}}]}, "x", identity)
        self.assertEqual(runtime("old", "a", "same"), runtime("new", "b", "same"))
        self.assertNotEqual(runtime("old", "a", "old"), runtime("new", "b", "changed"))

    def test_accepts_exact_existing_challenge_compute_identity(self):
        identity = "889326401061-compute@developer.gserviceaccount.com"
        self.assertEqual(r.account(identity), identity)
        self.assertEqual(r.account("projects/sandmandashboard/serviceAccounts/" + identity, prefix=True), identity)
        explicit = "dedicated-build@sandmandashboard.iam.gserviceaccount.com"
        self.assertEqual(r.account("projects/sandmandashboard/serviceAccounts/" + explicit, prefix=True), explicit)

    def test_identity_check_rejects_foreign_compute_and_build_project(self):
        identity = "889326401061-compute@developer.gserviceaccount.com"
        for value in (None, "", identity + ".example", "991554514268-compute@developer.gserviceaccount.com",
                      "889326401061@cloudbuild.gserviceaccount.com", "sandbox@sandman-combat-staging.iam.gserviceaccount.com"):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "not an explicit production account"):
                r.account(value)
        for path in (identity, "projects/sandman-combat-staging/serviceAccounts/" + identity,
                     "projects/991554514268/serviceAccounts/" + identity):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "not an explicit production account"):
                r.account(path, prefix=True)
        with self.assertRaises(ValueError):
            r.account("projects/sandmandashboard/serviceAccounts/" + identity)

    def test_failed_iam_probe_blocks(self):
        write = Mock(return_value={"permissions": []})
        with self.assertRaisesRegex(ValueError, "permissions missing"):
            r.permits(write, "https://iam.googleapis.com/v1/projects/-/serviceAccounts/p", "Check actAs", {"iam.serviceAccounts.actAs"})

    def test_unrelated_hosting_upload_is_rejected_before_finalization(self):
        version = r.p.SITE + "/versions/test"
        write = Mock(side_effect=[{"name": version}, {"uploadRequiredHashes": ["other"]}])
        with patch.object(r, "save"):
            with self.assertRaisesRegex(ValueError, "outside"):
                r.prepare_hosting(Mock(), write, {}, {"/only.js": "allowed"}, {"allowed": b"x"})
        self.assertEqual(write.call_count, 2)
