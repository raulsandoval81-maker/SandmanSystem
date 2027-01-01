"""Targeted staged recovery of #1587 from inspection #97. No production target."""
import base64, gzip, importlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request
from urllib.error import HTTPError
import release as r
import recovery_fixtures as fixtures
import stable_inventory as stable
import inventory

ACTION='youth-preview-1587-stage'
APPROVAL='STAGE_YOUTH_1587_REVIEWED_BASELINE'
INSPECT_APPROVAL='INSPECT_YOUTH_1587_FULL_BASELINE'
NAME=r.NAME
P=r.PROJECT
TARGET=r.REGION+'/functions/'+NAME
CALL=f'https://us-central1-{P}.cloudfunctions.net/{NAME}'
BUILDER=f'sandman-practice-build@{P}.iam.gserviceaccount.com'
RUNTIME=f'sandman-billing-runtime@{P}.iam.gserviceaccount.com'
EXTRA={
 'public/admin/curriculum/index.html',
 'public/assets/js/curriculum-catalog.js',
 'public/coaches/cards/coach-curriculum-workspace.css',
 'public/coaches/cards/coach-discipline-workspace.css',
 'public/assets/data/youth-wrestling-placement-manifest.json',
 'public/coaches/cards/youth/road2champion-placement-index.js',
}
HOSTING=r.PINS['hosting']|{p:r.PINS['deps'][p] for p in EXTRA}
ADDITIONS=r.NEW|{
 'public/admin/curriculum/curriculum.js','public/admin/curriculum/index.html',
 'public/assets/js/curriculum-catalog.js','public/coaches/cards/coach-curriculum-workspace.css',
 'public/coaches/cards/coach-discipline-workspace.css',
}
BASELINE={
 'release':'sites/sandman-combat-staging/releases/1798669234991000',
 'version':'sites/sandman-combat-staging/versions/6162eed6c9191e9b',
 'count':3172,
 'configDigest':'96e4e57f7e04293f078fcc0d826cece69912d0b67352a7fc630eead4d494f645',
 'inventoryDigest':'5291fd46cd3634e0949a099c1363245593c5a4ddc67b5189d8a17914ace8f16a',
}
RULESET='projects/sandman-combat-staging/rulesets/5972a9cc-aeb9-44fd-960c-9f19f2939ce8'
FUNCTION_DIGEST='36ea231a712f2bf7e3fbc3a9cfb49e9bdb290da2d05c78ed3077842aaf1776be'
INVENTORY99=json.loads(Path(__file__).with_name('inventory99.json').read_text())
def verify_inventory(first,second):
    # Cryptographically retain the entire historical pin set, not just
    # its count or a few aggregate strings.
    need(r.sha(Path(__file__).with_name('inventory99.json').read_bytes())==inventory.PIN_SHA,'Wrong #99 pin file')
    return inventory.Proof(r,first,second,INVENTORY99)

ARCHIVE_DIGEST='9c0036a0f7f9081502379aa6bb1d214a53e52c89baaa4ffaad773bc3ab985410'
need=r.need

def guard(env,inspection=False):
    need(env.get('YOUTH_PREVIEW_ACTION')==ACTION,'Targeted staging approval missing')
    approval=env.get('CONFIRM_APP','')
    if inspection:
        need(approval==INSPECT_APPROVAL,'Inspection approval required')
    else:
        need(re.fullmatch(APPROVAL+r':[0-9a-f]{64}',approval),'Reviewed baseline digest required')
    r.guard(env|{'CONFIRM_APP':r.APP,'YOUTH_PREVIEW_ACTION':r.ACTION})
    return None if inspection else approval.split(':')[1]

def verify(work):
    r.verify_bundle(work)
    need(len(HOSTING)==14 and len(ADDITIONS)==8 and ADDITIONS<=HOSTING.keys(),'Invalid overlay scope')
    need(r.sha((work/'source.zip').read_bytes())==ARCHIVE_DIGEST,'Archive differs from #97')
    for p,h in HOSTING.items():need(r.sha((work/p).read_bytes())==h,'Overlay bytes differ: '+p)

