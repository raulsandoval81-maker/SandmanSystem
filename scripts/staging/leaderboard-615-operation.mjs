import {pathToFileURL} from 'node:url';

const project='sandman-combat-staging';
const region='us-central1';
const repo='raulsandoval81-maker/SandmanSystem';
const target='getAthleteLeaderboard';
const operationId='operation-1796675294099-6621110ae78f4-ae896b1c-5605dba3';
const parent='projects/'+project+'/locations/'+region;
const origin='https://cloudfunctions.googleapis.com/v2/';
const op=parent+'/operations/'+operationId;
const repairId='operation-1796677543232-6621196bd8289-76aa5c3b-1d00b72e';
const repairResource=parent+'/operations/'+repairId;
const runtimeIdentity='sandman-billing-runtime@'+project+'.iam.gserviceaccount.com';
const buildIdentity='projects/'+project+'/serviceAccounts/sandman-practice-build@'+project+'.iam.gserviceaccount.com';
const safeEnum=(v,choices)=>choices.includes(v)?v:v==null?'MISSING':'OTHER';

export function compareReleaseChecks(row) {
  const build=row.buildConfig??{}, svc=row.serviceConfig??{};
  const check=(field,v,expected,observed)=>({field,match:v===expected,observed:v===expected?expected:observed});
  const validName=equivalent(row.name,'functions',target);
  const identityType=email=>{
    if(email==='889326401061-compute@developer.gserviceaccount.com')return 'PRODUCTION_IDENTITY';
    if(email==='991554514268-compute@developer.gserviceaccount.com')return 'STAGING_DEFAULT_COMPUTE';
    if(typeof email==='string'&&email.endsWith('@'+project+'.iam.gserviceaccount.com'))return 'OTHER_STAGING_ACCOUNT';
    return email?'OTHER_ACCOUNT':'MISSING';
  };
  return {
    checks:[
      check('resource_name_exact',row.name,func,validName?'STAGING_PROJECT_NUMBER_ALIAS':row.name?'OTHER':'MISSING'),
      check('state_active',row.state,'ACTIVE',safeEnum(row.state,['DEPLOYING','FAILED','UNKNOWN','DELETING'])),
      check('generation',row.environment,'GEN_2',safeEnum(row.environment,['GEN_1','ENVIRONMENT_UNSPECIFIED'])),
      check('entry_point',build.entryPoint,target,build.entryPoint?'OTHER':'MISSING'),
      check('node_runtime',build.runtime,'nodejs22',safeEnum(build.runtime,['nodejs18','nodejs20','nodejs24'])),
      check('runtime_account',svc.serviceAccountEmail,runtimeIdentity,identityType(svc.serviceAccountEmail)),
      {field:'no_runtime_secrets',match:!svc.secretEnvironmentVariables||svc.secretEnvironmentVariables.length===0,
        observed:svc.secretEnvironmentVariables?.length?'CONFIGURED':'NONE'},
    ],
    buildAccountMatches:build.serviceAccount===buildIdentity,
    releaseLabelMatches:row.labels?.['sandman-release']==='leaderboard-1092',
    cloudRunResourceMatches:equivalent(svc.service,'services','getathleteleaderboard'),
    sourceGenerationPresent:/^[0-9]+$/.test(String(build.sourceProvenance?.resolvedStorageSource?.generation||'')),
  };
}
const func=parent+'/functions/'+target;
const run=parent+'/services/getathleteleaderboard';
const equivalent=(name,type,leaf)=>[project,'991554514268'].some(p=>name==='projects/'+p+'/locations/'+region+'/'+type+'/'+leaf);
const shape=msg=>{
  const f=String(msg||'');
  if(/health[ -]?check|failed to (start|listen)|container failed|PORT=8080/i.test(f))return 'CONTAINER_STARTUP';
  if(/permission|not authorized|does not have access|denied/i.test(f))return 'PERMISSION_OR_ACCESS';
  if(/quota|resource exhausted/i.test(f))return 'QUOTA';
  if(/build|npm|package|artifact registry/i.test(f))return 'BUILD_OR_PACKAGE';
  if(/already exists/i.test(f))return 'ALREADY_EXISTS';
  if(/invalid|unsupported/i.test(f))return 'INVALID_CONFIGURATION';
  return 'UNCLASSIFIED';
};

