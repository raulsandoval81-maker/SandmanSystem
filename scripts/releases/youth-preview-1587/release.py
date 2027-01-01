"""Exact #1587 package and staging-only READ-ONLY qualification; no deployment."""
import base64, hashlib, json, os, re, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
PINS=json.loads((HERE/'pins.json').read_text())
PROJECT='sandman-combat-staging'
PROJECT_NUMBER='991554514268'
ORIGIN=f'https://{PROJECT}.web.app'
REPO='raulsandoval81-maker/SandmanSystem'
APP='913418a340ac9936ce0ca338d4bb38b69e2907f4'
BASE='bf9efd6f6288aedb7ca5c2134b5ae5a83601eaf9'
NAME='readYouthCurriculumPreview'
ACTION='youth-preview-1587-inspect'
WORKFLOW=REPO+'/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main'
HOSTING='https://firebasehosting.googleapis.com/v1beta1/sites/'+PROJECT
REGION=f'projects/{PROJECT}/locations/us-central1'
CF='https://cloudfunctions.googleapis.com/v2/'
RUN='https://run.googleapis.com/v2/'+REGION+'/services/'+NAME.lower()
RULES='https://firebaserules.googleapis.com/v1/projects/'+PROJECT+'/releases/cloud.firestore'
DOCS='https://firestore.googleapis.com/v1/projects/'+PROJECT+'/databases/(default)/documents/'
INDEX=b"require('firebase-admin/app').initializeApp(); exports.readYouthCurriculumPreview = require('./lib/modules/youthPreview/readPreview.js').readYouthCurriculumPreview;\n"
NEW={'public/curriculum/youth-preview/index.html','public/curriculum/youth-preview/preview.css','public/curriculum/youth-preview/preview.js'}
REPLACED=set(PINS['baseline'])
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args): return None
OPENER=build_opener(NoRedirect)
def need(ok,message):
    if not ok: raise RuntimeError(message)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def digest(obj):return sha(json.dumps(obj,sort_keys=True,separators=(',',':')).encode())
def pathof(p):return '/'+p.removeprefix('public/')
def guard(env):
    want={'GITHUB_REPOSITORY':REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_REF':'refs/heads/main',
          'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':WORKFLOW,'GITHUB_RUN_ATTEMPT':'1',
          'CONFIRM_PROJECT':PROJECT,'CONFIRM_APP':APP,'YOUTH_PREVIEW_ACTION':ACTION}
    need(all(env.get(k)==v for k,v in want.items()),'Wrong staging inspection authorization')
def pins_valid():
    need(PINS['applicationSha']==APP and PINS['baseSha']==BASE,'Wrong pinned commits')
    need(len(REPLACED)==5 and len(NEW)==3 and set(PINS['hosting'])==REPLACED|NEW,'Wrong Hosting scope')
    need(len(PINS['reviewed'])==13 and set(PINS['hosting'])<=set(PINS['reviewed']),'Wrong app scope')
    need(len(PINS['source'])==13 and len(PINS['compiled'])==11,'Wrong function closure')
    need(all(re.fullmatch('[a-f0-9]{64}',h) for k in ['hosting','source','baseline','deps','reviewed','compiled'] for h in PINS[k].values()),'Invalid hashes')
def pinned(path,section,tree=None):
    ref=BASE if section=='baseline' else APP
    raw=(tree/path).read_bytes() if tree else subprocess.check_output(['git','show',ref+':'+path],cwd=ROOT)
    need(sha(raw)==PINS[section][path],'Pinned bytes differ: '+path)
    return raw
def verify_source():
    pins_valid()
    changed=subprocess.check_output(['git','diff','--name-only',BASE,APP],cwd=ROOT,text=True).splitlines()
    need(set(changed)==set(PINS['reviewed']),'Merged application delta changed')
    for section in ['hosting','source','baseline','deps','reviewed']:
        for p in PINS[section]:pinned(p,section)
    for section in ['hosting','source','deps','reviewed']:
        for p,h in PINS[section].items():need(sha((ROOT/p).read_bytes())==h,'Current candidate drift: '+p)
