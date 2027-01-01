"""Verify the one fluctuating unrelated Function separately from 83 exact entries."""
import copy, json, re
from datetime import datetime, timezone
from urllib.request import Request
from urllib.error import HTTPError

P='sandman-combat-staging'
NUMBER='991554514268'
REGION='projects/'+P+'/locations/us-central1'
NAME='recordEnrollmentIntakeInvite'
FUNCTION=REGION+'/functions/'+NAME
SERVICE=REGION+'/services/recordenrollmentintakeinvite'
NUMERIC_SERVICE='projects/'+NUMBER+'/locations/us-central1/services/recordenrollmentintakeinvite'
REVISION='recordenrollmentintakeinvite-00001-cuj'
UPDATE='2026-11-04T03:33:15.642068+00:00'
FUNCTION_URL='https://cloudfunctions.googleapis.com/v2/'+FUNCTION
SERVICE_URL='https://run.googleapis.com/v2/'+SERVICE
FUNCTION_IAM=FUNCTION_URL+':getIamPolicy?options.requestedPolicyVersion=3'
SERVICE_IAM=SERVICE_URL+':getIamPolicy?options.requestedPolicyVersion=3'

def need(ok,reason):
    if not ok:raise RuntimeError(reason)

def timestamp(value):
    try:return datetime.fromisoformat(value.replace('Z','+00:00')).astimezone(timezone.utc).isoformat()
    except (ValueError,TypeError,AttributeError):return None

def identity(row):
    config=row.get('serviceConfig',{});build=row.get('buildConfig',{})
    need(row.get('name')==FUNCTION and row.get('state')=='ACTIVE' and row.get('environment')=='GEN_2'
         and timestamp(row.get('updateTime'))==UPDATE and config.get('revision')==REVISION
         and config.get('service') in (SERVICE,NUMERIC_SERVICE) and build.get('runtime')=='nodejs22',
         'Enrollment Function deployment identity differs from #99')
    return {'name':FUNCTION,'revision':REVISION,'updatedAt':UPDATE,'runtime':'nodejs22'}

def source(row):
    value=row.get('buildConfig',{}).get('sourceProvenance',{}).get('resolvedStorageSource',{})
    need(value.get('bucket')=='gcf-v2-sources-'+NUMBER+'-us-central1'
         and re.fullmatch(r'[A-Za-z0-9_./-]+',str(value.get('object','')))
         and '..' not in value['object'].split('/') and str(value.get('generation','')).isdigit(),
         'Enrollment Function immutable staging source unverified')
    return {k:str(value[k]) for k in ('bucket','object','generation')}

def sort_unique(rows,key):
    need(isinstance(rows,list) and all(isinstance(v,dict) and isinstance(v.get(key),str) for v in rows),
         'Unreadable unordered configuration collection')
    need(len({v[key] for v in rows})==len(rows),'Duplicate unordered configuration key')
    return sorted(rows,key=lambda v:v[key])

def unordered_filters(row):
    # Eventarc filters are a conjunction. As in Emergency preflight, keep
    # duplicates, unknown shapes and unsupported operators order-sensitive.
    trigger=row.get('eventTrigger')
    filters=trigger.get('eventFilters') if isinstance(trigger,dict) else None
    return (row.get('environment')=='GEN_2' and isinstance(filters,list) and len(filters)>1
            and all(isinstance(f,dict) and {'attribute','value'}<=f.keys()<={'attribute','value','operator'}
                    and all(isinstance(v,str) for v in f.values()) and f['attribute']
                    and f.get('operator','') in ('','match-path-pattern') for f in filters)
            and len({f['attribute'] for f in filters})==len(filters))

def function_configuration(row):
    # Retain full function configuration, including all environment values,
    # source provenance, resource settings and deployment identity, in memory.

    result=copy.deepcopy(row)
    if unordered_filters(result):
        result['eventTrigger']['eventFilters'].sort(key=lambda f:f['attribute'])
    svc=result.get('serviceConfig',{})
    if 'secretEnvironmentVariables' in svc:
        svc['secretEnvironmentVariables']=sort_unique(svc['secretEnvironmentVariables'],'key')
    if 'secretVolumes' in svc:
        volumes=sort_unique(svc['secretVolumes'],'mountPath')
        for volume in volumes:
            if 'versions' in volume:volume['versions']=sort_unique(volume['versions'],'path')
        svc['secretVolumes']=volumes
    if 'stateMessages' in result:
        need(isinstance(result['stateMessages'],list),'Invalid state messages')
        result['stateMessages']=sorted(result['stateMessages'],key=lambda v:json.dumps(v,sort_keys=True))
    return result

