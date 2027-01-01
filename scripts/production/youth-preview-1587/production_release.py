"""Protected Youth V3 opt-in preview production release; no athlete/XP/Rules writes."""
import copy,gzip,hashlib,io,json,os,re,subprocess,sys,time,zipfile
from pathlib import Path
from urllib.parse import parse_qs,quote,unquote,urlencode,urlsplit
from urllib.error import HTTPError
from urllib.request import Request,build_opener,HTTPRedirectHandler

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
sys.path.insert(0,str(ROOT/'scripts/releases/youth-preview-1587'))
import release as candidate
import stable_inventory as stable
# When invoked directly, Python resolves the pinned staging packager above
# by module name; this file itself is __main__.
P='sandmandashboard';N='889326401061';REGION='us-central1'
REPO='raulsandoval81-maker/SandmanSystem'
FLOW='.github/workflows/youth-preview-1587-production.yml'
APP='913418a340ac9936ce0ca338d4bb38b69e2907f4'
STAGE_RUN=53189590993;STAGE_ART=18422315719
STAGE_SHA='0ea2e8aa9ebf0d83f09222c5c63a14f08c6f7a256cb9841d1b60e46eba701bb0'
STAGE_VERSION='sites/sandman-combat-staging/versions/b6484f85f7567e35'
STAGE_DIGEST='b5b34bd89e6f89ff7ddb2de60a3e10b9f5e3ec02f36f89e7b464af45929a2843'
ARCHIVE='9c0036a0f7f9081502379aa6bb1d214a53e52c89baaa4ffaad773bc3ab985410'
NAME='readYouthCurriculumPreview';PARENT=f'projects/{P}/locations/{REGION}'
TARGET=PARENT+'/functions/'+NAME;SERVICE=PARENT+'/services/'+NAME.lower()
ACCOUNT=N+'-compute@developer.gserviceaccount.com'
BUILDER=f'projects/{P}/serviceAccounts/{ACCOUNT}'
ACTOR='github-action-1258739245@sandmandashboard.iam.gserviceaccount.com'
CF='https://cloudfunctions.googleapis.com/v2/';CF1='https://cloudfunctions.googleapis.com/v1/'
RUN='https://run.googleapis.com/v2/';HOST='https://firebasehosting.googleapis.com/v1beta1/'
UPLOAD='https://upload-firebasehosting.googleapis.com/upload/'
CRM='https://cloudresourcemanager.googleapis.com/v1/projects/'+P
IAM='https://iam.googleapis.com/v1/projects/'+P+'/serviceAccounts/'+quote(ACCOUNT,safe='')
RULE='https://firebaserules.googleapis.com/v1/projects/'+P+'/releases/cloud.firestore'
SITE='sites/sandman-main';CHANNEL=SITE+'/channels/live'
ORIGINS=('https://sandmancombat.com','https://sandman-main.web.app')
CALL=f'https://{REGION}-{P}.cloudfunctions.net/{NAME}'
BUCKET=f'gcf-v2-uploads-{N}.{REGION}.cloudfunctions.appspot.com'
RESOLVED=f'gcf-v2-sources-{N}-{REGION}'
VERSION=re.compile(re.escape(SITE)+r'/versions/[A-Za-z0-9_-]+')
RELEASE=re.compile(re.escape(SITE)+r'(?:/channels/live)?/releases/[0-9]+')
INSPECT='INSPECT_YOUTH_1587_PRODUCTION_ONLY'
APPROVAL='APPROVE_YOUTH_1587_PRODUCTION_PREVIEW'
# Pin all five legacy bytes and all fifteen dependencies; three additions.
PINS=candidate.PINS
PATHS={candidate.pathof(k):v for k,v in PINS['hosting'].items()}
BEFORE={candidate.pathof(k):v for k,v in PINS['baseline'].items()}
DEPS={candidate.pathof(k):v for k,v in PINS['deps'].items()}
NEW=set(PATHS)-set(BEFORE)
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def sha(data):return hashlib.sha256(data).hexdigest()
def digest(row):return sha(json.dumps(row,sort_keys=True,separators=(',',':')).encode())
def guard(e,mode):
    fixed={'GITHUB_REPOSITORY':REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
           'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':REPO+'/'+FLOW+'@refs/heads/main',
           'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':P,'MODE':mode,'CONFIRM_APP':APP}
    need(all(e.get(k)==v for k,v in fixed.items()) and re.fullmatch('[0-9a-f]{40}',e.get('GITHUB_SHA','')) and e.get('CONFIRM_HEAD')==e['GITHUB_SHA'],'Wrong protected production context')
    need(e.get('APPROVAL')==(INSPECT if mode=='preflight' else APPROVAL),'Wrong production approval')
    need(re.fullmatch(r'[0-9]+' if mode=='release' else '',e.get('PREFLIGHT_RUN','')) is not None and re.fullmatch(r'[a-f0-9]{64}' if mode=='release' else '',e.get('REVIEWED','')) is not None,'Wrong reviewed baseline inputs')

