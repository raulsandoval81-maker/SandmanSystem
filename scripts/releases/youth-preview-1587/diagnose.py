"""Read-only, redacted qualification evidence for #97/#98. No cloud resource writes."""
import base64, json, os, re
from datetime import datetime, timezone

OLD_COUNT=84
OLD_DIGEST='36ea231a712f2bf7e3fbc3a9cfb49e9bdb290da2d05c78ed3077842aaf1776be'
# Run #97 completed approximately 16:52 UTC; only updates after its read are candidates.
INSPECTED_AFTER=datetime.fromisoformat('2027-01-01T16:51:00+00:00')
ID_PATTERN=r'(?:staging-[A-Za-z0-9_-]+|F8_STAGING_[A-Z0-9_]+)'
F8_PATTERN=r'F8_STAGING_[A-Z0-9_]+'

def safe_stamp(value):
    if not isinstance(value,str):return None
    try:return datetime.fromisoformat(value.replace('Z','+00:00')).astimezone(timezone.utc).isoformat()
    except (ValueError,OverflowError):return None

def functions(r,initial,deployer):
    # Re-read once to distinguish stable inventory from during-inspection changes.
    latest={}
    for entry in r.list_pages(r.CF+r.REGION+'/functions',deployer,'functions'):
        key=entry['name'];r.need(key.startswith(r.REGION+'/functions/') and key not in latest,'Unverified Functions inventory')
        latest[key]=entry
    summaries={}
    for key,entry in sorted(latest.items()):
        service=entry.get('serviceConfig',{});build=entry.get('buildConfig',{})
        revision=service.get('revision','')
        summaries[key.rsplit('/',1)[-1]]={
            'digest':r.digest(entry),
            'updatedAt':safe_stamp(entry.get('updateTime')),
            'state':entry.get('state') if entry.get('state') in ('ACTIVE','FAILED','DEPLOYING','DELETING','UNKNOWN','STATE_UNSPECIFIED') else 'other',
            'runtime':build.get('runtime') if re.fullmatch(r'[a-z0-9]+',str(build.get('runtime',''))) else None,
            'revision':revision if re.fullmatch(r'[a-z0-9-]+',revision) else None,
        }
    current=r.digest(latest)
    changed_during_read=sorted(k.rsplit('/',1)[-1] for k in initial.keys()|latest.keys() if initial.get(k)!=latest.get(k))
    recently_updated=[name for name,s in summaries.items() if s['updatedAt'] and datetime.fromisoformat(s['updatedAt'])>=INSPECTED_AFTER]
    return {'priorCount':OLD_COUNT,'priorAggregateDigest':OLD_DIGEST,'currentCount':len(latest),
            'currentDigest':current,'matchesPrior':len(latest)==OLD_COUNT and current==OLD_DIGEST,
            'stableAcrossReads':not changed_during_read,'changedDuringRead':changed_during_read,
            'updatedSincePriorInspectionCandidates':recently_updated,
            'priorPerFunctionDigestsAvailable':False,'functions':summaries}

def fixture_manifest(env):
    # Return only categorical outcomes, not IDs, names, emails or secrets.
    try:cfg=json.loads(env.get('P0_STAGING_FIXTURES',''))
    except (ValueError,TypeError):return None,{'manifest':'missing_or_invalid_json','eligible':False}
    if not isinstance(cfg,dict):return None,{'manifest':'invalid_schema','eligible':False}
    roles=cfg.get('roles')
    if not isinstance(roles,dict):return None,{'manifest':'missing_roles','eligible':False}
    statuses={};uids=[]
    for role in ('admin','coach','athlete'):
        obj=roles.get(role)
        good=isinstance(obj,dict) and re.fullmatch(ID_PATTERN,str(obj.get('uid',''))) and re.fullmatch(r'[^@\s]+@example\.(?:com|org|net|invalid)',str(obj.get('email','')))
        statuses[role]='valid_shape' if good else 'invalid_or_missing_identity'
        if good:uids.append(obj['uid'])
    own,other=cfg.get('ownAthlete'),cfg.get('otherAthlete')
    def shape(i):
        if isinstance(i,str) and re.fullmatch(F8_PATTERN,i):return 'F8_staging'
        if isinstance(i,str) and re.fullmatch(r'staging-[A-Za-z0-9_-]+',i):return 'legacy_P0_staging'
        return 'missing_or_unsupported_shape'
    ownshape,othershape=shape(own),shape(other)
    distinct=len(uids)==3 and len(set(uids))==3 and own!=other
    password=len(env.get('P0_STAGING_PASSWORD',''))>=12
    eligible=distinct and password and ownshape==othershape=='F8_staging'
    result={'manifest':'valid_json','roles':statuses,'distinctIdentities':distinct,
            'passwordAvailable':password,'ownerAthleteIdShape':ownshape,'unrelatedAthleteIdShape':othershape,
            'eligible':eligible}
    return cfg,result

def fixture_diagnosis(r,work,publisher):
    cfg,report=fixture_manifest(os.environ)
    if not report['eligible']:
        report['proof']='blocked_manifest';return report
    # Verify existing synthetic records before performing any sign-in, using
    # the same targeted helper exactly once. No fixture values in output.
    import targeted as t
    try:rt=t.runtime_config()
    except Exception:
        report['proof']='blocked_staging_runtime';return report
    try:
        tokens,own,other,profile=t.verified_fixtures(publisher,rt)
    except Exception as error:
        labels={'Wrong synthetic staff role':'staff_role_or_synthetic_flag',
                'No authorized Valley Coach fixture':'coach_location',
                'Non-synthetic athlete':'athlete_synthetic_flag',
                'Wrong synthetic athlete owner':'athlete_ownership',
                'Other athlete not independently owned':'unrelated_ownership',
                'Synthetic sign-in failed: admin':'admin_sign_in','Synthetic sign-in failed: coach':'coach_sign_in',
                'Synthetic sign-in failed: athlete':'athlete_sign_in','Wrong staging token claims':'token_project_or_identity'}
        report['proof']=labels.get(str(error),'protected_record_or_auth_read_unverified')
        return report
    report['proof']='passed_existing_record_proof'
    try:
        for token in tokens.values():
            body=token.split('.')[1]
            claims=json.loads(base64.urlsafe_b64decode(body+'='*((-len(body))%4)))
            if claims.get('synthetic') is not True or claims.get('environment')!='staging':
                report['authProof']='missing_synthetic_auth_claims';return report
        t.expected_policy(work,profile)
        report['authProof']='passed_staging_auth_and_access_fixture'
    except Exception as error:
        report['authProof']='missing_visible_and_locked_wrestling_fixture' if str(error)=='Existing Youth fixture must have visible and locked Wrestling cards' else 'existing_access_fixture_unverified'
    return report
