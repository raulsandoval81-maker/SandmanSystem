"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/member-profile-polish-production.yml'
APPROVAL = 'APPROVE_MEMBER_PROFILE_POLISH_12_FILES'
BASE = 'ec4e0ad282016412b3ca6de401a9bca164628ac3'
# Youth belt publication run 53247815616, receipt artifact 18444929600.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3260,
 'inventoryDigest': '39e69441e71efe734ca4588c1b8d489323d0aca1eecbf07ff88a5f0f4e324580',
 'release': 'sites/sandman-main/channels/live/releases/1798864003601000',
 'version': 'sites/sandman-main/versions/5f736de9f3cf2935'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/assets/css/athlete-rank-portrait.css': '3504797c0eb567f5f4bbb861390244e296e6ac219166c45e1a21ca87edbb0401',
 '/assets/js/simplified-skill-tree-presentation.js': '461ad0ca2d7606ac9cc2e321bfc62047d2a32df4fe790b0f4484d553447be44e',
 '/assets/js/youth-simplified-skill-tree.js': 'b9c11582492c1c3b50dd2229ade3f9f3240ae6b4f6877cde2db395b62142f640',
 '/athletes/profile/adult-profile.html': 'aa9c18793844e432c0c466b104e3a1b63e956f559b665f520c4fac0e677467c5',
 '/athletes/profile/athlete-profile.html': '12803b9da9278cf50277461cd8beeb135c6c40364337244fdd9728e749a72000',
 '/athletes/profile/mini-profile.html': 'e8a16dc3352454051af9ee2cb5467a87a130ba6b819fa62a886a5b44f2729d02',
 '/athletes/profile/mini-profile.js': '3c387b3c4d5421cc81685eafd4ede84b2c88ccf3be9eb876d645b7f27d8f72f9',
 '/athletes/profile/profile.js': 'f6d8de9f478815ee8d85c99e8f186befa8f62fa8d32875f597d662ca8edaa630',
 '/coaches/cards/youth/road2champion-placement-index.js': '85a597cbb73867fd0f4b732ce5bd22c29dd57816a36b6e347b5f3b0df00b021f',
 '/coaches/cards/youth/z2h-boxing/index.html': '55f0cf76e6e1a7e33b565a677a5c4b3de739756d193b2e3073e13b6a1955f4ed',
 '/coaches/cards/youth/z2h-kickboxing/index.html': 'ea6274f8c371440b453cac8d9100580f32c8104afe5527c2c26bd0a1176b2a3c',
 '/coaches/cards/youth/z2h-wrestling/index.html': 'badf635b01d79aac5302ad2a96d41ed290e8d8269b1471aa9fd66605971931c1'}
NEW = {'/assets/css/athlete-rank-portrait.css': '48abf6070423494d9a76212057fac4d383ad95e3256c94db08abb1a693123314',
 '/assets/js/simplified-skill-tree-presentation.js': '09d5e51568c7682a547769c3bda157ca570e655c36ccbea948ab636c0e43a83b',
 '/assets/js/youth-simplified-skill-tree.js': '8536493ad35e69cc04a1c490d62b301115b079471712e7634695c8d55532444d',
 '/athletes/profile/adult-profile.html': 'e29f18674d432aab3ca92954ab79bf6cfac6165818247cd5a71d1f17e99b3f3f',
 '/athletes/profile/athlete-profile.html': '037fb3825a0472fc022829a1bf90f8ede1e77fff6f8840fe9a5482e5a48dd6a8',
 '/athletes/profile/mini-profile.html': '52c2f4a2a1238f2f27facc5f5140ab9013f2b2c47fcba5cbacff2c889280ab66',
 '/athletes/profile/mini-profile.js': 'ef25b4c2fbe3c8042277e3601a194f611db373bde2c901b9c90c8c50e9ae6189',
 '/athletes/profile/profile.js': '74d7fdfe48373bc281f7e4890f333482a8d3e3004abcfed89e33d0efc98c7209',
 '/coaches/cards/youth/road2champion-placement-index.js': '86505f09d0b6a4f7640e475669bbdfd8d7316258cb76a6e12f9c534345a65fa2',
 '/coaches/cards/youth/z2h-boxing/index.html': '98864f7cd2457fe5ba8c6ce21148859c641cf631b6d9d0060245accd536da2b1',
 '/coaches/cards/youth/z2h-kickboxing/index.html': '9f7e9d0fcbde5099a5eeb100317d026ad2faf6ef60195d216c14dbff11ecdbb3',
 '/coaches/cards/youth/z2h-wrestling/index.html': '012e9c9c4d856859d622b294203ab34165eb9e703d73bb9a30e161a266bb5b2a'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 12 and NEW.keys() == OLD.keys() and all(OLD.values()),
           'Expected twelve replacements')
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
        log('PASS_MEMBER_PROFILE_POLISH_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=0, replacements=12, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact twelve-file member profile polish candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('member-profile-polish-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