def github(path):
    need(re.fullmatch(r'(?:git/ref/heads/main|actions/runs/[0-9]+(?:/approvals)?|actions/artifacts/[0-9]+)',path),'Unexpected GitHub read')
    raw=subprocess.check_output(['gh','api','/repos/'+REPO+'/'+path]);return json.loads(raw)

def main_guard(e,mode):
    guard(e,mode)
    need(github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main advanced after approval')
    for runid in [e['GITHUB_RUN_ID']]+([e['PREFLIGHT_RUN']] if mode=='release' else []):
        run=github('actions/runs/'+runid)
        need(run['path']==FLOW and run['head_sha']==e['GITHUB_SHA'] and run['head_branch']=='main' and run['event']=='workflow_dispatch' and run['run_attempt']==1 and run['actor']['login']==e['GITHUB_ACTOR'],'Wrong reviewed run')
        reviews=github('actions/runs/'+runid+'/approvals')
        need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready' and any(v['name']=='production' for v in x['environments']) for x in reviews),'Independent production review required')
        if runid!=e['GITHUB_RUN_ID']:
            need(run['conclusion']=='success' and run['display_title']=='Youth 1587 preflight','Wrong preflight run outcome')

def stage_receipt(path):
    raw=path.read_bytes();need(sha(raw)==STAGE_SHA,'Wrong exact #104 artifact')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(z.namelist()==['youth-preview-1587-targeted-receipt.jsonl'],'Wrong #104 artifact shape')
        items=[json.loads(line) for line in z.read(z.namelist()[0]).splitlines()]
    by={x['event']:x for x in items}
    need(len(items)==len(by) and all(x['project']=='sandman-combat-staging' for x in items),'Wrong staging evidence project')
    need(by['PASS_REVIEWED_BASELINE_MATCH']['reviewedDigest']==STAGE_DIGEST and by['PASS_TWO_SYNTHETIC_FIXTURES_CREATED']['recordsWritten']==2 and 'PASS_AUTHENTICATED_CALLABLE' in by and items[-1]=={'browserVerified':False,'event':'PASS_TARGETED_STAGING_ONLY','productionTouched':False,'project':'sandman-combat-staging','recordsWritten':2,'version':STAGE_VERSION},'Staging proof incomplete')
    return {'run':STAGE_RUN,'artifactSha':STAGE_SHA,'version':STAGE_VERSION}

def assets(root):
    candidate.verify_bundle(root)
    raw=(root/'source.zip').read_bytes();need(sha(raw)==ARCHIVE,'Not exact staging source')
    out={p:(root/'public'/p.lstrip('/')).read_bytes() for p in PATHS}
    need(len(out)==8 and len(BEFORE)==5 and len(NEW)==3 and len(DEPS)==15 and all(sha(v)==PATHS[k] for k,v in out.items()),'Unexpected application scope')
    return out,raw

def browser_receipt(path):
    obj=json.loads(path.read_bytes())
    need(obj=={'status':'PASS_YOUTH_1587_STAGE_BROWSER','project':'sandman-combat-staging','referenceVersion':STAGE_VERSION,'application':APP,'publicAssetsVerified':True,
              'admin':True,'coach':True,'athlete':True,'lockedDenied':True,'unrelatedDenied':True,'anonymousDenied':True,'desktopMobile':True,'writes':0},'Unverified staging browser result')
    return obj

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*a):return None
OPENER=build_opener(NoRedirect)
def request(url,method='GET',token=None,body=None,data=None,limit=16_000_000):
    need(urlsplit(url).scheme=='https' and not urlsplit(url).fragment,'Non-HTTPS request')
    headers={'Cache-Control':'no-cache','Accept-Encoding':'identity'}
    if token:headers['Authorization']='Bearer '+token
    if body is not None:headers['Content-Type']='application/json';data=json.dumps(body).encode()
    elif data is not None:headers['Content-Type']='application/octet-stream'
    try:
        with OPENER.open(Request(url,headers=headers,method=method,data=data),timeout=50) as out:
            raw=out.read(limit+1);need(len(raw)<=limit,'Response too large')
            return out.status,raw,out.headers
    except HTTPError as e:return e.code,e.read(min(limit,100000)),e.headers
