"""#1615 protected existing quickMessages source-only + eleven-file Hosting."""
import copy,gzip,hashlib,io,json,os,re,sys,time,zipfile
from pathlib import Path
from urllib.parse import quote
import package as pkg
ROOT=pkg.ROOT
sys.path.insert(0,str(ROOT/'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter,r
sys.path.insert(0,str(ROOT/'scripts/production/communications-1374'))
import owner_release as cloud
sys.path.insert(0,str(ROOT/'scripts/production'))
from adult_quest_1325_production_preflight import read_archive

FLOW='.github/workflows/coach-workspace-1615-production.yml'
NAME='quickMessages';TARGET=r.PARENT+'/functions/'+NAME
HOSTING={'configDigest':'917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'inventoryDigest':'206d4c2ac398bbef5bc8f5d0b10339df8af2b764c6056ea5fa756b8ebb7e59ec','count':3262,
 'release':'sites/sandman-main/channels/live/releases/1798866723914000','version':'sites/sandman-main/versions/858011d4003ef147'}
APPROVAL='APPROVE_COACH_WORKSPACE_1615_FUNCTION_AND_11_FILES'
INSPECT='INSPECT_COACH_WORKSPACE_1615_ONLY'
MODULE='lib/modules/parent/quickMessages.js'
NEW_DEP='lib/services/staffAuthorization.js'
DEPS=pkg.MODULES-{MODULE,NEW_DEP}
need=r.need;sha=r.sha;digest=r.digest
def guard(e,mode):
    fixed={'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
      'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+FLOW+'@refs/heads/main',
      'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':r.P,'MODE':mode,'CONFIRM_APP':pkg.APP}
    need(mode in ('preflight','release') and all(e.get(k)==v for k,v in fixed.items()) and re.fullmatch('[a-f0-9]{40}',e.get('GITHUB_SHA','')) and e.get('CONFIRM_HEAD')==e['GITHUB_SHA'],'Wrong protected release context')
    need(e.get('APPROVAL')==(INSPECT if mode=='preflight' else APPROVAL),'Wrong exact release approval')
    need(bool(re.fullmatch(r'[0-9]+' if mode=='release' else '',e.get('PREFLIGHT_RUN',''))) and bool(re.fullmatch(r'[a-f0-9]{64}' if mode=='release' else '',e.get('REVIEWED',''))),'Wrong reviewed receipt')
def main_guard(e,mode):
    guard(e,mode)
    need(r.github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main moved')
    for runid in [e['GITHUB_RUN_ID']]+([e['PREFLIGHT_RUN']] if mode=='release' else []):
        run=r.github('actions/runs/'+runid)
        need(run['path']==FLOW and run['head_sha']==e['GITHUB_SHA'] and run['head_branch']=='main' and run['event']=='workflow_dispatch' and run['run_attempt']==1 and run['actor']['login']==e['GITHUB_ACTOR'],'Wrong protected run')
        reviews=r.github('actions/runs/'+runid+'/approvals')
        need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready' and any(v['name']=='production' for v in x['environments']) for x in reviews),'Independent production review required')
        if runid!=e['GITHUB_RUN_ID']:
            need(run.get('conclusion')=='success' and run.get('display_title')=='Coach Workspace 1615 preflight','Reviewed preflight did not pass')

def zip_files(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        files=z.infolist();names=[x.filename for x in files]
        need(len(names)==len(set(names)) and all(not f.is_dir() and not f.filename.startswith('/') and '..' not in f.filename.split('/') for f in files) and sum(f.file_size for f in files)<16_000_000,'Unexpected source archive')
        return {f.filename:z.read(f) for f in files}
def zip_bytes(files):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w') as z:
        for path,raw in sorted(files.items()):z.writestr(zipfile.ZipInfo(path),raw)
    return buf.getvalue()
def function_overlay(live,new,old):
    before,after=zip_files(live),zip_files(new)
    need(set(after)==pkg.MODULES|{'package.json','package-lock.json','index.cjs'},'Wrong candidate closure')
    need(set(before) in (set(after)-{NEW_DEP},set(after)),'Existing archive includes unknown files')
    need(before['index.cjs']==after['index.cjs'],'Wrong sole callable entry')
    need(all(before.get(p)==old[p] for p in {MODULE}|DEPS),'Live callable source differs from independently rebuilt prior application')
    need(all(after[p]==before[p] for p in DEPS),'Unreviewed dependency changes')
    need(NEW_DEP not in before or before[NEW_DEP]==after[NEW_DEP],'Existing added dependency differs')
    # Preserve the deployed package/lock, dependency closure and every other file.
    left,right=json.loads(before['package.json']),json.loads(after['package.json'])
    need(left.get('main')==right.get('main')=='index.cjs' and str(left['engines']['node'])=='22','Wrong deployed package runtime')
    need(all(left['dependencies'].get(k)==right['dependencies'].get(k) for k in ('firebase-admin','firebase-functions')),'Firebase dependency drift')
    out=dict(before);out[MODULE]=after[MODULE];out[NEW_DEP]=after[NEW_DEP]
    need(before[MODULE]!=out[MODULE] and all(out[k]==v for k,v in before.items() if k!=MODULE),'Unexpected non-target source change')
    return zip_bytes(out)

def package(root,old_build):
    receipt=json.loads((root/'package-receipt.json').read_text())
    need(receipt['applicationCommit']==pkg.APP and receipt['applicationTree']==pkg.TREE and receipt['scope']=={'callables':[NAME],'hostingReplacements':11,'rules':0,'recordMigrations':0} and receipt['deploymentAuthorized'] is False,'Wrong offline receipt')
    raw=(root/'quickMessages.zip').read_bytes()
    need(sha(raw)==receipt['function']['archiveSha256'] and {k:sha(v) for k,v in zip_files(raw).items()}==receipt['function']['files'],'Candidate archive drift')
    assets={p:(root/'hosting'/p.lstrip('/')).read_bytes() for p in pkg.PATHS}
    old_hash={p:sha(pkg.pin('public'+p,pkg.BASE)) for p in pkg.PATHS}
    new_hash={p:sha(pkg.pin('public'+p)) for p in pkg.PATHS}
    need(all(sha(assets[p])==new_hash[p] and receipt['hosting'][p]=={'oldSha256':old_hash[p],'candidateSha256':new_hash[p]} for p in pkg.PATHS),'Hosting candidate drift')
    previous={}
    for p in {MODULE}|DEPS:
        ts='src/'+p.removeprefix('lib/').removesuffix('.js')+'.ts'
        need((old_build/ts).read_bytes()==pkg.pin('functions/'+ts,pkg.BASE),'Prior source mismatch')
        previous[p]=(old_build/p).read_bytes()
    return raw,assets,old_hash,new_hash,previous

def public(hashes):
    for p,h in sorted(hashes.items()):
        for o in r.ORIGINS:
            status,data,_=r.request(o+p.removesuffix('index.html')+'?coach1615='+str(time.time_ns()))
            need(status==200 and sha(data)==h,'Live public asset differs: '+p)
def hosting_overlay(rows,assets):
    need(len(rows)==HOSTING['count'] and set(assets)==pkg.PATHS and pkg.PATHS<=rows.keys(),'Bad Hosting scope')
    plan,blobs=dict(rows),{}
    for p,b in assets.items():
        data=gzip.compress(b,compresslevel=9,mtime=0);plan[p]=sha(data);blobs[plan[p]]=data
    need(set(plan)==set(rows) and {p for p in plan if rows[p]!=plan[p]}==pkg.PATHS,'Hosting scope mismatch')
    return plan,blobs
def snapshot(token):
    f,run,fi,ri=cloud.snapshot(token,NAME)
    need(not f.get('eventTrigger') and not any(x.get('tag') for x in run.get('trafficStatuses',[])),'Wrong callable or tagged traffic')
    src=f['buildConfig']['sourceProvenance']['resolvedStorageSource']
    gen=str(src['generation'])
    need(src['bucket']==r.RESOLVED and src['object']==NAME+'/function-source.zip' and gen.isdigit(),'Wrong immutable source locator')
    raw=read_archive(token,TARGET,src['bucket'],src['object'],gen)
    # Revision/read pin must be stable while the signed/downloaded archive is read.
    after=cloud.snapshot(token,NAME)[0]
    need(after['serviceConfig']['revision']==f['serviceConfig']['revision'] and str(after['buildConfig']['sourceProvenance']['resolvedStorageSource']['generation'])==gen,'Function moved during source read')
    return {'runtimeIdentity':f['serviceConfig']['serviceAccountEmail'],'buildIdentity':f['buildConfig'].get('serviceAccount',''),'archiveSha256':sha(raw),'entriesDigest':digest({k:sha(v) for k,v in zip_files(raw).items()}),
            'generation':gen,'revision':f['serviceConfig']['revision'],'stableDigest':digest(cloud.stable((f,run,fi,ri)))},raw
def other_functions(token):
    inv=r.functions(token,True)
    for rows in inv.values():rows.pop(TARGET,None)
    youth=r.get(token,r.CF+r.TARGET)
    return digest({'inventory':inv,'youth':r.normal(youth,'v2')})
def config_rules(token):
    return r.rules(token)
def permission_preflight(token,state):
    # testIamPermissions is read-only. Never grant an absent permission.
    wanted={'cloudfunctions.functions.update','cloudfunctions.functions.get','cloudfunctions.functions.list',
            'cloudfunctions.functions.sourceCodeSet','cloudfunctions.functions.sourceCodeGet','cloudfunctions.operations.get',
            'firebasehosting.sites.get','firebasehosting.sites.update','serviceusage.services.use'}
    code,raw,_=r.request(r.CRM+':testIamPermissions','POST',token,{'permissions':sorted(wanted)})
    granted=set(r.parse(code,raw).get('permissions',[]))
    need(wanted<=granted,'Publisher permission missing: '+','.join(sorted(wanted-granted)))
    for account in {state['runtimeIdentity'],state['buildIdentity'].split('/')[-1]}-{''}:
        need(re.fullmatch(r'[A-Za-z0-9_-]+@(?:sandmandashboard\.iam\.gserviceaccount\.com|developer\.gserviceaccount\.com)',account) is not None,'Unexpected runtime/build identity')
        if account.endswith('@developer.gserviceaccount.com'):
            need(account==r.ACCOUNT,'Unexpected compute service identity')
        url='https://iam.googleapis.com/v1/projects/'+r.P+'/serviceAccounts/'+quote(account,safe='')+':testIamPermissions'
        code,raw,_=r.request(url,'POST',token,{'permissions':['iam.serviceAccounts.actAs']})
        need('iam.serviceAccounts.actAs' in r.parse(code,raw).get('permissions',[]),'Publisher actAs unavailable; no permission change authorized')

def baseline(token,files):
    raw,assets,old_hash,new_hash,previous=files
    r.check_identity(token)
    h,config,rows=r.hosting(token);need(h==HOSTING,'Prior #1614 Hosting version moved')
    public(old_hash);cloud.public_denial(NAME)
    state,old_raw=snapshot(token)
    permission_preflight(token,state)
    overlay=function_overlay(old_raw,raw,previous)
    other=other_functions(token);rules=config_rules(token)
    need(r.latest(token)==(HOSTING['release'],HOSTING['version']),'Hosting moved during capture')
    plan,blobs=hosting_overlay(rows,assets)
    receipt={'application':pkg.APP,'hosting':h,'quickMessages':state,'candidateArchive':sha(overlay),
             'candidateEntries':digest({k:sha(v) for k,v in zip_files(overlay).items()}),
             'candidateHosting':digest(plan),'unrelatedFunctions':other,'rulesDigest':rules}
    return receipt,config,rows,plan,blobs,old_raw,overlay
def assert_unchanged(token,receipt,hosting_expected,function_expected):
    need(r.hosting(token)[0]==hosting_expected,'Hosting changed during release')
    need(other_functions(token)==receipt['unrelatedFunctions'] and config_rules(token)==receipt['rulesDigest'],'Unrelated services or Rules changed')
    need(snapshot(token)[0]==function_expected,'Callable moved')
    need(r.github('git/ref/heads/main')['object']['sha']==os.environ['GITHUB_SHA'],'Main moved')
def patch(token,raw,before,log):
    # Only an existing service's source is replaced. Never create a callable or alter permissions.
    source=cloud.upload(token,raw)
    need(snapshot(token)[0]==before,'Callable moved before PATCH')
    op=cloud.api(token,r.CF+TARGET+'?updateMask=buildConfig.source','PATCH',
                 {'name':TARGET,'buildConfig':{'source':{'storageSource':source}}})['name']
    log('FUNCTION_PATCH_REQUESTED',operation=op,target=NAME,archiveSha256=sha(raw))
    cloud.wait_operation(token,op,NAME)
    state,actual=snapshot(token)
    need(state['stableDigest']==before['stableDigest'] and state['revision']!=before['revision'] and zip_files(actual)==zip_files(raw),'Exact source or stable configuration not verified')
    return state
def write_receipt(out,receipt,old,candidate):
    out.mkdir(exist_ok=True)
    (out/'receipt.json').write_text(json.dumps(receipt,sort_keys=True,indent=2)+'\n')
    (out/'rollback-quickMessages.zip').write_bytes(old)
    (out/'candidate-quickMessages.zip').write_bytes(candidate)
def run(token,files,mode,out,log):
    receipt,config,rows,plan,blobs,old_raw,new_raw=baseline(token,files)
    # Never publish before the current exact rollback baseline is captured.
    write_receipt(out,receipt,old_raw,new_raw)
    rd=digest(receipt);log('VERIFIED_READ_ONLY_BASELINE',receiptDigest=rd,hosting=receipt['hosting'],callable=receipt['quickMessages'])
    if mode=='preflight':
        log('PASS_COACH_WORKSPACE_1615_PREFLIGHT',reviewedDigest=rd,productionWrites=0);return
    need(rd==os.environ['REVIEWED'],'Reviewed receipt differs; no writes')
    prior=receipt['quickMessages'];prior_host=receipt['hosting'];old_hash,new_hash=files[2:4]
    assert_unchanged(token,receipt,prior_host,prior)
    writer=HostingWriter(token,b'',config,plan,blobs,HOSTING['version'])
    version=writer.prepare_hosting();log('INACTIVE_HOSTING_READY',version=version)
    assert_unchanged(token,receipt,prior_host,prior)
    # If PATCH fails or is uncertain, stop without a blind retry. The old
    # source and exact Hosting rollback are already preserved.
    state=patch(token,new_raw,prior,log)
    log('CALLABLE_VERIFIED',revision=state['revision'])
    try:
        cloud.public_denial(NAME)
        assert_unchanged(token,receipt,prior_host,state)
        published=writer.publish(version);need(published['version']['name']==version,'Unknown Hosting publication')
        for _ in range(10):
            if r.latest(token)[1]==version:break
            need(r.latest(token)==(HOSTING['release'],HOSTING['version']),'Unexpected third Hosting version')
            r.time.sleep(3)
        actual,actual_config,actual_rows=r.hosting(token)
        need(actual['version']==version and actual_config==config and actual_rows==plan,'Hosting publication differs')
        public(new_hash);cloud.public_denial(NAME)
        assert_unchanged(token,receipt,actual,state)
        log('PASS_COACH_WORKSPACE_1615_PRODUCTION',hosting=actual,functionRevision=state['revision'],hostingReplacements=11,functionsPatched=1,rulesWritten=0,recordsWritten=0)
    except BaseException:
        # Rollback only when the exact known candidate/old pointers are
        # still present and unrelated resources are unchanged.
        need(other_functions(token)==receipt['unrelatedFunctions'] and config_rules(token)==receipt['rulesDigest'] and snapshot(token)[0]==state,'Uncertain state: stop before rollback')
        live=r.latest(token)
        if live[1]==version:
            writer.publish(HOSTING['version'])
            for _ in range(10):
                if r.latest(token)[1]==HOSTING['version']:break
                r.time.sleep(3)
        else:need(live==(HOSTING['release'],HOSTING['version']),'Third version: stop before rollback')
        h,c,rr=r.hosting(token)
        need(h['version']==HOSTING['version'] and c==config and rr==rows,'Hosting rollback unverified')
        public(old_hash)
        restored=patch(token,old_raw,state,log);cloud.public_denial(NAME)
        need(restored['entriesDigest']==prior['entriesDigest'] and restored['stableDigest']==prior['stableDigest'] and other_functions(token)==receipt['unrelatedFunctions'] and config_rules(token)==receipt['rulesDigest'],'Function rollback unverified')
        log('ROLLBACK_VERIFIED',hosting=h,revision=restored['revision'])
        raise
def main():
    mode=sys.argv[1];root=Path(sys.argv[2]);old=Path(sys.argv[3]);out=Path(sys.argv[4])
    files=package(root,old)
    if mode=='verify':
        candidate=zip_files(files[0]);old=dict(candidate)
        old.pop(NEW_DEP)
        old.update(files[4])
        result=zip_files(function_overlay(zip_bytes(old),files[0],files[4]))
        need(result==candidate,'Offline synthetic overlay differs')
        print('PASS_OFFLINE_RELEASE_SCOPE');return
    main_guard(os.environ,mode)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong approved production identity')
    creds.refresh(Request())
    out.mkdir(exist_ok=True)
    def log(event,**kw):
        with (out/'journal.jsonl').open('a') as f:f.write(json.dumps({'event':event,'project':r.P,**kw},sort_keys=True)+'\n')
        print(event,*(str(kw[k]) for k in ('receiptDigest','reviewedDigest') if k in kw),flush=True)
    try:run(creds.token,files,mode,out,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise
if __name__=='__main__':main()
