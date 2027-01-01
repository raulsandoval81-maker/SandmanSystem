import json,unittest,os
from unittest.mock import patch
import diagnose as d
import release as r
import targeted as t

class DiagnosticTests(unittest.TestCase):
    def manifest(self,own='F8_STAGING_OWN',other='F8_STAGING_OTHER'):
        return {'P0_STAGING_FIXTURES':json.dumps({'roles':{x:{'uid':'staging-'+x,'email':x+'@example.com'} for x in ('admin','coach','athlete')},'ownAthlete':own,'otherAthlete':other}),'P0_STAGING_PASSWORD':'example-password-not-real'}
    def test_legacy_fixture_shape_is_explicit_and_no_secrets(self):
        env=self.manifest('staging-athlete-beginner','staging-athlete-intermediate')
        _,report=d.fixture_manifest(env)
        self.assertEqual(report['ownerAthleteIdShape'],'legacy_P0_staging')
        self.assertFalse(report['eligible'])
        self.assertNotIn('staging-athlete-beginner',str(report))
        self.assertNotIn('example-password',str(report))
        self.assertNotIn('@example.com',str(report))
        with patch.dict(os.environ,env,clear=True),patch.object(r,'fixture_proof') as proof:
            self.assertEqual(d.fixture_diagnosis(r,None,None)['proof'],'blocked_manifest')
            proof.assert_not_called()
    def test_valid_f8_and_missing_manifest(self):
        _,good=d.fixture_manifest(self.manifest());self.assertTrue(good['eligible'])
        _,bad=d.fixture_manifest({});self.assertFalse(bad['eligible'])
    def test_fixed_error_labels(self):
        with patch.dict(os.environ,self.manifest(),clear=True),patch.object(t,'runtime_config',return_value={}),patch.object(t,'verified_fixtures',side_effect=RuntimeError('No authorized Valley Coach fixture')):
            self.assertEqual(d.fixture_diagnosis(r,None,None)['proof'],'coach_location')
    def test_inventory_is_redacted_and_stable(self):
        name=r.REGION+'/functions/testOne'
        entry={'name':name,'updateTime':'2027-01-01T17:00:00Z','state':'ACTIVE','serviceConfig':{'revision':'testone-0001-a','environmentVariables':{'SECRET':'do-not-print'}}}
        with patch.object(r,'list_pages',return_value=[entry]):
            result=d.functions(r,{name:entry},'token')
            self.assertTrue(result['stableAcrossReads'])
            self.assertEqual(result['updatedSincePriorInspectionCandidates'],['testOne'])
            self.assertNotIn('do-not-print',str(result))
        with patch.object(r,'list_pages',return_value=[entry|{'state':'FAILED'}]):
            self.assertFalse(d.functions(r,{name:entry},'token')['stableAcrossReads'])
if __name__=='__main__':unittest.main()