def parse(code,raw):
    need(code in (200,201,204),'Approved API HTTP '+str(code));return json.loads(raw) if raw else {}

def params(base,query):return base+'?'+urlencode(query)
def allowed_get(url):
    # No Firestore documents or unrelated services are fetched by this release.
    prefix=HOST+SITE
    if url in (CRM,HOST+f'projects/{P}/sites/sandman-main',RULE,CF+TARGET,CF1+TARGET,RUN+SERVICE):return True
    if re.fullmatch(re.escape(CF+PARENT)+r'/operations/[A-Za-z0-9_-]+',url):return True
    u=urlsplit(url);q=parse_qs(u.query)
    if u.query and set(q)-{'pageSize','pageToken'}:return False
    return (any(u.scheme+'://'+u.netloc+u.path==base+f'projects/{P}/locations/-/functions' for base in (CF,CF1))
            or u.scheme+'://'+u.netloc+u.path==HOST+CHANNEL+'/releases'
            or bool(re.fullmatch(re.escape(prefix)+r'/versions/[A-Za-z0-9_-]+(?:/files)?',u.scheme+'://'+u.netloc+u.path)))
def get(token,url):
    need(allowed_get(url),'Unapproved production GET')
    code,raw,_=request(url,token=token);return parse(code,raw)
def absent(token):
    for url in (CF+TARGET,CF1+TARGET,RUN+SERVICE):
        code,raw,_=request(url,token=token)
        need(code==404,'Target absence not proven: HTTP '+str(code))
def pages(token,url,key):
    result=[];next_page=''
    for _ in range(100):
        obj=get(token,params(url,{'pageSize':1000,**({'pageToken':next_page} if next_page else {})}))
        need(not obj.get('unreachable'),'Incomplete API inventory: unreachable locations')
        result.extend(obj.get(key,[]));next_page=obj.get('nextPageToken','')
        if not next_page:return result
    raise RuntimeError('Unexpected pagination limit')

def normal(row,kind):
    a=stable.function_configuration(row) if kind=='v2' else copy.deepcopy(row)
    # Legacy v1 has the analogous keyed secret arrays at the top level.
    if kind=='v1':
        if 'secretEnvironmentVariables' in a:a['secretEnvironmentVariables']=stable.sort_unique(a['secretEnvironmentVariables'],'key')
        if 'secretVolumes' in a:
            a['secretVolumes']=stable.sort_unique(a['secretVolumes'],'mountPath')
            for vol in a['secretVolumes']:
                if 'versions' in vol:vol['versions']=stable.sort_unique(vol['versions'],'path')
        if 'stateMessages' in a:a['stateMessages']=sorted(a['stateMessages'],key=lambda x:json.dumps(x,sort_keys=True))
    return a
