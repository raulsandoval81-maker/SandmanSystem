"""Recover ONLY the already-created #5 Youth callable; never create/update IAM or Functions."""
import io,json,os,re,sys,zipfile
from pathlib import Path
import production_release as r

FAILED_RUN='53194929177'
FAILED_ART=18423584847
FAILED_SHA='6f08c0005e32a5ba7c3e7df5a9c20dd83fea3eda6fe1044ce8782856eca45eba'
OLD_RUN='53193255732'
OLD_ART=18423696792
OLD_SHA='3e1c59abadf200b4a1cf8d59327ed630537f0af23771037b7c5022d952483392'
OLD_HEAD='956ffeaf0f06a7b2cfabd6c16e5c1076f7f9cd48'
OLD_DIGEST='50b2e4849c7992bcb5fb5d950cff775cdb28fba02383a7250e7848351099e6bb'
OP=r.PARENT+'/operations/operation-1798835818441-6640819f7a9ba-e42043b4-ee33724b'
INSPECT='INSPECT_YOUTH_1587_EXISTING_CALLABLE'
PUBLISH='APPROVE_YOUTH_1587_RECOVER_HOSTING'
MODES={'recover-inspect':INSPECT,'recover-publish':PUBLISH}

def guard(e,mode):
    r.need(mode in MODES,'Wrong recovery mode')
    # Reuse the original context validation, but keep disjoint approvals.
    r.need(e.get('MODE')==mode and e.get('APPROVAL')==MODES[mode],'Wrong recovery approval')
    base='preflight' if mode=='recover-inspect' else 'release'
    r.guard(e|{'MODE':base,'APPROVAL':r.INSPECT if base=='preflight' else r.APPROVAL},base)

def review(runid,head,title,conclusion=None):
    row=r.github('actions/runs/'+runid)
    r.need(row['path']==r.FLOW and row['head_sha']==head and row['head_branch']=='main'
           and row['event']=='workflow_dispatch' and row['run_attempt']==1
           and row['actor']['login']=='raulsandoval81-maker' and row['display_title']==title,
           'Unexpected recovery evidence run')
    if conclusion:r.need(row['conclusion']==conclusion,'Wrong recovery evidence outcome')
    reviews=r.github('actions/runs/'+runid+'/approvals')
    r.need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready'
               and any(v['name']=='production' for v in x['environments']) for x in reviews),
           'Independent production review required')

