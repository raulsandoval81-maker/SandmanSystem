import json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import targeted as t
import release as r

class TargetTests(unittest.TestCase):
    def env(self):
        return dict(GITHUB_REPOSITORY=r.REPO,GITHUB_ACTOR='raulsandoval81-maker',GITHUB_REF='refs/heads/main',GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_WORKFLOW_REF=r.WORKFLOW,GITHUB_RUN_ATTEMPT='1',CONFIRM_PROJECT=t.P,CONFIRM_APP=t.APPROVAL,YOUTH_PREVIEW_ACTION=t.ACTION)
    def test_exact_scope(self):
        self.assertEqual(len(t.HOSTING),14)
        self.assertEqual(len(t.ADDITIONS),8)
        self.assertEqual(len(set(t.HOSTING)-t.ADDITIONS),6)
        self.assertEqual(set(t.HOSTING)-set(r.PINS['hosting']),t.EXTRA)
    def test_guard(self):
        t.guard(self.env())
        for k in self.env():
            with self.subTest(k=k),self.assertRaises(RuntimeError):t.guard(self.env()|{k:'wrong'})
    def test_overlay_exact_and_drift(self):
        with tempfile.TemporaryDirectory() as d:
            work=Path(d);pins={}
            for p in t.HOSTING:
                f=work/p;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(p.encode());pins[p]=r.sha(f.read_bytes())
            rows={r.pathof(p):'old' for p in set(t.HOSTING)-t.ADDITIONS}
            rows.update({f'/other-{i}':'keep' for i in range(3172-len(rows))})
            with patch.object(t,'HOSTING',pins),patch.object(t,'BASELINE',t.BASELINE|{'inventoryDigest':r.digest(rows)}):
                result,blobs=t.overlay(rows,work)
                self.assertEqual(len(result),3180)
                self.assertEqual(len(blobs),14)
                self.assertTrue(all(result[k]==v for k,v in rows.items() if k.startswith('/other')))
                with self.assertRaises(RuntimeError):t.overlay(rows|{'/extra':'oops'},work)
                f=work/next(iter(pins));f.write_bytes(b'drift')
                with self.assertRaises(RuntimeError):t.overlay(rows,work)
    def test_fail_before_write_if_fixtures_missing(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(t.os.environ,self.env()|{'STAGE_FUNCTION_TOKEN':'f','STAGE_PUBLISHER_TOKEN':'p'}),patch.object(t,'verify'),patch.object(t.importlib,'import_module') as imp,patch.object(t,'runtime_config',return_value={}),patch.object(r,'hosting_snapshot',return_value=(t.BASELINE,{})),patch.object(r,'json_get',return_value={'rulesetName':t.RULESET}),patch.object(t,'current_functions',return_value={t.stable.FUNCTION:{}}),patch.object(t,'verify_inventory'),patch.object(t.stable,'Proof') as proof,patch.object(t,'function_absent'),patch.object(t,'public_assets'),patch.object(t,'overlay',return_value=({},{})),patch.object(t.fixtures,'plan',side_effect=RuntimeError('missing fixture')),patch.object(t.fixtures,'create') as create:
            proof.return_value.verify.return_value={}
            helper=imp.return_value;helper.SITE='sites/'+t.P;helper.ready.P=t.P
            with self.assertRaisesRegex(RuntimeError,'missing fixture'):t.install(Path(d),Path(d)/'receipt')
            helper.api.request.assert_not_called()
            create.assert_not_called()
    def test_blocks_other_post_routes(self):
        with self.assertRaises(RuntimeError):t.post_json('https://us-central1-sandmandashboard.cloudfunctions.net/'+t.NAME,{})
if __name__=='__main__':unittest.main()
