import assert from 'node:assert/strict';
import {test} from 'node:test';
import {probe} from '../../scripts/staging/leaderboard-1092-readiness.mjs';

const project='sandman-combat-staging', sha='a'.repeat(40);
const env={GITHUB_WORKFLOW_REF:'raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main',GITHUB_RUN_ATTEMPT:'1',CONFIRM_PROJECT:project,ATHLETE_OS_ACTION:'athlete-os-compare-readonly',ATHLETE_OS_RELEASE_ID:'leaderboard-ready',GITHUB_SHA:sha,ATHLETE_OS_SOURCE:sha,READINESS_HOSTING_TOKEN:'host-fake',READINESS_PRACTICE_TOKEN:'practice-fake'};
const app='projects/'+project+'/locations/us-central1/';
const account=id=>id+'@'+project+'.iam.gserviceaccount.com';
function fake({missing=false, denied=false, runProject=project}={}) {
  return async (url, req)=>{
    assert.equal(req.redirect,'error');
    if(req.method==='POST'){
      assert.match(url,/^https:\/\/(iam|cloudresourcemanager)\.googleapis\.com\/v1\/projects\/sandman-combat-staging(?:\/serviceAccounts\/sandman-[a-z-]+@sandman-combat-staging\.iam\.gserviceaccount\.com)?:testIamPermissions$/);
      const {permissions}=JSON.parse(req.body);
      if(permissions.some(p=>p.startsWith('firebasehosting.'))) {
        assert.deepEqual(permissions,['firebasehosting.sites.get','firebasehosting.sites.update']);
      }
      const practice=!(permissions.includes('firebasehosting.sites.get')||
        (permissions.length===1&&permissions[0]==='run.services.setIamPolicy'));
      assert.equal(req.headers.Authorization,practice?'Bearer practice-fake':'Bearer host-fake');
      if(denied&&permissions.includes('iam.serviceAccounts.actAs')) return Response.json({}, {status:403});
      return Response.json({permissions:missing&&practice?[]:permissions});
    }
    assert.equal(req.method,'GET'); assert.equal(req.headers.Authorization,'Bearer host-fake');
    if(url.startsWith('https://cloudfunctions')) {
      assert.match(url,/functions\/getAthleteSkillsSummary\?fields=/);
      return Response.json({name:app+'functions/getAthleteSkillsSummary',state:'ACTIVE',environment:'GEN_2',
        serviceConfig:{service:'projects/'+runProject+'/locations/us-central1/services/getathleteskillssummary',serviceAccountEmail:account('sandman-billing-runtime')},
        buildConfig:{serviceAccount:'projects/'+project+'/serviceAccounts/'+account('sandman-practice-build')}});
    }
    assert.equal(url,'https://run.googleapis.com/v2/'+app+'services/getathleteskillssummary?fields=name,invokerIamDisabled,ingress');
    return Response.json({name:app+'services/getathleteskillssummary',invokerIamDisabled:true,ingress:'INGRESS_TRAFFIC_ALL'});
  };
}
test('all calls are exact staging reads and no credentials are emitted',async()=>{
  const r=await probe(env,fake());
  assert.equal(r.result,'PROBES_PASSED_REVIEW_STILL_REQUIRED');
  assert.equal(r.qualified,false); assert.equal(r.precedent.invokerCheckDisabled,true);
  assert.equal(r.hostingIdentityProjectTransportPermission.status,'GRANTED');
  assert.doesNotMatch(JSON.stringify(r),/host-fake|practice-fake/);
});
test('scope mismatches fail before the first request', async()=>{
  for(const override of [{CONFIRM_PROJECT:'sandman-main'},{GITHUB_RUN_ATTEMPT:'2'},{ATHLETE_OS_RELEASE_ID:'leaderboard-1092'},{GITHUB_SHA:'b'.repeat(40)},{READINESS_PRACTICE_TOKEN:''}]) {
    await assert.rejects(probe({...env,...override},()=>assert.fail('unexpected request')),/Wrong read-only/);
  }
});
test('missing permission is not readiness',async()=>{
  const r=await probe(env,fake({missing:true}));
  assert.equal(r.result,'REVIEW_BLOCKED_OR_INCOMPLETE'); assert.equal(r.practiceBuilderActAs.status,'MISSING');
  assert.equal(r.hostingIdentityProjectTransportPermission.status,'GRANTED');
});
test('denial is reported, not silently treated as a positive',async()=>{
  const r=await probe(env,fake({denied:true}));
  assert.equal(r.practiceRuntimeActAs.status,'HTTP_403'); assert.equal(r.qualified,false);
});
test('reference on another Google project is not read',async()=>{
  const r=await probe(env,fake({runProject:'production'}));
  assert.equal(r.precedent.status,'UNVERIFIED_REFERENCE'); assert.equal(r.qualified,false);
});