def run_configuration(row):
    need(row.get('name') in (SERVICE,NUMERIC_SERVICE)
         and str(row.get('latestReadyRevision','')).rsplit('/',1)[-1]==REVISION
         and row.get('reconciling') is not True
         and isinstance(row.get('template'),dict),'Enrollment Cloud Run revision/configuration unverified')
    need(row.get('terminalCondition',{}).get('state','CONDITION_SUCCEEDED')=='CONDITION_SUCCEEDED','Enrollment Cloud Run service unhealthy')
    # Cloud Run condition messages and transition times are operational status,
    # not desired configuration. Keep every other field (including complete
    # template, traffic, etag, generation, update and revision identity).
    result=copy.deepcopy(row)
    result.pop('conditions',None);result.pop('terminalCondition',None)
    return result

def iam_configuration(row):
    need(isinstance(row,dict) and isinstance(row.get('bindings',[]),list),'IAM policy unreadable')
    result=copy.deepcopy(row)
    bindings=result.get('bindings',[])
    for binding in bindings:
        need(isinstance(binding.get('role'),str) and isinstance(binding.get('members'),list),'Invalid IAM binding')
        binding['members']=sorted(binding['members'])
    if 'bindings' in result:result['bindings']=sorted(bindings,key=lambda v:json.dumps(v,sort_keys=True))
    # Policy version, conditions, audit configs, and etag remain covered.
    return result

def exact_get(r,url,tokens):
    need(r.PROJECT==P and url in {FUNCTION_URL,SERVICE_URL,FUNCTION_IAM,SERVICE_IAM},'Out-of-scope baseline read')
    for token in tokens:
        need(bool(token),'Missing staging read token')
        try:
            with r.OPENER.open(Request(url,headers={'Authorization':'Bearer '+token,'Cache-Control':'no-cache'},method='GET'),timeout=45) as raw:
                need(raw.status==200,'Enrollment baseline read failed')
                return json.loads(raw.read())
        except HTTPError as error:
            if error.code not in (401,403):raise RuntimeError('Enrollment baseline read failed: '+str(error.code)) from None
    raise RuntimeError('Enrollment Function or service IAM/configuration read not authorized')

def capture(r,listed,function_token,publisher):
    id=identity(listed)
    direct=exact_get(r,FUNCTION_URL,(function_token,publisher))
    need(identity(direct)==id,'Enrollment Function list/direct identity differs')
    immutable=source(direct)
    # List and direct source provenance must refer to the same immutable
    # storage generation; list ordering itself is not a release baseline.
    need(source(listed)==immutable,'Enrollment Functions list/direct source differs')
    run=exact_get(r,SERVICE_URL,(publisher,function_token))
    function_iam=exact_get(r,FUNCTION_IAM,(function_token,publisher))
    run_iam=exact_get(r,SERVICE_IAM,(publisher,function_token))
    return {'identity':id,'sourceDigest':r.digest(immutable),
            'functionConfigurationDigest':r.digest(function_configuration(direct)),
            'runConfigurationDigest':r.digest(run_configuration(run)),
            'functionIamDigest':r.digest(iam_configuration(function_iam)),
            'runIamDigest':r.digest(iam_configuration(run_iam))}

class Proof:
    def __init__(self,r,function_token,publisher):
        self.r=r;self.function_token=function_token;self.publisher=publisher;self.baseline=None
    def verify(self,listed):
        observed=capture(self.r,listed,self.function_token,self.publisher)
        if self.baseline is None:self.baseline=observed
        else:
            changes=sorted(k for k in self.baseline if self.baseline[k]!=observed[k])
            need(not changes,'Enrollment deployment/IAM changed: '+','.join(changes))
        return observed
