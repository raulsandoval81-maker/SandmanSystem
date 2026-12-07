import importlib.util
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import hashlib

here = Path(__file__).resolve().parent
suite = here if (here / 'leaderboard-1092-release.py').exists() else here.parents[1] / 'scripts/staging'
fake = SimpleNamespace(RUNTIME='example-runtime', BUILDER='example-builder',
    sha=lambda b: hashlib.sha256(b).hexdigest(),
    require=lambda ok, msg: None if ok else _fail(msg))
def _fail(msg):
    raise RuntimeError(msg)

with patch.dict(sys.modules, {'command-center-862-release': fake}):
    spec=importlib.util.spec_from_file_location('lb_release', suite/'leaderboard-1092-release.py')
    lb=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(lb)

class ReleaseContract(unittest.TestCase):
    def setUp(self):
        # Cloud jobs export the real repair approval. Each unit test chooses its own mode.
        approval = patch.dict('os.environ', {'ATHLETE_OS_RELEASE_APPROVAL': lb.APPROVAL_CREATE})
        approval.start()
        self.addCleanup(approval.stop)
        self.env={'GITHUB_REPOSITORY':'raulsandoval81-maker/SandmanSystem','GITHUB_REF':'refs/heads/main',
            'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_RUN_ATTEMPT':'1',
            'GITHUB_WORKFLOW_REF':'raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main',
            'CONFIRM_PROJECT':lb.P,'ATHLETE_OS_RELEASE_ID':'leaderboard-1092','ATHLETE_OS_ACTION':'leaderboard-staging-deploy',
            'ATHLETE_OS_RELEASE_APPROVAL':'APPROVE_LEADERBOARD_STAGING_APPLICATION_AUTH_TWO_TEST_ATHLETES',
            'GITHUB_SHA':'a'*40,'ATHLETE_OS_SOURCE':'a'*40}

    def test_exact_staging_guard(self):
        lb.guard(self.env)
        for key,value in [('CONFIRM_PROJECT','sandmandashboard'),('GITHUB_REF','refs/heads/other'),
            ('ATHLETE_OS_SOURCE','b'*40),('ATHLETE_OS_ACTION','athlete-os-compare-readonly'),
            ('GITHUB_RUN_ATTEMPT','2'),('ATHLETE_OS_RELEASE_APPROVAL','')]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                lb.guard({**self.env,key:value})

    def test_missing_permissions_stop_preflight(self):
        with patch.object(fake,'permission_probe',return_value={'run.services.update'},create=True):
            with self.assertRaisesRegex(RuntimeError,'required permission'):
                lb.need_permissions('fake',lb.PROJECT_IAM,{'run.services.update','run.services.setIamPolicy'})

    def test_tampered_asset_stops_before_release(self):
        with TemporaryDirectory() as tmp:
            d=Path(tmp)
            (d/'receipt.json').write_text(json.dumps(lb.PLAN['package']))
            with self.assertRaisesRegex(RuntimeError,'hashes differ'):
                lb.check_package(d)

    def test_upload_cannot_be_sent_to_unexpected_destination(self):
        with TemporaryDirectory() as tmp:
            before=Path(tmp)/'before.json'
            before.write_text('{}')
            with patch.object(lb,'BEFORE',before),patch.object(lb,'check_package'),patch.object(lb,'absent_function'), \
                 patch.object(lb,'hosting_snapshot',return_value={}), \
                 patch.object(fake,'request',return_value={'uploadUrl':'https://storage.googleapis.com/wrong/file',
                      'storageSource':{'bucket':'wrong','object':'file'}},create=True):
                with self.assertRaisesRegex(RuntimeError,'Unexpected staging source upload destination'):
                    lb.create('host','practice',Path(tmp))

    def test_retry_cannot_replace_an_unrelated_failed_endpoint(self):
        original={'name':lb.PLAN['repair615']['failedOperation'],'done':True,'error':{'code':3}}
        unrelated={'name':lb.FUNCTION,'state':'FAILED','labels':{'sandman-release':'leaderboard-1092'},
                   'buildConfig':{'build':'other-build'}}
        with patch.object(fake,'request',side_effect=[original,unrelated],create=True) as req:
            with self.assertRaisesRegex(RuntimeError,'exact failed'):
                lb.failed_function('host','practice')
            self.assertEqual(req.call_count,2)

    def test_runtime_resume_only_patches_the_exact_account_field(self):
        before = {'source':{'generation':'42'},'service':'exact-service','revision':'old'}
        after = {'serviceConfig':{'service':'exact-service','revision':'new'},
                 'buildConfig':{'build':lb.PLAN['runtimeResume619']['build']}}
        with patch.object(lb,'check_package'),patch.object(lb,'hosting_snapshot',return_value={}), \
             patch.object(lb,'verified_runtime_baseline',return_value=before), \
             patch.object(lb,'active',return_value=after),patch.object(lb,'source_identity',return_value=before['source']), \
             patch.object(Path,'read_text',side_effect=['{}',json.dumps(before)]), \
             patch.object(fake,'request',return_value={'name':'operation-stub'},create=True) as req, \
             patch.object(fake,'wait_operation',create=True),patch.object(lb,'configure_transport'),patch.object(lb,'log'), \
             patch.dict('os.environ',{'ATHLETE_OS_RELEASE_APPROVAL':lb.APPROVAL_RUNTIME}):
            lb.create('host','practice',Path('.'))
            req.assert_called_once_with('practice',lb.CF+lb.FUNCTION+'?updateMask=serviceConfig.serviceAccountEmail',
                                        'PATCH',{'name':lb.FUNCTION,'serviceConfig':{'serviceAccountEmail':fake.RUNTIME}})

    def test_runtime_resume_stops_on_drift_before_mutation(self):
        with patch.object(lb,'check_package'),patch.object(lb,'hosting_snapshot',return_value={}), \
             patch.object(lb,'verified_runtime_baseline',return_value={'changed':True}), \
             patch.object(Path,'read_text',side_effect=['{}','{}']),patch.object(fake,'request',create=True) as req, \
             patch.dict('os.environ',{'ATHLETE_OS_RELEASE_APPROVAL':lb.APPROVAL_RUNTIME}):
            with self.assertRaisesRegex(RuntimeError,'Runtime baseline drift'):
                lb.create('host','practice',Path('.'))
            req.assert_not_called()

    def test_browser_only_mode_never_publishes_or_patches_function_source(self):
        before={'buildConfig':{'build':'pinned'},'serviceConfig':{'service':'pinned'}}
        with patch.object(lb,'check_package'),patch.object(lb,'hosting_snapshot',return_value={}), \
             patch.object(Path,'read_text',return_value='{}'),patch.object(lb,'active',return_value=before), \
             patch.object(lb,'source_identity',return_value={'generation':'42'}), \
             patch.object(lb,'compare_621',return_value={'sourceBytesMatchReviewed':True,'firebaseBrowserTransportReady':False}), \
             patch.object(lb,'configure_transport') as configured,patch.object(lb,'log'),patch.object(fake,'request',create=True) as req, \
             patch.dict('os.environ',{'ATHLETE_OS_RELEASE_APPROVAL':lb.APPROVAL_BROWSER}):
            lb.create('host','practice',Path('.'))
            configured.assert_called_once_with('host',before)
            with self.assertRaisesRegex(RuntimeError,'does not authorize Hosting'):
                lb.publish('host',Path('.'))
            req.assert_not_called()

    def test_runtime_resume_cannot_publish_hosting(self):
        with patch.object(fake,'request',create=True) as req, \
             patch.dict('os.environ',{'ATHLETE_OS_RELEASE_APPROVAL':lb.APPROVAL_RUNTIME}):
            with self.assertRaisesRegex(RuntimeError,'does not authorize Hosting'):
                lb.publish('host',Path('.'))
            req.assert_not_called()

    def test_readonly_comparison_has_its_own_guard_and_never_enters_release_modes(self):
        readonly={**self.env,"ATHLETE_OS_RELEASE_ID":"leaderboard-ready","ATHLETE_OS_ACTION":"athlete-os-compare-readonly"}
        lb.guard_comparison(readonly)
        with self.assertRaisesRegex(RuntimeError,'read-only comparison scope'):
            lb.guard_comparison(self.env)
        with self.assertRaisesRegex(RuntimeError,'read-only comparison scope'):
            lb.guard_comparison({**readonly,'CONFIRM_PROJECT':'sandmandashboard'})

    def test_hosting_cannot_publish_without_cleaned_acceptance(self):
        without_cleanup={'project':lb.P,'run':'12345','source':'a'*40,'signedOutDenied':True,'youth':True,'teen':True,'cleanupVerified':False}
        with patch.object(lb,'check_package'),patch.object(Path,'read_text',return_value=json.dumps(without_cleanup)), \
             patch.dict('os.environ',{'GITHUB_RUN_ID':'12345','GITHUB_SHA':'a'*40}):
            with self.assertRaisesRegex(RuntimeError,'cleanup are required'):
                lb.publish('host',Path('.'))

    def test_reviewed_browser_requires_exact_success_digest_and_cleanup(self):
        import io
        import zipfile
        run = {"id": int(lb.BROWSER_RUN), "head_sha": lb.BROWSER_SOURCE, "head_branch": "main",
               "event": "workflow_dispatch", "path": ".github/workflows/staging-exact-sha-release.yml",
               "conclusion": "success", "run_attempt": 1}
        receipt = {"project": lb.P, "run": lb.BROWSER_RUN, "source": lb.BROWSER_SOURCE, "signedOutDenied": True,
                   "youth": True, "teen": True, "cleanupVerified": True}
        for cleanup in (True, False):
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as archive:
                archive.writestr("leaderboard-staging-acceptance.json", json.dumps({**receipt, "cleanupVerified": cleanup}))
            raw = buf.getvalue()
            with patch.object(lb, "BROWSER_ARTIFACT_SHA256", fake.sha(raw)):
                if cleanup:
                    lb.reviewed_browser_receipt(run, raw)
                else:
                    with self.assertRaisesRegex(RuntimeError, "cleanup"):
                        lb.reviewed_browser_receipt(run, raw)
                with self.assertRaisesRegex(RuntimeError, "archive digest"):
                    lb.reviewed_browser_receipt(run, raw + b"!")
                with self.assertRaisesRegex(RuntimeError, "successful staging"):
                    lb.reviewed_browser_receipt({**run, "run_attempt": 2}, raw)

    def test_hosting_approval_cannot_enter_create_or_preflight(self):
        for phase in ("create", "preflight", "publish"):
            with patch.dict('os.environ', {**self.env, 'ATHLETE_OS_RELEASE_APPROVAL': lb.APPROVAL_HOSTING,
                                          'LB_HOSTING_TOKEN': 'fake'}), \
                 patch.object(sys, "argv", ["release.py", phase, "."]), \
                 self.assertRaisesRegex(RuntimeError, "prohibits"):
                lb.main()

if __name__=='__main__':
    unittest.main()
