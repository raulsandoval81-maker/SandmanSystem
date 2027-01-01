import json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import targeted as t
import release as r

class TargetTests(unittest.TestCase):
    def env(self):
        return dict(GITHUB_REPOSITORY=r.REPO,GITHUB_ACTOR='raulsandoval81-maker',GITHUB_REF='refs/heads/main',GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_WORKFLOW_REF=r.WORKFLOW,GITHUB_RUN_ATTEMPT='1',CONFIRM_PROJECT=t.P,CONFIRM_APP=t.APPROVAL+":"+"a"*64,YOUTH_PREVIEW_ACTION=t.ACTION)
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
        with tempfile.TemporaryDirectory() as d,patch.dict(t.os.environ,self.env()|{'STAGE_FUNCTION_TOKEN':'f','STAGE_PUBLISHER_TOKEN':'p'}),patch.object(t,'verify'),patch.object(t.importlib,'import_module') as imp,patch.object(t,'runtime_config',return_value={}),patch.object(r,'hosting_snapshot',return_value=(t.BASELINE,{})),patch.object(r,'json_get',return_value={'rulesetName':t.RULESET}),patch.object(t,'current_functions',return_value={t.stable.FUNCTION:{}}),patch.object(t,'verify_inventory') as inventory,patch.object(t.stable,'Proof') as proof,patch.object(t,'function_absent'),patch.object(t,'public_assets'),patch.object(t,'overlay',return_value=({},{})),patch.object(t.fixtures,'plan',side_effect=RuntimeError('missing fixture')),patch.object(t.fixtures,'create') as create:
            proof.return_value.verify.return_value={}
            inventory.return_value.report={'qualified':True}
            helper=imp.return_value;helper.SITE='sites/'+t.P;helper.ready.P=t.P
            with self.assertRaisesRegex(RuntimeError,'missing fixture'):t.install(Path(d),Path(d)/'receipt')
            helper.api.request.assert_not_called()
            create.assert_not_called()
    def test_preflight_and_old_install_guards(self):
        env=self.env()|{'CONFIRM_APP':t.INSPECT_APPROVAL}
        t.guard(env,True)
        for bad in (env|{'CONFIRM_APP':t.INSPECT_APPROVAL+':'+'a'*64},env|{'CONFIRM_APP':t.APPROVAL},env|{'YOUTH_PREVIEW_ACTION':r.ACTION}):
            with self.assertRaises(RuntimeError):t.guard(bad,True)
        with self.assertRaises(RuntimeError):t.guard(env)
        with self.assertRaises(RuntimeError):t.guard(self.env()|{'CONFIRM_APP':'STAGE_YOUTH_1587_99_TWO_FIXTURES'})
    def test_preflight_returns_before_any_write_and_unreviewed_install_blocks(self):
        from contextlib import ExitStack
        for inspection in (True,False):
            with self.subTest(inspection=inspection),tempfile.TemporaryDirectory() as d,ExitStack() as stack:
                env=self.env()|{'STAGE_FUNCTION_TOKEN':'f','STAGE_PUBLISHER_TOKEN':'p'}
                if inspection:env|={'CONFIRM_APP':t.INSPECT_APPROVAL}
                stack.enter_context(patch.dict(t.os.environ,env,clear=True))
                for k in ('verify','runtime_config','function_absent','public_assets'):
                    stack.enter_context(patch.object(t,k))
                stack.enter_context(patch.object(r,'hosting_snapshot',return_value=(t.BASELINE,{})))
                stack.enter_context(patch.object(r,'json_get',return_value={'rulesetName':t.RULESET}))
                stack.enter_context(patch.object(t,'current_functions',return_value={t.stable.FUNCTION:{}}))
                b=stack.enter_context(patch.object(t,'verify_inventory'));b.return_value.report={'qualified':True,'canonicalDigest':'synthetic'}
                b.return_value.verify.return_value='synthetic'
                stable=stack.enter_context(patch.object(t.stable,'Proof'));stable.return_value.verify.return_value={'sourceDigest':'synthetic'}
                imp=stack.enter_context(patch.object(t.importlib,'import_module'));helper=imp.return_value
                helper.SITE='sites/'+t.P;helper.ready.P=t.P;helper.api.permission_probe.return_value={'cloudfunctions.functions.sourceCodeGet'}
                stack.enter_context(patch.object(t,'overlay',return_value=({},{})))
                docs=t.fixtures.profiles({k:{'uid':'staging-'+k} for k in t.fixtures.ROLES})
                stack.enter_context(patch.object(t.fixtures,'plan',return_value=({},docs)))
                stack.enter_context(patch.object(t,'expected_policy',return_value={}))
                create=stack.enter_context(patch.object(t.fixtures,'create'))
                receipt=Path(d)/'receipt'
                if inspection:
                    t.install(Path(d),receipt,True)
                    lines=[json.loads(line) for line in receipt.read_text().splitlines()]
                    self.assertEqual(lines[-1]['event'],'PASS_REVIEWABLE_BASELINE_ONLY')
                    self.assertRegex(lines[-1]['reviewedDigest'],'^[a-f0-9]{64}$')
                else:
                    with self.assertRaisesRegex(RuntimeError,'differs from reviewed'):t.install(Path(d),receipt)
                self.assertEqual(helper.ready.require_permissions.call_count,5)
                self.assertEqual(t.function_absent.call_count,2)
                self.assertEqual(t.current_functions.call_count,3)
                self.assertEqual(stable.return_value.verify.call_count,2)
                t.expected_policy.assert_called_once()
                helper.api.request.assert_not_called();create.assert_not_called()
                helper.publish_hosting.assert_not_called()
                if inspection:
                    # Feed the synthetic receipt into the real install guard.
                    # Simulate drift after the mocked commit, before upload.
                    t.os.environ['CONFIRM_APP']=t.APPROVAL+':'+lines[-1]['reviewedDigest']
                    def simulate_commit(release,publisher,payload,guard,log):
                        guard(t.os.environ)
                        payload[t.fixtures.IDS[0]]['synthetic']=False
                    create.side_effect=simulate_commit
                    with self.assertRaisesRegex(RuntimeError,'changed at checkpoint'):
                        t.install(Path(d),Path(d)/'install')
                    create.assert_called_once()
                    helper.api.request.assert_not_called()

    def test_digest_must_be_embedded_and_exact(self):
        for digest in ('','a'*63,'a'*65,'A'*64,'a'*64+'\n'):
            with self.assertRaises(RuntimeError):
                t.guard(self.env()|{'CONFIRM_APP':t.APPROVAL+':'+digest})
        self.assertEqual(t.guard(self.env()),'a'*64)
    def test_blocks_other_post_routes(self):
        with self.assertRaises(RuntimeError):t.post_json('https://us-central1-sandmandashboard.cloudfunctions.net/'+t.NAME,{})
if __name__=='__main__':unittest.main()