def package(work, tree=None, deps=None):
    if tree is None:r.verify_source()
    r.package(work,tree,deps)
    for p in EXTRA:
        dest=work/p;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(r.pinned(p,'deps',tree))
    verify(work)

def overlay(rows,work):
    need(r.digest(rows)==BASELINE['inventoryDigest'] and len(rows)==BASELINE['count'],'Staging inventory drift')
    need({p for p in HOSTING if r.pathof(p) not in rows}==ADDITIONS,'Staging target additions differ')
    result=dict(rows);blobs={}
    for p,h in HOSTING.items():
        raw=(work/p).read_bytes();need(r.sha(raw)==h,'Unpinned overlay bytes')
        blob=gzip.compress(raw,compresslevel=9,mtime=0);key=r.sha(blob)
        result[r.pathof(p)]=key;blobs[key]=blob
    need(len(result)==3180 and set(result)-set(rows)=={r.pathof(p) for p in ADDITIONS},'Unexpected overlay scope')
    need(all(result[p]==v for p,v in rows.items() if p not in {r.pathof(k) for k in HOSTING}),'Unrelated file changed')
    return result,blobs

def current_functions(token):
    rows={}
    for row in r.list_pages(r.CF+r.REGION+'/functions',token,'functions'):
        name=row['name'];need(name.startswith(r.REGION+'/functions/') and name not in rows,'Wrong Function scope');rows[name]=row
    return rows

def function_absent(f,p):
    for url,t in [(r.CF+TARGET,f),('https://cloudfunctions.googleapis.com/v1/'+TARGET,f),(r.RUN,p)]:
        need(r.get(url,t)[0]==404,'Target absent proof failed')

def runtime_config():
    code,raw=r.get(r.ORIGIN+'/staging-environment.json')
    need(code==200 and json.loads(raw).get('projectId')==P and json.loads(raw).get('syntheticDataOnly') is True,'Wrong staging marker')
    code,raw=r.get(r.ORIGIN+'/assets/js/runtime-environment.js')
    need(code==200 and re.search(r'runtimeEnvironment\s*=\s*"staging"',raw.decode()),'Wrong runtime')
    cfg=json.loads(re.search(r'Object\.freeze\((\{[\s\S]*?\})\)',raw.decode()).group(1))
    need(cfg.get('projectId')==P and cfg.get('authDomain')==P+'.firebaseapp.com' and bool(cfg.get('apiKey')),'Wrong staging Firebase config')
    return cfg

def post_json(url,data,token=None):
    # Only authentication against the verified staging app and the single read-only callable.
    need(url==CALL or url.startswith('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='),'Unexpected POST route')
    headers={'Content-Type':'application/json'}
    if token:headers['Authorization']='Bearer '+token
    try:
        with r.OPENER.open(Request(url,data=json.dumps(data).encode(),headers=headers,method='POST'),timeout=45) as res:return res.status,json.loads(res.read())
    except HTTPError as e:
        try:return e.code,json.loads(e.read())
        except Exception:return e.code,{}

def verified_fixtures(publisher,cfg):
    # Existing manifest only. No fixture creation, no mutation, no credentials in receipts.
    r.fixture_proof(publisher)
    roles,own,other=r.fixture_config()
    tokens={}
    for role in ('admin','coach','athlete'):
        entry=roles[role]
        status,out=post_json('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?'+urlencode({'key':cfg['apiKey']}),
            {'email':entry['email'],'password':os.environ['P0_STAGING_PASSWORD'],'returnSecureToken':True})
        need(status==200 and out.get('localId')==entry['uid'],'Synthetic sign-in failed: '+role)
        token=out['idToken'];body=token.split('.')[1];claims=json.loads(base64.urlsafe_b64decode(body+'='*((-len(body))%4)))
        need(claims.get('aud')==P and claims.get('iss')=='https://securetoken.google.com/'+P and claims.get('sub')==entry['uid'] and claims.get('exp',0)>time.time(),'Wrong staging token claims')
        tokens[role]=token
    profile=r.fields(r.json_get(r.DOCS+'athletes/'+own,publisher))
    # Decode exact fixture fields for comparison against the same compiled access policy.
    def decode(value):
        if 'mapValue' in value:return {k:decode(v) for k,v in value['mapValue'].get('fields',{}).items()}
        if 'arrayValue' in value:return [decode(v) for v in value['arrayValue'].get('values',[])]
        for k in ('stringValue','booleanValue','integerValue','doubleValue','nullValue'):
            if k in value:return value[k]
        return None
    return tokens,own,other,{k:decode(v) for k,v in profile.items()}

