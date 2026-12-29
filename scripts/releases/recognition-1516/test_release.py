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
        self.assertEqual(set(r.MANIFEST["hosting"]),{"public/coaches/recognition/index.html","public/coaches/recognition/recognition.js","public/coaches/progression/queue.js"})
        for path in [*r.MANIFEST["source"],*r.MANIFEST["hosting"]]:r.pinned(path)
    def test_no_public_production_http(self):
        with self.assertRaises(RuntimeError):r.http("https://sandmancombat.com/testRecognitionQueue")
if __name__=="__main__":unittest.main()
