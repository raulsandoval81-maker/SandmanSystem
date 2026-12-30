import unittest
from unittest.mock import patch
import release as r
import scope
class Guards(unittest.TestCase):
    def test_source(self):
        files=r.candidate()
        before={p:'a'*64 for p in r.PATHS-{r.NEW}}|{'/coaches/safety/safety.js':'b'*64}
        after,blobs=r.overlay(before,files)
        self.assertEqual(len(blobs),3)
        self.assertEqual(after['/coaches/safety/safety.js'],before['/coaches/safety/safety.js'])
        for bad in [before|{r.NEW:'0'*64},{}]:
            with self.assertRaises(RuntimeError): r.overlay(bad,files)
        for bad in [files|{'/extra':b'bad'},files|{r.NEW:b'bad'}]:
            with self.assertRaises(RuntimeError): r.overlay(before,bad)
    def test_staging(self):
        for value in ['sites/sandman-main/versions/abc','sites/sandman-combat-staging/versions/../abc']:
            with self.assertRaises(RuntimeError): r.key(value)
        with self.assertRaises(RuntimeError): r.guard({},'publish')
    def test_trusted_workflow_route(self):
        trusted = dict(GITHUB_EVENT_NAME='workflow_dispatch', GITHUB_REPOSITORY=r.REPO,
                       GITHUB_REF='refs/heads/main', GITHUB_ACTOR=r.REPO.split('/')[0],
                       GITHUB_RUN_ATTEMPT='1', CONFIRM_PROJECT=r.PROJECT,
                       GITHUB_WORKFLOW_REF=r.REPO+'/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main',
                       RELEASE_ID='emergency-1525', ACTION='emergency-1525-inspect',
                       APPROVAL='INSPECT_EMERGENCY_1525', REVIEWED='')
        r.guard(trusted,'inspect')
        for fields in (
            {'GITHUB_WORKFLOW_REF':r.REPO+'/.github/workflows/emergency-1525-staging.yml@refs/heads/main'},
            {'CONFIRM_PROJECT':'sandmandashboard'},
            {'GITHUB_REF':'refs/heads/untrusted'},
            {'APPROVAL':'PUBLISH_EMERGENCY_1525_STAGING_ONLY'},
            {'GITHUB_RUN_ATTEMPT':'2'},
        ):
            with self.assertRaises(RuntimeError):
                r.guard(trusted|fields,'inspect')
        publish = trusted|dict(ACTION='emergency-1525-publish',
                              APPROVAL='PUBLISH_EMERGENCY_1525_STAGING_ONLY', REVIEWED='a'*64)
        r.guard(publish,'publish')
        with self.assertRaises(RuntimeError):
            r.guard(publish|{'REVIEWED':''},'publish')
    def test_only_exact_emergency_workflow_append(self):
        root = r.Path(__file__).resolve().parents[3]
        pinned = 'dee6b569411d39cf9260abbf08e89d4c20677c95'
        trusted_path = '.github/workflows/staging-xp-http-bootstrap.yml'
        standalone_path = '.github/workflows/emergency-1525-staging.yml'
        prior = r.subprocess.check_output(['git','show',pinned+':'+trusted_path],cwd=root).decode()
        original = r.subprocess.check_output(['git','show',pinned+':'+standalone_path],cwd=root).decode()
        job = original[original.index("  emergency-1525:\n"):].replace("inputs.approval","inputs.bootstrap_approval").replace("inputs.reviewed","inputs.emergency_1525_reviewed")
        expected = prior.replace("          - recognition-1516-stage\n","          - recognition-1516-stage\n          - emergency-1525-inspect\n          - emergency-1525-publish\n",1)
        expected = expected.replace("\npermissions:\n","\n      emergency_1525_reviewed:\n        description: Emergency 1525 inspected staging baseline digest (publication only)\n        required: false\n        type: string\n\npermissions:\n",1)+"\n"+job
        self.assertEqual((root/trusted_path).read_bytes(),expected.encode())
    def test_denials(self):
        with patch.object(scope,'request',return_value=(200,{})),patch.dict(scope.os.environ,{'P0_STAGING_PASSWORD':'x'*15,'P0_STAGING_FIXTURES':'{"roles":{}}'}):
            with self.assertRaisesRegex(RuntimeError,'signed-out denial'): scope.check()
    def test_no_mutation(self):
        snap=({}, {p:'0'*64 for p in r.PATHS-{r.NEW}})
        with patch('builtins.print'),patch.object(r,'guard'),patch.object(r,'public'),patch.object(r,'active',return_value=r.ROLLBACK),patch.object(r,'snapshot',return_value=snap),patch.object(r,'call') as write,patch.dict(r.os.environ,{'GITHUB_SHA':'fixture','REVIEWED':'wrong'}):
            r.run('inspect')
            with self.assertRaisesRegex(RuntimeError,'baseline drift'):r.run('publish')
            write.assert_not_called()

