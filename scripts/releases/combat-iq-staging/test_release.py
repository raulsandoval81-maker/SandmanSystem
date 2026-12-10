"""Offline scope and fail-closed checks; no Firebase credentials."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release


class TestRelease(unittest.TestCase):
    def test_dispatch_is_staging_main_first_attempt_only(self):
        env = {
            "GITHUB_REPOSITORY": release.REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": f"{release.REPO}/{release.WORKFLOW}@refs/heads/main",
            "IQ_ACTION": release.ACTION, "IQ_CONFIRM_PROJECT": release.PROJECT, "IQ_APPROVAL": release.APPROVAL,
        }
        release.guard(env)
        for key, wrong in {
            "GITHUB_REPOSITORY": "other/repo", "GITHUB_EVENT_NAME": "pull_request",
            "GITHUB_REF": "refs/heads/other", "GITHUB_RUN_ATTEMPT": "2",
            "GITHUB_WORKFLOW_REF": "other", "IQ_CONFIRM_PROJECT": "sandmandashboard",
            "IQ_ACTION": "deploy", "IQ_APPROVAL": "wrong",
        }.items():
            with self.subTest(key=key), self.assertRaises(ValueError):
                release.guard(dict(env, **{key: wrong}))

    def test_requires_staging_marker_and_runtime(self):
        marker = {"environment": "staging", "projectId": release.PROJECT, "syntheticDataOnly": True}
        runtime = ('export const runtimeEnvironment = "staging";\n'
                   'export const runtimeFirebaseConfig = Object.freeze({"projectId":"sandman-combat-staging",'
                   '"authDomain":"sandman-combat-staging.firebaseapp.com","appId":"1:991554514268:web:synthetic"});')
        release.check_boundary(marker, runtime)
        with self.assertRaises(ValueError):
            release.check_boundary(dict(marker, syntheticDataOnly=False), runtime)
        with self.assertRaises(ValueError):
            release.check_boundary(marker, runtime.replace(release.PROJECT, "sandmandashboard"))

    def test_bad_or_missing_candidate_never_passes_offline(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(FileNotFoundError):
                release.package(Path(directory))

    def test_overlay_excludes_all_non_quiz_changes(self):
        base = {"/unrelated.html": "prior", release.RUNTIME: "untouched", release.DRAWER: "old"}
        payload = {path: path.encode() for path in release.ASSETS}
        result, blobs = release.overlay(base, payload)
        self.assertEqual(set(result) - set(release.ASSETS), {"/unrelated.html", release.RUNTIME})
        self.assertEqual(result[release.RUNTIME], "untouched")
        self.assertEqual(result["/unrelated.html"], "prior")
        self.assertEqual(len(blobs), 8)

    def test_patch_keeps_unrelated_drawer_logic(self):
        prior = (b'/* Keep this and every other line unchanged. */\nconst youthItems = [\n'
                 b'  ["Arsenal", "/athletes/arsenal/"]\n];\n\nconst fullItems = [\n'
                 b'  ["Arsenal", "/athletes/arsenal/"],\n  ["Schedule", "/schedule/"]\n];')
        expected = (b'/* Keep this and every other line unchanged. */\nconst youthItems = [\n'
                    b'  ["Arsenal", "/athletes/arsenal/"],\n  ["COMBAT_IQ", "/athletes/combat-iq/"]\n];\n'
                    b'\nconst fullItems = [\n  ["Arsenal", "/athletes/arsenal/"],\n'
                    b'  ["COMBAT_IQ", "/athletes/combat-iq/"],\n  ["Schedule", "/schedule/"]\n];')
        plan = {"assets": {release.DRAWER: "main"}, "stagedDrawerSha256": release.sha(prior),
                "stagedDrawerWithIqSha256": release.sha(expected)}
        self.assertEqual(release.drawer_with_iq(plan, prior), expected)
        self.assertEqual(release.drawer_with_iq(plan, expected), expected)
        with self.assertRaisesRegex(ValueError, "changed since review"):
            release.drawer_with_iq(plan, prior + b'\n/* drift */')
        with self.assertRaisesRegex(ValueError, "bytes differ"):
            release.drawer_with_iq(dict(plan, stagedDrawerWithIqSha256="other"), prior)

    def test_failed_preflight_never_attempts_a_write(self):
        with patch.dict(os.environ, {"AVATAR_MODE": "deploy"}), \
                patch.object(release, "baseline", side_effect=ValueError("Drawer differs")), \
                patch.object(release, "api") as request:
            with self.assertRaisesRegex(ValueError, "Drawer differs"):
                release.publish({}, {}, "mock")
            request.assert_not_called()
            self.assertEqual(os.environ["AVATAR_MODE"], "verify")

    def test_hosting_drift_never_switches_live(self):
        before = ("sites/sandman-combat-staging/releases/old", "sites/sandman-combat-staging/versions/old")
        candidate = "sites/sandman-combat-staging/versions/new"
        payload = {release.DRAWER: b"bytes"}
        manifest, _ = release.overlay({}, payload)
        with patch.dict(os.environ), \
                patch.object(release, "baseline", return_value=(before, {}, {}, {}, b"bytes")), \
                patch.object(release, "files", return_value=manifest), \
                patch.object(release, "active", return_value=("drift", "drift")), \
                patch.object(release, "api", side_effect=[
                    {"name": candidate}, {"uploadRequiredHashes": []}, {"status": "FINALIZED", "config": {}},
                ]) as request:
            with self.assertRaisesRegex(ValueError, "Staging changed before publish"):
                release.publish({}, payload, "mock")
        self.assertEqual(request.call_count, 3)
        self.assertFalse(any("/releases?" in call.args[2] for call in request.call_args_list))


if __name__ == "__main__":
    unittest.main()
