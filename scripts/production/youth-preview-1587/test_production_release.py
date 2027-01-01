import copy,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch,MagicMock
import production_release as r

class ReleaseTests(unittest.TestCase):
    def env(self,mode='preflight'):
        return {'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
                'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+r.FLOW+'@refs/heads/main','GITHUB_RUN_ATTEMPT':'1',
                'CONFIRM_PROJECT':r.P,'MODE':mode,'CONFIRM_APP':r.APP,'GITHUB_SHA':'a'*40,'CONFIRM_HEAD':'a'*40,'GITHUB_RUN_ID':'100',
                'APPROVAL':r.INSPECT if mode=='preflight' else r.APPROVAL,'PREFLIGHT_RUN':'' if mode=='preflight' else '99','REVIEWED':'' if mode=='preflight' else 'b'*64}
    def test_guard_preserves_fresh_head_and_distinct_approvals(self):
        for mode in ('preflight','release'):
            e=self.env(mode);r.guard(e,mode)
            for k in e:
                if k=='GITHUB_RUN_ID':continue
                with self.subTest(k=k,mode=mode),self.assertRaises(RuntimeError):
                    r.guard(e|{k:'incorrect'},mode)
    def test_independent_review_and_successful_prior_run(self):
        e=self.env('release')
        reviews=[{'state':'approved','user':{'login':'getathleteready'},'environments':[{'name':'production'}]}]
        run={'path':r.FLOW,'head_sha':e['GITHUB_SHA'],'head_branch':'main','event':'workflow_dispatch','run_attempt':1,'actor':{'login':e['GITHUB_ACTOR']},'conclusion':'success','display_title':'Youth 1587 preflight'}
        def lookup(path):
            if path.startswith('git/'):return {'object':{'sha':e['GITHUB_SHA']}}
            if path.endswith('approvals'):return reviews
            return run
        with patch.object(r,'github',side_effect=lookup):
            r.main_guard(e,'release')
            reviews[0]['user']['login']='raulsandoval81-maker'
            with self.assertRaisesRegex(RuntimeError,'Independent'):r.main_guard(e,'release')
    def test_exact_eight_no_dependency_changes(self):
        self.assertEqual(len(r.PATHS),8);self.assertEqual(len(r.BEFORE),5);self.assertEqual(len(r.NEW),3);self.assertEqual(len(r.DEPS),15)
        # This fully simulated overlay tests immutable bytes and exact existing-file preservation.
        raw={p:p.encode() for p in r.PATHS}
        pins={p:r.sha(v) for p,v in raw.items()}
        rows={p:'a'*64 for p in set(r.BEFORE)|set(r.DEPS)|{'/unrelated'}}
        with patch.object(r,'PATHS',pins):
            result,blobs=r.overlay(rows,raw)
            self.assertEqual(set(result)-set(rows),r.NEW);self.assertEqual(len(blobs),8);self.assertEqual(result['/unrelated'],rows['/unrelated'])
            with self.assertRaises(RuntimeError):r.overlay(rows|{next(iter(r.NEW)):'x'},raw)
            with self.assertRaises(RuntimeError):r.overlay(rows,raw|{'/unrelated':b'x'})
    def test_configuration_ordering_only(self):
        f={'name':r.PARENT+'/functions/example','state':'ACTIVE','environment':'GEN_2','eventTrigger':{'eventFilters':[{'attribute':'a','value':'x'},{'attribute':'b','value':'y'}]},
           'serviceConfig':{'secretEnvironmentVariables':[{'key':'B','version':'1'},{'key':'A','version':'1'}]}}
        g=copy.deepcopy(f);g['eventTrigger']['eventFilters'].reverse();g['serviceConfig']['secretEnvironmentVariables'].reverse()
        self.assertEqual(r.normal(f,'v2'),r.normal(g,'v2'))
        g['eventTrigger']['eventFilters'][0]['value']='drift'
        self.assertNotEqual(r.normal(f,'v2'),r.normal(g,'v2'))
    def test_read_scope(self):
        for url in (r.CF+r.TARGET,r.CF1+r.TARGET,r.RUN+r.SERVICE,r.RULE,r.HOST+r.CHANNEL+'/releases?pageSize=1'):
            self.assertTrue(r.allowed_get(url))
        for url in ('https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents/athletes/real',
                    r.CF+r.TARGET.replace(r.P,'sandman-combat-staging'),r.CF+r.TARGET.rsplit('/',1)[0]+'/unrelated',
                    r.HOST+'sites/sandman-combat-staging/versions/x'):
            self.assertFalse(r.allowed_get(url))
    def test_write_scope_blocks_firestore_rules_iam_other_functions(self):
        w=r.Writer('fake',b'synthetic',{}, {'/approved':'hash'},{'hash':b'data'},r.SITE+'/versions/prior')
        with patch.object(r,'request') as send:
            for url,body,method in [
                ('https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents:commit',{},'POST'),
                (r.RULE,{},'PATCH'),(r.IAM,{},'POST'),(r.RUN+r.SERVICE,{},'PATCH'),
                (r.CF+r.PARENT+'/functions?functionId=other',{},'POST'),(r.CF+r.TARGET,{},'DELETE'),
                (r.HOST+r.SITE+'/versions',{'config':{'unapproved':True}},'POST')]:
                with self.assertRaisesRegex(RuntimeError,'Write outside'):w.post(url,body,method)
            w.version=r.SITE+'/versions/approved'
            with self.assertRaises(RuntimeError):w.post(r.HOST+w.version+':populateFiles',{'files':{'/unrelated':'hash'}})
            with self.assertRaises(RuntimeError):w.publish(r.SITE+'/versions/third')
            send.assert_not_called()
    def test_source_identity_and_exact_create_body(self):
        slot={'bucket':r.BUCKET,'object':'preview/source.zip'}
        body=r.create_body(slot)
        self.assertEqual(body['name'],r.TARGET);self.assertEqual(body['buildConfig']['serviceAccount'],r.BUILDER)
        self.assertEqual(body['serviceConfig']['serviceAccountEmail'],r.ACCOUNT)
        with self.assertRaises(RuntimeError):r.create_body(slot|{'bucket':'another'})
        with self.assertRaises(RuntimeError):r.source_url('https://evil.example/'+r.BUCKET+'/'+slot['object']+'?x=1',slot,{r.BUCKET})
    def test_production_inventory_target_required_and_only_target_removed(self):
        rows=[{'name':r.PARENT+'/functions/f'+str(i)} for i in range(30)]
        current=rows+[{'name':r.TARGET}]
        with patch.object(r,'pages',side_effect=[rows,current]):
            got=r.functions('fake',True)
            self.assertNotIn(r.TARGET,got['v2']);self.assertEqual(len(got['v2']),30)
        with patch.object(r,'pages',side_effect=[rows,rows]):
            with self.assertRaisesRegex(RuntimeError,'target missing'):r.functions('fake',True)
        with patch.object(r,'pages',side_effect=[rows,current]):
            with self.assertRaisesRegex(RuntimeError,'Unexpected existing'):r.functions('fake')
    def test_fixture_evidence_requires_all_roles_and_no_writes(self):
        payload={'status':'PASS_YOUTH_1587_STAGE_BROWSER','project':'sandman-combat-staging','referenceVersion':r.STAGE_VERSION,'application':r.APP,'publicAssetsVerified':True,
                 **{k:True for k in ['admin','coach','athlete','lockedDenied','unrelatedDenied','anonymousDenied','desktopMobile']},'writes':0}
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/'proof.json';p.write_text(json.dumps(payload));self.assertEqual(r.browser_receipt(p),payload)
            for change in ({'writes':1},{'athlete':False},{'project':r.P},{'publicAssetsVerified':False}):
                p.write_text(json.dumps(payload|change))
                with self.assertRaises(RuntimeError):r.browser_receipt(p)
    def test_main_does_not_deploy_on_preflight_or_unreviewed_digest(self):
        # No cloud credentials or network requests in this test.
        import types,sys
        g=types.ModuleType('google');auth=types.ModuleType('google.auth');g.auth=auth
        transport=types.ModuleType('google.auth.transport');req=types.ModuleType('google.auth.transport.requests')
        cred=MagicMock();cred.service_account_email=r.ACTOR;cred.token='fake-token';auth.default=MagicMock(return_value=(cred,None));req.Request=MagicMock()
        modules={'google':g,'google.auth':auth,'google.auth.transport':transport,'google.auth.transport.requests':req}
        for mode in ('preflight','release'):
            with self.subTest(mode=mode),tempfile.TemporaryDirectory() as td:
                root=Path(td);out=root/'out';prior=root/'prior.json';prior.write_text('{}')
                args=['release.py',mode,td,td,td,str(out)]+([str(prior)] if mode=='release' else [])
                with patch.dict(sys.modules,modules),patch.object(sys,'argv',args),patch.object(r,'main_guard'),patch.object(r,'stage_receipt',return_value={'stage':1}),patch.object(r,'assets',return_value=({},b'x')),patch.object(r,'browser_receipt',return_value={'browser':1}),patch.object(r,'collect',return_value=({'hosting':{'count':100}},{},{},{},{})),patch.object(r,'deploy') as deploy,patch.dict(os.environ,self.env(mode),clear=True):
                    if mode=='preflight':
                        r.main();self.assertTrue((out/'preflight.json').exists())
                    else:
                        with self.assertRaisesRegex(RuntimeError,'differs from reviewed'):r.main()
                    deploy.assert_not_called()

if __name__=='__main__':unittest.main()