def functions(token,with_target=False):
    groups={};seen_target=False
    for kind,base in (('v1',CF1),('v2',CF)):
        rows={}
        for row in pages(token,base+f'projects/{P}/locations/-/functions','functions'):
            name=row.get('name','')
            need(re.fullmatch(r'projects/(?:sandmandashboard|889326401061)/locations/[a-z0-9-]+/functions/[A-Za-z0-9_-]+',name),'Unexpected Function identity')
            # normalize only project identity in the inventory key; configuration remains exact.
            key=name.replace('projects/'+N+'/', 'projects/'+P+'/',1)
            need(key not in rows,'Duplicate Function identity')
            if key==TARGET:
                need(with_target and kind=='v2' and not seen_target,'Unexpected existing preview callable')
                seen_target=True;continue
            rows[key]=digest(normal(row,kind))
        groups[kind]=rows
    need(seen_target==with_target and len(groups['v1'])+len(groups['v2'])>20,'Incomplete production inventory or target missing')
    return groups
def latest(token):
    row=get(token,params(HOST+CHANNEL+'/releases',{'pageSize':1}))['releases'][0]
    release,version=row['name'],row['version']['name']
    need(RELEASE.fullmatch(release) and VERSION.fullmatch(version),'Wrong production live release')
    return release,version
def file_inventory(token,version):
    need(VERSION.fullmatch(version),'Wrong production Hosting version')
    rows={}
    for row in pages(token,HOST+version+'/files','files'):
        p,h=row['path'],row['hash'];need(p.startswith('/') and p not in rows and re.fullmatch('[a-f0-9]{64}',h),'Bad Hosting inventory')
        rows[p]=h
    need(len(rows)>500,'Incomplete Hosting inventory');return rows
def hosting(token):
    release,version=latest(token)
    data=get(token,HOST+version);need(data['name']==version and data['status']=='FINALIZED' and isinstance(data.get('config'),dict),'Rollback version unavailable')
    rows=file_inventory(token,version);need(latest(token)==(release,version),'Hosting moved during read')
    return {'release':release,'version':version,'configDigest':digest(data['config']),'inventoryDigest':digest(rows),'count':len(rows)},data['config'],rows
def rules(token):
    row=get(token,RULE);need(row.get('name')==f'projects/{P}/releases/cloud.firestore' and re.fullmatch(r'projects/sandmandashboard/rulesets/[A-Za-z0-9_-]+',row.get('rulesetName','')),'Wrong Rules release')
    return digest(row)
def check_identity(token):
    row=get(token,CRM);need(row.get('projectId')==P and str(row.get('projectNumber'))==N and row.get('lifecycleState')=='ACTIVE','Wrong production project')
    site=get(token,HOST+f'projects/{P}/sites/sandman-main')
    need(site['name'] in {f'projects/{P}/sites/sandman-main',f'projects/{N}/sites/sandman-main'},'Wrong Hosting site')
def permissions(token):
    want={'cloudfunctions.functions.create','cloudfunctions.functions.get','cloudfunctions.functions.list','cloudfunctions.functions.sourceCodeSet','cloudfunctions.functions.sourceCodeGet','cloudfunctions.operations.get','run.services.get','run.services.update','firebasehosting.sites.get','firebasehosting.sites.update','firebaserules.releases.get','serviceusage.services.use'}
    for resource,required in ((CRM,want),(IAM,{'iam.serviceAccounts.actAs'})):
        code,raw,_=request(resource+':testIamPermissions','POST',token,{'permissions':sorted(required)})
        got=set(parse(code,raw).get('permissions',[]));need(required<=got,'Missing production permissions: '+','.join(sorted(required-got)))

def public(expected):
    for path,h in expected.items():
        need(path in PATHS or path in DEPS,'Unapproved public asset')
        for origin in ORIGINS:
            url=origin+path.removesuffix('index.html')+'?youth1587='+str(time.time_ns())
            code,raw,_=request(url)
            need((code==404 if h is None else code==200 and sha(raw)==h),'Public baseline/asset differs: '+origin+path)

def overlay(rows,raw):
    need(set(raw)==set(PATHS) and set(BEFORE)<=set(rows) and not (NEW&set(rows)) and set(DEPS)<=set(rows),'Production Hosting scope differs')
    output=dict(rows);blobs={}
    for p,data in raw.items():
        need(sha(data)==PATHS[p],'Wrong immutable asset');blob=gzip.compress(data,compresslevel=9,mtime=0);h=sha(blob)
        output[p]=h;blobs[h]=blob
    need(set(output)-set(rows)==NEW and not set(rows)-set(output) and {k for k in output if output[k]!=rows.get(k)}==set(PATHS),'Not exact eight-file change')
    return output,blobs

