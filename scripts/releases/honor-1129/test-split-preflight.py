"""Offline rehearsal for the two read-only halves; makes no network requests."""
import importlib
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory

p = importlib.import_module("release-production-preflight")
operator = importlib.import_module("operator-check")

class SplitPreflight(unittest.TestCase):
    class Response:
        status_code = 200
        def __init__(self, body): self.body = body
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def json(self): return self.body

    class Session:
        def __init__(self, image=p.RECOVERY_IMAGE):
            self.image, self.calls = image, []
        def request(self, method, url, **kwargs):
            self.calls.append((method, url))
            if url == "https://us-central1-run.googleapis.com" + p.RECOVERY_XP_V1_PATH:
                return SplitPreflight.Response({"status":{"imageDigest":self.image}})
            if url == p.RUN+p.PARENT+"/services/incrementxp/revisions/"+p.RECOVERY_XP_REVISION:
                return SplitPreflight.Response({"containers":[{"baseImageUri":p.RECOVERY_BASE,
                    "buildInfo":{"functionTarget":"incrementXp"}}]})
            raise AssertionError("Unexpected mocked transport: "+url)

    def test_recovery_xp_uses_real_guard_and_pinned_read(self):
        session=self.Session()
        api=p.API(session,"test-token")
        p.verify_recovery_xp(api,p.RECOVERY_XP_REVISION)
        self.assertEqual([method for method,_ in session.calls],["GET","GET"])

        for url in ("https://example.invalid"+p.RECOVERY_XP_V1_PATH,
                    "https://us-central1-run.googleapis.com"+p.RECOVERY_XP_V1_PATH+"-wrong"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                api.get(url,"must reject")
        self.assertEqual(len(session.calls),2)

        bad=self.Session("wrong-image")
        with self.assertRaisesRegex(ValueError,"image drift"):
            p.verify_recovery_xp(p.API(bad,"test-token"),p.RECOVERY_XP_REVISION)
        self.assertEqual(bad.calls,[("GET","https://us-central1-run.googleapis.com"+p.RECOVERY_XP_V1_PATH)])
        with self.assertRaisesRegex(ValueError,"Unexpected XP fallback revision"):
            p.verify_recovery_xp(p.API(self.Session(),"test-token"),p.RECOVERY_XP_REVISION+"-wrong")

    def test_recovery_entrypoint_requires_exact_split_workflow(self):
        env = {
            "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem",
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/.github/workflows/honor-1129-split-apply.yml@refs/heads/main",
            "CONFIRM_PROJECT": "sandmandashboard",
            "CONFIRM_APP": "604ff4fcb6986dce3fa42ca3c334d574f86c20a7",
            "CONFIRM_PHASE": "HONOR_1129_RECOVERY_READ_ONLY",
        }
        baseline = {}
        session = self.Session()
        api = p.API(session, "test-token")
        def read_only_capture(client, evidence, record, *, split_github, recovery):
            self.assertIs(evidence, baseline)
            self.assertTrue(split_github and recovery)
            p.verify_recovery_xp(client, p.RECOVERY_XP_REVISION)

        with TemporaryDirectory() as work, patch.object(p, "offline", return_value=baseline), patch.object(p, "auth", return_value=api) as auth, patch.object(p, "capture", side_effect=read_only_capture), redirect_stdout(io.StringIO()):
            output = Path(work) / "receipt.json"
            argv = ["recovery-read-only", "staging.zip", "baseline.zip", str(output)]
            p.main(argv, env)
            self.assertEqual(json.loads(output.read_text())["status"], "PASS_RECOVERY_READ_ONLY")
            self.assertEqual([method for method, _ in session.calls], ["GET", "GET"])
            auth.assert_called_once()
            output.unlink()
            auth.reset_mock()

            for key, value in {
                "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/.github/workflows/honor-1129-production.yml@refs/heads/main",
                "GITHUB_REF": "refs/heads/other",
                "GITHUB_RUN_ATTEMPT": "2",
                "GITHUB_EVENT_NAME": "pull_request",
                "CONFIRM_PHASE": "HONOR_1129_RESUME_XP_AND_HOSTING",
            }.items():
                with self.subTest(key=key), self.assertRaisesRegex(ValueError, "Wrong protected production context"):
                    p.main(argv, dict(env, **{key: value}))
            auth.assert_not_called()
            self.assertFalse(output.exists())

            legacy = "HONOR_1129_PRODUCTION_READ_ONLY_SCHEDULE_OFF"
            with self.assertRaisesRegex(ValueError, "Wrong protected production context"):
                p.guard(dict(env, CONFIRM_PHASE=legacy), legacy)
            p.guard(dict(env, CONFIRM_PHASE=legacy,
                         GITHUB_WORKFLOW_REF="raulsandoval81-maker/SandmanSystem/.github/workflows/honor-1129-production.yml@refs/heads/main"), legacy)

    def test_github_and_legacy_check_boundaries(self):
        class API:
            def __init__(self): self.calls = []
            def get(self, url, label):
                if "firebase.googleapis.com" in url: return {"projectId":p.PROJECT, "projectNumber":p.NUMBER}
                if url == p.base.HOSTING + "version": return {"status":"FINALIZED","config":{}}
                if url.endswith("cloud.firestore"): return {"rulesetName":"ruleset"}
                if url.endswith("ruleset"): return {"source":{"files":[{"name":"firestore.rules","content":"rollback"}]}}
                if url.startswith(p.RUN): return {"name":url.removeprefix(p.RUN)}
                raise AssertionError(label)
            def permits(self, url, wanted, label): self.calls.append((label,wanted))

        def row(api, name):
            rev, gen = p.FUNCTIONS[name]
            return {"serviceConfig":{"revision":rev,"serviceAccountEmail":f"runtime-test@{p.PROJECT}.iam.gserviceaccount.com"},
                    "buildConfig":{"sourceProvenance":{"resolvedStorageSource":{"generation":gen}},
                                   "serviceAccount":f"build-test@{p.PROJECT}.iam.gserviceaccount.com"}}

        baseline = {"hosting":{"rollbackRelease":"release","rollbackVersion":"version",
                                "configSha256":p.canonical({}),"fileCount":0,"manifestSha256":p.canonical({})},
                    "firestore":{"rollbackRuleset":"ruleset"},
                    "functions":{"targets":{"spartanSessionCall":{"configurationSha256":p.canonical(row(None,"spartanSessionCall"))}}}}
        for split in (False, True):
            with self.subTest(split=split), patch.object(p, "RULE_SHA", p.sha(b"rollback")), patch.object(p, "inactive", return_value="v") as sched, patch.object(p, "function", side_effect=row), patch.object(p, "get_archive", return_value=b"old"), patch.object(p.base, "inventory", return_value={}), patch.object(p.base, "latest", return_value=("release","version")), redirect_stdout(io.StringIO()):
                api, receipt = API(), {"functions":{}}
                p.capture(api, baseline, receipt, split_github=split)
                self.assertEqual(sched.call_count, 0 if split else 2)
                rules = api.calls[0][1] & operator.PERMS
                self.assertEqual(rules, set() if split else operator.PERMS)
                self.assertEqual("operatorChecksPending" in receipt, split)
                self.assertEqual(set(receipt["functions"]),set(p.FUNCTIONS))
                self.assertEqual(sum("iam.serviceAccounts.actAs" in perms for _,perms in api.calls),6)

    def test_operator_fails_closed(self):
        s,b=operator.SYSTEM,operator.BACKUP
        ok={"name":s,"updateTime":"v"}
        self.assertIsNone(operator.schedule([{"missing":s},{"missing":b}]))
        self.assertEqual(operator.schedule([{"found":ok},{"missing":b}]),"v")
        for rows in ([{"found":dict(ok,fields={"enabled":{"booleanValue":True}})},{"missing":b}],
                     [{"found":dict(ok,fields={"honor1129TestRun":{"stringValue":"t"}})},{"missing":b}],
                     [{"found":ok},{"found":{"name":b}}],[{"found":ok}]):
            with self.assertRaises(ValueError): operator.schedule(rows)

if __name__ == "__main__":
    unittest.main()
