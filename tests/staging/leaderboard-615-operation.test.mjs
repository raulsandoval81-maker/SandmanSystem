import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspect,compareReleaseChecks} from '../../scripts/staging/leaderboard-615-operation.mjs';

const p='sandman-combat-staging', repo='raulsandoval81-maker/SandmanSystem', sha='a'.repeat(40);
const parent='projects/'+p+'/locations/us-central1';
const op='operation-1796675294099-6621110ae78f4-ae896b1c-5605dba3';
const env={CONFIRM_PROJECT:p,GITHUB_REPOSITORY:repo,GITHUB_WORKFLOW_REF:repo+'/.github/workflows/staging-exact-sha-release.yml@refs/heads/main',
 GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,ATHLETE_OS_SOURCE:sha,
 ATHLETE_OS_ACTION:'athlete-os-compare-readonly',ATHLETE_OS_RELEASE_ID:'leaderboard-ready',LB615_PRACTICE_TOKEN:'mock-practice',LB615_HOST_TOKEN:'mock-host'};
const notFound=()=>Response.json({error:{status:'NOT_FOUND'}},{status:404});
function mock({created=false,wrong=false,denied=false,mismatch=false}={}){
 return async (url,req)=>{
  assert.equal(req.redirect,'error');
  if(url==='https://logging.googleapis.com/v2/entries:list'){
    assert.equal(req.method,'POST');
    assert.equal(req.headers.Authorization,'Bearer mock-host');
    const q=JSON.parse(req.body);
    assert.deepEqual(q.resourceNames,['projects/'+p]);
    assert.match(q.filter,/resource.labels.service_name="getathleteleaderboard"/);
    assert.match(q.filter,/2026-12-07T20:28:13Z/);
    assert.match(q.filter,/2026-12-07T20:29:15Z/);
    return Response.json({entries:[{textPayload:'Error: Staging project required; private URL test should not be output.'}]});
  }
  assert.equal(req.method,'GET');
  if(url===`https://cloudfunctions.googleapis.com/v2/${parent}/operations/operation-1796677543232-6621196bd8289-76aa5c3b-1d00b72e`){
    assert.equal(req.headers.Authorization,'Bearer mock-practice');
    return Response.json({name:parent+'/operations/operation-1796677543232-6621196bd8289-76aa5c3b-1d00b72e',done:true,
      response:{name:parent+'/functions/getAthleteLeaderboard',state:'ACTIVE',environment:'GEN_2'}});
  }
  if(url==='https://cloudfunctions.googleapis.com/v2/'+parent+'/operations/'+op){
    assert.equal(req.headers.Authorization,'Bearer mock-practice');
    return Response.json({name:wrong?parent+'/operations/unrelated':parent+'/operations/'+op,done:true,...(created?
       {response:{name:parent+'/functions/'+(mismatch?'unrelated':'getAthleteLeaderboard')}}:
       {error:{code:3,message:'Container Healthcheck failed. A private URL test should not be output.'}})});
  }
  assert.equal(req.headers.Authorization,'Bearer mock-host');
  if(url.startsWith('https://cloudfunctions.googleapis.com/v2/'+parent+'/functions/getAthleteLeaderboard?fields=')){
    if(denied)return Response.json({error:{status:'PERMISSION_DENIED'}},{status:403});
    return created?Response.json({name:parent+'/functions/getAthleteLeaderboard',state:'FAILED'}):notFound();
  }
  assert.equal(url,'https://run.googleapis.com/v2/'+parent+'/services/getathleteleaderboard?fields=name,invokerIamDisabled,ingress,latestReadyRevision,terminalCondition(state)');
  return notFound();
 };
}
test('classifies failed creation and verifies absent resources without logging raw error',async()=>{
 const r=await inspect(env,mock());
 assert.equal(r.operation.errorCategory,'CONTAINER_STARTUP');
 assert.equal(r.operation.errorCode,3);assert.equal(r.endpoint.status,'ABSENT');assert.equal(r.transport.status,'ABSENT');
 assert.deepEqual(r.startup,{status:'READ',count:1,truncated:false,causes:['STAGING_PROJECT_GUARD']});
 assert.equal(r.reconcileBeforeRetry,false);assert.doesNotMatch(JSON.stringify(r),/private URL|mock-practice|mock-host/);
});
test('distinguishes partial endpoint, failed reads, and unknown scope',async()=>{
 for(const [input,status,endpointStatus] of [[{created:true},'COMPLETED','PRESENT'],[{denied:true},'FAILED','HTTP_403'],[{wrong:true},'SCOPE_MISMATCH','ABSENT'],[{created:true,mismatch:true},'COMPLETED_UNVERIFIED_TARGET','PRESENT']]){
  const r=await inspect(env,mock(input));
  assert.equal(r.operation.status,status);assert.equal(r.endpoint.status,endpointStatus);assert.equal(r.reconcileBeforeRetry,true);
 }
});
test('rejects wrong project, release and retries before requests',async()=>{
 for(const patch of [{CONFIRM_PROJECT:'sandmandashboard'},{GITHUB_RUN_ATTEMPT:'2'},{ATHLETE_OS_RELEASE_ID:'leaderboard-1092'},{GITHUB_EVENT_NAME:'pull_request'}]){
  await assert.rejects(inspect({...env,...patch},()=>assert.fail('unexpected request')),/Wrong read-only/);
 }
});

test('identifies exact fails without exposing secret values or an unknown account',()=>{
 const r=compareReleaseChecks({name:'projects/991554514268/locations/us-central1/functions/getAthleteLeaderboard',
   state:'ACTIVE',environment:'GEN_2',buildConfig:{entryPoint:'getAthleteLeaderboard',runtime:'nodejs22'},
   serviceConfig:{serviceAccountEmail:'unexpected@example.invalid',secretEnvironmentVariables:[{key:'hidden-value'}]}});
 assert.deepEqual(r.checks.filter(x=>!x.match).map(x=>[x.field,x.observed]),[
   ['resource_name_exact','STAGING_PROJECT_NUMBER_ALIAS'],['runtime_account','OTHER_ACCOUNT'],['no_runtime_secrets','CONFIGURED']]);
 assert.doesNotMatch(JSON.stringify(r),/hidden-value|unexpected@example.invalid/);
});
test('an empty list satisfies the no-secrets check',()=>{
 const r=compareReleaseChecks({serviceConfig:{secretEnvironmentVariables:[]}});
 assert.equal(r.checks.find(x=>x.field==='no_runtime_secrets').match,true);
});