def put_json(path,data):
    path.write_text(json.dumps(data,sort_keys=True)+'\n')
def collect(token,raw,stage,browser):
    check_identity(token);absent(token);permissions(token)
    h,config,rows=hosting(token);rule=rules(token);f=functions(token)
    public(BEFORE|{p:None for p in NEW}|DEPS);plan,blobs=overlay(rows,raw)
    need(functions(token)==f and rules(token)==rule and hosting(token)[0]==h,'Production configuration drifted during baseline')
    absent(token)
    evidence={'application':APP,'project':P,'stage':stage,'browser':browser,'hosting':h,'rulesDigest':rule,'functions':f,'archive':ARCHIVE,'candidate':PATHS,'dependencies':DEPS,'runtime':ACCOUNT,'builder':BUILDER}
    return evidence,config,rows,plan,blobs

def source_url(url,source,allowed):
    obj=source.get('object','');bucket=source.get('bucket');u=urlsplit(url)
    need(bucket in allowed and re.fullmatch('[A-Za-z0-9_./-]+',obj) and '..' not in obj.split('/') and u.scheme=='https' and u.netloc=='storage.googleapis.com' and unquote(u.path)=='/'+bucket+'/'+obj and u.query and not u.fragment,'Wrong signed source URL')
    return u

def create_body(slot):
    need(slot.get('bucket')==BUCKET and re.fullmatch('[A-Za-z0-9_./-]+',slot.get('object','')) and '..' not in slot['object'].split('/') and set(slot)<={'bucket','object','generation'},'Wrong staging-equivalent production source slot')
    return {'name':TARGET,'environment':'GEN_2','labels':{'sandman-youth-preview':'1587'},
            'buildConfig':{'runtime':'nodejs22','entryPoint':NAME,'source':{'storageSource':slot},'serviceAccount':BUILDER},
            'serviceConfig':{'serviceAccountEmail':ACCOUNT,'availableMemory':'256Mi','availableCpu':'1','timeoutSeconds':60,'maxInstanceCount':10,'maxInstanceRequestConcurrency':80,'ingressSettings':'ALLOW_ALL'}}

