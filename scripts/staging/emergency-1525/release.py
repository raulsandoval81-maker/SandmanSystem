"""Staging only. Inspect before a separately approved three-path Hosting overlay."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROJECT = 'sandman-combat-staging'
SITE = 'sites/' + PROJECT
ORIGIN = 'https://' + PROJECT + '.web.app'
API = 'https://firebasehosting.googleapis.com/v1beta1/' + SITE
# Inspected and rechecked immediately before preparation in run 52846448561.
ROLLBACK = (SITE+'/releases/1798580277058000', '/versions/8e855b970dd11ce8')
PREPARED = '/versions/6162eed6c9191e9b'
BASE_COUNT = 3171
BASE_INVENTORY = '674342fc40c59f616da2d9639613d101f5a87c00e76b49e1be80e99de33a4adf'
BASE_CONFIG = '96e4e57f7e04293f078fcc0d826cece69912d0b67352a7fc630eead4d494f645'
REPO = 'raulsandoval81-maker/SandmanSystem'
SOURCE = 'b6cd2d436115d7f2112c2addbbf036d6d2978b74'
PINS = json.loads(Path(__file__).with_name('pins.json').read_text())
PATHS = {'/coaches/safety/'+p for p in ('index.html','safety.css','safety-inline.js')}
NEW = '/coaches/safety/safety-inline.js'
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        raise RuntimeError('Unexpected redirect')
opener = build_opener(NoRedirect)

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def digest(data):
    return sha(json.dumps(data,sort_keys=True,separators=(',',':')).encode())

def candidate():
    require(PINS['source']==SOURCE and set(PINS['candidate'])==PATHS,'Scope mismatch')
    files = {}
    for path in PATHS:
        raw=subprocess.check_output(['git','show',SOURCE+':public'+path])
        require(sha(raw)==PINS['candidate'][path] and Path('public'+path).read_bytes()==raw,'Candidate drift '+path)
        files[path]=raw
    return files

def public(files,after=False,preview=None):
    pins=dict(PINS['staging'])
    if after:
        pins.update(PINS['candidate'])
    for path,expected in pins.items():
        url=ORIGIN+path.removesuffix('index.html')+'?emergency1525='+str(time.time_ns())
        try:
            with opener.open(Request(url,headers={'Cache-Control':'no-cache'}),timeout=25) as response:
                data=response.read(3000001)
                require(response.status==200 and sha(data)==expected,'Staging drift '+path)
                require(response.headers.get('X-Frame-Options','').lower() in ('','sameorigin'),'Framing blocked')
        except HTTPError as error:
            require(path==NEW and expected==404 and error.code==404,'Unexpected staging response '+path)
            data=None
        if path=='/staging-environment.json':
            require(json.loads(data)==dict(environment='staging',projectId=PROJECT,syntheticDataOnly=True),'Not synthetic staging')
        if preview:
            out=Path(preview)/path.lstrip('/')
            out.parent.mkdir(exist_ok=True,parents=True)
            out.write_bytes(files.get(path,data))
    print('PASS staging pins',len(pins),flush=True)

def guard(env,mode):
    require(mode in ('inspect','publish'),'Invalid mode')
    checks=dict(GITHUB_EVENT_NAME='workflow_dispatch',GITHUB_REPOSITORY=REPO,GITHUB_REF='refs/heads/main',
                GITHUB_ACTOR=REPO.split('/')[0],GITHUB_RUN_ATTEMPT='1',CONFIRM_PROJECT=PROJECT,
                GITHUB_WORKFLOW_REF=REPO+'/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main',
                RELEASE_ID='emergency-1525',ACTION='emergency-1525-'+mode,
                APPROVAL='INSPECT_EMERGENCY_1525' if mode=='inspect' else 'PUBLISH_EMERGENCY_1525_STAGING_ONLY')
    require(all(env.get(k)==v for k,v in checks.items()),'Staging approval mismatch')
    if mode=='publish':
        require(re.fullmatch('[0-9a-f]{64}',env.get('REVIEWED','')),'Missing inspected baseline')

def call(path,method='GET',body=None):
    # Recovery never creates, edits, uploads to or finalizes a version.
    promotion='/releases?'+urlencode({'versionName':SITE+PREPARED})
    require((method=='GET' and body is None and path.startswith(('/versions/','/releases?')))
            or (method=='POST' and path==promotion and body=={}),'Unexpected API request')
    req=Request(API+path,method=method,data=json.dumps(body).encode() if body is not None else None,
                headers={'Authorization':'Bearer '+os.environ['STAGE_TOKEN'],
                         'Content-Type':'application/json'})
    with opener.open(req,timeout=60) as res:
        raw=res.read()
        return json.loads(raw or b'{}')

def key(name):
    require(re.fullmatch(SITE+r'/versions/[a-zA-Z0-9_-]+',name),'Unexpected staging version')
    return name[len(SITE):]

def active():
    item=call('/releases?pageSize=1')['releases'][0]
    require(re.fullmatch(SITE+r'/releases/[a-zA-Z0-9_-]+',item['name']),'Wrong staging site')
    return item['name'],key(item['version']['name'])

def inventory(version):
    cursor=''
    rows={}
    seen=set()
    for _ in range(100):
        page=call(version+'/files?'+urlencode(dict(pageSize=1000,pageToken=cursor)))
        require(isinstance(page.get('files'),list),'Missing inventory page')
        for item in page['files']:
            p,h=item['path'],item['hash']
            require(p.startswith('/') and p not in rows and re.fullmatch('[a-f0-9]{64}',h),'Bad inventory')
            rows[p]=h
        cursor=page.get('nextPageToken','')
        require(isinstance(cursor,str) and cursor not in seen,'Invalid inventory cursor')
        seen.add(cursor)
        if not cursor:
            return rows
    raise RuntimeError('Incomplete inventory')

def snapshot(version, expected=None):
    meta=call(version)
    require(key(meta['name'])==version and meta['status']=='FINALIZED' and isinstance(meta['config'],dict),'Invalid rollback')
    rows=inventory(version)
    # fileCount may lag FINALIZED. It is only a redundant check, never proof
    # of completeness. Both branches require an independently pinned inventory.
    if 'fileCount' in meta:
        count=meta['fileCount']
        require(type(count) in (str,int) and str(count)==str(len(rows)),'Hosting fileCount mismatch')
    if version==ROLLBACK[1]:
        require(len(rows)==BASE_COUNT and digest(rows)==BASE_INVENTORY
                and digest(meta['config'])==BASE_CONFIG,'Rollback inventory/config drift')
    else:
        require(version==PREPARED and len(rows)==BASE_COUNT+1
                and (meta['config'],rows)==expected,'Prepared version mismatch')
    return meta['config'],rows

def overlay(rows,files):
    require(set(files)==PATHS and PATHS.intersection(rows)==PATHS-{NEW},'Unexpected baseline paths')
    new=dict(rows)
    payload={}
    for path,raw in files.items():
        require(sha(raw)==PINS['candidate'][path],'Unreviewed content')
        compressed=gzip.compress(raw,compresslevel=9,mtime=0)
        new[path]=sha(compressed)
        payload[new[path]]=compressed
    require({p for p in new if new[p]!=rows.get(p)}==PATHS and len(new)==len(rows)+1,'Unexpected delta')
    return new,payload

def run(mode):
    files=candidate()
    if mode=='preview':
        public(files,preview=os.environ['PREVIEW'])
        return
    guard(os.environ,mode)
    prior=active()
    require(prior==ROLLBACK,'Run 94 rollback is no longer active')
    config,rows=snapshot(prior[1])
    proposed,_=overlay(rows,files)
    version=PREPARED
    snapshot(version,(config,proposed))
    public(files)
    evidence=dict(head=os.environ['GITHUB_SHA'],release=prior[0],version=SITE+prior[1],count=len(rows),
                  config=digest(config),inventory=digest(rows),source=SOURCE,
                  prepared=SITE+version,preparedCount=len(proposed),preparedInventory=digest(proposed))
    require(active()==prior,'Staging moved')
    print(json.dumps(dict(evidence,reviewed=digest(evidence))),flush=True)
    if mode=='inspect':
        return
    require(os.environ['REVIEWED']==digest(evidence),'Reviewed baseline drift')
    public(files)
    snapshot(version,(config,proposed))
    require(snapshot(prior[1])==(config,rows) and active()==prior,'Staging moved before promotion')
    print('Promotion attempt',version,flush=True)
    receipt=call('/releases?'+urlencode({'versionName':SITE+version}),'POST',{})
    require(active()==(receipt['name'],version),'Publication mismatch')
    snapshot(version,(config,proposed))
    public(files,after=True)
    require(active()==(receipt['name'],version),'Staging moved after promotion')
    print('PASS',receipt['name'],digest(proposed))

if __name__=='__main__':
    run(sys.argv[1])
