"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/coach-refinement-production.yml'
APPROVAL = 'APPROVE_COACH_REFINEMENT_37_FILES'
BASE = 'a22ed8675e1f57c91ee2364b82b2ce8616580951'
# Run 53228174287, artifact 18437556157, PASS_OPERATIONS_HOSTING_ONLY.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3258,
 'inventoryDigest': '05748a3d4298ee78d14ca81b8a6a8731cb58171a277bbf9cf691d22334fc03cd',
 'release': 'sites/sandman-main/channels/live/releases/1798853008590000',
 'version': 'sites/sandman-main/versions/06a96ee4404355b6'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/coaches/_ui/coach-shell.js': 'a61cb04cf54430ba37e0aece6416f125194bccb30efbdb63ed1e7e3aca078d1d',
 '/coaches/cards/coach-curriculum-workspace.css': '9aaf47032be145f852a4dfefecd949262cd3a45df7d234a01f09c929fffc129d',
 '/coaches/cards/conditioning/index.html': 'b0a6a74619ef44329cce48cb8b9b23bca3e3a01b81cbb7b7ab59d64f9a333da0',
 '/coaches/cards/games/index.html': '0dadb61ff8508ea4074f48bd5f41ed5fc54979d4ebb7385699c5de23b4e70a55',
 '/coaches/cards/mat-talk/shared/mat-talk-shared.css': '6ea3fb958abe5d9093355eec21700bea11a33c33efd5d20cc12566d8bc9a39bc',
 '/coaches/cards/mat-talk/teen/gratitude/opportunity.html': '52bfc9de34eb9ec7bf2b57b6925327a8ce36fd57bdb1de277673714a3cf631e4',
 '/coaches/cards/mat-talk/teen/gratitude/respect-the-room.html': 'a84644f50d4a16828c29ba249d8a56047458dd9e5d6671d6c7a79088b14b55f4',
 '/coaches/cards/mat-talk/teen/gratitude/respect-your-partner.html': 'e910ac2f1b0adeabcbd6f73afe4ff5d19f6d57faf77bb916b8edcafff3021cff',
 '/coaches/cards/mat-talk/teen/identity/code.html': '174320cde378de06ca9db63be138cc28e830637cfb82e8ba4a813a0455b8f599',
 '/coaches/cards/mat-talk/teen/identity/creed.html': '9a4121fd3779de091d5d9c49433f29b14958b2de5d2a0fe53cb05f44280786c7',
 '/coaches/cards/mat-talk/teen/identity/goal.html': '4a617aa4ea406124961f942b3c94542ea607f0dc835417c1f28fb7afed2b715c',
 '/coaches/cards/mat-talk/teen/identity/mission.html': '3138429f6081e81718858f59976e26a402757b2439f2d1c339e67caf406aa9ae',
 '/coaches/cards/mat-talk/teen/reflect/adjust.html': 'b96cf75c8bbf2c49675f9749065a4eee041f2f1e23b2ff14b00b61ff8d0ab289',
 '/coaches/cards/mat-talk/teen/reflect/own-it.html': 'a7de52166b5b8dc4d231d0dcbdfa951ff6f11f0b35ee7e5ae6a6b90891704a61',
 '/coaches/cards/mat-talk/teen/reflect/review.html': 'f9e84f6317bf0f7e2c44e7ab33bfd76d7f47755837108e4965385346e1e5a81b',
 '/coaches/cards/mat-talk/teen/system/combat.html': '2665f3d0536abc4af03d331e81dc3f682619a495ab710e7ea11ca328780276f1',
 '/coaches/cards/mat-talk/teen/system/honor.html': '7b408ce13efc1d998216536feee17b05f804ac2666661560a78580809001fa99',
 '/coaches/cards/mat-talk/teen/system/strength.html': 'ff42879c89fd9787d4c078c77b4eccade2db5e8c0f566271a2a8730dd53c1ada',
 '/coaches/cards/mat-talk/teen/work/daily-work.html': '120853dff918b88fb11fc96fa5806b9aa1e906123f5997f7eb2d07e3970a294f',
 '/coaches/cards/mat-talk/teen/work/finish.html': '72f5fc7bb43cf5eee35b93e741d12d89710b32386427f6d50d888926263366c0',
 '/coaches/cards/mat-talk/teen/work/full-part-time.html': 'f5a80ec0adea8ea14838750266ab2d98f741dcf68182dac21c917242632fbe5e',
 '/coaches/cards/mat-talk/teen/work/no-shortcuts.html': '2732a9525276385e231314acf3a7578679f5c177cae25f1d9e71aeae26847f87',
 '/coaches/cards/mat-talk/teen/work/show-up.html': 'a6a0ec64e10e1933d3e0514e81fc6ed903632203c3a611424d03439f2c752eb4',
 '/coaches/cards/mat-talk/youth/standards/attitude.html': 'd792fdaaed3a3f75c4ac6b59cf3964a47ecb8fa38bc4eb3a3e73bdc06188cd5a',
 '/coaches/cards/mat-talk/youth/standards/effort.html': '1e21991fe671970926b077abde1655b774c25ac400fd96efbf6f14f2c55cc7e0',
 '/coaches/cards/mat-talk/youth/standards/fear.html': 'ffa28c75d363470a8bdc12d0187348bc585ce76777b898821b6fc5fd02012d5f',
 '/coaches/cards/mat-talk/youth/standards/focus.html': '6a2c7fe184c694b7150864d78c98dcbcf83136e38baf5d918b2b6e59124106ac',
 '/coaches/cards/mat-talk/youth/standards/full-part-time.html': 'f5a80ec0adea8ea14838750266ab2d98f741dcf68182dac21c917242632fbe5e',
 '/coaches/cards/mat-talk/youth/standards/respect.html': '4965ccf6232da17ef485ec8b4be57fcd6dbb884cd5a81be085ba45ef24f96064',
 '/coaches/cards/youth/index.html': 'da565db7a91f1e256b6f294359b7e2a245cecdf55ad1ccf1fc8278a988124ef0',
 '/coaches/cards/youth/working-card.css': '107d0b5e00bfa1ffb3a073873b015d700314dd0a9864d87304ccfd735a14e0eb',
 '/coaches/cards/youth/working-card.js': 'd82032830ad4de996d4038bf204ae90bda2906fce05d57a0a07e803947b61667',
 '/coaches/hub/hub.css': '1e060c245b0ccb405a63e1fdc561d97a9ce1e77634135a485db89e3d88ac6488',
 '/coaches/hub/index.html': '3dd96e6e61b8df1b196a514cc5e6e2a1b6cb0fc5a3e38837f73c45adac236fd8',
 '/coaches/hub/operation-counts.js': '45de21f8b73d324eeb58fb2b0af3b2f381097901aadb435ca9623f2a74bf27ee',
 '/coaches/team/index.html': '830300aefb1a4f4819064da887ed1a1f87fe7ea356621ccca82ae116be983d21',
 '/coaches/today/index.html': '5680142cc1a27c7a4c210fa7e24c1a5777b644eea22470745bd7caf7bf8012ce'}