def expected_policy(work,profile):
    js="""const p=require(process.argv[1]);let profile=JSON.parse(require('fs').readFileSync(0,'utf8'));let t=p.athleteTiers(profile,'wrestling');if(!t)process.exit(2);let a=p.previewResponse('wrestling',t),s=p.previewResponse('wrestling','staff');let locked=s.cards.find(c=>!a.cards.some(x=>x.id===c.id));if(!a.cards.length||!locked)process.exit(3);console.log(JSON.stringify({athlete:a,staff:s,locked:locked.id,detail:p.previewResponse('wrestling',t,a.cards[0].id)}));"""
    try:
        return json.loads(subprocess.check_output(['node','-e',js,str(work/'functions/lib/modules/youthPreview/policy.js')],input=json.dumps(profile).encode(),stderr=subprocess.DEVNULL))
    except subprocess.CalledProcessError:raise RuntimeError('Existing Youth fixture must have visible and locked Wrestling cards') from None

def accepts(work,tokens,own,other,expected):
    def call(role,data):return post_json(CALL,{'data':data},tokens.get(role))
    def deny(role,data):
        status,out=call(role,data);need(status in (401,403) and 'result' not in out and 'error' in out,'Denied role/card leaked or callable unavailable')
    def ok(role,data,expect=None,count=None):
        status,out=call(role,data);result=out.get('result')
        need(status==200 and isinstance(result,dict) and isinstance(result.get('cards'),list),'Authorized read failed: '+role)
        if expect is not None:need(result==expect,'Returned cards differ from pinned access policy')
        if count is not None:need(len(result['cards'])==count,'Wrong staff catalog count')
    youth={'view':'athlete','discipline':'wrestling','athleteId':own}
    deny('anonymous',youth);deny('athlete',youth|{'athleteId':other})
    deny('athlete',youth|{'cardId':expected['locked']})
    deny('athlete',{'view':'admin','discipline':'wrestling'})
    deny('coach',{'view':'admin','discipline':'wrestling'})
    deny('coach',{'view':'coach','discipline':'boxing','location':'santa-ynez-valley'})
    deny('coach',{'view':'coach','discipline':'wrestling','location':'not-assigned'})
    ok('athlete',youth,expected['athlete'])
    ok('other_owner',youth|{'athleteId':other},expected['athlete'])
    ok('athlete',youth|{'cardId':expected['detail']['cards'][0]['id']},expected['detail'])
    for discipline in ('boxing','wrestling','muay-thai'):
        ok('admin',{'view':'admin','discipline':discipline},count=121)
        if discipline!='boxing':ok('coach',{'view':'coach','discipline':discipline,'location':'santa-ynez-valley'},count=121)

def public_assets(expected):
    for p,h in expected.items():
        status,data=r.get(r.ORIGIN+r.pathof(p).removesuffix('index.html')+'?targeted1587='+str(time.time_ns()))
        need(status==200 and r.sha(data)==h,'Staging asset mismatch: '+p)

