"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/coach-operations-production.yml'
APPROVAL = 'APPROVE_COACH_OPERATIONS_14_FILES'
BASE = 'a92e33e175a729124badafe4a2437a68269048a4'
# Run 53224704875, artifact 18436081682, PASS_COACH_HOSTING_ONLY.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3258,
 'inventoryDigest': '500f4be6007cdf3fb958ab761371361ede3e354c7779107d8ea4f754f6dac179',
 'release': 'sites/sandman-main/channels/live/releases/1798850796620000',
 'version': 'sites/sandman-main/versions/121447423172d16c'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/coaches/_ui/operations-hub.css': '278295c8dd6e57e2ad8556fa02ab7f10328bfc741077c7b94c0e47c3a1351ce7',
 '/coaches/cards/adult/index.html': 'ce1c9e0d26e644e08f982900eb621c3d8c0bfe7d1ca9798dda5329aecc19c312',
 '/coaches/cards/adult/q2m-mma/index.html': '8ca93fcae008791d52949211fb09a95376995c4f49584f913104df93c48f2413',
 '/coaches/cards/adult/q2m-mma/t0/index.html': '01201aba8ca1137770dcaf4b705ca8877e2af4bb8e2da47d379410fba0bce98b',
 '/coaches/cards/adult/q2m-mma/t1/index.html': '5841a3f0d5730ed2c2b0ebb906df42cbeb65aad8b9d8478bdc6a179a7fa50daf',
 '/coaches/cards/adult/q2m-mma/t2/index.html': '28eab23a8bcf9c003c8f9b308e0bd3de1eed4cc4fa057937a3c4de2e2f7edd97',
 '/coaches/cards/adult/q2m-mma/t3/index.html': 'f5215611d55dc79e663fc18fd01fbcdc9aa12e5769786e8e72bea2693d024afd',
 '/coaches/cards/adult/q2m-mma/t4/index.html': '5d9f445f98aa635922d84886b84ce1f381dfa9b723c73f38f7063a4f6130acf7',
 '/coaches/cards/coach-curriculum-workspace.css': '8eaa1a81655649f6c272f404db481bed188cf9f520d0d8ace073c5bde0a8bc35',
 '/coaches/cards/master/index.html': '71922b0ed13a212faa80727965c5c2135da4412f1ddbbe74fbbbe78e79648722',
 '/coaches/cards/teen/index.html': '0e8d573cbdbe3d25cbb88916fe18a0ceb6bfefc4a888dc1e0eec405dc95a8954',
 '/coaches/cards/youth/index.html': '8822c0a485d4a1b4ff4d9ceb166fab35efe29d72a3214d8c5281aee098b4f381',
 '/coaches/cards/youth/working-card.js': '258232ac0fcc05e56d3774d19cbdc1e8b5ae6567641f661e4840660d7bacd5a4',
 '/communications/coach/schedule.html': '51f7b9f2c07dbe50ba7602e0e9da5adb0d18545244d2d97320e998bb6af88421'}
NEW = {'/coaches/_ui/operations-hub.css': '0cb6b9dd0c5e79b96b76764a49a1728a32a6cb08c923c91d42a5b218e972640b',
 '/coaches/cards/adult/index.html': 'f5228e2cdd49f60b2269d56e0bc15a31ce79038c11f14c3c03b2a1155aa5cf13',
 '/coaches/cards/adult/q2m-mma/index.html': 'd0106748a0967a27fe5dacd2b7bbd075ebd6d935e889961720f9785bcba36857',
 '/coaches/cards/adult/q2m-mma/t0/index.html': '6b1cac324beb31df6d39fffbb994707f5704b05602239b0ade598515e9b7ffa1',
 '/coaches/cards/adult/q2m-mma/t1/index.html': '0eb4d4c93c6c69f41c96c2bec278373342bc299a24e2568da008596e9fdff346',
 '/coaches/cards/adult/q2m-mma/t2/index.html': 'a9a063040031ae98ac036145db3bfba49bbdaf6f342548c16ddbaa198e90ef5d',
 '/coaches/cards/adult/q2m-mma/t3/index.html': '483eb8559177ba698e8679ca16b820f026832ebd5dc94e732962a2da428b5204',
 '/coaches/cards/adult/q2m-mma/t4/index.html': '4c671642f5692cea488a8a21280ef0e04977053fbde46b84c8e86c5079ac44cd',
 '/coaches/cards/coach-curriculum-workspace.css': '9aaf47032be145f852a4dfefecd949262cd3a45df7d234a01f09c929fffc129d',
 '/coaches/cards/master/index.html': 'f5b65110df298c5fe5e40dad8578ed99dd3005c3b4e8bb032e2b29a5487c15b4',
 '/coaches/cards/teen/index.html': '760e17af9330680e57f3743845e79b7167811353fb409483ebf96e1cd83c21e1',
 '/coaches/cards/youth/index.html': 'da565db7a91f1e256b6f294359b7e2a245cecdf55ad1ccf1fc8278a988124ef0',
 '/coaches/cards/youth/working-card.js': 'd82032830ad4de996d4038bf204ae90bda2906fce05d57a0a07e803947b61667',
 '/communications/coach/schedule.html': '3b7e3a0fa64ed0d82580dc6cc9bbe0c8a021177292001a1a38ca9f0f4799b15d'}

def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 14 and NEW.keys() == OLD.keys() and all(OLD.values()),
           'Expected 14 replacements')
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
            ok = status == 200 and r.sha(body) == pin
            r.need(ok, 'Unexpected public bytes: ' + origin + path)

def non_targets(rows):
    return {p: h for p, h in rows.items() if p not in NEW}

def overlay(rows, raw):
    r.need(len(rows) == 3258 and NEW.keys() <= rows.keys(), 'Unexpected live paths')
    r.need(raw.keys() == NEW.keys(), 'Outside release scope')
    plan, blobs = dict(rows), {}
    for p, data in raw.items():
        r.need(r.sha(data) == NEW[p], 'Unapproved bytes')
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        plan[p] = r.sha(compressed)
        blobs[plan[p]] = compressed
    r.need(len(plan) == 3258 and {p for p in plan if rows.get(p) != plan[p]} == set(NEW)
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
        log('PASS_OPERATIONS_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=0, replacements=14, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact 14-file Coach candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('coach-operations-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