class Writer:
    """Single-use, explicitly scoped mutations. No generic production deploy."""
    def __init__(self,token,raw,config,plan,blobs,rollback):
        self.token=token;self.raw=raw;self.config=config;self.plan=plan;self.blobs=blobs;self.rollback=rollback
        self.slot=None;self.version=None;self.uploaded=False
    def post(self,url,body,method='POST',data=None):
        permit=False
        if url==CF+PARENT+'/functions:generateUploadUrl':
            permit=method=='POST' and body=={'environment':'GEN_2'} and self.slot is None and data is None
        elif url==params(CF+PARENT+'/functions',{'functionId':NAME}):
            permit=method=='POST' and self.uploaded and body==create_body(self.slot) and data is None
        elif url==CF+TARGET+':generateDownloadUrl':
            permit=method=='POST' and body=={} and data is None
        elif url==HOST+SITE+'/versions':
            permit=method=='POST' and self.version is None and body=={'config':self.config} and data is None
        elif self.version:
            if url==HOST+self.version+':populateFiles':
                rows=body.get('files') if isinstance(body,dict) and set(body)=={'files'} else None
                permit=method=='POST' and isinstance(rows,dict) and 0<len(rows)<=900 and all(self.plan.get(k)==v for k,v in rows.items()) and data is None
            elif url==HOST+self.version+'?updateMask=status':
                permit=method=='PATCH' and body=={'status':'FINALIZED'} and data is None
            elif url in {params(HOST+CHANNEL+'/releases',{'versionName':v}) for v in (self.version,self.rollback)}:
                permit=method=='POST' and body=={} and data is None
            elif url.startswith(UPLOAD+self.version+'/files/'):
                h=url.removeprefix(UPLOAD+self.version+'/files/')
                permit=method=='POST' and body is None and data is not None and self.blobs.get(h)==data
        need(permit,'Write outside approved Youth preview scope')
        code,raw,_=request(url,method,self.token,body,data);return parse(code,raw)
    def source(self):
        response=self.post(CF+PARENT+'/functions:generateUploadUrl',{'environment':'GEN_2'})
        url=response['uploadUrl'];slot=response['storageSource'];source_url(url,slot,{BUCKET});create_body(slot)
        need(sha(self.raw)==ARCHIVE,'Wrong source package')
        with OPENER.open(Request(url,data=self.raw,method='PUT',headers={'Content-Type':'application/zip'}),timeout=90) as r:
            need(r.status in (200,201,204),'Source upload failed')
        self.slot=slot;self.uploaded=True
    def create(self):
        result=self.post(params(CF+PARENT+'/functions',{'functionId':NAME}),create_body(self.slot))
        op=result['name'];need(re.fullmatch(re.escape(PARENT)+r'/operations/[A-Za-z0-9_-]+',op),'Wrong create operation')
        return op
    def prepare_hosting(self):
        version=self.post(HOST+SITE+'/versions',{'config':self.config})['name']
        need(VERSION.fullmatch(version) and version!=self.rollback,'Wrong inactive Hosting version');self.version=version
        items=sorted(self.plan.items());required=set();endpoint=UPLOAD+version+'/files'
        for k in range(0,len(items),900):
            result=self.post(HOST+version+':populateFiles',{'files':dict(items[k:k+900])})
            hashes=set(result.get('uploadRequiredHashes',[]))
            need(hashes<=self.blobs.keys() and (not hashes or result['uploadUrl']==endpoint),'Hosting requested unrelated upload')
            required.update(hashes)
        for h in sorted(required):self.post(endpoint+'/'+h,None,data=self.blobs[h])
        final=self.post(HOST+version+'?updateMask=status',{'status':'FINALIZED'},'PATCH')
        need(final['name']==version and final['status']=='FINALIZED' and final['config']==self.config and file_inventory(self.token,version)==self.plan,'Inactive Hosting inventory differs')
        return version
    def publish(self,version):
        return self.post(params(HOST+CHANNEL+'/releases',{'versionName':version}),{})

