import io,json,os,unittest,zipfile
from pathlib import Path
from unittest.mock import patch
import production_preflight as p
class TestAudit(unittest.TestCase):
    def env(self):
        return {"GITHUB_REPOSITORY":p.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":p.WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":p.APP,"RECOGNITION_PHASE":p.PHASE,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
    def test_guard(self):
        p.guard(self.env())
        for key in self.env():
            bad=self.env();bad[key]="wrong"
            with self.assertRaises(RuntimeError):p.guard(bad)
    def test_stage_receipt(self):
        p.acceptance(Path(os.environ["RECOGNITION_STAGING_RECEIPT"]).read_bytes())
        with self.assertRaises(RuntimeError):p.acceptance(b"invalid")
    def test_archive_bounds(self):
        for path in ("../outside","/absolute","a//b"):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,"w") as z:z.writestr(path,b"bad")
            with self.assertRaises(RuntimeError):p.entries(buf.getvalue())
    def test_live_drift_not_eligible(self):
        m={"compiled":{p.MODULE:"candidate","lib/dep.js":p.sha(b"reviewed")},"source":{"functions/package-lock.json":p.sha(b"lock")}}
        files={"package.json":b'{"scripts":{"gcp-build":""},"main":"lib/index.js"}',"package-lock.json":b"lock",p.MODULE:b"old","lib/dep.js":b"reviewed"}
        with patch.object(p,"OLD_MODULE_SHA",p.sha(b"old")):
            self.assertEqual(p.analyze_source(files,m)["blockers"],[])
            self.assertIn("existing compiled dependencies differ",p.analyze_source({**files,"lib/dep.js":b"unreviewed"},m)["blockers"])
            self.assertIn("live Recognition module differs from reviewed old source",p.analyze_source({**files,p.MODULE:b"unreviewed"},m)["blockers"])
            self.assertIn("live package is not verified compiled-only",p.analyze_source({**files,"src/index.ts":b"unreviewed"},m)["blockers"])
    def test_public_only_exact_targets(self):
        for origin,path in [("https://not-sandman.invalid","/testRecognitionQueue"),(p.ORIGINS[0],"/athletes"),(p.ORIGINS[1],"/admin")]:
            with self.assertRaises(RuntimeError):p.public(origin,path)
if __name__=="__main__":unittest.main()
