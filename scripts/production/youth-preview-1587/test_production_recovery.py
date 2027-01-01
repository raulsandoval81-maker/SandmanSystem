import copy,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch,MagicMock
import production_release as r
import recovery as x

class RecoveryTests(unittest.TestCase):
    def env(self,mode):
        return {'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
                'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+r.FLOW+'@refs/heads/main','GITHUB_RUN_ATTEMPT':'1',
                'CONFIRM_PROJECT':r.P,'MODE':mode,'CONFIRM_APP':r.APP,'GITHUB_SHA':'a'*40,'CONFIRM_HEAD':'a'*40,'GITHUB_RUN_ID':'100',
                'APPROVAL':x.MODES[mode],'PREFLIGHT_RUN':'' if mode=='recover-inspect' else '99','REVIEWED':'' if mode=='recover-inspect' else 'b'*64}
    def test_mode_guards(self):
        for mode in x.MODES:
            e=self.env(mode);x.guard(e,mode)
            for k in e:
                if k=='GITHUB_RUN_ID':continue
                with self.subTest(mode=mode,key=k),self.assertRaises(RuntimeError):
                    x.guard(e|{k:'incorrect'},mode)
    def test_review_distinct_current_and_historical(self):
        e=self.env('recover-publish')
        with patch.object(r,'github',return_value={'object':{'sha':e['GITHUB_SHA']}}),patch.object(x,'review') as review:
            x.main_guard(e,'recover-publish')
            self.assertEqual(review.call_count,4)
            review.assert_any_call(x.FAILED_RUN,x.OLD_HEAD,'Youth 1587 release','failure')
            review.assert_any_call('99',e['GITHUB_SHA'],'Youth 1587 recover-inspect','success')
            for wrong in (x.OLD_RUN,x.FAILED_RUN,'100'):
                with self.assertRaises(RuntimeError):x.main_guard(e|{'PREFLIGHT_RUN':wrong},'recover-publish')
    def test_no_function_or_iam_writes_even_when_hosting_enabled(self):
        w=x.RecoveryWriter('fake',b'zip',{}, {},{},r.SITE+'/versions/old')
        with patch.object(r,'request') as send:
            for enabled in (False,True):
                w.allow_hosting=enabled
                for u in (r.CF+r.PARENT+'/functions:generateUploadUrl',r.CF+r.PARENT+'/functions?functionId='+r.NAME,r.CF+r.TARGET,r.RUN+r.SERVICE,r.RUN+r.SERVICE+':setIamPolicy'):
                    with self.assertRaises(RuntimeError):w.post(u,{})
                with self.assertRaises(RuntimeError):w.source()
                with self.assertRaises(RuntimeError):w.create()
            w.allow_hosting=False
            with self.assertRaises(RuntimeError):w.prepare_hosting()
            send.assert_not_called()
    def test_receipt_gate_and_transport_before_hosting(self):
        target={'source':{'generation':'1'},'revision':'preview-00001','functionDigest':'a','serviceDigest':'b'}
        evidence={'target':target}
        expected={'status':'PASS_RECOVERY_READ_ONLY','evidence':evidence,'reviewedDigest':r.digest(evidence),'invokerIamDisabled':False,'recordsWritten':0}
        report=expected|{'invokerIamDisabled':True}
        writer=MagicMock();writer.allow_hosting=False;log=MagicMock()
        with patch.object(r,'anonymous_denied') as deny,patch.object(r,'same_baseline'),patch.object(x,'live_target',return_value=(target,True)),patch.object(r,'github',return_value={'object':{'sha':'a'*40}}),patch.object(r,'publish_preview') as publish,patch.dict(os.environ,{'GITHUB_SHA':'a'*40}):
            for wrong_report,wrong_expected,wrong_digest in [
                (expected,expected,expected['reviewedDigest']),
                (report,expected,'wrong'),
                (report,expected|{'recordsWritten':1},expected['reviewedDigest']),
                (report|{'evidence':{'target':target|{'revision':'changed'}}},expected,expected['reviewedDigest'])]:
                with self.assertRaises(RuntimeError):x.publish('fake',writer,{},wrong_report,wrong_expected,{},{},{},log,wrong_digest)
                self.assertFalse(writer.allow_hosting)
            publish.assert_not_called()
            deny.side_effect=RuntimeError('CORS or application auth denial not proven')
            with self.assertRaises(RuntimeError):x.publish('fake',writer,{},report,expected,{},{},{},log,expected['reviewedDigest'])
            publish.assert_not_called()
            deny.side_effect=None
            x.publish('fake',writer,{},report,expected,{},{},{},log,expected['reviewedDigest'])
            self.assertTrue(writer.allow_hosting);publish.assert_called_once()
    def test_inspection_does_not_write_and_handles_owner_pending(self):
        baseline={};w=MagicMock()
        with patch.object(r,'check_identity'),patch.object(r,'same_baseline'),patch.object(r,'public'),patch.object(x,'live_target',return_value=({'revision':'fixed'},False)),patch.object(r,'anonymous_denied') as denial:
            report=x.inspect('fake',w,baseline)
            self.assertFalse(report['invokerIamDisabled']);self.assertEqual(report['recordsWritten'],0)
            denial.assert_not_called();w.prepare_hosting.assert_not_called();w.source.assert_not_called();w.create.assert_not_called()
    def test_original_operation_failure_or_wrong_source_stops(self):
        with patch.object(r,'get',return_value={'name':x.OP,'done':True,'error':{'code':7}}),patch.object(r,'verified_callable') as ver:
            with self.assertRaisesRegex(RuntimeError,'Original create operation'):x.live_target('fake',MagicMock(),{})
            ver.assert_not_called()
        response={'name':r.TARGET,'buildConfig':{'sourceProvenance':{'resolvedStorageSource':{'generation':'old'}}},'serviceConfig':{'revision':'preview-00001'}}
        with patch.object(r,'get',return_value={'name':x.OP,'done':True,'response':response}),patch.object(r,'verified_callable',return_value=({'serviceConfig':{'revision':'preview-00001'}},{'generation':'new'})):
            with self.assertRaisesRegex(RuntimeError,'original #5'):x.live_target('fake',MagicMock(),{})

if __name__=='__main__':unittest.main()
