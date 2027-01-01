import copy,json,unittest
from unittest.mock import patch
import stable_inventory as s
import release as r

class StableTests(unittest.TestCase):
    def fixture(self):
        fn={'name':s.FUNCTION,'state':'ACTIVE','environment':'GEN_2','updateTime':'2026-11-04T03:33:15.642068Z',
            'buildConfig':{'runtime':'nodejs22','entryPoint':s.NAME,'sourceProvenance':{'resolvedStorageSource':{'bucket':'gcf-v2-sources-'+s.NUMBER+'-us-central1','object':'recordEnrollmentIntakeInvite/function-source.zip','generation':'123'}}},
            'serviceConfig':{'service':s.SERVICE,'revision':s.REVISION,'secretEnvironmentVariables':[{'key':'Z','secret':'synthetic','version':'1'},{'key':'A','secret':'synthetic','version':'2'}],'environmentVariables':{'SYNTHETIC':'not-a-secret'}}}
        run={'name':s.NUMERIC_SERVICE,'latestReadyRevision':s.REVISION,'terminalCondition':{'state':'CONDITION_SUCCEEDED','lastTransitionTime':'time1'},'conditions':[{'state':'CONDITION_SUCCEEDED'}],'template':{'containers':[{'image':'immutable-image','env':[{'name':'A','value':'x'}]}]},'generation':'1','traffic':[{'revision':s.REVISION,'percent':100}]}
        iam={'etag':'test','bindings':[{'role':'roles/run.invoker','members':['user:a@example.invalid','user:b@example.invalid']}]}
        return fn,run,iam
    def test_reject_deployment_and_source_changes(self):
        fn,_,_=self.fixture()
        self.assertEqual(s.identity(fn)['revision'],s.REVISION);s.source(fn)
        for bad in (fn|{'updateTime':'2027-01-01T00:00:00Z'},fn|{'state':'FAILED'},fn|{'serviceConfig':fn['serviceConfig']|{'revision':'new'}}):
            with self.assertRaises(RuntimeError):s.identity(bad)
        bad=copy.deepcopy(fn);bad['buildConfig']['sourceProvenance']['resolvedStorageSource']['bucket']='production'
        with self.assertRaises(RuntimeError):s.source(bad)
    def test_unordered_declared_collections_and_health_fields(self):
        fn,run,iam=self.fixture()
        alternate=copy.deepcopy(fn);alternate['serviceConfig']['secretEnvironmentVariables'].reverse()
        self.assertEqual(s.function_configuration(fn),s.function_configuration(alternate))
        alternate['serviceConfig']['secretEnvironmentVariables'][0]['version']='3'
        self.assertNotEqual(s.function_configuration(fn),s.function_configuration(alternate))
        alternate=copy.deepcopy(run);alternate['terminalCondition']['lastTransitionTime']='time2'
        self.assertEqual(s.run_configuration(run),s.run_configuration(alternate))
        alternate['template']['containers'][0]['image']='new-image'
        self.assertNotEqual(s.run_configuration(run),s.run_configuration(alternate))
        altered=copy.deepcopy(iam);altered['bindings'][0]['members'].reverse()
        self.assertEqual(s.iam_configuration(iam),s.iam_configuration(altered))
        altered['bindings'][0]['members'].append('allUsers')
        self.assertNotEqual(s.iam_configuration(iam),s.iam_configuration(altered))
    def test_new_raw_inventory_variant_does_not_change_deployment_proof(self):
        fn,run,iam=self.fixture()
        listed=copy.deepcopy(fn)
        result={s.FUNCTION_URL:fn,s.SERVICE_URL:run,s.FUNCTION_IAM:iam,s.SERVICE_IAM:iam}
        def read(r,url,tokens):return result[url]
        with patch.object(s,'exact_get',side_effect=read):
            p=s.Proof(r,'f','p')
            first=p.verify(listed)
            listed['serviceConfig']['secretEnvironmentVariables'].reverse()
            self.assertNotEqual(r.digest(fn),r.digest(listed))
            self.assertEqual(first,p.verify(listed))
            for target in (s.FUNCTION_IAM,s.SERVICE_IAM):
                result[target]=iam|{'etag':'changed'}
                with self.assertRaisesRegex(RuntimeError,'IamDigest'):p.verify(listed)
                result[target]=iam
            direct=copy.deepcopy(fn);direct['buildConfig']['sourceProvenance']['resolvedStorageSource']['generation']='456'
            result[s.FUNCTION_URL]=direct
            with self.assertRaisesRegex(RuntimeError,'source differs'):p.verify(listed)
    def test_exact_route_read_only(self):
        with patch.object(r.OPENER,'open') as call:
            with self.assertRaisesRegex(RuntimeError,'Out-of-scope'):s.exact_get(r,'https://run.googleapis.com/v2/projects/sandmandashboard/locations/us-central1/services/recordenrollmentintakeinvite',('f','p'))
            call.assert_not_called()
if __name__=='__main__':unittest.main()
