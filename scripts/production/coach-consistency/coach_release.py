"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/coach-consistency-production.yml'
APPROVAL = 'APPROVE_COACH_CONSISTENCY_17_FILES'
BASE = 'f63f7c19f3458f9167f1fe1702cd313984abf5be'
# Run 53238392113, artifact 18441677963.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3259,
 'inventoryDigest': '929fa6af70495491c4b1c5366fed6436456d8230a587cccf33c3c4ae32a564e6',
 'release': 'sites/sandman-main/channels/live/releases/1798858750120000',
 'version': 'sites/sandman-main/versions/893eacf43fa591ca'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
# Live Ceremony Planner and History diverged from main. Pin actual public bytes
# independently of repository source; the existing helper is absent live.
OLD = {'/coaches/_ui/coach-shell.css': 'a230a50d52daa149b16eb9dad8c852cb320570e560106790d0963652e6c43389',
 '/coaches/_ui/coach-shell.js': '9d1c3f4174ef8c98c279a25dc7327976766d6b0959586191e3c213fee32c01b9',
 '/coaches/_ui/operations-hub.css': '0cb6b9dd0c5e79b96b76764a49a1728a32a6cb08c923c91d42a5b218e972640b',
 '/coaches/ceremonies/awards.html': 'b7c7c89eb7e366d96f8852d2b9f26df008ca74e251955ef8c18deb1f5c8817af',
 '/coaches/ceremonies/ceremony-planning-state.js': None,
 '/coaches/ceremonies/certificates/generator.css': 'bade233e0f76462093bb9627f14762c0d590fdd9581f486c74c92b6b7cccf814',
 '/coaches/ceremonies/history.html': 'b153fc540566c6cdff46bcdc386317d9065383f404d55dcb59f28bd41f6aa830',
 '/coaches/ceremonies/index.html': '79eae9aaf77f499b6602286c7fa431a5bfb5e669f41990769cdb8e674e6cca11',
 '/coaches/competition/index.html': 'f9c41047c21a9f6c655b8b64fc77b3f38e8cbd27eb285b3e315b485afa097445',
 '/coaches/lanes/honor/index.html': '78787833d2b1fb51060c5515076cf370b96abf952f6b7bc7aff0c142b5a5ebcc',
 '/coaches/lanes/strength/index.html': '80df1a954a505a69b0d075870015b7a46b1328aae8fe0f8d3031d1ef404e0a7c',
 '/coaches/notes/index.html': '96d960b5f28adba0f3a587c1d63d6ca2b9b7b565e322daf4842db76b5a85e379',
 '/coaches/practice/index.html': 'b33dc317e28fe31139281eab789e7425b4bad82d1ec1165b75a876c30a09aecb',
 '/coaches/safety/safety.css': 'c9ec169b705e868b4fd6aa2780adac4d27b812d926e9e4fabf57c8565c086d47',
 '/coaches/team/team.css': '03ffd9a3e312928640abec22a65ac29fe138f0594a957f0c7766dd6f01912bce',
 '/coaches/today/index.html': 'aeb6a692310655ed4010ba558ac362c439c8c06f0c93e91f06524520b6a2340c',
 '/coaches/today/today.css': 'f02c4a8d74caa33c402e359a8a2f06c2da9388da186df5eda0e7115417faca62'}
