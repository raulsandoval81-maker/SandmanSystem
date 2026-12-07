import assert from 'node:assert/strict';
import {test} from 'node:test';
import {baseline} from '../../scripts/staging/leaderboard-1092-baseline.mjs';

const project = 'sandman-combat-staging';
const site = 'sites/' + project;
const release = site + '/channels/live/releases/1';
const rollbackVersion = site + '/versions/v1';
const endpoint = 'projects/' + project + '/locations/us-central1/functions/getAthleteLeaderboard';
const env = {
  GITHUB_WORKFLOW_REF: 'raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main',
  GITHUB_RUN_ATTEMPT:'1', CONFIRM_PROJECT:project, ATHLETE_OS_RELEASE_ID:'leaderboard-1092',
  ATHLETE_OS_ACTION:'athlete-os-compare-readonly', GITHUB_SHA:'a'.repeat(40), ATHLETE_OS_SOURCE:'a'.repeat(40),
  LEADERBOARD_STAGING_TOKEN:'synthetic-test-token'
};
function mocked({release2=release, versionStatus='FINALIZED', code=404, payload={error:{status:'NOT_FOUND'}}}={}) {
  let calls = 0;
  return (url, opt) => {
    assert.equal(opt.method,'GET'); assert.equal(opt.redirect,'error');
    assert.equal(opt.headers.Authorization,'Bearer synthetic-test-token');
    const parsed = new URL(url);
    switch (++calls) {
    case 1: case 4:
      assert.equal(parsed.href, 'https://firebasehosting.googleapis.com/v1beta1/' + site + '/channels/live/releases?pageSize=1');
      return Response.json({releases:[{name:calls===4?release2:release,version:{name:rollbackVersion}}]});
    case 2:
      assert.equal(parsed.href, 'https://firebasehosting.googleapis.com/v1beta1/' + rollbackVersion + '?fields=name,status');
      return Response.json({name:rollbackVersion,status:versionStatus});
    case 3:
      assert.equal(parsed.href, 'https://cloudfunctions.googleapis.com/v2/' + endpoint + '?fields=name,state,environment');
      return Response.json(payload,{status:code});
    default: assert.fail('unexpected request');
    }
  };
}
test('staging-only GET produces verified Hosting and absent callable receipt', async()=>{
  const r=await baseline(env,mocked());
  assert.equal(r.result,'PASS_READ_ONLY'); assert.equal(r.release,release);
  assert.equal(r.rollbackVersion,rollbackVersion); assert.equal(r.callable.exists,false);
  assert.ok(!JSON.stringify(r).includes(env.LEADERBOARD_STAGING_TOKEN));
});
test('present active Gen 2 callable is recorded without sensitive runtime fields',async()=>{
  const r=await baseline(env,mocked({code:200,payload:{name:endpoint,state:'ACTIVE',environment:'GEN_2',serviceConfig:{secret:'private'}}}));
  assert.equal(r.callable.exists,true);
  assert.deepEqual(Object.keys(r.callable), ['name','exists','environment','state']);
});
test('wrong project, retry, wrong SHA and wrong workflow cause zero requests',async()=>{
  const forbidden=()=>assert.fail('no request permitted');
  for(const changes of [{CONFIRM_PROJECT:'sandmandashboard'}, {GITHUB_RUN_ATTEMPT:'2'}, {ATHLETE_OS_SOURCE:'b'.repeat(40)}, {GITHUB_WORKFLOW_REF:'other'}]) {
    await assert.rejects(()=>baseline({...env,...changes}, forbidden),/Wrong staging scope/);
  }
});
test('Hosting baseline drift stops the read-only check',async()=>{
  await assert.rejects(()=>baseline(env,mocked({release2:site+'/channels/live/releases/2'})),/baseline changed/);
});
test('an unfinalized rollback version is rejected',async()=>{
  await assert.rejects(()=>baseline(env,mocked({versionStatus:'CREATED'})),/not finalized/);
});
test('a wrong callable identity is rejected',async()=>{
  await assert.rejects(()=>baseline(env,mocked({code:200,payload:{name:endpoint+'-other',state:'ACTIVE',environment:'GEN_2'}})),/identity or state/);
});
test('denial or ambiguous 404 is not treated as absent',async()=>{
  for(const code of [403,404]) {
    await assert.rejects(()=>baseline(env,mocked({code,payload:{error:{status:'PERMISSION_DENIED'}}})),/metadata read returned HTTP/);
  }
});
