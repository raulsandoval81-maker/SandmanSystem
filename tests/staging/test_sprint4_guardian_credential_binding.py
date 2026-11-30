"""Offline credential-binding checks. No Google credentials or network required."""
import ast
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/staging/sprint4-guardian-callable-readiness.py"
EXPECTED = "sandman-staging-deployer@sandman-combat-staging.iam.gserviceaccount.com"

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

tree = ast.parse(SCRIPT.read_text())
node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "account_guard")
scope = dict(os=os, json=json, Path=Path, tempfile=tempfile, subprocess=subprocess,
             api=SimpleNamespace(require=require))
exec(compile(ast.Module(body=[node], type_ignores=[]), str(SCRIPT), "exec"), scope)
guard = scope["account_guard"]

class CredentialBinding(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file = Path(self.tmp.name) / "credential.json"
        self.config = {
            "type": "external_account",
            "audience": "//iam.googleapis.com/projects/991554514268/locations/global/workloadIdentityPools/sandman-github-staging/providers/sandman-hybrid-staging",
            "token_url": "https://sts.googleapis.com/v1/token",
            "service_account_impersonation_url":
                f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{EXPECTED}:generateAccessToken",
        }
        self.env = {k: str(self.file) for k in (
            "CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_GHA_CREDS_PATH")}
        self.env.update(CLOUDSDK_CORE_ACCOUNT="stale-deployer",
                        CLOUDSDK_AUTH_ACCESS_TOKEN="stale-token",
                        CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT="stale-identity",
                        CLOUDSDK_CONFIG="/stale/config")
        self.file.write_text(json.dumps(self.config))

    def test_new_identity_isolated_from_cached_deployer(self):
        def mint(args, **kwargs):
            self.assertEqual(args, ["gcloud", "auth", "print-access-token"])
            env = kwargs["env"]
            self.assertEqual(env["CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE"], str(self.file))
            self.assertNotEqual(env["CLOUDSDK_CONFIG"], "/stale/config")
            self.assertTrue(Path(env["CLOUDSDK_CONFIG"]).is_dir())
            self.assertNotIn("CLOUDSDK_CORE_ACCOUNT", env)
            self.assertNotIn("CLOUDSDK_AUTH_ACCESS_TOKEN", env)
            self.assertNotIn("CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT", env)
            return "synthetic-token"
        with patch.dict(os.environ, self.env, clear=True), patch.object(subprocess, "check_output", side_effect=mint):
            self.assertEqual(guard(EXPECTED), "synthetic-token")

    def test_wrong_impersonation_target_denied_before_token(self):
        with patch.dict(os.environ, self.env, clear=True), patch.object(subprocess, "check_output") as mint:
            with self.assertRaisesRegex(RuntimeError, "Unexpected staging credential identity"):
                guard("sandman-practice-deployer@sandman-combat-staging.iam.gserviceaccount.com")
            mint.assert_not_called()

    def test_disagreeing_paths_denied_before_token(self):
        other = Path(self.tmp.name) / "other.json"
        other.write_text(json.dumps(self.config))
        with patch.dict(os.environ, {**self.env, "GOOGLE_APPLICATION_CREDENTIALS": str(other)}, clear=True), patch.object(subprocess, "check_output") as mint:
            with self.assertRaisesRegex(RuntimeError, "Staging credential paths disagree"):
                guard(EXPECTED)
            mint.assert_not_called()

    def test_missing_credentials_denied_before_token(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(subprocess, "check_output") as mint:
            with self.assertRaisesRegex(RuntimeError, "Missing staging credential binding"):
                guard(EXPECTED)
            mint.assert_not_called()

if __name__ == "__main__":
    unittest.main()
