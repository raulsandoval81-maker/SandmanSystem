"""Exactly two new, isolated synthetic Youth staging records; existing Auth only."""
import base64,json,os,re,time
from urllib.parse import urlencode
from urllib.request import Request
from urllib.error import HTTPError

IDS=('F8_STAGING_YOUTH1587_OWNER','F8_STAGING_YOUTH1587_UNRELATED')
PROJECT='sandman-combat-staging'
PREFIX='projects/'+PROJECT+'/databases/(default)/documents/'
COMMIT='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents:commit'
LEGACY=('staging-athlete-beginner','staging-athlete-intermediate')
ROLES=('admin','coach','athlete','parent')

def need(ok,reason):
    if not ok:raise RuntimeError(reason)

def manifest(env):
    try:cfg=json.loads(env['P0_STAGING_FIXTURES']);roles=cfg['roles'];password=env['P0_STAGING_PASSWORD']
    except (ValueError,KeyError,TypeError):raise RuntimeError('Protected P0 manifest unavailable') from None
    need((cfg.get('ownAthlete'),cfg.get('otherAthlete'))==LEGACY,'Legacy fixture manifest changed since #99')
    need(len(password)>=12,'Protected fixture password unavailable')
    for role in ROLES:
        row=roles[role]
        need(re.fullmatch(r'staging-[A-Za-z0-9_-]+',row['uid']) and re.fullmatch(r'[^@\s]+@example\.(?:com|org|net|invalid)',row['email']),'Non-synthetic fixture identity')
    need(len({roles[k]['uid'] for k in ROLES})==4 and roles['athlete']['uid']==LEGACY[0],'Unexpected role identity linkage')
    return roles,password

def fields(r,path,token):
    return r.fields(r.json_get(r.DOCS+path,token))
def flag(d,key):return d.get(key,{}).get('booleanValue') is True
def string(d,key):return d.get(key,{}).get('stringValue')
def synthetic_identity_claims(token,uid):
    try:
        part=token.split('.')[1]
        claims=json.loads(base64.urlsafe_b64decode(part+'='*((-len(part))%4)))
    except Exception:raise RuntimeError('Invalid staging identity token') from None
    need(claims.get('aud')==PROJECT and claims.get('iss')=='https://securetoken.google.com/'+PROJECT and claims.get('sub')==uid and claims.get('synthetic') is True and claims.get('environment')=='staging' and claims.get('exp',0)>time.time(),'Synthetic staging claims unverified')

def profiles(roles):
    # Independent second owner uses the pre-existing, separately signed-in
    # synthetic parent account. No new guardian link or staff grant is created.
    return {id:{'synthetic':True,'syntheticDataOnly':True,'testOnly':True,
                'syntheticFixture':'youth-preview-1587-99','authUid':roles[role]['uid'],
                'displayName':name,'profileType':'youth','journey':'Z2H',
                'discipline':'wrestling','tier':'T0','curriculumTier':'T0',
                'locationId':'santa-ynez-valley'}
            for id,role,name in zip(IDS,('athlete','parent'),('Synthetic Youth Preview Owner','Synthetic Youth Preview Unrelated'))}

def firestore_fields(profile):
    return {k:{'booleanValue':v} if isinstance(v,bool) else {'stringValue':v} for k,v in profile.items()}

