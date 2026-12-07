import {pathToFileURL} from 'node:url';

const project='sandman-combat-staging';
const region='us-central1';
const repo='raulsandoval81-maker/SandmanSystem';
const workflow=repo+'/.github/workflows/staging-exact-sha-release.yml@refs/heads/main';
const reference='projects/'+project+'/locations/'+region+'/functions/getAthleteSkillsSummary';
const expectedRuntime='sandman-billing-runtime@'+project+'.iam.gserviceaccount.com';
const expectedBuilder='sandman-practice-build@'+project+'.iam.gserviceaccount.com';
const hostingPerms=['firebasehosting.sites.get','firebasehosting.sites.update'];
const functionPerms=['cloudfunctions.functions.create','cloudfunctions.functions.sourceCodeSet','run.services.update','run.services.setIamPolicy'];
const pm='https://cloudresourcemanager.googleapis.com/v1/projects/'+project+':testIamPermissions';
const iam=email=>'https://iam.googleapis.com/v1/projects/'+project+'/serviceAccounts/'+email+':testIamPermissions';

export async function probe(env, request=fetch) {
  if(env.GITHUB_WORKFLOW_REF!==workflow || env.GITHUB_RUN_ATTEMPT!=='1' ||
     env.CONFIRM_PROJECT!==project || env.ATHLETE_OS_ACTION!=='athlete-os-compare-readonly' ||
     env.ATHLETE_OS_RELEASE_ID!=='leaderboard-ready' || env.GITHUB_SHA!==env.ATHLETE_OS_SOURCE ||
     !/^[0-9a-f]{40}$/.test(env.GITHUB_SHA||'') || !env.READINESS_HOSTING_TOKEN || !env.READINESS_PRACTICE_TOKEN) {
    throw Error('Wrong read-only staging scope or missing existing identities');
  }
  const call=async (url,token,permissions)=>{
    try {
      const r=await request(url,{method:permissions?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+token,...(permissions?{'Content-Type':'application/json'}:{})},
        ...(permissions?{body:JSON.stringify({permissions})}:{})});
      return r.ok?{data:await r.json()}:{status:'HTTP_'+r.status};
    } catch {
      return {status:'UNVERIFIED_REQUEST'};
    }
  };
  async function perms(url,token,names) {
    const r=await call(url,token,names);
    if(r.status) return {status:r.status,unverified:names};
    if(!r.data || (r.data.permissions!==undefined && !Array.isArray(r.data.permissions))) return {status:'UNVERIFIED_RESPONSE',unverified:names};
    const accepted=names.filter(p=>(r.data.permissions||[]).includes(p));
    return {status:accepted.length===names.length?'GRANTED':'MISSING',reportedGranted:accepted,notReported:names.filter(p=>!accepted.includes(p))};
  }
  const st=env.READINESS_HOSTING_TOKEN, pt=env.READINESS_PRACTICE_TOKEN;
  const results=await Promise.all([
    perms(pm,st,hostingPerms), perms(pm,pt,functionPerms),
    perms(iam(expectedRuntime),pt,['iam.serviceAccounts.actAs']),
    perms(iam(expectedBuilder),pt,['iam.serviceAccounts.actAs']),
    call('https://cloudfunctions.googleapis.com/v2/'+reference+'?fields=name,environment,state,buildConfig(serviceAccount),serviceConfig(service,serviceAccountEmail)',st),
    perms(pm,st,['run.services.setIamPolicy'])
  ]);
  const [hosting,create,runAs,buildAs,ref,hostingTransport]=results;
  const f=ref.data;
  const allowedServices=[project,'991554514268'].map(id=>'projects/'+id+'/locations/'+region+'/services/getathleteskillssummary');
  const observedService=f?.serviceConfig?.service;
  const runtimeMatches=f?.serviceConfig?.serviceAccountEmail===expectedRuntime;
  const builderMatches=f?.buildConfig?.serviceAccount==='projects/'+project+'/serviceAccounts/'+expectedBuilder;
  let precedent={status:ref.status||'UNVERIFIED_REFERENCE',runtimeMatches,builderMatches};
  if(f?.name===reference && f.state==='ACTIVE' && f.environment==='GEN_2' && allowedServices.includes(observedService)) {
    const r=await call('https://run.googleapis.com/v2/'+observedService+'?fields=name,invokerIamDisabled,ingress',st);
    if(allowedServices.includes(r.data?.name) && typeof r.data.invokerIamDisabled==='boolean') {
      precedent={status:'OBSERVED_REFERENCE_ONLY',runtimeMatches,builderMatches,invokerCheckDisabled:r.data.invokerIamDisabled,ingress:r.data.ingress??null};
    } else precedent.status=r.status||'UNVERIFIED_TRANSPORT';
  }
  const probes=[hosting,create,runAs,buildAs];
  return {result:probes.every(x=>x.status==='GRANTED')&&precedent.status==='OBSERVED_REFERENCE_ONLY'&&runtimeMatches&&builderMatches?
    'PROBES_PASSED_REVIEW_STILL_REQUIRED':'REVIEW_BLOCKED_OR_INCOMPLETE',
    project,source:env.GITHUB_SHA,hostingProjectPermissions:hosting,functionProjectPermissions:create,
    hostingIdentityProjectTransportPermission:hostingTransport,
    practiceRuntimeActAs:runAs,practiceBuilderActAs:buildAs,precedent,
    qualified:false,unverified:['new callable transport','new callable runtime data access','signed-in Youth and Teen checks']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await probe(process.env))); }
  catch(e) { console.error('STOP: '+e.message); process.exitCode=1; }
}