const logFilter=[
  'resource.type="cloud_run_revision"',
  'resource.labels.service_name="getathleteleaderboard"',
  'resource.labels.location="us-central1"',
  'timestamp>="2026-12-07T20:28:13Z"',
  'timestamp<="2026-12-07T20:29:15Z"',
  '(severity>=ERROR OR log_id("run.googleapis.com/stderr"))',
].join(' AND ');

function classifyStartup(entry) {
  const line=[entry?.textPayload,entry?.jsonPayload?.message,entry?.jsonPayload?.error,entry?.jsonPayload?.stack,
      entry?.protoPayload?.status?.message].filter(x=>typeof x==='string').join('\n');
  if(/staging project required|staging project mismatch/i.test(line))return 'STAGING_PROJECT_GUARD';
  if(/cannot find module|cannot find package|module_not_found|err_module_not_found/i.test(line))return 'DEPENDENCY_MISSING';
  if(/function .* is not defined|not a function|function .* not found|could not load the function/i.test(line))return 'FUNCTION_ENTRY_LOAD';
  if(/unexpected token|require is not defined|err_require_esm|syntaxerror/i.test(line))return 'NODE_MODULE_FORMAT';
  if(/permission denied|permission_denied|not authorized/i.test(line))return 'PERMISSION_OR_ACCESS';
  if(/failed to (start|listen)|startup tcp probe|health.check/i.test(line))return 'CONTAINER_HEALTH_CHECK';
  return null;
}

