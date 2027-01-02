"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/member-youth-belt-production.yml'
APPROVAL = 'APPROVE_MEMBER_YOUTH_BELT_4_FILES'
BASE = 'b1c2e60119d1617de13974f1a9533bc1937eb320'
# Communications publication run 53246556629, receipt artifact 18445106688.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3260,
 'inventoryDigest': 'afcf711e78db070ccfbd550fe7192ce1bbc5b6d94c9418674673e835c2d0710c',
 'release': 'sites/sandman-main/channels/live/releases/1798863402892000',
 'version': 'sites/sandman-main/versions/c2ae4a332662b900'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/assets/css/current-belt-polish.css': '9276fee118bb713b89905f1e681b551b7e647bd583fb9b9f9b429e5186dc4834',
 '/athletes/profile/mini-profile.html': 'bf019a2af78fe016114ca64b2f76e7a356c1cc42264ea163a277371972e1c4e5',
 '/parent/my-athlete/index.html': '3b1d2080cef91f00878f5bf77720bbb881629b0c8e45c72ce0452d304dd98c90',
 '/parent/my-athlete/my-athlete.js': 'a0f03e60cdcc6f307f0bddff16f83e47f5a3681f21661dbeb2be0f91d6d30f8a'}
NEW = {'/assets/css/current-belt-polish.css': '54b63c427187c39db242368a79c5926ccaba4517938d994c45cd1bdad79d46cd',
 '/athletes/profile/mini-profile.html': 'e8a16dc3352454051af9ee2cb5467a87a130ba6b819fa62a886a5b44f2729d02',
 '/parent/my-athlete/index.html': '804aff0683947ebee0891554673208a9b59d7a9fa1040376d1c2198537026c93',
 '/parent/my-athlete/my-athlete.js': 'a69757837a296e2772dfb26ba9263be9227f2ec39c6369ceed651d174c3fb98a'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 4 and NEW.keys() == OLD.keys() and all(OLD.values()),
           'Expected four replacements')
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
    r.need(len(rows) == 3260 and NEW.keys() <= rows.keys(), 'Unexpected live paths')
    r.need(raw.keys() == NEW.keys(), 'Outside release scope')
    plan, blobs = dict(rows), {}
    for p, data in raw.items():
        r.need(r.sha(data) == NEW[p], 'Unapproved bytes')
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        plan[p] = r.sha(compressed)
        blobs[plan[p]] = compressed
    r.need(len(plan) == 3260 and {p for p in plan if rows.get(p) != plan[p]} == set(NEW)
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
        log('PASS_MEMBER_YOUTH_BELT_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=0, replacements=4, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact four-file member Youth belt candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('member-youth-belt-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
