import importlib
import unittest
import copy

p = importlib.import_module("release-staging-preflight")

class Guards(unittest.TestCase):
    env = {
        "GITHUB_REPOSITORY": p.REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": p.WORKFLOW,
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": p.P,
        "CONFIRM_PHASE": "STAGING_PREFLIGHT_1129_READ_ONLY",
    }

    def test_exact_read_only_context(self):
        p.guard(self.env)
        for k, v in (("GITHUB_RUN_ATTEMPT","2"), ("GITHUB_REF","refs/heads/other"),
                     ("CONFIRM_PROJECT","sandmandashboard"), ("CONFIRM_PHASE","deploy")):
            with self.subTest(k=k), self.assertRaisesRegex(RuntimeError,k):
                p.guard({**self.env,k:v})

    def test_function_scope(self):
        with self.assertRaisesRegex(RuntimeError,"Unexpected function"):
            p.function_url("awardXP")

    def test_verified_incrementxp_source_only(self):
        f = dict(name=f"{p.ready.PARENT}/functions/incrementXp",state="ACTIVE",environment="GEN_2")
        f["serviceConfig"] = dict(revision=p.EXPECTED["incrementXp"],allTrafficOnLatestRevision=True)
        source = dict(bucket="gcf-v2-sources-991554514268-us-central1", object="incrementXp/function-source.zip",
                      generation="1796834289109034")
        f["buildConfig"] = dict(runtime="nodejs22",entryPoint="incrementXp",
                                sourceProvenance=dict(resolvedStorageSource=source))
        self.assertEqual(p.shape(f,"incrementXp"), source)
        other=copy.deepcopy(f)
        other["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]["generation"] = "1"
        with self.assertRaisesRegex(RuntimeError,"bootstrap differs"):
            p.shape(other,"incrementXp")

if __name__ == "__main__":
    unittest.main()
