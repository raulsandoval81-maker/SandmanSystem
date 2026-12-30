import os,unittest
from copy import deepcopy
from pathlib import Path
import release as r
class Boundaries(unittest.TestCase):
    def fixture(self):
        return {"GITHUB_REPOSITORY":r.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":r.WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":r.P,"CONFIRM_APPROVAL":r.APPROVAL,"RECOGNITION_PHASE":r.ACTION}
    def test_guard(self):
        r.guard(self.fixture())
        for k in self.fixture():
            env=self.fixture();env[k]="wrong"
            with self.assertRaises(RuntimeError):r.guard(env)
    def test_route_only(self):
        original={"rewrites":[{"glob":"**","path":"/index.html"}],"cleanUrls":False}
        before=deepcopy(original);out=r.rewrite_config(original)
        self.assertEqual(original,before)
        self.assertEqual(out["rewrites"],[r.REWRITE,*before["rewrites"]])
        del out["rewrites"][0];self.assertEqual(out,before)
        with self.assertRaises(RuntimeError):r.rewrite_config({"rewrites":[r.REWRITE]})
    def test_exact_reviewed_files(self):
        self.assertEqual(set(r.MANIFEST["hosting"]),{"public/coaches/recognition/index.html","public/coaches/recognition/recognition.js","public/coaches/progression/queue.js","public/coaches/ceremonies/certificates/queue.js"})
        for path in [*r.MANIFEST["source"],*r.MANIFEST["hosting"]]:r.pinned(path)
    def test_previous_protected_workflow_preserved_byte_for_byte(self):
        path=r.ROOT/".github/workflows/staging-xp-http-bootstrap.yml"
        data=path.read_bytes()
        option=b"          - recognition-1516-stage\n"
        job=b"\n  recognition-1516-stage:\n"
        self.assertEqual(data.count(option),1)
        self.assertEqual(data.count(job),1)
        old,appended=data.split(job,1)
        # Remove only the exact, separately reviewed Emergency inputs.
        # Emergency's exact-delta test protects all original job bytes.
        for exact in (
            b"          - emergency-1525-inspect\n          - emergency-1525-publish\n",
            b"      emergency_1525_reviewed:\n        description: Emergency 1525 inspected staging baseline digest (publication only)\n        required: false\n        type: string\n\n",
        ):
            self.assertEqual(old.count(exact), 1)
            old = old.replace(exact, b"", 1)
        self.assertEqual(r.sha(old.replace(option,b"",1)), "7d106d1240ea89b68b83e380186e0a74818d13e096ee3f86c56fe7fbcfc1be8e")
        self.assertIn(b"environment: staging",appended)
        self.assertIn(b"inputs.bootstrap_approval == 'STAGE_RECOGNITION_1516_READ_ONLY'",appended)
        self.assertNotIn(b"environment: production",appended)
    def test_no_public_production_http(self):
        with self.assertRaises(RuntimeError):r.http("https://sandmancombat.com/testRecognitionQueue")
if __name__=="__main__":unittest.main()
