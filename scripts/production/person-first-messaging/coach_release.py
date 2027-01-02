"""Person-first messaging Hosting release. No backend or record changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/person-first-messaging-production.yml'
APPROVAL = 'APPROVE_PERSON_FIRST_MESSAGING_9_FILES'
BASE = '700a3d5de6890b0483c1a1042ce67d463ce94438'
# Member profile publication run 53250098169, receipt artifact 18446391402.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3260,
 'inventoryDigest': '1368eb7dd484999740b9bcfcb710a4466d31ea1ec16f9356799eb115622de1f2',
 'release': 'sites/sandman-main/channels/live/releases/1798865359831000',
 'version': 'sites/sandman-main/versions/055ac363e4486e7c'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/assets/js/person-first-messages.js': None,
 '/communications/athlete/messages.html': '3c51990467f6f4c13ff274168b13b1156d040ebec37a969b015916fdf50d8d30',
 '/communications/coach/coach-thread.html': 'b6c31863204e6556789cd081c60cd6fe53499de70f785b92e9de0150ece45ebf',
 '/communications/coach/hub.html': 'c88a30a0e855be4faa60c5b01c0adb2db9f67efcb09220c74c63c38a28308546',
 '/communications/coach/hub.js': '89cdbe00659dbf9e43d674242938124a31e81d8c738aea907b3bf8d6e54b44d3',
 '/management/hub/messages.html': '2919d72e3d49c805e030a6ebde2a079cb22dedde710133916b7c63683f9d87f9',
 '/parent/messages/conversations.js': 'ba8ad8f0af8e5beede9c0f6219c2cd954998f0ca4958d0d3c15514f5a1f034e2',
 '/parent/messages/index.html': '0fbd5ef356c9f4138f8d79f54097512ce1c262c1fd8577347c09f3fca49ae9d0',
 '/parent/messages/person-first.css': None}
NEW = {'/assets/js/person-first-messages.js': '333f8385fc66265a3c96f0a495776d1e42c67a980688a8289a4ee82e88de5d12',
 '/communications/athlete/messages.html': 'cd38d56e19ba4b925a424d70a05fc7c9de00fb5d59e5f97e97722d02e9a353dc',
 '/communications/coach/coach-thread.html': '890d4710eb9f1eb231ff08e9efb182b3e855a8f25c075750ae3f1c3bffebec13',
 '/communications/coach/hub.html': '36adb04a651060f9af33cbebb1b6e115e553a32e474d9a647bf244cce485f448',
 '/communications/coach/hub.js': 'de90c14a0b1780d6ec2f36ea7bc1c9782b5f0e95f93ab7c8b586d4b4dded25d4',
 '/management/hub/messages.html': 'e21479524943625a27f247e8b5a16706c995057bc1feddf696489234a1b28a1b',
 '/parent/messages/conversations.js': 'fae6b7f460b3891eae8ba61b33e276671d5ab8d6882b246cfac9e1b841a0f518',
 '/parent/messages/index.html': '2b45e2c0811395b645a9570c2dbb0bd6a88157631f29da25083964c7209788bb',
 '/parent/messages/person-first.css': 'b98e80d9779ece1c3c00299e74cb3c25891e2791d0dde75ebe1a2e8b702f556d'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 9 and NEW.keys() == OLD.keys() and sum(v is None for v in OLD.values()) == 2,
           'Expected seven replacements and two additions')
    r.need(all(r.sha(b) == NEW[p] for p, b in raw.items()), 'Candidate differs from approved scope')
    return raw

def guard(e):
    fixed={'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
           'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+FLOW+'@refs/heads/main',
           'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':r.P,'APPROVAL':APPROVAL}
    r.need(all(e.get(k)==v for k,v in fixed.items()) and e.get('CONFIRM_HEAD')==e.get('GITHUB_SHA') and len(e.get('GITHUB_SHA',''))==40,'Wrong protected Coach release context')
    r.need(r.github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main moved')
    run=r.github('actions/runs/'+e['GITHUB_RUN_ID'])
    r.need(run['path']==FLOW and run['head_sha']==e['GITHUB_SHA'] and run['head_branch']=='main' and run['event']=='workflow_dispatch' and run['run_attempt']==1,'Wrong run')
    reviews=r.github('actions/runs/'+e['GITHUB_RUN_ID']+'/approvals')
    r.need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready' and any(v['name']=='production' for v in x['environments']) for x in reviews),'Independent production review required')


def public(expected):
    r.need(expected == OLD or expected == NEW, 'Unapproved public probe')
    for path, pin in expected.items():
        for origin in r.ORIGINS:
            url = origin + path.removesuffix('index.html') + '?coachops=' + str(r.time.time_ns())
            status, body, _ = r.request(url)
            ok = status == 404 if pin is None else status == 200 and r.sha(body) == pin
            r.need(ok, 'Unexpected public bytes: ' + origin + path)

def non_targets(rows):
    return {p: h for p, h in rows.items() if p not in NEW}

def overlay(rows, raw):
    additions = {p for p, h in OLD.items() if h is None}
    r.need(len(rows) == 3260 and set(NEW) - rows.keys() == additions, 'Unexpected live paths')
    r.need(raw.keys() == NEW.keys(), 'Outside release scope')
    plan, blobs = dict(rows), {}
    for p, data in raw.items():
        r.need(r.sha(data) == NEW[p], 'Unapproved bytes')
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        plan[p] = r.sha(compressed)
        blobs[plan[p]] = compressed
    r.need(len(plan) == 3262 and {p for p in plan if rows.get(p) != plan[p]} == set(NEW)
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
    r.need(h == BASELINE and r.digest(rows) == BASELINE['inventoryDigest']
           and r.digest(config) == BASELINE['configDigest'], 'Live release, inventory or configuration moved')
    plan, blobs = overlay(rows, raw)
    public(OLD)
    target = callable_digest(token)
    r.need(target == CALLABLE_DIGEST, 'Callable differs from verified release')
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
        log('PASS_PERSON_FIRST_MESSAGING_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=2, replacements=7, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact nine-file person-first messaging candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('person-first-messaging-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