class Recovery(unittest.TestCase):
    def setUp(self):
        self.config={'cleanUrls':False}
        self.rows={f'/static/{i}':'a'*64 for i in range(3169)}
        self.rows.update({p:'b'*64 for p in r.PATHS-{r.NEW}})
        self.proposed,_=r.overlay(self.rows,r.candidate())
        self.expected=(self.config,self.proposed)
        self.meta={'name':r.SITE+r.PREPARED,'status':'FINALIZED','config':self.config}
        self.writes=[]
        self.current=r.ROLLBACK

    def test_paginated_missing_count(self):
        items=[dict(path=p,hash=h) for p,h in self.proposed.items()]
        pages=[dict(files=items[i:i+1000],nextPageToken=str(i+1000) if i+1000<len(items) else '')
               for i in range(0,len(items),1000)]
        with patch.object(r,'call',side_effect=[self.meta,*pages]) as api:
            self.assertEqual(r.snapshot(r.PREPARED,self.expected),self.expected)
            self.assertEqual(api.call_count,5)
        for page in [dict(files=[]),dict(files=[items[0]]),dict(files=[],nextPageToken='1000'),{}]:
            with patch.object(r,'call',side_effect=[self.meta,pages[0],page]),self.assertRaises(RuntimeError):
                r.snapshot(r.PREPARED,self.expected)

    def test_present_count_is_mandatory_when_supplied(self):
        for value in [3172,'3172',3171,'3173',None,'',True,3172.0]:
            with self.subTest(value=value),patch.object(r,'call',return_value=self.meta|{'fileCount':value}),patch.object(r,'inventory',return_value=self.proposed):
                if value in [3172,'3172'] and type(value)!=float:
                    self.assertEqual(r.snapshot(r.PREPARED,self.expected),self.expected)
                else:
                    with self.assertRaises(RuntimeError): r.snapshot(r.PREPARED,self.expected)

    def test_exact_hashes_config_and_identity_required(self):
        for change,rows in [({},self.proposed|{'/static/1':'f'*64}),({},self.proposed|{r.NEW:'a'*64}),
                            ({'config':{}},self.proposed),({'status':'CREATED'},self.proposed),
                            ({'name':r.SITE+'/versions/other'},self.proposed),({},self.rows)]:
            with patch.object(r,'call',return_value=self.meta|change),patch.object(r,'inventory',return_value=rows),self.assertRaises(RuntimeError):
                r.snapshot(r.PREPARED,self.expected)
        with patch.object(r,'call',return_value=self.meta),patch.object(r,'inventory',return_value=self.proposed),self.assertRaises(RuntimeError):
            r.snapshot(r.PREPARED)

    def test_no_creation_upload_or_arbitrary_promotion(self):
        for path in ['/versions',r.PREPARED+':populateFiles',r.PREPARED+'/files/hash','/releases?versionName=other']:
            with self.assertRaises(RuntimeError): r.call(path,'POST',{})

    def api(self,path,method='GET',body=None):
        if method!='GET':
            self.writes.append(path)
            self.assertEqual((method,path,body),('POST','/releases?'+r.urlencode({'versionName':r.SITE+r.PREPARED}),{}))
            self.current=(r.SITE+'/releases/fixture',r.PREPARED)
            return {'name':self.current[0]}
        self.assertIn(path,[r.ROLLBACK[1],r.PREPARED])
        return self.meta|{'name':r.SITE+path}

    def test_inspect_then_exact_reuse(self):
        import io,contextlib
        out=io.StringIO()
        with patch.object(r,'guard'),patch.object(r,'public'),patch.object(r,'active',side_effect=lambda:self.current), \
             patch.object(r,'BASE_CONFIG',r.digest(self.config)),patch.object(r,'BASE_INVENTORY',r.digest(self.rows)), \
             patch.object(r,'inventory',side_effect=lambda v:self.rows if v==r.ROLLBACK[1] else self.proposed), \
             patch.object(r,'call',side_effect=self.api),patch.dict(r.os.environ,{'GITHUB_SHA':'fixture'}),contextlib.redirect_stdout(out):
            r.run('inspect')
            evidence=r.json.loads(out.getvalue())
            self.assertEqual(evidence['preparedCount'],3172)
            self.assertEqual(evidence['preparedInventory'],r.digest(self.proposed))
            r.os.environ['REVIEWED']=evidence['reviewed']
            with patch.dict(self.rows,{'/static/1':'f'*64}),self.assertRaises(RuntimeError):
                r.run('publish')
            with patch.dict(self.proposed,{'/static/1':'f'*64}),self.assertRaises(RuntimeError):
                r.run('publish')
            self.assertEqual(self.writes,[])
            r.run('publish')
            self.assertEqual(len(self.writes),1)
            with self.assertRaises(RuntimeError): r.run('publish')
            self.assertEqual(len(self.writes),1)
