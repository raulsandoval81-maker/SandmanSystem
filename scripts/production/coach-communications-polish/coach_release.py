"""One Coach Operations Hosting release. No application or backend changes."""
import gzip, json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/production/youth-preview-polish'))
from presentation_release import HostingWriter, r

FLOW = '.github/workflows/coach-communications-polish-production.yml'
APPROVAL = 'APPROVE_COACH_COMMS_10_FILES'
BASE = '4eec7d8d71645e1e281000238914cbadf4cf3a21'
# XP publication run 53242634083, receipt artifact 18444381095.
BASELINE = {'configDigest': '917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a',
 'count': 3260,
 'inventoryDigest': '0c91216936084146b3a9f6aaba75db86a6116aaff28364f7badbf51c57e44008',
 'release': 'sites/sandman-main/channels/live/releases/1798862269574000',
 'version': 'sites/sandman-main/versions/f4a8dbfe32bdf1f2'}
VERSION = BASELINE['version']
RELEASE = BASELINE['release']
CALLABLE_DIGEST = 'a060463a401a5f1c99a2765bac50fc3bffe1dded09cad38828c74e333f3a38d3'
OLD = {'/coaches/_ui/coach-shell.js': 'b343fbbdb59539d9dbc8ebee825450f2ed4e5cdbce866e16c84c21a03f96b292',
 '/coaches/team/communication.html': '9ac5c9d9d65301531e677b8692e36e5d3d53ca2e97134c13f96e8960f0557289',
 '/communications/coach/announcements-feed.html': '04b8f73adf47a3093d6b0d1230668d12fd61a53fa0df83dc3da8ad8185289a46',
 '/communications/coach/bilingual-comms.html': 'ca8ecf1be62f1a1a9370a980b87a58ab4e66c9f17f3a3791a19c4ff1027bb227',
 '/communications/coach/broadcast.html': '98912a2b18f6ed8c12ca79679bb0023ce24d5186349dff09d9079562a2e6fd78',
 '/communications/coach/coach-comms-workspace.css': 'a3c466aa0e054ce33b2a30cbc75f49be964f2923e1cf8c3987e6290bd4e7222a',
 '/communications/coach/coach-thread.html': 'de2aa01fe4a62dbb21efb792858f0030add81f5d259ba6e5c42215b446776816',
 '/communications/coach/hub.html': '6c68cdb612b9d271e4377e1dc2ea120c4848d55c56f6c857207d8d868abb7d80',
 '/communications/coach/hub.js': 'fe0012140e9ba8d6ef16fdb9a428ff96ff4a9f3a3b30a59f57ea0a54f5be637b',
 '/parent/messages/conversations.js': '31ff65a6f33c7c3de08bb98a4089145a3cd3fcb70813c907f72dc705a2fbb7bb'}
NEW = {'/coaches/_ui/coach-shell.js': 'd3c5dca0ca227360584312049062be10a59887d454c80fe6f491be18fe89e268',
 '/coaches/team/communication.html': 'b8d38db19934c55e673dcc24ce0f2856aaf72c23d7a3d1e01d8098205fe943ef',
 '/communications/coach/announcements-feed.html': '9fa9f0fffb3bf963c00a58dc307fb95683a504fad500004ddfc877b637aea97d',
 '/communications/coach/bilingual-comms.html': '033a0db4ca376d8451e5f34c845142a5030035c4f75f6461267110cca0cf0741',
 '/communications/coach/broadcast.html': '682bb2e94e3ab99cf975368a9091fafd364e50dec29a83fcfc82b5c8f14f3568',
 '/communications/coach/coach-comms-workspace.css': '40c500439f0e678ba4e80ee77b0bb098223ba955d41f948a3b876ba9de0a7fcd',
 '/communications/coach/coach-thread.html': 'b6c31863204e6556789cd081c60cd6fe53499de70f785b92e9de0150ece45ebf',
 '/communications/coach/hub.html': 'c88a30a0e855be4faa60c5b01c0adb2db9f67efcb09220c74c63c38a28308546',
 '/communications/coach/hub.js': '89cdbe00659dbf9e43d674242938124a31e81d8c738aea907b3bf8d6e54b44d3',
 '/parent/messages/conversations.js': 'ba8ad8f0af8e5beede9c0f6219c2cd954998f0ca4958d0d3c15514f5a1f034e2'}
def asset_bytes(root=ROOT):
    raw = {p: (root / 'public' / p.lstrip('/')).read_bytes() for p in NEW}
    r.need(len(NEW) == 10 and NEW.keys() == OLD.keys() and all(OLD.values()),
           'Expected ten replacements')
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
        log('PASS_COACH_COMMS_HOSTING_ONLY', hosting=actual, nonTargetDigest=r.digest(non_targets(actual_rows)),
            newPublic=NEW, newHosting={p: actual_rows[p] for p in NEW}, callableDigest=target,
            additions=0, replacements=10, functionsWritten=0, recordsWritten=0, rollback=VERSION)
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
        print('PASS exact ten-file Coach communications candidate');return
    r.need(sys.argv[1:]==['publish'],'Unknown mode')
    guard(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds,_=google.auth.default(scopes=['https://www.googleapis.com/auth/cloud-platform'])
    r.need(getattr(creds,'service_account_email',None)==r.ACTOR,'Wrong production identity')
    creds.refresh(Request())
    def log(event,**values):
        with open('coach-communications-polish-journal.jsonl','a') as out:out.write(json.dumps({'event':event,'project':r.P,**values},sort_keys=True)+'\n')
        print(event,flush=True)
    try:publish(creds.token,raw,log)
    except BaseException:log('STOP_NO_RETRY_RECONCILE',recordsWritten=0);raise

if __name__=='__main__':main()