SOURCE_BASE = {'/coaches/_ui/coach-shell.css': 'a230a50d52daa149b16eb9dad8c852cb320570e560106790d0963652e6c43389',
 '/coaches/_ui/coach-shell.js': '9d1c3f4174ef8c98c279a25dc7327976766d6b0959586191e3c213fee32c01b9',
 '/coaches/_ui/operations-hub.css': '0cb6b9dd0c5e79b96b76764a49a1728a32a6cb08c923c91d42a5b218e972640b',
 '/coaches/ceremonies/awards.html': 'b7c7c89eb7e366d96f8852d2b9f26df008ca74e251955ef8c18deb1f5c8817af',
 '/coaches/ceremonies/ceremony-planning-state.js': '3ac7431138bfae849e59b6c3a6bc0c351fef808ad9e84e74645779d3b9bd2ad2',
 '/coaches/ceremonies/certificates/generator.css': 'bade233e0f76462093bb9627f14762c0d590fdd9581f486c74c92b6b7cccf814',
 '/coaches/ceremonies/history.html': '37141905da89ec8db1dec453b3d4123490f2b87078f461ab6d4f826725967bf6',
 '/coaches/ceremonies/index.html': 'b84efcd49f3d1422c8c6f621669a15a770ec2878d4e187b0979dcf80895d8717',
 '/coaches/competition/index.html': 'f9c41047c21a9f6c655b8b64fc77b3f38e8cbd27eb285b3e315b485afa097445',
 '/coaches/lanes/honor/index.html': '78787833d2b1fb51060c5515076cf370b96abf952f6b7bc7aff0c142b5a5ebcc',
 '/coaches/lanes/strength/index.html': '80df1a954a505a69b0d075870015b7a46b1328aae8fe0f8d3031d1ef404e0a7c',
 '/coaches/notes/index.html': '96d960b5f28adba0f3a587c1d63d6ca2b9b7b565e322daf4842db76b5a85e379',
 '/coaches/practice/index.html': 'b33dc317e28fe31139281eab789e7425b4bad82d1ec1165b75a876c30a09aecb',
 '/coaches/safety/safety.css': 'c9ec169b705e868b4fd6aa2780adac4d27b812d926e9e4fabf57c8565c086d47',
 '/coaches/team/team.css': '03ffd9a3e312928640abec22a65ac29fe138f0594a957f0c7766dd6f01912bce',
 '/coaches/today/index.html': 'aeb6a692310655ed4010ba558ac362c439c8c06f0c93e91f06524520b6a2340c',
 '/coaches/today/today.css': 'f02c4a8d74caa33c402e359a8a2f06c2da9388da186df5eda0e7115417faca62'}
DEPENDENCY = '/coaches/ceremonies/ceremony-planning-state.js'
NEW = {'/coaches/_ui/coach-shell.css': '37974e99b766cdc89d51ab2cfadc9d36852bd803bba5237b10093750697b7fab',
 '/coaches/_ui/coach-shell.js': 'b343fbbdb59539d9dbc8ebee825450f2ed4e5cdbce866e16c84c21a03f96b292',
 '/coaches/_ui/operations-hub.css': '20af51e4307b26646004a9efa51132050dc070cc46f78aeb228041be72a1dd14',
 '/coaches/ceremonies/awards.html': 'bc1fcaa926b40d816c3f9a829250c557d378d4c18040aa37c67020806eb45ac8',
 '/coaches/ceremonies/ceremony-planning-state.js': '3ac7431138bfae849e59b6c3a6bc0c351fef808ad9e84e74645779d3b9bd2ad2',
 '/coaches/ceremonies/certificates/generator.css': '4d2290778de98c0bfffd116c013019d029ac2ed0b5b299b2ab825e41e3f63822',
 '/coaches/ceremonies/history.html': '3107f807096df2083c9a4343870c0d56411006819151f6d574e175cbc97e541c',
 '/coaches/ceremonies/index.html': '220f2189daa398d21a52a792a75f5fd71c2ec7b4304f1afc694d4595948e17ef',
 '/coaches/competition/index.html': 'b49a7862b895c9c41c911882150c05f8c1552420244abe0f381a57a9e8abbf44',
 '/coaches/lanes/honor/index.html': 'b46398d38c83f4674e87e632b804f75a88b29c0cb5e05c1ccbfd12e1dcfcc14b',
 '/coaches/lanes/strength/index.html': '46083fabd5e4718fc4a28adedc4dc7d96c7ad4d7d4f8e10178015d0cada7d7b1',
 '/coaches/notes/index.html': '4abcecea29ddaf875b524b3efd38ea80eb2f026823a6433c88235ffc2464624c',
 '/coaches/practice/index.html': '3ea071a4145b08129ca69dfd68e37af07fe626d219fa1445f491f5911ec1f922',
 '/coaches/safety/safety.css': '8f3fe3cdeb678b5deac3b486843ffa8dcbd22664a3e2ed6ceac14a34c6756aa0',
 '/coaches/team/team.css': '163329b2ed81017b6a81fa716f3e71009b1675d9ce99a46284399e41b0a4a8c6',
 '/coaches/today/index.html': '231525ea2491b83f5a1ce7a18db4c937eff25a0fa7a24c3ba9022366d4a86dcb',
 '/coaches/today/today.css': '180b3be3837a7b7101762ef4acdbbb9d9ac75fbe13b5dffbab163adaa1b61476'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 17 and NEW.keys() == OLD.keys() and list(OLD.values()).count(None) == 1,
           'Expected 16 replacements and one approved existing dependency')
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
    r.need(len(rows) == 3259 and set(NEW) - rows.keys() == additions, 'Unexpected live paths')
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
        log('PASS_COACH_CONSISTENCY_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=1, replacements=16, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact 17-file Coach candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('coach-consistency-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
