import importlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import io

mod = importlib.import_module("increment-xp-create")
ENV = {
    "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
    "GITHUB_EVENT_NAME": "workflow_dispatch",
    "GITHUB_REF": "refs/heads/main",
    "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
    "GITHUB_RUN_ATTEMPT": "1",
    "CONFIRM_PROJECT": mod.PROJECT,
    "BOOTSTRAP_APPROVAL": mod.APPROVAL,
    "GITHUB_RUN_ID": "local-fixture",
}

class CreateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.archive = Path(self.temp.name, "archive")
        self.archive.write_bytes(b"example")
        self.receipt = Path(self.temp.name, "receipt")
        self.env = patch.dict(os.environ, ENV)
        self.env.start()
        self.addCleanup(self.env.stop)
        self.digest = patch.object(mod, "ARCHIVE_SHA", mod.api.sha(b"example"))
        self.digest.start()
        self.addCleanup(self.digest.stop)

    def test_wrong_project_stops_before_credentials(self):
        with patch.dict(os.environ, CONFIRM_PROJECT="sandmandashboard"), patch.object(mod.preflight.readiness, "account_guard") as auth:
            with self.assertRaisesRegex(RuntimeError, "CONFIRM_PROJECT"):
                mod.bootstrap(self.archive, self.receipt)
            auth.assert_not_called()

    def test_changed_archive_stops_before_credentials(self):
        self.archive.write_bytes(b"unapproved")
        with patch.object(mod.preflight.readiness, "account_guard") as auth:
            with self.assertRaisesRegex(RuntimeError, "Archive differs"):
                mod.bootstrap(self.archive, self.receipt)
            auth.assert_not_called()

    def test_existing_target_not_written(self):
        with patch.object(mod.preflight.readiness, "account_guard", return_value="fixture"), patch.object(mod.api, "permission_probe", return_value=mod.preflight.REQUIRED), patch.object(mod.api, "request", return_value={"name": mod.TARGET}) as request:
            with self.assertRaisesRegex(RuntimeError, "already exists"):
                mod.bootstrap(self.archive, self.receipt)
            request.assert_called_once_with("fixture", mod.CF + mod.TARGET)

    def test_only_one_create_and_auth_rejection(self):
        calls = []
        live = {
            "name": mod.TARGET, "state": "ACTIVE", "environment": "GEN_2",
            "buildConfig": {"runtime":"nodejs22","entryPoint":"incrementXp","serviceAccount": f"projects/{mod.PROJECT}/serviceAccounts/{mod.BUILDER}", "sourceProvenance":{"resolvedStorageSource":{"generation":"42"}}},
            "serviceConfig": {"revision":"incrementxp-fixture","serviceAccountEmail":mod.RUNTIME},
        }

        def request(token, url, method="GET", body=None):
            calls.append((url, method, body))
            if method == "POST":
                return {"name": mod.PARENT + "/operations/fixture"}
            if url == mod.CF + mod.TARGET:
                return live
            return {"state":"ACTIVE","serviceConfig":{"revision":mod.EXPECTED[url.rsplit("/", 1)[1]]}}

        rejection = HTTPError("https://fixture.invalid", 401, "Unauthorized", {},
                              io.BytesIO(b'{"error":{"status":"UNAUTHENTICATED"}}'))
        with patch.object(mod.preflight.readiness, "account_guard", return_value="fixture"), patch.object(mod.preflight, "check"), patch.object(mod.preflight.readiness, "require_permissions"), patch.object(mod.api, "request", side_effect=request), patch.object(mod.api, "upload_gen2_source", return_value={"bucket":"fixture","object":"source"}), patch.object(mod.api, "wait_operation"), patch.object(mod, "urlopen", side_effect=rejection):
            mod.bootstrap(self.archive, self.receipt)
        posts = [(url, body) for url, method, body in calls if method == "POST"]
        self.assertEqual([url for url, _ in posts], [
            f"{mod.CF}{mod.PARENT}/functions:generateUploadUrl",
            f"{mod.CF}{mod.PARENT}/functions?functionId=incrementXp",
        ])
        self.assertEqual(posts[1][1]["name"], mod.TARGET)
        self.assertEqual(json.loads(self.receipt.read_text())["status"], "PASS_BOOTSTRAP_ONLY")

if __name__ == "__main__":
    unittest.main()
