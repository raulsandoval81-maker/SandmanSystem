import io
import json
import sys
import unittest
import zipfile
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "production"))
import leaderboard_1258_update as tool

def archive(files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for key, value in files.items():
            z.writestr(key, value)
    return out.getvalue()

class LeaderboardUpdateTest(unittest.TestCase):
    def test_dispatch_guard_rejects_other_context(self):
        head = "a" * 40
        env = {
            "GITHUB_REPOSITORY": tool.REPO, "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": tool.REPO + "/.github/workflows/leaderboard-production-update-1258.yml@refs/heads/main",
            "CONFIRM_PROJECT": tool.original.P, "LB_APPROVAL": tool.APPROVAL,
            "CONFIRM_HEAD": head, "GITHUB_SHA": head,
        }
        tool.guard(env)
        for field, wrong in (("GITHUB_EVENT_NAME", "pull_request"), ("GITHUB_RUN_ATTEMPT", "2"),
                             ("CONFIRM_HEAD", "b" * 40), ("CONFIRM_PROJECT", "staging")):
            with self.assertRaises(RuntimeError):
                tool.guard(env | {field: wrong})

    def test_archive_changes_scorer_only(self):
        before = {"entry.cjs": b"entry", tool.SCORER: b"old", "package.json": b"{}"}
        wanted = {k: tool.sha(v) for k, v in before.items()}
        with patch.object(tool.original, "HASHES", wanted), patch.object(tool, "SCORER_SHA", tool.sha(b"new")):
            out = tool.candidate(archive(before), b"new")
            self.assertEqual(tool.unpack(out, wanted | {tool.SCORER: tool.sha(b"new")}),
                             before | {tool.SCORER: b"new"})
            with self.assertRaises(RuntimeError):
                tool.candidate(archive(before | {"unexpected": b"x"}), b"new")
            with self.assertRaises(RuntimeError):
                tool.candidate(archive(before), b"wrong")

    def test_patch_only_updates_the_existing_function_source(self):
        response = io.BytesIO(b'{"name":"operation"}')
        opener = Mock()
        opener.open.return_value = response
        storage = {"bucket": "bucket", "object": "object"}
        with patch.object(tool, "build_opener", return_value=opener):
            self.assertEqual(tool.patch_source("test-token", storage), "operation")
        req = opener.open.call_args.args[0]
        self.assertEqual(req.get_method(), "PATCH")
        self.assertTrue(urlparse(req.full_url).path.endswith("/functions/getAthleteLeaderboard"))
        self.assertEqual(parse_qs(urlparse(req.full_url).query), {"updateMask": ["buildConfig.source"]})
        self.assertEqual(json.loads(req.data), {"name": tool.original.FN,
            "buildConfig": {"source": {"storageSource": storage}}})

    def test_mismatched_live_source_stops_before_upload(self):
        row = {"buildConfig": {"sourceProvenance": {"resolvedStorageSource": tool.PIN | {"generation":"1"}}},
               "updateTime": tool.PIN_UPDATE, "serviceConfig": {"revision": tool.PIN_REVISION}}
        with patch.object(tool.read, "project_identity"), patch.object(tool.original, "verified_function", return_value=row), \
             patch.object(tool.original, "upload") as upload, patch.object(tool, "patch_source") as change:
            with self.assertRaisesRegex(RuntimeError, "reviewed baseline"):
                tool.update("test-token", b"candidate")
            upload.assert_not_called()
            change.assert_not_called()

    def test_runtime_fingerprint_detects_service_changes(self):
        base = {"buildConfig": {"runtime": "nodejs22", "source": {}}, "serviceConfig": {"revision":"one", "timeoutSeconds":60}}
        valid = {"buildConfig": {"runtime": "nodejs22", "source": {"changed":"allowed"}}, "serviceConfig": {"revision":"two", "timeoutSeconds":60}}
        self.assertEqual(tool.fingerprint(base), tool.fingerprint(valid))
        self.assertNotEqual(tool.fingerprint(base), tool.fingerprint(valid | {"serviceConfig": {"revision":"two", "timeoutSeconds":90}}))

if __name__ == "__main__":
    unittest.main()
