import json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import recovery_fixtures as x
import targeted as t
import release as r
class RecoveryTests(unittest.TestCase):
    def roles(self):
        return {k:{'uid':'staging-'+k,'email':k+'@example.invalid'} for k in x.ROLES}
    def test_create_only_two_exact_paths(self):
        docs=x.profiles(self.roles());body=x.body(docs)
        self.assertEqual(len(body['writes']),2)
        for id,w in zip(x.IDS,body['writes']):
            self.assertEqual(w['update']['name'],x.PREFIX+'athletes/'+id)
            self.assertEqual(w['currentDocument'],{'exists':False})
        self.assertNotEqual(docs[x.IDS[0]]['authUid'],docs[x.IDS[1]]['authUid'])
        with self.assertRaises(RuntimeError):x.body(docs|{'another':{}})
        with self.assertRaises(RuntimeError):x.body(docs|{x.IDS[0]:docs[x.IDS[0]]|{'xp':100}})
    def test_collision_or_wrong_guard_never_writes(self):
        with patch.object(r,'get',return_value=(200,b'{}')),patch.object(r.OPENER,'open') as call:
            with self.assertRaisesRegex(RuntimeError,'not absent'):x.create(r,'token',x.profiles(self.roles()),lambda e:None,lambda *a,**kw:None)
            call.assert_not_called()
        # Deliberately deny the guard even inside the real authorized staging job.
        # Assert exactly the authorization rejection, not an unrelated network error.
        with patch.dict(os.environ,{},clear=True),patch.object(r.OPENER,'open') as call:
            with self.assertRaisesRegex(RuntimeError,'Targeted staging approval missing'):
                x.create(r,'token',x.profiles(self.roles()),t.guard,lambda *a,**kw:None)
            call.assert_not_called()
    def test_historical_pin_file_integrity(self):
        from inventory import PIN_SHA
        self.assertEqual(r.sha(Path(t.__file__).with_name('inventory99.json').read_bytes()),PIN_SHA)
        self.assertEqual(len(t.INVENTORY99['perFunctionDigests']),84)
    def test_synthetic_manifest_explicit_distinct_existing_roles(self):
        roles=self.roles();roles['athlete']['uid']=x.LEGACY[0]
        manifest={'roles':roles,'ownAthlete':x.LEGACY[0],'otherAthlete':x.LEGACY[1]}
        env={'P0_STAGING_FIXTURES':json.dumps(manifest),'P0_STAGING_PASSWORD':'synthetic-test-password'}
        self.assertEqual(x.manifest(env)[0],roles)
        manifest['otherAthlete']='real-athlete'
        with self.assertRaises(RuntimeError):x.manifest(env|{'P0_STAGING_FIXTURES':json.dumps(manifest)})
if __name__=='__main__':unittest.main()
