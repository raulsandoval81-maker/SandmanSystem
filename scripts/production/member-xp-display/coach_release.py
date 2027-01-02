"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/member-xp-display-production.yml'
APPROVAL = 'APPROVE_MEMBER_XP_DISPLAY_6_FILES'
BASE = '5d09ce45c0fa01bc29420ef0c7242b88b465f699'
# Run 53240667794, artifact 18443010714.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3260,
 'inventoryDigest': '4767004b99b0b2c1c49da71099171e55400699d364f14d3463e8aeceff5bf7df',
 'release': 'sites/sandman-main/channels/live/releases/1798859796828000',
 'version': 'sites/sandman-main/versions/04ae2f0e6ae836ea'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/assets/js/athlete-cleanup-copy.js': 'dc378c6b1194c8fc4764d38ae3187b5f26b508c8bdfaf9f3936cdb86a3381568',
 '/assets/js/athlete-profile-read.js': '52886346e6be2003ecf947c4e500d08315c703027347ddac487cec90d99f6360',
 '/athletes/profile/development-progress.js': '6b63ea85d6a02b43319f63f0ffdd2a8dd7d759381136a45993eb8890fe7d74b8',
 '/athletes/profile/mini-profile.js': 'f19de1f8e452673c0d1c53746798f82332d5d971dca606dd27379d494f141a02',
 '/athletes/profile/profile.js': '47155dff4c6bd81e30a2383b2c17d908189c9af4f4d371a811be53f7fb54fa97',
 '/parent/my-athlete/my-athlete.js': '6ec7d136c59919276cefaca821bab0125aebc4190410e0c516d04f84c76a0acd'}
NEW = {'/assets/js/athlete-cleanup-copy.js': '0e4933a1c3ce840d4c98de35094e783950afe0c0f9dbe44a68803911a657b940',
 '/assets/js/athlete-profile-read.js': 'edda751f77703a82de61976465d58c8ee65bdd559f5488cfb0303bf6887ab6c7',
 '/athletes/profile/development-progress.js': '0afe66f951fd16ab1430315f2f0302a95884035eb963dd2e426ae2b3948f994f',
 '/athletes/profile/mini-profile.js': '3c387b3c4d5421cc81685eafd4ede84b2c88ccf3be9eb876d645b7f27d8f72f9',
 '/athletes/profile/profile.js': 'f6d8de9f478815ee8d85c99e8f186befa8f62fa8d32875f597d662ca8edaa630',
 '/parent/my-athlete/my-athlete.js': 'a0f03e60cdcc6f307f0bddff16f83e47f5a3681f21661dbeb2be0f91d6d30f8a'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 6 and NEW.keys() == OLD.keys() and all(OLD.values()),
           'Expected six replacements')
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
        log('PASS_MEMBER_XP_DISPLAY_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=0, replacements=6, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact six-file member XP display candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('member-xp-display-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
