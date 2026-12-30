"""Protected staging scope check. No safety profile, facility record or athlete reads."""
import base64
from release import PROJECT, ORIGIN, PINS, Path, HTTPError, Request, opener, os, sha, require, json, re, urlencode

def request(url,data=None,token=None):
    headers={'Referer':ORIGIN+'/', 'Content-Type':'application/json'}
    if token:
        headers['Authorization']='Bearer '+token
    try:
        with opener.open(Request(url,headers=headers,data=json.dumps(data).encode() if data else None),timeout=25) as r:
            return r.status,json.load(r)
    except HTTPError as exc:
        return exc.code,json.load(exc)

def check():
    path='/assets/js/runtime-environment.js'
    raw=Path(os.environ['PREVIEW']+path).read_bytes()
    require(sha(raw)==PINS['staging'][path],'Runtime drift')
    cfg=json.loads(re.search(r'Object\.freeze\((\{[\s\S]+?\})\)',raw.decode()).group(1))
    require(cfg['projectId']==PROJECT,'Wrong project')
    roles=json.loads(os.environ['P0_STAGING_FIXTURES'])['roles']
    password=os.environ['P0_STAGING_PASSWORD']
    require(len(password)>=12,'Fixture unavailable')
    endpoint='https://us-central1-'+PROJECT+'.cloudfunctions.net/facilitySafety'
    body={'data':{'action':'locations'}}
    code,res=request(endpoint,body)
    require(code==401 and res['error']['status']=='UNAUTHENTICATED','Missing signed-out denial')
    for role in ('coach','outsider','athlete'):
        fixture=roles[role] if role!='outsider' else dict(uid='staging-outsider-coach',email='coach.outsider@example.invalid')
        uid=fixture['uid']
        require(re.fullmatch('staging-[a-zA-Z0-9_-]+',uid) and re.fullmatch(r'[-+.\w]+@example\.(com|org|net|invalid)',fixture['email']),'Fixture mismatch')
        if role=='coach':
            require(uid=='staging-coach-wrestling','Unknown Coach')
        code,res=request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?'+urlencode({'key':cfg['apiKey']}),
                         dict(email=fixture['email'],password=password,returnSecureToken=True))
        require(code==200 and res['localId']==uid,'Sign-in failed')
        token=res['idToken']
        claims=json.loads(base64.urlsafe_b64decode(token.split('.')[1]+'==='))
        require(claims['sub']==uid and claims['synthetic'] is True and claims['environment']=='staging'
                and claims['aud']==PROJECT and claims['iss']=='https://securetoken.google.com/'+PROJECT,'Wrong claims')
        code,res=request(endpoint,body,token)
        if role=='athlete':
            require(code==403 and res['error']['status']=='PERMISSION_DENIED','Nonstaff not denied')
            continue
        require(code==200 and res['result']['canEdit'] is False,'Unexpected facility access')
        actual={v['id'] for v in res['result']['locations']}
        code,staff=request('https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents/staff/'+uid,token=token)
        fields=staff['fields']
        require(code==200 and fields['synthetic']['booleanValue'] is True and fields['role']['stringValue']=='coach'
                and fields['status']['stringValue']=='active','Wrong staff')
        assigned=set()
        for field in ('locationIds','locations','locationId'):
            value=fields.get(field,{})
            for item in [value]+value.get('arrayValue',{}).get('values',[]):
                if 'stringValue' in item:
                    assigned.add(item['stringValue'])
        require(actual<=assigned and ('santa-ynez-valley' in actual)==(role=='coach')
                and ('santa-ynez-valley' in assigned)==(role=='coach'),'Scope mismatch')
    print('PASS synthetic Coach scope, outsider exclusion, signed-out and nonstaff denial')

if __name__=='__main__':
    try:
        check()
    except Exception:
        raise SystemExit('STOP staging synthetic account, sign-in or approved location proof unavailable') from None
