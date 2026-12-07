import importlib.util
import io
from pathlib import Path
import unittest
from urllib.error import HTTPError
from unittest.mock import patch

here = Path(__file__).resolve()
path = here.with_name("leaderboard_1092_readiness.py")
if not path.exists():
    path = here.parents[2] / "scripts/production/leaderboard_1092_readiness.py"
spec = importlib.util.spec_from_file_location("lb_readiness", path)
lb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lb)


class Readiness(unittest.TestCase):
    def test_never_posts_to_release_or_function_api(self):
        for url in (lb.HOST + lb.RELEASE, lb.CF + lb.FUNCTION, lb.IAM + "unapproved"):
            with self.assertRaisesRegex(RuntimeError, "Non-read-only"):
                lb.request("unused", url, ("example",))

    def test_404_requires_canonical_not_found(self):
        for status, accept in (("NOT_FOUND", True), ("PERMISSION_DENIED", False)):
            err = HTTPError(lb.CF + lb.FUNCTION, 404, "", {}, io.BytesIO(('{"error":{"status":"'+status+'"}}').encode()))
            with patch.object(lb, "request", side_effect=err):
                if accept:
                    lb.verify_endpoint_absent("unused")
                else:
                    with self.assertRaisesRegex(RuntimeError, "absence"):
                        lb.verify_endpoint_absent("unused")
        with patch.object(lb, "request", return_value={"state": "ACTIVE"}):
            with self.assertRaisesRegex(RuntimeError, "already exists"):
                lb.verify_endpoint_absent("unused")

    def test_wrong_hosting_baseline_exits_without_reading_inventory(self):
        with patch.object(lb, "request", return_value={"releases":[{"name":"other"}]}) as req:
            with self.assertRaisesRegex(RuntimeError, "release moved"):
                lb.read_hosting("unused")
            self.assertEqual(req.call_count, 1)

    def test_only_pinned_production_accounts(self):
        self.assertIn("sandmandashboard", lb.account_resource("leaderboard-runtime@sandmandashboard.iam.gserviceaccount.com"))
        for email in ("runtime@sandman-combat-staging.iam.gserviceaccount.com", "abc@other.org"):
            with self.assertRaisesRegex(RuntimeError, "production service accounts"):
                lb.account_resource(email)

    def test_workflow_needs_exact_main_context(self):
        repo = "raulsandoval81-maker/SandmanSystem"
        env = {"GITHUB_REPOSITORY":repo, "GITHUB_REF":"refs/heads/main", "GITHUB_RUN_ATTEMPT":"1",
               "GITHUB_EVENT_NAME":"workflow_dispatch", "CONFIRM_PROJECT":lb.PROJECT,
               "GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/leaderboard-production-readiness.yml@refs/heads/main",
               "GITHUB_SHA":"a"*40, "CONFIRM_HEAD":"a"*40}
        lb.guard(env)
        for key, value in (("GITHUB_RUN_ATTEMPT","2"),("CONFIRM_HEAD","b"*40),("CONFIRM_PROJECT","sandman-combat-staging")):
            with self.assertRaises(RuntimeError):
                lb.guard({**env,key:value})


if __name__ == "__main__":
    unittest.main()
