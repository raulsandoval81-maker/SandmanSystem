import json, unittest
from unittest.mock import patch
from pathlib import Path
import release as r
class ReleaseTests(unittest.TestCase):
    def env(self):
        return dict(GITHUB_REPOSITORY=r.REPO,GITHUB_ACTOR='raulsandoval81-maker',GITHUB_REF='refs/heads/main',
          GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_WORKFLOW_REF=r.WORKFLOW,GITHUB_RUN_ATTEMPT='1',
          CONFIRM_PROJECT=r.PROJECT,CONFIRM_APP=r.APP,YOUTH_PREVIEW_ACTION=r.ACTION)
    def test_guard_rejects_every_wrong_binding(self):
        r.guard(self.env())
        for k,v in self.env().items():
            with self.subTest(key=k),self.assertRaises(RuntimeError):r.guard(self.env()|{k:v+'-wrong'})
    def test_exact_scope(self):
        r.pins_valid()
        self.assertEqual(set(r.PINS['hosting']),r.NEW|r.REPLACED)
        self.assertEqual(len(r.PINS['reviewed']),13)
        self.assertEqual(len(r.PINS['compiled']),11)
    def test_hard_block_unapproved_target(self):
        with self.assertRaises(RuntimeError):r.get('https://firebasehosting.googleapis.com/v1beta1/sites/sandman-main/releases')
        with self.assertRaises(RuntimeError):r.get('https://cloudfunctions.googleapis.com/v2/projects/sandmandashboard/locations/us-central1/functions')
    def test_missing_and_changed_baselines_stop(self):
        with patch.object(r,'PINS',{'baseline':{'public/one.js':r.sha(b'old')},'deps':{'public/dep.js':r.sha(b'dep')}}),patch.object(r,'NEW',{'public/new.js'}):
            self.assertEqual(r.compare_hosting({'/one.js':'old','/dep.js':'dep'},lambda p:(200,{'/one.js':b'old','/dep.js':b'dep'}[p])),[])
            bad=r.compare_hosting({'/new.js':'exists','/one.js':'drift'},lambda p:(200,b'wrong'))
            self.assertEqual(len(bad),3)
    def test_no_mutation_dispatch(self):
        s=Path(r.__file__).read_text()
        self.assertNotIn('method="POST"',s)
        self.assertNotIn('generateUploadUrl',s)
        self.assertNotIn('populateFiles',s)
        self.assertNotIn('firebase deploy',s)
    def test_digests_order_independent(self):
        self.assertEqual(r.digest({'two':2,'one':1}),r.digest({'one':1,'two':2}))
if __name__=='__main__':unittest.main()