def plan(r,post_json,publisher,config):
    need(r.PROJECT==PROJECT and config.get('projectId')==PROJECT,'Wrong staging project')
    roles,password=manifest(os.environ)
    for role in ('coach','admin'):
        data=fields(r,'staff/'+roles[role]['uid'],publisher)
        need(flag(data,'synthetic') and string(data,'role')==role and string(data,'status')=='active','Synthetic staff proof failed: '+role)
        if role=='coach':
            locations=set()
            for key in ('locationId','locationIds','locations'):
                val=data.get(key,{})
                for item in [val]+val.get('arrayValue',{}).get('values',[]):
                    if 'stringValue' in item:locations.add(item['stringValue'])
            need('santa-ynez-valley' in locations,'Coach fixture location mismatch')
    own=fields(r,'athletes/'+LEGACY[0],publisher)
    other=fields(r,'athletes/'+LEGACY[1],publisher)
    need(flag(own,'synthetic') and flag(other,'synthetic') and string(own,'authUid') in (None,roles['athlete']['uid']),'Legacy synthetic athlete proof failed')
    parent=fields(r,'parents/'+roles['parent']['uid'],publisher)
    need(flag(parent,'synthetic') and string(parent,'uid')==roles['parent']['uid'] and string(parent,'status')=='active','Existing synthetic independent account proof failed')
    need(r.get(r.DOCS+'staff/'+roles['athlete']['uid'],publisher)[0]==404,'Athlete fixture staff role not absent')
    tokens={}
    for role in ROLES:
        entry=roles[role]
        status,out=post_json('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?'+urlencode({'key':config['apiKey']}),{'email':entry['email'],'password':password,'returnSecureToken':True})
        need(status==200 and out.get('localId')==entry['uid'],'Synthetic sign-in failed: '+role)
        token=out['idToken'];synthetic_identity_claims(token,entry['uid'])
        tokens['other_owner' if role=='parent' else role]=token
    docs=profiles(roles)
    # No replacement/overwrite: both IDs must not exist.
    assert_absent(r,publisher)
    return tokens,docs

def assert_absent(r,publisher):
    for id in IDS:need(r.get(r.DOCS+'athletes/'+id,publisher)[0]==404,'F8 fixture target not absent')

def body(docs):
    need(set(docs)==set(IDS),'Wrong fixture write paths')
    for id,p in docs.items():
        need(p.get('synthetic') is True and p.get('syntheticDataOnly') is True and p.get('testOnly') is True and p.get('syntheticFixture')=='youth-preview-1587-99' and re.fullmatch(r'staging-[A-Za-z0-9_-]+',p.get('authUid','')),'Unsafe synthetic fixture')
    # Re-derive exact allowed schema; no arbitrary attributes or real identity fields.
    expected=profiles({'athlete':{'uid':docs[IDS[0]]['authUid']},'parent':{'uid':docs[IDS[1]]['authUid']}})
    need(docs==expected and docs[IDS[0]]['authUid']!=docs[IDS[1]]['authUid'],'Unexpected fixture fields or ownership')
    return {'writes':[{'update':{'name':PREFIX+'athletes/'+id,'fields':firestore_fields(docs[id])},'currentDocument':{'exists':False}} for id in IDS]}

def verify_existing(r,publisher,docs):
    for id in IDS:
        data=fields(r,'athletes/'+id,publisher)
        need(data==firestore_fields(docs[id]),'Synthetic fixture read-back differs')

def create(r,publisher,docs,guard,log):
    guard(os.environ)
    need(r.PROJECT==PROJECT,'Wrong Firestore target')
    payload=body(docs);assert_absent(r,publisher)
    log('SYNTHETIC_FIXTURE_COMMIT_REQUESTED',count=2,productionTouched=False)
    # Atomic create-only commit. No PATCH, deletes, real records or Auth writes.
    req=Request(COMMIT,data=json.dumps(payload).encode(),headers={'Authorization':'Bearer '+publisher,'Content-Type':'application/json'},method='POST')
    try:
        with r.OPENER.open(req,timeout=45) as res:
            need(res.status==200,'Synthetic fixture commit not confirmed')
            result=json.loads(res.read())
    except HTTPError as error:raise RuntimeError('Synthetic fixture commit rejected: '+str(error.code)) from None
    need(len(result.get('writeResults',[]))==2,'Synthetic fixture commit outcome unverified')
    verify_existing(r,publisher,docs)
    log('PASS_TWO_SYNTHETIC_FIXTURES_CREATED',recordsWritten=2,productionTouched=False)
