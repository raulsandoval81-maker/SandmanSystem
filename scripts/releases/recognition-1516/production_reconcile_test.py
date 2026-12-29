import os,unittest
from pathlib import Path
import production_reconcile as q
class Checks(unittest.TestCase):
    def test_exact_failure_receipt(self):
        self.assertEqual(q.failed_receipt(Path(os.environ["RECOGNITION_FAILURE_RECEIPT"]).read_bytes())[-1]["published"],None)
        with self.assertRaises(RuntimeError):q.failed_receipt(b"wrong")
    def test_only_paths_not_values(self):
        self.assertEqual(q.paths({"a":{"secret":"first"}},{"a":{"secret":"second"}}),["/a/secret"])
    def test_runtime_does_not_ignore_security_fields(self):
        a={"containers":[{"image":"before","buildInfo":{"sourceLocation":"old","functionTarget":"x"},"env":[{"name":"a","value":"b"}]}],"serviceAccount":"old"}
        b={"containers":[{"image":"after","buildInfo":{"sourceLocation":"new","functionTarget":"x"},"env":[{"name":"a","value":"b"}]}],"serviceAccount":"old"}
        self.assertEqual(q.normalize_revision(a),q.normalize_revision(b))
        b["containers"][0]["env"][0]["value"]="different"
        self.assertEqual(q.paths(q.normalize_revision(a),q.normalize_revision(b)),["/containers/0/env/0/value"])
    def test_archive_delta(self):
        old={q.p.MODULE:b"old",q.r.SRC:b"old-ts","keep":b"unchanged"}
        current={**old,q.p.MODULE:b"new",q.r.SRC:b"new-ts"}
        m={"compiled":{q.p.MODULE:q.sha(b"new")},"source":{q.r.SOURCE_REPO:q.sha(b"new-ts")}}
        self.assertTrue(q.source_comparison(old,current,m)["exactCandidateMemberDelta"])
        current["keep"]=b"unexpected"
        self.assertFalse(q.source_comparison(old,current,m)["exactCandidateMemberDelta"])
    def test_dispatch_guard(self):
        env={"GITHUB_REPOSITORY":q.p.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":q.WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":q.p.PROJECT,"CONFIRM_APP":q.p.APP,"RECONCILE_APPROVAL":q.PHASE,"CONFIRM_FAILURE":q.FAILED_SHA,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
        q.guard(env)
        for k in list(env):
            with self.subTest(k=k):
                with self.assertRaises(RuntimeError):q.guard({**env,k:"wrong"})
if __name__=="__main__":unittest.main()