NEW = {'/coaches/_ui/coach-shell.js': '9d1c3f4174ef8c98c279a25dc7327976766d6b0959586191e3c213fee32c01b9',
 '/coaches/cards/coach-curriculum-workspace.css': 'af981755233b5561232bb3a40e4aad0287e8f1a04aec0789eed37238af57de40',
 '/coaches/cards/conditioning/index.html': 'e983a7b2f2454c8c51be41576180606a733ee870d7077fb092c906a3c37a0403',
 '/coaches/cards/games/index.html': 'a430bf6ef2fc46b382a06f7e6adc0df94593107c42652f1fe15973aa6c885416',
 '/coaches/cards/mat-talk/shared/mat-talk-shared.css': '44196eab71281322e78eabc13961bcc823a3f424da3cf8b27a80b4b5e339b304',
 '/coaches/cards/mat-talk/teen/gratitude/opportunity.html': '251158d8e6182532ad6e8ab490eb7d468fb6dded54949c9155d482b7a0c1a02a',
 '/coaches/cards/mat-talk/teen/gratitude/respect-the-room.html': '7b013016b185912b4751dc8afa78359aad44d7dfdb6a475d16f04b1353c6c0b6',
 '/coaches/cards/mat-talk/teen/gratitude/respect-your-partner.html': '18b9cbf7ba2fb95e65c25cf9d800ef3e09f76345495787bbba2ee39ee0ebdfdb',
 '/coaches/cards/mat-talk/teen/identity/code.html': 'e097f3685efd60d571a3367e3c0bf808bd3cd6af9254d2c25b7f3f925b7d213f',
 '/coaches/cards/mat-talk/teen/identity/creed.html': 'caac4ae6e597ceefe066e3cdd52f7e417577976f5928fb6e61ff1151d9c75d56',
 '/coaches/cards/mat-talk/teen/identity/goal.html': 'dd30809a891b26a3f25d4fce74ec5832d4318978f3d3a4560a08c45b6a206035',
 '/coaches/cards/mat-talk/teen/identity/mission.html': 'd15426b72be044fdeaf395abe827fabec2ddc9c2b0a2d7450aad76e86a38eaa5',
 '/coaches/cards/mat-talk/teen/reflect/adjust.html': '7f0ccd5a3a8a29a96f4b4404043c54b4cc476d75d5790d967d432d96acdc7bb7',
 '/coaches/cards/mat-talk/teen/reflect/own-it.html': 'd8d1dce63f73fd700b8d1a6396cc97858c404b28bf04b766cea1c657edfe140b',
 '/coaches/cards/mat-talk/teen/reflect/review.html': '5c7430b9632a14a5387d834e690bb5150f90459eb243ee4fa0b6c02c25129995',
 '/coaches/cards/mat-talk/teen/system/combat.html': '5a94bc81f1b4011a9c56761b08981e5ff541a3248ce4d8bc6dc4ba1859c6decb',
 '/coaches/cards/mat-talk/teen/system/honor.html': 'af35dd8a9c3f1685bb2552bc3177846b16331180c448b9dd1267a8dbcc82da63',
 '/coaches/cards/mat-talk/teen/system/strength.html': 'c75ee8e8ac3776b4b0d83e62cdecbc44c42f1040b74d3b7125051db62aa565ec',
 '/coaches/cards/mat-talk/teen/work/daily-work.html': '80bb1d361c36d6accaa0230d6096aa1988f2993917289eac14e5cd2677fd425c',
 '/coaches/cards/mat-talk/teen/work/finish.html': '25ba0ed4a89885447955d56e4409dde3df91c4d19fc885cf4417ea0e32fd956e',
 '/coaches/cards/mat-talk/teen/work/full-part-time.html': 'c99ed391691fee44b82b45dd7e2a538671dfc1abc0bddd745fa0e317901c9fa3',
 '/coaches/cards/mat-talk/teen/work/no-shortcuts.html': 'bc631ac5e4f7682b8f2501e176ed919dbf3db1b7db88f19bf6f02e0dd02039e7',
 '/coaches/cards/mat-talk/teen/work/show-up.html': '8f8c171b4cc5a1fe36efc1bfb31b78dde39cfee8c7557b18c4a6407b07cbb195',
 '/coaches/cards/mat-talk/youth/standards/attitude.html': '9156a90edc5c95291be40782ed42781994eecd0b5956abf36f3c84adadbec564',
 '/coaches/cards/mat-talk/youth/standards/effort.html': '367ad0f7b04b629cb356a0b4af1604fc7f7abdb14f297dbfb2bd619c6aa830ca',
 '/coaches/cards/mat-talk/youth/standards/fear.html': 'f3a19ace52cf7ca9ec566b8c49136fe528023f484ac18753867b4667c6e27032',
 '/coaches/cards/mat-talk/youth/standards/focus.html': '119f45bcef629874058a61996ebae8915b450245d95952ffcdae79c3923d7480',
 '/coaches/cards/mat-talk/youth/standards/full-part-time.html': 'c99ed391691fee44b82b45dd7e2a538671dfc1abc0bddd745fa0e317901c9fa3',
 '/coaches/cards/mat-talk/youth/standards/respect.html': 'd3ebfe4736b3acc98d7542d2676d24f8ee82b19f7789f5059f72d25e1ad1426b',
 '/coaches/cards/youth/index.html': '269fd5b39411f969215bb3c3a12d1c252800b5db3ff61983aa88bf217269e2a0',
 '/coaches/cards/youth/working-card.css': 'de9edffa84ea5beff1c8cf2c4edf6c62c59f5efbb1c97b424c5e5921e0269ff1',
 '/coaches/cards/youth/working-card.js': '499552e11edddaded61b62fc8a6758cf981e0728a5f1c91c835fd50198ded3ea',
 '/coaches/hub/hub.css': '0d339c219f061628c1fbf3f1fe737a2b5c8588899ffefa1b3c2674ce8902b6d5',
 '/coaches/hub/index.html': 'e66cc487c8fbde2190d920d06ac6cddbf15a9463c8faf718db8618b427ee4d92',
 '/coaches/hub/operation-counts.js': '42a9c03832d63447408aaa475c0965d387213ec9e95c586e6190043534dd1e63',
 '/coaches/team/index.html': '3b2a41e52422b3c5cb44d5281d73f05e620972cd12f2d7c091e6f6aad3951071',
 '/coaches/today/index.html': 'aeb6a692310655ed4010ba558ac362c439c8c06f0c93e91f06524520b6a2340c'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 37 and NEW.keys() == OLD.keys() and all(OLD.values()),
           'Expected 37 replacements')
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
        log('PASS_REFINEMENT_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=0, replacements=37, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact 37-file Coach candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('coach-refinement-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