export async function inspect(env,fetcher=fetch) {
  if(env.GITHUB_WORKFLOW_REF!==repo+'/.github/workflows/staging-exact-sha-release.yml@refs/heads/main'||
    env.GITHUB_REPOSITORY!==repo||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
    env.GITHUB_RUN_ATTEMPT!=='1'||env.CONFIRM_PROJECT!==project||env.ATHLETE_OS_ACTION!=='athlete-os-compare-readonly'||
    env.ATHLETE_OS_RELEASE_ID!=='leaderboard-ready'||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||'')||
    env.GITHUB_SHA!==env.ATHLETE_OS_SOURCE||
    !env.LB615_PRACTICE_TOKEN||!env.LB615_HOST_TOKEN) throw Error('Wrong read-only staging scope');
  const get=async (url,token)=>{
    try{
      const r=await fetcher(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{Authorization:'Bearer '+token}});
      const json=await r.json().catch(()=>null);
      if(r.status===404&&json?.error?.status==='NOT_FOUND')return {status:'ABSENT'};
      if(!r.ok)return {status:'HTTP_'+r.status};
      return json&&typeof json==='object'?{status:'READ',json}:{status:'UNVERIFIED_RESPONSE'};
    }catch{return {status:'UNVERIFIED_REQUEST'};}
  };
  const [o,f,s,repair]=await Promise.all([
    get(origin+op,env.LB615_PRACTICE_TOKEN),
    get(origin+func+'?fields=name,state,environment,buildConfig(runtime,entryPoint,serviceAccount,build,sourceProvenance(resolvedStorageSource(generation))),serviceConfig(service,revision,serviceAccountEmail,secretEnvironmentVariables(key)),labels',env.LB615_HOST_TOKEN),
    get('https://run.googleapis.com/v2/'+run+'?fields=name,invokerIamDisabled,ingress,latestReadyRevision,terminalCondition(state)',env.LB615_HOST_TOKEN),
    get(origin+repairResource,env.LB615_PRACTICE_TOKEN)
  ]);
  const operation={status:o.status};
  const endpoint={status:f.status};
  const transport={status:s.status};
  if(o.status==='READ'){
    const row=o.json;
    if(!equivalent(row.name,'operations',operationId))operation.status='SCOPE_MISMATCH';
    else{
      operation.status=row.done===true?(row.error?'FAILED':'COMPLETED'):'IN_PROGRESS';
      if(row.error){
        operation.errorCode=Number.isSafeInteger(row.error.code)?row.error.code:null;
        operation.errorCategory=shape(row.error.message);
        operation.errorReasons=(Array.isArray(row.error.details)?row.error.details:[])
          .map(x=>x?.reason).filter(x=>typeof x==='string'&&/^[A-Z_]{3,80}$/.test(x)).slice(0,6);
      }
      operation.targetMatches=equivalent(row.response?.name,'functions',target);
      if(operation.status==='COMPLETED'&&!operation.targetMatches)operation.status='COMPLETED_UNVERIFIED_TARGET';
      operation.metadataStages=(Array.isArray(row.metadata?.stages)?row.metadata.stages:[])
       .filter(x=>/^[A-Z_]{3,40}$/.test(x?.name||'')&&/^[A-Z_]{3,40}$/.test(x?.state||''))
       .map(x=>({name:x.name,state:x.state,category:shape(x.message)})).slice(0,12);
    }
  }
  if(f.status==='READ'){
    const row=f.json;
    if(!equivalent(row.name,'functions',target))endpoint.status='SCOPE_MISMATCH';
    else{
      endpoint.status='PRESENT';
      endpoint.state=/^[A-Z_]{3,45}$/.test(row.state||'')?row.state:null;
      endpoint.pinnedRelease=row.labels?.['sandman-release']==='leaderboard-1092';
      endpoint.configMatches=row.environment==='GEN_2'&&row.buildConfig?.runtime==='nodejs22'&&row.buildConfig?.entryPoint===target&&
       row.serviceConfig?.serviceAccountEmail==='sandman-billing-runtime@'+project+'.iam.gserviceaccount.com';
      const build=row.buildConfig?.build;
      if(/^projects\/(?:sandman-combat-staging|991554514268)\/locations\/us-central1\/builds\/[a-f0-9-]{30,40}$/.test(build||'')){
        endpoint.buildResource=build;
        const br=await get('https://cloudbuild.googleapis.com/v1/'+build,env.LB615_HOST_TOKEN);
        endpoint.buildRead=br.status;
        if(br.status==='READ'){
          endpoint.buildStatus=/^[A-Z_]{3,35}$/.test(br.json.status||'')?br.json.status:null;
          endpoint.buildFailureCategory=shape(br.json.failureInfo?.detail);
        }
      }
    }
  }
  if(s.status==='READ'){
    if(!equivalent(s.json.name,'services','getathleteleaderboard'))transport.status='SCOPE_MISMATCH';
    else{
      transport.status='PRESENT';
      transport.applicationAuthTransport=s.json.invokerIamDisabled===true;
      transport.state=/^[A-Z_]{3,45}$/.test(s.json.terminalCondition?.state||'')?s.json.terminalCondition.state:null;
    }
  }
  const postRepair={operation:repair.status,endpoint: f.status==='READ'&&equivalent(f.json.name,'functions',target)?compareReleaseChecks(f.json):null};
  if(repair.status==='READ'){
    const r=repair.json;
    if(!equivalent(r.name,'operations',repairId))postRepair.operation='SCOPE_MISMATCH';
    else if(r.done!==true)postRepair.operation='IN_PROGRESS';
    else if(r.error)postRepair.operation='FAILED';
    else if(!equivalent(r.response?.name,'functions',target))postRepair.operation='COMPLETED_UNVERIFIED_TARGET';
    else{
      postRepair.operation='COMPLETED';
      postRepair.operationResponse=compareReleaseChecks(r.response);
    }
  }
  let startup={status:'UNVERIFIED_REQUEST'};
  // entries:list uses POST to transmit the read filter; it cannot write log entries.
  try{
    const r=await fetcher('https://logging.googleapis.com/v2/entries:list',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+env.LB615_HOST_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify({resourceNames:['projects/'+project],filter:logFilter,orderBy:'timestamp asc',pageSize:100})
    });
    if(!r.ok)startup={status:'HTTP_'+r.status};
    else {
      const rows=await r.json();
      const entries=Array.isArray(rows.entries)?rows.entries:[];
      startup={status:entries.length?'READ':'NO_ENTRIES',count:entries.length,
        truncated:Boolean(rows.nextPageToken),
        causes:[...new Set(entries.map(classifyStartup).filter(Boolean))]};
    }
  }catch{}
  return {result:'READ_ONLY_RUN_615_DIAGNOSTIC',project,operation,endpoint,transport,startup,postRepair,
    reconcileBeforeRetry:operation.status!=='FAILED'||endpoint.status!=='ABSENT'||transport.status!=='ABSENT'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await inspect(process.env)));}
  catch(e){console.error('STOP_NO_RETRY: '+e.message);process.exitCode=1;}
}
