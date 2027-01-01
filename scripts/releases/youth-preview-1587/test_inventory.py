import copy, unittest
import inventory as i
import release as r

class FullInventoryTests(unittest.TestCase):
    def row(self,name):
        return {'name':r.REGION+'/functions/'+name,'state':'ACTIVE','environment':'GEN_2',
                'updateTime':'2026-11-04T00:00:00Z',
                'buildConfig':{'runtime':'nodejs22','sourceProvenance':{'resolvedStorageSource':{'bucket':'synthetic','object':'synthetic.zip','generation':'1'}}},
                'serviceConfig':{'revision':'unchanged-revision','serviceAccountEmail':'synthetic@example.invalid',
                  'environmentVariables':{'A':'synthetic'},
                  'secretEnvironmentVariables':[{'key':k,'secret':'synthetic-'+k,'version':'1'} for k in 'ABC'],
                  'secretVolumes':[{'mountPath':'/a','secret':'a','versions':[{'path':'x','version':'1'},{'path':'y','version':'2'}]},
                                   {'mountPath':'/b','secret':'b','versions':[{'path':'p','version':'1'},{'path':'q','version':'2'}]}]},
                'stateMessages':[{'type':'A','message':'a'},{'type':'B','message':'b'}],
                'unknownOrderedField':['a','b']}
    def snapshots(self):
        names=['f'+str(n) for n in range(84)]
        names[-2:]=['recordEnrollmentIntakeInvite','recordEnrollmentIntakeSubmitted']
        old={r.REGION+'/functions/'+n:self.row(n) for n in names}
        pins={'perFunctionDigests':{k.rsplit('/',1)[-1]:r.digest(v) for k,v in old.items()}}
        a,b=copy.deepcopy(old),copy.deepcopy(old)
        for v in a.values():
            v['serviceConfig']['secretEnvironmentVariables'].reverse()
            for vol in v['serviceConfig']['secretVolumes']:vol['versions'].reverse()
            v['serviceConfig']['secretVolumes'].reverse()
            v['stateMessages'].reverse()
        for v in b.values():
            v['serviceConfig']['secretEnvironmentVariables']+=[] # no value change
            v['serviceConfig']['secretEnvironmentVariables'].insert(0,v['serviceConfig']['secretEnvironmentVariables'].pop())
            v['serviceConfig']['secretVolumes'].reverse()
        return old,a,b,pins
    def test_all_84_permutations_and_future_checkpoints(self):
        old,a,b,pins=self.snapshots()
        proof=i.Proof(r,a,b,pins)
        self.assertTrue(proof.report['qualified'])
        self.assertEqual(set(proof.report['historicalStatus'].values()),{'ordering_proven'})
        self.assertEqual(proof.verify(old),proof.verify(a))
        self.assertEqual(proof.verify(b),proof.verify(old))
    def test_real_drift_not_historical_even_when_stable_across_reads(self):
        old,a,b,pins=self.snapshots()
        paths=[
          ('buildConfig','sourceProvenance','resolvedStorageSource','generation'),
          ('serviceConfig','secretEnvironmentVariables',0,'version'),
          ('serviceConfig','serviceAccountEmail'),
          ('serviceConfig','revision'),
          ('serviceConfig','environmentVariables','A'),
          ('unknownOrderedField',0),
          ('updateTime',)]
        for path in paths:
            with self.subTest(path=path):
                changed=copy.deepcopy(old);key=next(iter(changed));p=changed[key]
                for k in path[:-1]:p=p[k]
                p[path[-1]]='real-drift'
                report=i.qualify(r,changed,changed,pins)
                self.assertFalse(report['qualified'])
                self.assertEqual(report['unverifiedFunctions'],['f0'])
    def test_live_drift_and_function_names_block(self):
        old,a,b,pins=self.snapshots();proof=i.Proof(r,a,b,pins);key=next(iter(old))
        changed=copy.deepcopy(old);changed[key]['state']='FAILED'
        with self.assertRaisesRegex(RuntimeError,'Function configuration drift: f0'):proof.verify(changed)
        with self.assertRaisesRegex(RuntimeError,'names differ'):proof.verify({k:v for k,v in old.items() if k!=key})
        report=i.qualify(r,old,changed,pins)
        self.assertFalse(report['qualified']);self.assertEqual(report['unstableFunctions'],['f0'])
    def test_exact_other_read_and_bound_fail_closed(self):
        old,a,b,pins=self.snapshots()
        # Raw exact read is sufficient iff both reads normalize identically.
        self.assertEqual(set(i.qualify(r,old,b,pins)['historicalStatus'].values()),{'exact'})
        key=next(iter(a))
        self.assertEqual(i.historical(r,a[key],pins['perFunctionDigests']['f0'],limit=1),'search_limit')
        bad=copy.deepcopy(a[key]);bad['serviceConfig']['secretEnvironmentVariables'][0]['key']=bad['serviceConfig']['secretEnvironmentVariables'][1]['key']
        with self.assertRaisesRegex(RuntimeError,'Duplicate'):i.historical(r,bad,pins['perFunctionDigests']['f0'])
