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
    def test_denials(self):
        with patch.object(scope,'request',return_value=(200,{})),patch.dict(scope.os.environ,{'P0_STAGING_PASSWORD':'x'*15,'P0_STAGING_FIXTURES':'{"roles":{}}'}):
            with self.assertRaisesRegex(RuntimeError,'signed-out denial'): scope.check()
    def test_no_mutation(self):
        snap=({}, {p:'0'*64 for p in r.PATHS-{r.NEW}})
        with patch.object(r,'guard'),patch.object(r,'public'),patch.object(r,'active',return_value=('release','version')),patch.object(r,'snapshot',return_value=snap),patch.object(r,'call') as write,patch.dict(r.os.environ,{'GITHUB_SHA':'fixture','REVIEWED':'wrong'}):
            r.run('inspect')
            with self.assertRaisesRegex(RuntimeError,'baseline drift'):r.run('publish')
            write.assert_not_called()
