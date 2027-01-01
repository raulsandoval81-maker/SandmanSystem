"""One Youth Hosting overlay from #1601. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/youth-cards-1601-production.yml'
APPROVAL = 'APPROVE_YOUTH_CARDS_ELEVEN_FILES'
APP = '0780caad9b19e3ccec9678f7fe62a0b076454149'
# Run 53212937423, artifact 18430877753, PASS_STAFF_HOSTING_ONLY.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3256,
 'inventoryDigest': '38cd4263ef30447edc56a679f20a28e20c9508f1b9ae347285f4c23a0790143b',
 'release': 'sites/sandman-main/channels/live/releases/1798844816619000',
 'version': 'sites/sandman-main/versions/4a174891d4284ed9'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
# Both origins match the parent of #1601 exactly. None denotes a verified 404.
OLD = {'/admin/curriculum/curriculum.css': '8d86dd4ff345df0d8a50814d9b1797735c9ba2b1bc9ec21770ac02f57bd3e638',
 '/admin/curriculum/curriculum.js': '6ada065fa69aadfa50d962fb8e11b29ec530bd04cf2e072ab81822bbab09901f',
 '/admin/curriculum/index.html': '56394c981883b133175cb1c0323dde9d8471b928d19c40687ae36d07521f1ec8',
 '/assets/js/youth-simplified-skill-tree.js': 'dbfab98c39d80f28e253c19d2e3e708cc6b8ce71b94e1f5bd9203f8a15cb4fc5',
 '/coaches/cards/card-actions.js': '324af794326768f5897adb44a3bf8e9287d16a391c8b9891338a31aba9ce5c12',
 '/coaches/cards/youth/road2champion-placement-index.js': '0a29cb9c7843699ac7835f59803146f88c958697e47ba848a61718c6f4006454',
 '/coaches/cards/youth/working-card.css': None,
 '/coaches/cards/youth/working-card.js': None,
 '/coaches/cards/youth/z2h-boxing/index.html': '27abbddcee571734317d748117e0f5e4f51de67fd7b58022a338af9d6da3d6f2',
 '/coaches/cards/youth/z2h-kickboxing/index.html': 'b39e351e3ff80869fc196e23dbab673a20489822c0f29e49b9ae5ef7df10842c',
 '/coaches/cards/youth/z2h-wrestling/index.html': 'b4908c10d14576d48dc9a3e14c7f66c1cf71a6b161c2b1dcfe26e360f2540d72'}
NEW = {'/admin/curriculum/curriculum.css': 'b84a2ac0b618b484f6da22322bd19d002378a7571f3bde3969adbad51f358b68',
 '/admin/curriculum/curriculum.js': '80ce9c94a3bbc8070ada5025b59b67baf20b1bcb4e5195c3e2f2e17c07032aca',
 '/admin/curriculum/index.html': 'b75b3e5e902c9bc79849be512732c039d0034bcf76b28c65047de2db55ac515e',
 '/assets/js/youth-simplified-skill-tree.js': 'b9c11582492c1c3b50dd2229ade3f9f3240ae6b4f6877cde2db395b62142f640',
 '/coaches/cards/card-actions.js': '11b87ad7b59e84ea927b9bb7aa33d00439b6971e124a0863aaf4d55790cc7ab4',
 '/coaches/cards/youth/road2champion-placement-index.js': '0ce10a46a1fde82f3b373b3e9c90d822da317049b7cfee0e37d5ec537b110b14',
 '/coaches/cards/youth/working-card.css': 'ca91f19a31d36ffe09a3fc5f71702d02587f5962b47fd8ac78bde18f19f18920',
 '/coaches/cards/youth/working-card.js': '7f0b67ef4858e34d7d556f340ce011ec287d86eb2e3bdad6690c637809abf033',
 '/coaches/cards/youth/z2h-boxing/index.html': 'b8c1a3938fb1da32e587f450019c76126fae98bc9abfd65480499c19d9dd0e16',
 '/coaches/cards/youth/z2h-kickboxing/index.html': '4ecd5ee164809c2af03bade09575246c182920551a95e9a61c1d7664db9d8a7a',
 '/coaches/cards/youth/z2h-wrestling/index.html': '020db884dec3cf6c1926214399e04c37db93786f6622736e025017071f5aeab6'}

def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 11 and NEW.keys() == OLD.keys() and list(OLD.values()).count(None) == 2,
           'Expected nine replacements and two additions')
    r.need(all(r.sha(b) == NEW[p] for p, b in raw.items()), 'Candidate differs from #1601')
    return raw

def guard(e):
    fixed={'GITHUB_REPOSITORY':r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
           'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':r.REPO+'/'+FLOW+'@refs/heads/main',
           'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':r.P,'APPROVAL':APPROVAL}
    r.need(all(e.get(k)==v for k,v in fixed.items()) and e.get('CONFIRM_HEAD')==e.get('GITHUB_SHA') and len(e.get('GITHUB_SHA',''))==40,'Wrong protected Youth release context')
    r.need(r.github('git/ref/heads/main')['object']['sha']==e['GITHUB_SHA'],'Main moved')
    run=r.github('actions/runs/'+e['GITHUB_RUN_ID'])
    r.need(run['path']==FLOW and run['head_sha']==e['GITHUB_SHA'] and run['head_branch']=='main' and run['event']=='workflow_dispatch' and run['run_attempt']==1,'Wrong run')
    reviews=r.github('actions/runs/'+e['GITHUB_RUN_ID']+'/approvals')
    r.need(any(x['state'].lower()=='approved' and x['user']['login']=='getathleteready' and any(v['name']=='production' for v in x['environments']) for x in reviews),'Independent production review required')


def public(expected):
    r.need(expected == OLD or expected == NEW, 'Unapproved public probe')
    for path, pin in expected.items():
        for origin in r.ORIGINS:
            url = origin + path.removesuffix('index.html') + '?cards1601=' + str(r.time.time_ns())
            status, body, _ = r.request(url)
            ok = status == 404 if pin is None else status == 200 and r.sha(body) == pin
            r.need(ok, 'Unexpected public bytes: ' + origin + path)

def non_targets(rows):
    return {p: h for p, h in rows.items() if p not in NEW}

def overlay(rows, raw):
    additions = {p for p, h in OLD.items() if h is None}
    r.need(len(rows) == 3256 and set(NEW) - rows.keys() == additions, 'Unexpected live paths')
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
        log('PASS_CARDS_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=2, replacements=9, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact eleven-file Youth candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('youth-cards-1601-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