def package(work, tree=None, deps=None):
    pins_valid()
    need(not work.exists(),'Fresh package directory required')
    work.mkdir(parents=True)
    for section in ['hosting','source']:
        for p in PINS[section]:
            out=work/p;out.parent.mkdir(parents=True,exist_ok=True);out.write_bytes(pinned(p,section,tree))
    f=work/'functions'
    if deps:(f/'node_modules').symlink_to(deps,target_is_directory=True)
    else:subprocess.run(['npm','ci','--prefix',str(f),'--ignore-scripts','--no-audit','--no-fund'],check=True)
    subprocess.run([str(f/'node_modules/.bin/tsc'),'--target','ES2020','--module','commonjs','--strict','--esModuleInterop','--rootDir','src','--outDir','lib','src/modules/youthPreview/readPreview.ts'],cwd=f,check=True)
    compiled={str(p.relative_to(f)):sha(p.read_bytes()) for p in (f/'lib').rglob('*.js')}
    need(compiled==PINS['compiled'],'Unreviewed compiled closure')
    pkg=json.loads((f/'package.json').read_bytes());pkg['main']='index.cjs';pkg['scripts']={'gcp-build':''}
    (f/'package.json').write_text(json.dumps(pkg,sort_keys=True)+'\n')
    (f/'index.cjs').write_bytes(INDEX)
    subprocess.run(['node','-e',"const x=require(process.argv[1]);if(Object.keys(x).join()!=='readYouthCurriculumPreview'||!x.readYouthCurriculumPreview.__endpoint?.callableTrigger)process.exit(1)",str(f/'index.cjs')],check=True)
    with zipfile.ZipFile(work/'source.zip','w') as z:
        for p in sorted([*compiled,'index.cjs','package.json','package-lock.json']):
            info=zipfile.ZipInfo(p,(1980,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,(f/p).read_bytes())
    verify_bundle(work)
    print('PASS exact eight Hosting assets, one isolated callable; compiled dependencies:',len(compiled))
def verify_bundle(work):
    with zipfile.ZipFile(work/'source.zip') as z:
        names=z.namelist()
        need(set(names)==set(PINS['compiled'])|{'index.cjs','package.json','package-lock.json'} and len(names)==len(set(names)),'Unexpected archive paths')
        need(all(sha(z.read(p))==h for p,h in PINS['compiled'].items()),'Compiled archive drift')
        need(z.read('index.cjs')==INDEX,'Unexpected entry point')
        need(sha(z.read('package.json'))==PINS['archivePackage'],'Archive package drift')
        need(sha(z.read('package-lock.json'))==PINS['source']['functions/package-lock.json'],'Lockfile drift')
    for p,h in PINS['hosting'].items():need(sha((work/p).read_bytes())==h,'Bundle Hosting drift')
def get(url,token=None):
    # Only read the dedicated staging APIs and public origin; no generic mutation client.
    need(url.startswith((HOSTING+'/',CF+REGION+'/', 'https://cloudfunctions.googleapis.com/v1/'+REGION+'/', RUN, RULES, DOCS, ORIGIN+'/')),'Non-staging or unapproved GET')
    headers={'Cache-Control':'no-cache'}
    if token:headers['Authorization']='Bearer '+token
    try:
        with OPENER.open(Request(url,headers=headers,method='GET'),timeout=45) as r:return r.status,r.read()
    except HTTPError as e:return e.code,b''
def json_get(url,token):
    code,raw=get(url,token);need(code==200,'Staging API read failed: '+str(code));return json.loads(raw)
def list_pages(url,token,field):
    cursor='';seen=set()
    for _ in range(100):
        params={'pageSize':100 if url.startswith(CF) else 1000}
        if cursor:params['pageToken']=cursor
        data=json_get(url+'?'+urlencode(params),token)
        rows=data.get(field,[])
        need(isinstance(rows,list),'Missing inventory')
        yield from rows
        cursor=data.get('nextPageToken','')
        if not cursor:return
        need(cursor not in seen,'Pagination loop');seen.add(cursor)
    raise RuntimeError('Incomplete inventory')
def hosting_snapshot(token):
    release=json_get(HOSTING+'/releases?pageSize=1',token)['releases'][0]
    name=release['name'];version=release['version']['name'];prefix='sites/'+PROJECT
    need(re.fullmatch(prefix+r'/releases/[A-Za-z0-9_-]+',name) and re.fullmatch(prefix+r'/versions/[A-Za-z0-9_-]+',version),'Wrong Hosting site')
    url=HOSTING+version[len(prefix):]
    meta=json_get(url,token)
    need(meta['name']==version and meta['status']=='FINALIZED' and isinstance(meta['config'],dict),'Invalid rollback version')
    rows={}
    for entry in list_pages(url+'/files',token,'files'):
        p,h=entry['path'],entry['hash'];need(p.startswith('/') and p not in rows and re.fullmatch('[a-f0-9]{64}',h),'Invalid Hosting file entry')
        rows[p]=h
    need(rows and ('fileCount' not in meta or int(meta['fileCount'])==len(rows)),'Incomplete Hosting inventory')
    return {'release':name,'version':version,'count':len(rows),'configDigest':digest(meta['config']),'inventoryDigest':digest(rows)},rows
def fixture_config():
    cfg=json.loads(os.environ['P0_STAGING_FIXTURES']);roles=cfg['roles'];password=os.environ['P0_STAGING_PASSWORD']
    need(len(password)>=12,'Protected fixture password unavailable')
    for role in ['admin','coach','athlete']:
        r=roles[role]
        need(re.fullmatch(r'(?:staging-[A-Za-z0-9_-]+|F8_STAGING_[A-Z0-9_]+)',r['uid']) and re.fullmatch(r'[^@\s]+@example\.(?:com|org|net|invalid)',r['email']),'Invalid synthetic role')
    need(len({roles[x]['uid'] for x in ['admin','coach','athlete']})==3,'Duplicate roles')
    own,other=cfg['ownAthlete'],cfg['otherAthlete']
    need(own!=other and all(re.fullmatch(r'F8_STAGING_[A-Z0-9_]+',x) for x in (own,other)),'Existing F8 owner and unrelated Youth fixtures required')
    return roles,own,other
def fields(doc):return doc.get('fields',{})
def fixture_proof(token):
    roles,own,other=fixture_config()
    for role in ['admin','coach','athlete']:
        if role=='athlete':continue
        data=fields(json_get(DOCS+'staff/'+roles[role]['uid'],token))
        need(data.get('synthetic',{}).get('booleanValue') is True and data.get('role',{}).get('stringValue')==role and data.get('status',{}).get('stringValue')=='active','Wrong synthetic staff role')
        if role=='coach':
            ids=set()
            for k in ['locationIds','locations','locationId']:
                v=data.get(k,{})
                for item in [v]+v.get('arrayValue',{}).get('values',[]):
                    if 'stringValue' in item:ids.add(item['stringValue'])
            need('santa-ynez-valley' in ids,'No authorized Valley Coach fixture')
    for id in [own,other]:
        data=fields(json_get(DOCS+'athletes/'+id,token))
        need(data.get('synthetic',{}).get('booleanValue') is True,'Non-synthetic athlete')
        actual=data.get('authUid',{}).get('stringValue')
        if id==own:need(actual==roles['athlete']['uid'] or (not actual and id==roles['athlete']['uid']),'Wrong synthetic athlete owner')
        else:need(actual and actual!=roles['athlete']['uid'],'Other athlete not independently owned')
    return True
def compare_hosting(rows,fetch):
    issues=[]
    for p in sorted(NEW):
        if pathof(p) in rows:issues.append('Unexpected existing new path: '+pathof(p))
    for p,h in sorted((PINS['baseline']|PINS['deps']).items()):
        route=pathof(p)
        if route not in rows: issues.append('Missing staging dependency/baseline: '+route);continue
        code,raw=fetch(route)
        if code!=200 or sha(raw)!=h:issues.append('Staging bytes differ: '+route)
    return issues
def inspect(work,receipt):
    guard(os.environ);verify_bundle(work)
    publisher=os.environ['STAGE_PUBLISHER_TOKEN'];deployer=os.environ['STAGE_FUNCTION_TOKEN']
    need(bool(publisher) and bool(deployer),'Missing scoped staging tokens')
    code,raw=get(ORIGIN+'/staging-environment.json')
    need(code==200 and json.loads(raw).get('projectId')==PROJECT and json.loads(raw).get('syntheticDataOnly') is True,'Wrong staging origin')
    code,raw=get(ORIGIN+'/assets/js/runtime-environment.js')
    need(code==200 and re.search(r'runtimeEnvironment\s*=\s*"staging"',raw.decode()),'Wrong staging runtime')
    cfg=json.loads(re.search(r'Object\.freeze\((\{[\s\S]*?\})\)',raw.decode()).group(1))
    need(cfg.get('projectId')==PROJECT,'Runtime points outside staging')
    snapshot,rows=hosting_snapshot(publisher)
    rules=json_get(RULES,publisher)['rulesetName']
    need(rules.startswith('projects/'+PROJECT+'/rulesets/'),'Wrong Rules pointer')
    entries={}
    for item in list_pages(CF+REGION+'/functions',deployer,'functions'):
        name=item['name'];need(name.startswith(REGION+'/functions/') and name not in entries,'Wrong Functions inventory')
        entries[name]=item
    need(bool(entries),'Empty Functions inventory')
    issues=compare_hosting(rows,lambda path:get(ORIGIN+path.removesuffix('index.html')+'?preview1587='+str(time.time_ns())))
    for url,tok in [(CF+REGION+'/functions/'+NAME,deployer),('https://cloudfunctions.googleapis.com/v1/'+REGION+'/functions/'+NAME,deployer),(RUN,publisher)]:
        if get(url,tok)[0]!=404:issues.append('Target Function or Cloud Run is present or access is unverified')
    # #98 halted at the aggregate inventory check. Report both diagnostics
    # independently so one blocker cannot hide the other.
    import diagnose
    import sys
    module=sys.modules[__name__]
    try:inventory_diagnostic=diagnose.functions(module,entries,deployer)
    except Exception:inventory_diagnostic={'stableAcrossReads':False,'error':'inventory_readback_unverified'}
    fixture_diagnostic=diagnose.fixture_diagnosis(module,work,publisher)
    if fixture_diagnostic.get('proof')!='passed_existing_record_proof' or fixture_diagnostic.get('authProof')!='passed_staging_auth_and_access_fixture':
        issues.append('Protected synthetic Youth/Coach/Admin fixture proof unavailable')
    if not inventory_diagnostic['stableAcrossReads']:issues.append('Functions inventory readback unstable or unavailable')
    if inventory_diagnostic.get('matchesPrior') is False:issues.append('Functions inventory differs from #97 aggregate')
    latest,_=hosting_snapshot(publisher)
    need(latest==snapshot and json_get(RULES,publisher)['rulesetName']==rules,'Staging changed during inspection')
    evidence={'application':APP,'project':PROJECT,'hosting':snapshot,'ruleset':rules,'functionCount':len(entries),'functionInventoryDigest':digest(entries),'archiveDigest':sha((work/'source.zip').read_bytes()),'candidatePaths':sorted(pathof(p) for p in PINS['hosting']),'dependencyCount':len(PINS['deps']),'status':'BLOCKED_STAGING_BASELINE_OR_FIXTURES' if issues else 'PASS_STAGING_PREVIEW_PREFLIGHT_READ_ONLY','issues':issues,'recordsWritten':0,'productionTouched':False,'diagnosticComplete':'error' not in inventory_diagnostic,'functionDiagnostic':inventory_diagnostic,'fixtureDiagnostic':fixture_diagnostic}
    receipt.write_text(json.dumps({'evidence':evidence,'reviewedDigest':digest(evidence)},indent=2)+'\n')
    print(evidence['status'],flush=True)
    for issue in issues:print(issue,flush=True)
    if issues:raise SystemExit(1)
if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='package':
        verify_source();package(Path(sys.argv[2]).resolve())
    elif len(sys.argv)==4 and sys.argv[1]=='inspect':inspect(Path(sys.argv[2]).resolve(),Path(sys.argv[3]).resolve())
    else:raise SystemExit('Only package and inspect are allowed; no deployment mode.')