def main_guard(e,mode):
    guard(e,mode)
    r.need(r.github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main advanced after approval')
    review(e['GITHUB_RUN_ID'],e['GITHUB_SHA'],'Youth 1587 '+mode)
    review(OLD_RUN,OLD_HEAD,'Youth 1587 preflight','success')
    review(FAILED_RUN,OLD_HEAD,'Youth 1587 release','failure')
    if mode=='recover-publish':
        r.need(e['PREFLIGHT_RUN'] not in (e['GITHUB_RUN_ID'],OLD_RUN,FAILED_RUN),'Recovery requires its own receipt')
        review(e['PREFLIGHT_RUN'],e['GITHUB_SHA'],'Youth 1587 recover-inspect','success')

def exact_zip(path,expected,names):
    raw=Path(path).read_bytes()
    r.need(r.sha(raw)==expected,'Historical artifact hash differs')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        r.need(set(z.namelist())==set(names) and len(z.namelist())==len(names),'Historical artifact shape differs')
        return {n:z.read(n) for n in names}

def historical(preflight,failed,stage):
    old=exact_zip(preflight,OLD_SHA,['journal.jsonl','browser.json','preflight.json'])
    fail=exact_zip(failed,FAILED_SHA,['journal.jsonl'])
    events=[json.loads(line) for line in fail['journal.jsonl'].splitlines()]
    r.need(events==[
        {'event':'START_PROTECTED_PRODUCTION','mode':'release','project':r.P,'recordsWritten':0},
        {'digest':OLD_DIGEST,'event':'PASS_REVIEWED_PRODUCTION_BASELINE','project':r.P},
        {'event':'CREATE_PREVIEW_CALLABLE_SUBMITTED','operation':OP,'project':r.P},
        {'event':'STOP_NO_RETRY_RECONCILE','project':r.P,'recordsWritten':0},
    ],'Failed journal does not prove exact recovery boundary')
    report=json.loads(old['preflight.json']);baseline=report['evidence']
    browser=json.loads(old['browser.json'])
    r.need(report=={'status':'PASS_PRODUCTION_READ_ONLY','reviewedDigest':OLD_DIGEST,'evidence':baseline,'recordsWritten':0}
           and r.digest(baseline)==OLD_DIGEST and baseline['stage']==stage and baseline['browser']==browser
           and baseline['project']==r.P and baseline['application']==r.APP and baseline['archive']==r.ARCHIVE
           and baseline['candidate']==r.PATHS and baseline['dependencies']==r.DEPS
           and baseline['runtime']==r.ACCOUNT and baseline['builder']==r.BUILDER,'Historical preflight differs')
    # The exact prior browser receipt is also pinned by the archive and reviewed digest.
    return baseline

class RecoveryWriter(r.Writer):
    """No source uploads, Function creates/replacements or transport/IAM changes possible."""
    def __init__(self,token,raw,config,plan,blobs,rollback,allow_hosting=False):
        super().__init__(token,raw,config,plan,blobs,rollback)
        self.allow_hosting=allow_hosting
    def source(self):raise RuntimeError('Recovery forbids source upload')
    def create(self):raise RuntimeError('Recovery forbids Function creation')
    def post(self,url,body,method='POST',data=None):
        r.need(url==r.CF+r.TARGET+':generateDownloadUrl' or
               (self.allow_hosting and (url.startswith(r.HOST+r.SITE+'/') or url.startswith(r.UPLOAD+r.SITE+'/'))),
               'Recovery forbids mutation outside exact Hosting')
        return super().post(url,body,method,data)

def live_target(token,writer,baseline):
    # Reconcile the exact #5 operation, not a replacement callable.
    op=r.get(token,r.CF+OP)
    r.need(op.get('name')==OP and op.get('done') is True and not op.get('error')
           and op.get('response',{}).get('name')==r.TARGET,'Original create operation not proven successful')
    row,source=r.verified_callable(token,writer)
    response=op['response']
    revision=row['serviceConfig']['revision']
    r.need(isinstance(revision,str) and re.fullmatch(r'[a-z0-9-]+',revision)
           and response['buildConfig']['sourceProvenance']['resolvedStorageSource']==source
           and response['serviceConfig']['revision']==revision,'Existing callable is not original #5 revision/source')
    s=row['serviceConfig']
    r.need(s.get('availableMemory')=='256Mi' and str(s.get('availableCpu'))=='1'
           and s.get('timeoutSeconds')==60 and s.get('maxInstanceCount')==10
           and s.get('maxInstanceRequestConcurrency')==80 and s.get('ingressSettings')=='ALLOW_ALL',
           'Existing callable runtime differs')
    srv=r.get(token,r.RUN+r.SERVICE)
    r.need(srv.get('name') in {r.SERVICE,r.SERVICE.replace(r.P,r.N,1)}
           and srv.get('ingress')=='INGRESS_TRAFFIC_ALL' and not srv.get('reconciling')
           and isinstance(srv.get('template'),dict)
           and srv.get('terminalCondition',{}).get('state')=='CONDITION_SUCCEEDED'
           and srv.get('latestReadyRevision','').rsplit('/',1)[-1]==revision
           and srv.get('latestCreatedRevision','').rsplit('/',1)[-1]==revision,
           'Existing Cloud Run service not ready on original revision')
    # Only owner-managed invoker transport may transition; no revision or template drift.
    # Cloud Run metadata and reconciliation status can change when the owner changes only the invoker check.
    # Retain every other field, including template, labels, annotations, traffic and revision.
    stable_service={k:v for k,v in srv.items() if k not in {
        'invokerIamDisabled','etag','generation','observedGeneration','updateTime','lastModifier',
        'conditions','terminalCondition','reconciling'}}
    # Cloud Run v2 exposes the setting as a top-level field, not an annotation.
    # Do not normalize arbitrary annotation differences.
    target={'operation':OP,'revision':revision,'source':source,'functionDigest':r.digest(r.normal(row,'v2')),
            'serviceDigest':r.digest(stable_service)}
    r.same_baseline(token,baseline,True)
    return target,srv.get('invokerIamDisabled',False) is True

def inspect(token,writer,baseline):
    r.check_identity(token)
    r.same_baseline(token,baseline,True)
    r.public(r.BEFORE|{p:None for p in r.NEW}|r.DEPS)
    target,ready=live_target(token,writer,baseline)
    if ready:r.anonymous_denied()
    evidence={'baselineDigest':OLD_DIGEST,'target':target,'archive':r.ARCHIVE,
              'application':r.APP,'project':r.P,'historicalRun':FAILED_RUN}
    return {'status':'PASS_RECOVERY_READ_ONLY','evidence':evidence,
            'reviewedDigest':r.digest(evidence),'invokerIamDisabled':ready,'recordsWritten':0}

def publish(token,writer,baseline,report,expected,config,rows,plan,log,reviewed):
    r.need(expected.get('status')=='PASS_RECOVERY_READ_ONLY' and expected.get('recordsWritten')==0
           and expected.get('reviewedDigest')==reviewed==r.digest(expected.get('evidence'))
           and expected['evidence']==report['evidence'],'Reviewed recovery target or baseline differs')
    r.need(report['invokerIamDisabled'] is True,'Owner must configure only the existing service invocation transport; no publication')
    r.anonymous_denied()
    r.same_baseline(token,baseline,True)
    target,ready=live_target(token,writer,baseline)
    r.need(ready and target==report['evidence']['target'],'Callable changed after recovery verification')
    r.need(r.github('git/ref/heads/main')['object']['sha']==os.environ['GITHUB_SHA'],'Main advanced before Hosting preparation')
    log('PASS_EXISTING_CALLABLE_RECOVERED',revision=target['revision'])
    writer.allow_hosting=True
    r.publish_preview(token,writer,baseline,config,rows,plan,target['source'],target['revision'],log)

def main():
    mode,work,stage_path,preflight,failed,out,*prior=sys.argv[1:]
    e=os.environ;main_guard(e,mode)
    stage=r.stage_receipt(Path(stage_path));data,raw=r.assets(Path(work))
    baseline=historical(preflight,failed,stage)
    import google.auth
    from google.auth.transport.requests import Request as GoogleRequest
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production deployer identity')
    creds.refresh(GoogleRequest());token=creds.token
    out=Path(out);out.mkdir(parents=True,exist_ok=False)
    def log(event,**values):
        with (out/'journal.jsonl').open('a') as f:f.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    log('START_PROTECTED_RECOVERY',mode=mode,recordsWritten=0)
    try:
        h,config,rows=r.hosting(token);r.need(h==baseline['hosting'],'Original Hosting baseline moved; stop')
        plan,blobs=r.overlay(rows,data)
        writer=RecoveryWriter(token,raw,config,plan,blobs,h['version'])
        report=inspect(token,writer,baseline)
        r.put_json(out/'recovery.json',report)
        log('PASS_RECOVERY_READ_ONLY',reviewedDigest=report['reviewedDigest'],invokerIamDisabled=report['invokerIamDisabled'])
        if mode=='recover-inspect':
            r.need(not prior,'Unexpected prior receipt');return
        r.need(len(prior)==1,'Missing reviewed recovery inspection')
        expected=json.loads(Path(prior[0]).read_bytes())
        publish(token,writer,baseline,report,expected,config,rows,plan,log,e['REVIEWED'])
    except BaseException:
        log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':
    try:main()
    except (RuntimeError,ValueError,KeyError,OSError,zipfile.BadZipFile) as err:
        sys.exit('STOP_NO_RETRY '+(str(err) if isinstance(err,RuntimeError) else type(err).__name__))
