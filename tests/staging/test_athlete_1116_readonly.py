"""Exercise the trusted #1116 read-only route without any cloud access."""
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
MODE = runpy.run_path(str(ROOT / "scripts/staging/athlete_1116_hosting.py"))
M = MODE["main"].__globals__


class Athlete1116Preflight(unittest.TestCase):
    def setUp(self):
        repo = M["REPO"]
        self.env = {
            "GITHUB_REPOSITORY": repo,
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": f"{repo}/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
            "GITHUB_SHA": "a" * 40,
            "CONFIRM_HEAD": "a" * 40,
            "CONFIRM_PROJECT": M["PROJECT"],
            "ATHLETE_OS_ACTION": "athlete-os-compare-readonly",
            "ATHLETE_OS_RELEASE_ID": "athlete-lessons-1116",
            "STAGING_OPERATION": "preflight",
            "STAGING_HOSTING_TOKEN": "test-only",
        }

    def test_guard_only_accepts_exact_read_only_scope(self):
        M["guard"]("preflight", self.env)
        for changes in (
            {"ATHLETE_OS_RELEASE_ID": "leaderboard-ready"},
            {"ATHLETE_OS_ACTION": "athlete-os-cleanup-hosting-resume"},
            {"CONFIRM_PROJECT": "sandmandashboard"},
            {"CONFIRM_HEAD": "b" * 40},
            {"GITHUB_RUN_ATTEMPT": "2"},
            {"GITHUB_REF": "refs/heads/topic"},
            {"BASELINE_SHA256": "b" * 64},
            {"STAGING_APPROVAL": M["APPROVAL"]},
        ):
            with self.subTest(changes=changes), self.assertRaises(RuntimeError):
                M["guard"]("preflight", {**self.env, **changes})
        with self.assertRaisesRegex(RuntimeError, "Exact #1116 staging action"):
            M["guard"]("publish", {**self.env, "STAGING_OPERATION": "publish"})

    def test_publish_requires_exact_baseline_approval_and_action(self):
        publish = {**self.env, "ATHLETE_OS_ACTION": "athlete-os-cleanup-hosting-resume",
                   "STAGING_OPERATION": "publish", "STAGING_APPROVAL": M["APPROVAL"],
                   "BASELINE_SHA256": "b" * 64}
        M["guard"]("publish", publish)
        for bad in ({"BASELINE_SHA256": ""}, {"STAGING_APPROVAL": "APPROVE_OLD"},
                    {"GITHUB_WORKFLOW_REF": self.env["GITHUB_WORKFLOW_REF"].replace(
                        "staging-exact-sha-release", "athlete-lessons-1116-staging")}):
            with self.subTest(bad=bad), self.assertRaises(RuntimeError):
                M["guard"]("publish", {**publish, **bad})
        old = ("baseline-release", "baseline-version", {}, {"unrelated": "hash"})
        assets = M["package"](ROOT)
        with mock.patch.dict(os.environ, publish, clear=True), \
                mock.patch.dict(M, {"request": mock.Mock(side_effect=AssertionError("unexpected write"))}), \
                self.assertRaisesRegex(RuntimeError, "no longer matches"):
            M["publish"]("test-only", old, assets)

    def test_pinned_package_and_preflight_only_gets(self):
        assets = M["package"](ROOT)
        self.assertEqual(set(assets), M["PATHS"])
        self.assertEqual(len(assets), 24)
        self.assertNotIn("/assets/js/runtime-environment.js", assets)
        version = M["SITE"] + "/versions/staging-baseline"
        release = M["CHANNEL"] + "/releases/123"
        latest_url = M["HOST"] + M["CHANNEL"] + "/releases?pageSize=1"
        config = {"cleanUrls": True}
        inventory = {path: "b" * 64 for path in M["DEPENDENCIES"]}
        inventory.update({f"/unrelated-{i}": "c" * 64 for i in range(500)})
        rows = [{"path": p, "hash": h} for p, h in sorted(inventory.items())]
        first = M["HOST"] + version + "/files?pageSize=500"
        last = first + "&pageToken=next"
        requests = []

        def get(token, url, method="GET", body=None):
            self.assertEqual(token, "test-only")
            self.assertEqual(method, "GET")
            self.assertIsNone(body)
            requests.append(url)
            if url == latest_url:
                return {"releases": [{"name": release, "version": {"name": version}}]}
            if url == M["HOST"] + version:
                return {"name": version, "status": "FINALIZED", "config": config}
            if url == first:
                return {"files": rows[:500], "nextPageToken": "next"}
            if url == last:
                return {"files": rows[500:]}
            self.fail("Unexpected request " + url)

        # Fake only the pinned checkout identity and API responses; file hashes are real.
        with tempfile.TemporaryDirectory() as temp:
            receipt = Path(temp) / "receipt.jsonl"
            with mock.patch.dict(os.environ, self.env, clear=True), \
                    mock.patch.dict(M, {"RECEIPT": receipt, "request": get}), \
                    mock.patch.object(M["subprocess"], "check_output", return_value=M["SOURCE"] + "\n"):
                M["main"]("preflight", ROOT)
                evidence = json.loads(receipt.read_text())
        self.assertEqual(requests, [latest_url, M["HOST"] + version, first, last, latest_url])
        self.assertEqual(evidence.pop("status"), "PASS_READ_ONLY_1116_STAGING")
        baseline = evidence.pop("baselineSha256")
        self.assertEqual(evidence["rollbackVersion"], version)
        self.assertEqual(evidence["inventorySha256"], M["digest"](inventory))
        self.assertEqual(evidence["configSha256"], M["digest"](config))
        self.assertEqual(baseline, M["digest"](evidence))


if __name__ == "__main__":
    unittest.main()
