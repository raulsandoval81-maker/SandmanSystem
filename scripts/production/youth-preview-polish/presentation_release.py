"""Three existing Youth preview presentation files only; no Function or IAM writes."""
import gzip,json,os,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'scripts/production/youth-preview-1587'))
import production_release as r

FLOW='.github/workflows/youth-preview-polish-production.yml'
APPROVAL='APPROVE_YOUTH_PREVIEW_PRESENTATION_THREE_FILES'
VERSION='sites/sandman-main/versions/c2d706b777dd0348'
RELEASE='sites/sandman-main/channels/live/releases/1798839219138000'
PREFIX='/curriculum/youth-preview/'
OLD={PREFIX+'index.html':'0acb083639e32394d26d31253e77c16547878eb4c3806d6c29b3f72a12e64454',
     PREFIX+'preview.css':'461222ef015f9425f26b64de1a58b1ed18b689825c4fdd535277c84fae3f764a',
     PREFIX+'preview.js':'6532d764e8575ee5227b8cb8bbd9825f1421a7d16738a1fa25a7bc9be3d19fc7'}
NEW={PREFIX+'index.html':'d481d1a2e6a61eba27d76e4f7c5f109510c6d2aff82e7b0da1a65bf3631090c8',
     PREFIX+'preview.css':'e33097a1367ce26abdf071e502e27bd88011e75007eb57f94fb6298da7ba548c',
     PREFIX+'preview.js':'d9beb9431d2e487d36330227f5fc7968bfbda1ce750ff059f728254b4c51a8a6'}
def asset_bytes(root=ROOT):
    raw={p:(root/'public'/p.lstrip('/')).read_bytes() for p in NEW}
    r.need(set(raw)==set(OLD)==set(NEW) and all(r.sha(b)==NEW[p] for p,b in raw.items()),'Presentation candidate differs')
    return raw

def guard(e):
    fixed={'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
           'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+FLOW+'@refs/heads/main',
           'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':r.P,'APPROVAL':APPROVAL}
    r.need(all(e.get(k)==v for k,v in fixed.items()) and e.get('CONFIRM_HEAD')==e.get('GITHUB_SHA') and len(e.get('GITHUB_SHA',''))==40,'Wrong protected presentation context')
    r.need(r.github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main moved')
    run=r.github('actions/runs/'+e['GITHUB_RUN_ID'])
    r.need(run['path']==FLOW and run['head_sha']==e['GITHUB_SHA'] and run['head_branch']=='main' and run['event']=='workflow_dispatch' and run['run_attempt']==1,'Wrong run')
    reviews=r.github('actions/runs/'+e['GITHUB_RUN_ID']+'/approvals')
    r.need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready' and any(v['name']=='production' for v in x['environments']) for x in reviews),'Independent production review required')

class HostingWriter(r.Writer):
    def post(self,url,body,method='POST',data=None):
        r.need(url.startswith(r.HOST+r.SITE+'/') or url.startswith(r.UPLOAD+r.SITE+'/'),'Hosting only: non-Hosting operation forbidden')
        return super().post(url,body,method,data)
    def source(self):raise RuntimeError('No function writes')
    def create(self):raise RuntimeError('No function writes')

def overlay(rows,raw):
    r.need(set(NEW)==set(raw) and set(NEW)<=set(rows),'Unexpected Hosting baseline or scope')
    plan=dict(rows);blobs={}
    for p,data in raw.items():
        r.need(r.sha(data)==NEW[p],'Unapproved candidate bytes')
        gz=gzip.compress(data,compresslevel=9,mtime=0);h=r.sha(gz);plan[p]=h;blobs[h]=gz
    r.need(set(plan)==set(rows) and {p for p in plan if plan[p]!=rows[p]}==set(NEW),'Expected three replacements, no additions or deletions')
    return plan,blobs

def publish(token,raw,log):
    r.check_identity(token)
    h,config,rows=r.hosting(token)
    r.need((h['release'],h['version'])==(RELEASE,VERSION) and h['count']==3253,'Production moved since completed #11; stop')
    r.public(OLD)
    r.anonymous_denied()
    # Capture actual configuration and verify it is unchanged before/after only.
    f=r.functions(token,True);rules=r.rules(token)
    evidence={'hosting':h,'functions':f,'rulesDigest':rules}
    plan,blobs=overlay(rows,raw)
    writer=HostingWriter(token,b'',config,plan,blobs,VERSION)
    r.same_baseline(token,evidence,True)
    r.need(r.github('git/ref/heads/main')['object']['sha']==os.environ['GITHUB_SHA'],'Main advanced before preparation')
    log('PASS_EXACT_PREVIEW_BASELINE',version=VERSION)
    candidate=writer.prepare_hosting()
    log('INACTIVE_HOSTING_VERSION',version=candidate,rollback=VERSION)
    r.same_baseline(token,evidence,True);r.anonymous_denied()
    r.need(r.github('git/ref/heads/main')['object']['sha']==os.environ['GITHUB_SHA'],'Main advanced before publication')
    try:
        published=writer.publish(candidate)
        r.need(published['version']['name']==candidate,'Wrong publish response')
        for _ in range(10):
            if r.latest(token)[1]==candidate:break
            r.need(r.latest(token)==(RELEASE,VERSION),'Unexpected third Hosting release')
            r.time.sleep(3)
        else:raise RuntimeError('Hosting publication not confirmed')
        actual,actual_config,actual_rows=r.hosting(token)
        r.need(actual['version']==candidate and actual_config==config and actual_rows==plan,'Final Hosting differs')
        r.public(NEW);r.anonymous_denied();r.same_baseline(token,evidence,True,actual)
        log('PASS_PRESENTATION_ONLY',files=3,functionsWritten=0,recordsWritten=0,placementActivated=False,version=candidate,rollback=VERSION,release=actual['release'])
    except BaseException:
        if r.latest(token)[1]==candidate:
            writer.publish(VERSION)
            for _ in range(10):
                if r.latest(token)[1]==VERSION:break
                r.time.sleep(3)
            after,after_config,after_rows=r.hosting(token)
            r.need(after['version']==VERSION and after_config==config and after_rows==rows,'Rollback unverified')
            r.public(OLD);log('HOSTING_ROLLBACK_VERIFIED',version=VERSION)
        else:r.need(r.latest(token)==(RELEASE,VERSION),'Unexpected third release; no rollback attempted')
        raise

def main():
    raw=asset_bytes()
    if sys.argv[1:] == ['verify']:
        print('PASS exact three-file presentation candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('youth-preview-polish-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