def entries(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        need(len(names)==len(set(names)) and sum(x.file_size for x in z.infolist())<16_000_000 and all(not x.is_dir() and not x.filename.startswith('/') and '..' not in x.filename.split('/') for x in z.infolist()),'Unexpected source ZIP')
        return {k:sha(z.read(k)) for k in names}

def verified_callable(token,writer):
    row=get(token,CF+TARGET);b=row['buildConfig'];s=row['serviceConfig']
    need(row['name']==TARGET and row['state']=='ACTIVE' and row['environment']=='GEN_2' and not row.get('eventTrigger') and row.get('labels',{}).get('sandman-youth-preview')=='1587','Wrong live callable identity')
    need(b['entryPoint']==NAME and b['runtime']=='nodejs22' and b['serviceAccount'] in {BUILDER,BUILDER.replace(P,N,1)} and s['serviceAccountEmail']==ACCOUNT and s['service'] in {SERVICE,SERVICE.replace(P,N,1)},'Wrong live callable configuration')
    source=b['sourceProvenance']['resolvedStorageSource'];generation=str(source.get('generation',''))
    need(source.get('bucket')==RESOLVED and str(source.get('object',''))==NAME+'/function-source.zip' and generation.isdigit(),'Wrong immutable source')
    result=writer.post(CF+TARGET+':generateDownloadUrl',{})
    url=result['downloadUrl'];u=source_url(url,source,{RESOLVED})
    signed_generation=parse_qs(u.query).get('generation',[])
    need(not signed_generation or signed_generation==[generation],'Wrong signed archive generation')
    with OPENER.open(url,timeout=50) as out:
        header=out.headers.get('x-goog-generation');need((not header or header==generation) and bool(header or signed_generation),'Unverified source generation');raw=out.read(16_000_001)
    need(len(raw)<=16_000_000 and entries(raw)==entries(writer.raw),'Deployed source differs from staging archive')
    return row,source

def anonymous_denied():
    for origin in ORIGINS:
        preflight=Request(CALL,method='OPTIONS',headers={'Origin':origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,authorization'})
        with OPENER.open(preflight,timeout=25) as cors:
            need(cors.status in (200,204) and cors.headers.get('Access-Control-Allow-Origin') in (origin,'*') and 'POST' in cors.headers.get('Access-Control-Allow-Methods',''),'Preview browser CORS not ready')
        payload=json.dumps({'data':{'view':'admin','discipline':'wrestling'}}).encode()
        req=Request(CALL,data=payload,method='POST',headers={'Content-Type':'application/json','Origin':origin})
        try:
            with OPENER.open(req,timeout=30):raise RuntimeError('Signed-out production call unexpectedly succeeded')
        except HTTPError as e:
            data=json.loads(e.read());need(e.code in (401,403) and 'result' not in data and data.get('error',{}).get('status') in ('UNAUTHENTICATED','PERMISSION_DENIED') and e.headers.get('Access-Control-Allow-Origin') in (origin,'*'),'Signed-out denial not proven')

def same_baseline(token,e,with_target=False,hosting_expected=None):
    need(functions(token,with_target)==e['functions'] and rules(token)==e['rulesDigest'],'Unrelated Functions or Rules changed')
    need(hosting(token)[0]==(hosting_expected or e['hosting']),'Hosting moved')
    if not with_target:absent(token)

def deploy(token,e,config,rows,plan,blobs,source,log):
    writer=Writer(token,source,config,plan,blobs,e['hosting']['version'])
    same_baseline(token,e);public(BEFORE|{k:None for k in NEW}|DEPS)
    log('PASS_REVIEWED_PRODUCTION_BASELINE',digest=digest(e))
    writer.source();same_baseline(token,e)
    need(github('git/ref/heads/main')['object']['sha']==os.environ['GITHUB_SHA'],'Main advanced before callable creation')
    op=writer.create();log('CREATE_PREVIEW_CALLABLE_SUBMITTED',operation=op)
    for _ in range(150):
        state=get(token,CF+op)
        if state.get('done'):
            need(not state.get('error') and state.get('response',{}).get('name')==TARGET,'Callable create failed');break
        time.sleep(5)
    else:raise RuntimeError('Callable creation timed out; reconcile before retry')
    row,src=verified_callable(token,writer);same_baseline(token,e,True)
    srv=get(token,RUN+SERVICE);revision=row['serviceConfig']['revision']
    need(srv.get('name') in {SERVICE,SERVICE.replace(P,N,1)} and srv.get('ingress')=='INGRESS_TRAFFIC_ALL' and srv.get('latestReadyRevision','').rsplit('/',1)[-1]==revision and not srv.get('reconciling'),'Wrong Cloud Run service')
    if not srv.get('invokerIamDisabled',False):
        # Only this newly created, application-authenticated endpoint.
        subprocess.run(['gcloud','run','services','update',NAME.lower(),'--project='+P,'--region='+REGION,'--no-invoker-iam-check','--quiet'],
                       env={**os.environ,'CLOUDSDK_AUTH_ACCESS_TOKEN':token},stdout=subprocess.DEVNULL,check=True)
    srv=get(token,RUN+SERVICE)
    need(srv.get('invokerIamDisabled') is True and srv.get('latestReadyRevision','').rsplit('/',1)[-1]==revision,'Unexpected target transport')
    after,actual=verified_callable(token,writer)
    need(src==actual and after['serviceConfig']['revision']==revision,'New callable source/revision changed')
    anonymous_denied();same_baseline(token,e,True)
    log('PASS_NEW_CALLABLE_SIGNED_OUT_DENIAL',revision=revision)
    publish_preview(token,writer,e,config,rows,plan,src,revision,log)

def publish_preview(token,writer,e,config,rows,plan,src,revision,log):
    # Shared exact Hosting publication/rollback after the callable is proven ready.
    same_baseline(token,e,True);anonymous_denied()
    version=writer.prepare_hosting();log('INACTIVE_HOSTING_VERSION',version=version,rollback=writer.rollback)
    same_baseline(token,e,True);anonymous_denied()
    need(github('git/ref/heads/main')['object']['sha']==os.environ['GITHUB_SHA'],'Main advanced before Hosting publication')
    # Scope rollback to this newly published version, never clobber a third release.
    try:
        published=writer.publish(version);need(published['version']['name']==version,'Wrong publish response')
        log('PUBLISHED_PREVIEW_ONLY',version=version,rollback=writer.rollback)
        for _ in range(10):
            current=latest(token)
            if current[1]==version:break
            need(current==(e['hosting']['release'],writer.rollback),'Unexpected third Hosting release')
            time.sleep(3)
        else:raise RuntimeError('Hosting publication not confirmed')
        h,c,actual_rows=hosting(token)
        need(h['version']==version and c==config and actual_rows==plan,'Final production Hosting differs')
        public(PATHS|DEPS);anonymous_denied();same_baseline(token,e,True,h)
        f,final_source=verified_callable(token,writer)
        need(final_source==src and f['serviceConfig']['revision']==revision,'Callable changed during publication')
        log('PASS_PRODUCTION_PREVIEW_ONLY',version=version,release=h['release'],rollback=writer.rollback,files=8,functions=1,recordsWritten=0,placementActivated=False,signedInProductionVerified=False)
    except BaseException:
        current=latest(token)
        if current[1]==version:
            writer.publish(writer.rollback)
            for _ in range(10):
                if latest(token)[1]==writer.rollback:break
                time.sleep(3)
            h,_,files=hosting(token)
            need(h['version']==writer.rollback and files==rows and h['configDigest']==e['hosting']['configDigest'],'Production Hosting rollback not verified')
            public(BEFORE|{k:None for k in NEW}|DEPS)
            log('HOSTING_ROLLBACK_VERIFIED',retainedCallable=NAME)
        else:need(current==(e['hosting']['release'],writer.rollback),'Unexpected third release; no rollback attempted')
        raise

def main():
    mode,work,stage,browser,out,*prior=sys.argv[1:]
    work,stage,browser,out=map(Path,(work,stage,browser,out))
    old=stage_receipt(stage);data,raw=assets(work)
    if mode=='verify':
        print('PASS exact #104 stage receipt and eight production assets plus isolated archive');return
    need(mode in ('preflight','release'),'Wrong mode')
    e=os.environ;main_guard(e,mode);visual=browser_receipt(browser)
    # Production credentials only issued after protected reviewer gate; never log tokens.
    import google.auth
    from google.auth.transport.requests import Request as GoogleRequest
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    need(getattr(creds,'service_account_email',None)==ACTOR,'Wrong production deployer identity')
    creds.refresh(GoogleRequest());token=creds.token
    out.mkdir(parents=True,exist_ok=False)
    def log(event,**values):
        with (out/'journal.jsonl').open('a') as f:f.write(json.dumps({'event':event,'project':P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    log('START_PROTECTED_PRODUCTION',mode=mode,recordsWritten=0)
    baseline,config,rows,plan,blobs=collect(token,data,old,visual)
    report={'status':'PASS_PRODUCTION_READ_ONLY','reviewedDigest':digest(baseline),'evidence':baseline,'recordsWritten':0}
    if mode=='preflight':
        need(not prior,'Unexpected prior receipt');put_json(out/'preflight.json',report);put_json(out/'browser.json',visual)
        log('PASS_PRODUCTION_READ_ONLY',reviewedDigest=report['reviewedDigest'],fileCount=baseline['hosting']['count'])
        return
    need(len(prior)==1,'Missing reviewed inspection receipt')
    expected=json.loads(Path(prior[0]).read_bytes())
    need(expected==report and report['reviewedDigest']==e['REVIEWED'],'Production baseline differs from reviewed inspection')
    try:deploy(token,baseline,config,rows,plan,blobs,raw,log)
    except BaseException:
        log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise
if __name__=='__main__':
    try:main()
    except HTTPError as err:sys.exit('STOP_NO_RETRY HTTP '+str(err.code))
    except (RuntimeError,ValueError,KeyError,OSError,subprocess.SubprocessError,zipfile.BadZipFile) as err:sys.exit('STOP_NO_RETRY '+(str(err) if isinstance(err,RuntimeError) else type(err).__name__))
