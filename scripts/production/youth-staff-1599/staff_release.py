"""One staff-only Hosting overlay from #1599. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/youth-staff-1599-production.yml'
APPROVAL = 'APPROVE_YOUTH_STAFF_V3_EIGHT_FILES'
APP = '7dc6542d7a2c018cd0f11df49e05afd47fa57a75'
# #1598 production run 53208657311, receipt 18428134712.
VERSION = 'sites/sandman-main/versions/beb18f2e5532126e'
RELEASE = 'sites/sandman-main/channels/live/releases/1798842237366000'
# Public identity-encoded bytes observed independently on both origins. None means 404.
OLD = {'/admin/curriculum/curriculum.js': '73175b1293ae277d068a23adf5237e481bbfd0288dbc30d797c01abd0f8eca68',
 '/assets/css/youth-instruction.css': None,
 '/assets/data/youth-instruction-v3.json': None,
 '/assets/js/youth-instruction.js': None,
 '/coaches/cards/youth/road2champion-placement-index.js': 'bacd6326741f225e744f9653b4f94fbb2f2f61360a5095b1475cd11b7b4489e8',
 '/coaches/cards/youth/z2h-boxing/index.html': 'bec20ad963888b6756526d1ed438d3efeaddce815adfb426fc12a92f820e5661',
 '/coaches/cards/youth/z2h-kickboxing/index.html': 'e9974858cd5e3268ac085f75ca7baebf59ca4c5db5f1652ce50a4de1b2184faa',
 '/coaches/cards/youth/z2h-wrestling/index.html': '758a0e32c4474ce6ee111670d4823fd28c3459ffc66f54ed15a5e097f362d1bf'}
NEW = {'/admin/curriculum/curriculum.js': '6ada065fa69aadfa50d962fb8e11b29ec530bd04cf2e072ab81822bbab09901f',
 '/assets/css/youth-instruction.css': '19d0c0d450a23f4df1f8ed215d50be2fdbcacffbdce134a77f456e2a2fbdb100',
 '/assets/data/youth-instruction-v3.json': '7aebd874ed21bca1af75b3aa018268319b303b5b8fd346701a93f3c91e73c146',
 '/assets/js/youth-instruction.js': 'b5860c96b687f9b22eb49219acfaf475b0531fd4ae10279b8559bbaa821f7043',
 '/coaches/cards/youth/road2champion-placement-index.js': '0a29cb9c7843699ac7835f59803146f88c958697e47ba848a61718c6f4006454',
 '/coaches/cards/youth/z2h-boxing/index.html': '27abbddcee571734317d748117e0f5e4f51de67fd7b58022a338af9d6da3d6f2',
 '/coaches/cards/youth/z2h-kickboxing/index.html': 'b39e351e3ff80869fc196e23dbab673a20489822c0f29e49b9ae5ef7df10842c',
 '/coaches/cards/youth/z2h-wrestling/index.html': 'b4908c10d14576d48dc9a3e14c7f66c1cf71a6b161c2b1dcfe26e360f2540d72'}

def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 8 and NEW.keys() == OLD.keys() and list(OLD.values()).count(None) == 3,
           'Expected five replacements and three additions')
    r.need(all(r.sha(b) == NEW[p] for p, b in raw.items()), 'Candidate differs from #1599')
    return raw

def guard(e):
    fixed={'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
           'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+FLOW+'@refs/heads/main',
           'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':r.P,'APPROVAL':APPROVAL}
    r.need(all(e.get(k)==v for k,v in fixed.items()) and e.get('CONFIRM_HEAD')==e.get('GITHUB_SHA') and len(e.get('GITHUB_SHA',''))==40,'Wrong protected staff release context')
    r.need(r.github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main moved')
    run=r.github('actions/runs/'+e['GITHUB_RUN_ID'])
    r.need(run['path']==FLOW and run['head_sha']==e['GITHUB_SHA'] and run['head_branch']=='main' and run['event']=='workflow_dispatch' and run['run_attempt']==1,'Wrong run')
    reviews=r.github('actions/runs/'+e['GITHUB_RUN_ID']+'/approvals')
    r.need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready' and any(v['name']=='production' for v in x['environments']) for x in reviews),'Independent production review required')


def public(expected):
    r.need(expected == OLD or expected == NEW, 'Unapproved public probe')
    for path, pin in expected.items():
        for origin in r.ORIGINS:
            url = origin + path.removesuffix('index.html') + '?staff1599=' + str(r.time.time_ns())
            status, body, _ = r.request(url)
            ok = status == 404 if pin is None else status == 200 and r.sha(body) == pin
            r.need(ok, 'Unexpected public bytes: ' + origin + path)

def non_targets(rows):
    return {p: h for p, h in rows.items() if p not in NEW}

def overlay(rows, raw):
    additions = {p for p, h in OLD.items() if h is None}
    r.need(len(rows) == 3253 and set(NEW) - rows.keys() == additions, 'Unexpected live paths')
    r.need(raw.keys() == NEW.keys(), 'Outside release scope')
    plan, blobs = dict(rows), {}
    for p, data in raw.items():
        r.need(r.sha(data) == NEW[p], 'Unapproved bytes')
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        plan[p] = r.sha(compressed)
        blobs[plan[p]] = compressed
    r.need(len(plan) == 3256 and {p for p in plan if rows.get(p) != plan[p]} == set(NEW)
           and non_targets(plan) == non_targets(rows), 'Unexpected overlay')
    return plan, blobs

def callable_digest(token):
    # The inherited inventory excludes the target callable, so pin it separately.
    row = r.get(token, r.CF + r.TARGET)
    r.need(row['name'] == r.TARGET and row['state'] == 'ACTIVE'
           and row['buildConfig']['entryPoint'] == r.NAME, 'Wrong read-only callable')
    return r.digest(r.normal(row, 'v2'))

def publish(token, raw, log):
    r.check_identity(token)
    h, config, rows = r.hosting(token)
    r.need((h['release'], h['version'], h['count']) == (RELEASE, VERSION, 3253), 'Live release moved')
    plan, blobs = overlay(rows, raw)
    public(OLD)
    target = callable_digest(token)
    evidence = {'hosting': h, 'functions': r.functions(token, True), 'rulesDigest': r.rules(token)}
    writer = HostingWriter(token, b'', config, plan, blobs, VERSION)

    def check(expected=None):
        r.same_baseline(token, evidence, True, expected)
        r.need(callable_digest(token) == target, 'Callable changed')
        r.anonymous_denied()
        if expected is None:
            r.need(r.github('git/ref/heads/main')['object']['sha'] == os.environ['GITHUB_SHA'], 'Main moved')
            r.need(r.latest(token) == (RELEASE, VERSION), 'Live baseline changed')

    check()
    log('VERIFIED_BASELINE', hosting=h, nonTargetDigest=r.digest(non_targets(rows)),
        oldPublic=OLD, oldHosting={p: rows.get(p) for p in NEW}, callableDigest=target)
    candidate = writer.prepare_hosting()
    log('INACTIVE_HOSTING_VERSION', version=candidate, rollback=VERSION)
    check()
    try:
        published = writer.publish(candidate)
        r.need(published['version']['name'] == candidate, 'Wrong publish response')
        for _ in range(10):
            live = r.latest(token)
            if live[1] == candidate:
                break
            r.need(live == (RELEASE, VERSION), 'Unexpected third Hosting release')
            r.time.sleep(3)
        else:
            raise RuntimeError('Hosting publication not confirmed')
        actual, actual_config, actual_rows = r.hosting(token)
        r.need(actual['version'] == candidate and actual_config == config and actual_rows == plan
               and non_targets(actual_rows) == non_targets(rows), 'Final Hosting differs')
        public(NEW)
        check(actual)
        log('PASS_STAFF_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=3, replacements=5, functionsWritten=0, recordsWritten=0, rollback=VERSION)
    except BaseException:
        live = r.latest(token)
        if live[1] == candidate:
            writer.publish(VERSION)
            for _ in range(10):
                if r.latest(token)[1] == VERSION:
                    break
                r.time.sleep(3)
            after, after_config, after_rows = r.hosting(token)
            r.need(after['version'] == VERSION and after_config == config and after_rows == rows, 'Rollback unverified')
            public(OLD)
            log('HOSTING_ROLLBACK_VERIFIED', hosting=after)
        else:
            r.need(live == (RELEASE, VERSION), 'Unexpected third release, no rollback attempted')
        raise

def main():
    raw=asset_bytes()
    if sys.argv[1:] == ['verify']:
        print('PASS exact eight-file staff candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('youth-staff-1599-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