def install(work,receipt,inspection=False):
    approved=guard(os.environ,inspection);verify(work)
    f=os.environ['STAGE_FUNCTION_TOKEN'];p=os.environ['STAGE_PUBLISHER_TOKEN']
    def log(event,**data):
        with receipt.open('a') as out:out.write(json.dumps({'event':event,'project':P,**data},sort_keys=True)+'\n')
        print(event,flush=True)
    sys.path.insert(0,str(r.ROOT/'scripts/releases/honor-1129'))
    helper=importlib.import_module('release-staging-install');api,ready=helper.api,helper.ready
    need(helper.SITE=='sites/'+P and ready.P==P,'Wrong helper project')
    cfg=runtime_config()
    snapshot,rows=r.hosting_snapshot(p);need(snapshot==BASELINE,'#97 Hosting baseline changed')
    need(r.json_get(r.RULES,p)['rulesetName']==RULESET,'Rules changed')
    original=current_functions(f)
    inventory_proof=verify_inventory(original,current_functions(f))
    log('FULL_HISTORICAL_INVENTORY_EVIDENCE',**inventory_proof.report)
    need(inventory_proof.report['qualified'],'Full historical inventory not qualified; review redacted evidence')
    unrelated=stable.Proof(r,f,p)
    proof=unrelated.verify(original[stable.FUNCTION])
    log('PASS_FULL_INVENTORY_AND_ENROLLMENT_IDENTITY',**proof)
    def check_original(rows):
        canonical=inventory_proof.verify(rows)
        enrollment=unrelated.verify(rows[stable.FUNCTION])
        need(canonical==inventory_proof.report['canonicalDigest'] and enrollment==proof,
             'Checkpoint differs from qualified inventory')
    function_absent(f,p)
    remaining={k:v for k,v in r.PINS['deps'].items() if k not in EXTRA}
    public_assets(remaining)
    plan,blobs=overlay(rows,work)
    try:
        tokens,fixture_docs=fixtures.plan(r,post_json,p,cfg)
        fixtures.body(fixture_docs)  # Validate the create-only payload even in preflight.
        own,other=fixtures.IDS
        expected=expected_policy(work,fixture_docs[own])
    except Exception:
        log('BLOCKED_EXISTING_SYNTHETIC_FIXTURE_PROOF',recordsWritten=0,productionTouched=False)
        raise
    ready.require_permissions(f,ready.PROJECT_IAM,{'cloudfunctions.functions.create','cloudfunctions.functions.get','cloudfunctions.functions.list','cloudfunctions.functions.sourceCodeSet','cloudfunctions.operations.get'})
    for identity in (RUNTIME,BUILDER):
        ready.require_permissions(f,f'https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions',{'iam.serviceAccounts.actAs'})
    ready.require_permissions(p,ready.PROJECT_IAM,{'run.services.get','run.services.update','firebasehosting.sites.get','firebasehosting.sites.update','firebaserules.releases.get'})
    need(any('cloudfunctions.functions.sourceCodeGet' in api.permission_probe(t,ready.PROJECT_IAM,{'cloudfunctions.functions.sourceCodeGet'}) for t in (f,p)),'Source readback unavailable')
    def unchanged():
        need(r.hosting_snapshot(p)[0]==BASELINE and r.json_get(r.RULES,p)['rulesetName']==RULESET,'Hosting or Rules drift')
    unchanged();check_original(current_functions(f));function_absent(f,p)
    ready.require_permissions(p,ready.PROJECT_IAM,{'datastore.entities.create','datastore.entities.get'})
    log('PASS_PREWRITE_SYNTHETIC_ACCOUNTS_AND_BASELINE',rollback=BASELINE['version'],files=14,functions=1,fixtureRecords=2,recordsWritten=0)
    def baseline_digest():
        return r.digest({'application':r.APP,'project':P,'historicalReceipt':INVENTORY99['receiptDigest'],
                       'canonicalInventory':inventory_proof.report['canonicalDigest'],
                       'enrollmentProof':proof,'hosting':BASELINE,'ruleset':RULESET,
                       'sourceArchive':ARCHIVE_DIGEST,'overlay':HOSTING,
                       'syntheticFixtures':r.digest(fixture_docs)})
    reviewed=baseline_digest()
    if inspection:
        log('PASS_REVIEWABLE_BASELINE_ONLY',reviewedDigest=reviewed,recordsWritten=0,productionTouched=False)
        return
    need(approved==reviewed,'Live baseline differs from reviewed inspection digest')
    log('PASS_REVIEWED_BASELINE_MATCH',reviewedDigest=reviewed,recordsWritten=0)
    def reviewed_guard(env):
        need(guard(env)==approved==baseline_digest(),'Reviewed baseline changed at checkpoint')
    fixtures.create(r,p,fixture_docs,reviewed_guard,log)
    reviewed_guard(os.environ);unchanged();check_original(current_functions(f));function_absent(f,p)
    raw=(work/'source.zip').read_bytes()
    upload=api.request(f,r.CF+r.REGION+'/functions:generateUploadUrl','POST',{'environment':'GEN_2'})
    slot=helper.source_slot(upload);api.upload_gen2_source(upload,raw)
    reviewed_guard(os.environ);unchanged();check_original(current_functions(f));function_absent(f,p)
    body={'name':TARGET,'environment':'GEN_2','buildConfig':{'runtime':'nodejs22','entryPoint':NAME,'source':{'storageSource':slot},'serviceAccount':f'projects/{P}/serviceAccounts/{BUILDER}'},'serviceConfig':{'serviceAccountEmail':RUNTIME,'availableMemory':'256Mi','availableCpu':'1','timeoutSeconds':60,'maxInstanceCount':10,'maxInstanceRequestConcurrency':80,'ingressSettings':'ALLOW_ALL'},'labels':{'sandman-youth-preview':'1587'}}
    op=api.request(f,r.CF+r.REGION+'/functions?functionId='+NAME,'POST',body)
    log('creating-isolated-callable',operation=op['name'])
    api.wait_operation(f,op['name'],TARGET)
    row=api.request(f,r.CF+TARGET);b=row['buildConfig'];s=row['serviceConfig']
    need(row['name']==TARGET and row['state']=='ACTIVE' and row['environment']=='GEN_2' and not row.get('eventTrigger') and b['entryPoint']==NAME and b['runtime']=='nodejs22' and b['serviceAccount']==f'projects/{P}/serviceAccounts/{BUILDER}' and s['serviceAccountEmail']==RUNTIME,'Unexpected callable configuration')
    need(s['service'] in {r.REGION+'/services/'+NAME.lower(),'projects/'+r.PROJECT_NUMBER+'/locations/us-central1/services/'+NAME.lower()},'Unexpected Cloud Run service')
    def function_scope():
        reviewed_guard(os.environ)
        now=current_functions(f);need(set(now)==set(original)|{TARGET},'Unrelated Function names changed');check_original({k:v for k,v in now.items() if k!=TARGET})
    function_scope()
    archive=helper.capture_archive_at((f,p),r.CF+TARGET,b['sourceProvenance']['resolvedStorageSource'])
    need(helper.archive_files(archive)==helper.archive_files(raw),'Deployed archive differs')
    service=api.request(p,r.RUN)
    need(service.get('latestReadyRevision','').rsplit('/',1)[-1]==s['revision'],'Wrong Cloud Run revision')
    if not service.get('invokerIamDisabled',False):
        # Only the new callable transport; Firebase authentication/authorization stays mandatory.
        ready.require_permissions(p,r.RUN+':testIamPermissions',{'run.services.get','run.services.update'})
        subprocess.run(['gcloud','run','services','update',NAME.lower(),'--project='+P,'--region=us-central1','--no-invoker-iam-check','--quiet'],env={**os.environ,'CLOUDSDK_AUTH_ACCESS_TOKEN':p},stdout=subprocess.DEVNULL,check=True)
    live=api.request(p,r.RUN)
    need(live.get('invokerIamDisabled') is True and live.get('latestReadyRevision')==service.get('latestReadyRevision'),'Unexpected transport config')
    fixtures.verify_existing(r,p,fixture_docs)
    accepts(work,tokens,own,other,expected);log('PASS_AUTHENTICATED_CALLABLE')
    unchanged();function_scope()
    config=r.json_get(r.HOSTING+BASELINE['version'].removeprefix('sites/'+P),p)['config']
    need(r.digest(config)==BASELINE['configDigest'],'Hosting config changed')
    version=api.request(p,r.HOSTING+'/versions','POST',{'config':config})['name']
    need(re.fullmatch('sites/'+P+r'/versions/[A-Za-z0-9_-]+',version),'Wrong prepared version')
    url='https://firebasehosting.googleapis.com/v1beta1/'+version
    endpoint='https://upload-firebasehosting.googleapis.com/upload/'+version+'/files'
    items=sorted(plan.items());required=set()
    for i in range(0,len(items),900):
        out=api.request(p,url+':populateFiles','POST',{'files':dict(items[i:i+900])})
        hashes=set(out.get('uploadRequiredHashes',[]))
        need(hashes<=blobs.keys() and (not hashes or out['uploadUrl']==endpoint),'Outside approved upload scope');required.update(hashes)
    for h in sorted(required):api.request(p,endpoint+'/'+h,'POST',blobs[h],binary=True)
    final=api.request(p,url+'?updateMask=status','PATCH',{'status':'FINALIZED'})
    need(final['status']=='FINALIZED' and final['config']==config and api.manifest(p,version)==plan,'Prepared inventory differs')
    log('prepared-hosting',version=version,rollback=BASELINE['version'])
    try:
        unchanged();function_scope()
        helper.publish_hosting(p,BASELINE['release'],version)
        public_assets(HOSTING|remaining)
        fixtures.verify_existing(r,p,fixture_docs)
        accepts(work,tokens,own,other,expected)
        now,actual=r.hosting_snapshot(p);need(now['version']==version and actual==plan and now['configDigest']==BASELINE['configDigest'],'Final Hosting differs')
        function_scope();need(r.json_get(r.RULES,p)['rulesetName']==RULESET,'Rules drift')
        log('PASS_TARGETED_STAGING_ONLY',version=version,recordsWritten=2,productionTouched=False,browserVerified=False)
    except BaseException:
        now,_=r.hosting_snapshot(p)
        if now['version']==version:
            helper.publish_hosting(p,now['release'],BASELINE['version'])
            rolled,_=r.hosting_snapshot(p)
            need(rolled['version']==BASELINE['version'] and rolled['inventoryDigest']==BASELINE['inventoryDigest'],'Rollback verification failed')
            log('hosting-rollback-verified',retainedNewCallable=NAME)
        log('STOP_NO_RETRY',retainedSyntheticFixtures=2,productionTouched=False)
        raise

if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='package':package(Path(sys.argv[2]).resolve())
    elif len(sys.argv)==4 and sys.argv[1] in ('install','preflight'):
        inspection=sys.argv[1]=='preflight'
        guard(os.environ,inspection)
        work=Path(sys.argv[2]).resolve();receipt=Path(sys.argv[3]).resolve()
        need(not receipt.exists(),'Fresh receipt required')
        receipt.write_text(json.dumps({'event':'START_RECOVERY','project':P,'recordsWritten':0,'productionTouched':False})+'\n')
        try:install(work,receipt,inspection)
        except BaseException:
            events=[json.loads(line)['event'] for line in receipt.read_text().splitlines()]
            state='two_verified' if 'PASS_TWO_SYNTHETIC_FIXTURES_CREATED' in events else 'commit_unverified' if 'SYNTHETIC_FIXTURE_COMMIT_REQUESTED' in events else 'none'
            with receipt.open('a') as out:out.write(json.dumps({'event':'STOP_NO_RETRY','project':P,'syntheticRecordStatus':state,'productionTouched':False})+'\n')
            raise
    else:raise SystemExit('Unexpected targeted staging command')
