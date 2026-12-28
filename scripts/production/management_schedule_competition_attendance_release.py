"""Protected Hosting-only overlay of the five approved Management Schedule Competition Attendance presentation assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/management-schedule-competition-attendance-production.yml"
APPROVAL = "APPROVE_MANAGEMENT_SCHEDULE_COMPETITION_ATTENDANCE_FIVE_FILES"
TARGET = "6acc0f8f4ee02b3212d3ed8313b4c47478db0dfb"
PRIOR_VERSION = "sites/sandman-main/versions/90d8e1d94b6e908b"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {'/management/schedule/index.html': ['b7235e7375d17d54dc24c50c7b9ffd43eec29438', 'd10a4edb9a3709189186801e3b80eaeac36da93c'], '/management/schedule/schedule.css': ['1f3ea834de91a285780d66c3b60c85b32e644c03', '94121ebe62617b96e3eeaa937684818bb6905759'], '/management/competition/index.html': ['ecefc1af7e12fe1458c11ade550508210fb153b2', 'ae44a90d77fa1ec883d140123bbd8262371a90b1'], '/management/attendance/index.html': ['51009ae8c1530ff058aadbc8a9c07bc7306621d4', '3d6b342c8c198688ff9ff8bb0572e13f202c9e7f'], '/management/attendance/attendance.css': ['151032d3c33faefc2301ed6cd4cae4b173cb1b9c', 'b7038a74b6fa304102f6c76effcca9702e7232f7']}
SOURCE_PINS = {'/management/schedule/index.html': 'd10a4edb9a3709189186801e3b80eaeac36da93c', '/management/schedule/schedule.css': '94121ebe62617b96e3eeaa937684818bb6905759', '/management/competition/index.html': 'bebab427e51636511771091b093f552abb6fae82', '/management/attendance/index.html': '3d6b342c8c198688ff9ff8bb0572e13f202c9e7f', '/management/attendance/attendance.css': 'b7038a74b6fa304102f6c76effcca9702e7232f7'}
PRESERVE_LIVE = {'/management/competition/index.html': [('competition-schedule.css?v=1', 'competition-schedule.css?v=2'), ('<div id="competitionStatus" class="notice" role="status" aria-live="polite">Verifying Management access…</div><div id="competitionProtected" hidden>\n<section class="toolbar"><label>Program<select id="disciplineFilter"><option value="wrestling">Wrestling</option><option value="strength-honor">Strength &amp; Honor</option></select></label><div class="segmented"><button id="upcomingFilter" class="active" type="button">Upcoming</button><button id="historyFilter" type="button">History</button></div><span id="schedulePublicationStatus" class="pill draft">DRAFT</span><button id="schedulePublicationButton" class="button secondary" type="button">Publish Schedule</button><button id="newEventButton" class="button" type="button">New Event</button></section>\n<section id="eventEditor" class="panel" hidden><div class="heading"><div><p class="eyebrow">Fallback event maintenance</p><h2 id="editorTitle">New Competition</h2></div><button id="cancelEditButton" class="button secondary" type="button">Cancel</button></div><form id="competitionForm" class="event-form"><input id="eventId" type="hidden"><label class="wide">Event name<input id="eventName" required maxlength="160"></label><label>Competition format<select id="competitionFormat"><option value="">Select format</option><option value="regular">Regular competition</option><option value="dual-meet">Dual Meet</option><option value="league-round-robin">League Round Robin</option></select></label><label>Classification<select id="eventDiscipline"><option value="wrestling">Wrestling</option><option value="strength-honor">Strength &amp; Honor</option></select></label><label>Season year<input id="seasonYear" type="number" value="2026" min="2000" max="2200" required></label><label>Start date<input id="startDate" type="date" required></label><label>End date<input id="endDate" type="date"></label><label>Time precision<select id="timePrecision"><option value="date">Date only</option><option value="datetime">Known time</option></select></label><label id="startAtField" hidden>Start date &amp; time<input id="startAt" type="datetime-local"></label><label>Location<input id="locationName" maxlength="180"></label><label>Sanction card<input id="sanctionCard" maxlength="80"></label><label class="wide">Sanction note<input id="sanctionNote" maxlength="180"></label><label class="wide">Coach / operations notes<textarea id="coachNotes" rows="3"></textarea></label><label>Status<select id="eventStatus"><option value="active">Active</option><option value="cancelled">Cancelled</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label><div class="form-actions wide"><button class="button" type="submit">Save Event</button><span class="muted">New events are drafts. Saving never changes publication status.</span></div></form></section>\n<section class="panel"><div class="heading"><div><p class="eyebrow">Coach-owned plan</p><h2 id="listTitle">Upcoming</h2></div><span id="eventCount" class="pill">0 events</span></div><div id="eventList" class="event-list"><p class="empty">Loading…</p></div></section></div></main><script type="module" src="/management/shared/management-shell.js"></script><script type="module" src="/coaches/competition-schedule/competition-schedule.js?v=1"></script></body></html>\n', '<div id="competitionStatus" class="notice" role="status" aria-live="polite">Verifying Management access…</div><nav id="competitionRetry" class="notice" aria-label="Retry Competition sign-in" hidden>\n  <p>Retry Competition sign-in through your academy or the separate owner entry.</p>\n  <a href="/login/?locationId=santa-ynez-valley&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">Santa Ynez Valley</a> ·\n  <a href="/login/?locationId=lompoc&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">Lompoc</a> ·\n  <a href="/login/?locationId=elk-grove&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">Elk Grove</a> ·\n  <a href="/management/auth/?competitionSignIn=owner&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">System-wide owner</a>\n</nav>\n<div id="competitionProtected" hidden>\n<section class="toolbar"><span id="competitionAcademyName" hidden></span><div id="competitionAcademyControl" hidden><label>Academy<select id="competitionAcademy"><option value="">Select academy</option></select></label></div><label>Program<select id="disciplineFilter" disabled><option value="">No program selected</option></select></label><label>Schedule year<input id="scheduleYear" type="number" min="2000" max="2200" required></label><div class="segmented"><button id="upcomingFilter" class="active" type="button">Upcoming</button><button id="historyFilter" type="button">History</button></div><span id="schedulePublicationStatus" class="pill draft">DRAFT</span><button id="schedulePublicationButton" class="button secondary" type="button">Publish Schedule</button><button id="newEventButton" class="button" type="button">New Event</button></section>\n<section id="eventEditor" class="panel" hidden><div class="heading"><div><p class="eyebrow">Fallback event maintenance</p><h2 id="editorTitle">New Competition</h2></div><button id="cancelEditButton" class="button secondary" type="button">Cancel</button></div><form id="competitionForm" class="event-form"><input id="eventId" type="hidden"><label class="wide">Event name<input id="eventName" required maxlength="160"></label><label>Competition format<select id="competitionFormat"><option value="">Select format</option><option value="regular">Regular competition</option><option value="dual-meet">Dual Meet</option><option value="league-round-robin">League Round Robin</option></select></label><label>Classification<select id="eventDiscipline" disabled><option value="">No program selected</option></select></label><label>Season year<input id="seasonYear" type="number" value="2026" min="2000" max="2200" required></label><label>Start date<input id="startDate" type="date" required></label><label>End date<input id="endDate" type="date"></label><label>Time precision<select id="timePrecision"><option value="date">Date only</option><option value="datetime">Known time</option></select></label><label id="startAtField" hidden>Start date &amp; time<input id="startAt" type="datetime-local"></label><label>Location<input id="locationName" maxlength="180"></label><label>Sanction card<input id="sanctionCard" maxlength="80"></label><label class="wide">Sanction note<input id="sanctionNote" maxlength="180"></label><label class="wide">Coach / operations notes<textarea id="coachNotes" rows="3"></textarea></label><label>Status<select id="eventStatus"><option value="active">Active</option><option value="cancelled">Cancelled</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label><div class="form-actions wide"><button class="button" type="submit">Save Event</button><span class="muted">New events are drafts. Saving never changes publication status.</span></div></form></section>\n<section class="panel"><div class="heading"><div><p class="eyebrow">Coach-owned plan</p><h2 id="listTitle">Upcoming</h2></div><span id="eventCount" class="pill">0 events</span></div><div id="eventList" class="event-list"><p class="empty">Loading…</p></div></section></div></main><script type="module" src="/management/shared/management-shell.js"></script><script type="module" src="/coaches/competition-schedule/competition-schedule.js?v=8"></script></body></html>\n')]}
JOURNAL = Path("management-schedule-competition-attendance-production.jsonl")
CAP = 3_000_000
require = read.require

def log(stage, **data):
    line = json.dumps({"stage":stage, **data}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)

def git_blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()

def guard(env):
    expected = {"GITHUB_ACTOR": REPO.split("/")[0], "GITHUB_REPOSITORY": REPO,
                "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                "CONFIRM_PROJECT": PROJECT, "RELEASE_APPROVAL": APPROVAL}
    head = env.get("GITHUB_SHA","")
    require(re.fullmatch("[a-f0-9]{40}",head) and head == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k,v in expected.items()), "Exact protected approval required")

def candidate(root):
    head = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    require(head == TARGET, "Wrong approved immutable Management Schedule Competition Attendance source")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed five files")
    return assets

def preserved_overlay(source):
    # Exact reviewed source; preserve the newer live Competition scope, authorization, editor and module.
    # Every other live Hosting path remains byte-for-byte untouched.
    require(set(source)==set(PATHS) and all(git_blob(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Unreviewed source for Management Schedule Competition Attendance overlay")
    result = dict(source)
    for p, pairs in PRESERVE_LIVE.items():
        for old, new in pairs:
            old, new = old.encode(), new.encode()
            require(result[p].count(old)==1, "Preservation hunk drift: "+p)
            result[p] = result[p].replace(old,new)
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in result.items()), "Unexpected release overlay bytes")
    return result

def verify_release_presentation(root, assets):
    import tempfile
    path="/management/competition/index.html"
    raw=assets[path].decode()
    for marker in ('id="competitionRetry"','id="competitionAcademy"','id="scheduleYear"','id="competitionProtected" hidden','id="eventEditor" class="panel" hidden','competition-schedule.js?v=8','competition-schedule.css?v=2'):
        require(marker in raw, "Live Competition control or module missing: "+marker)
    for old,new in PRESERVE_LIVE[path]:
        require(raw.count(new)==1, "Live Competition markup not preserved")
    with tempfile.TemporaryDirectory() as temporary:
        work=Path(temporary)
        for path,data in assets.items():
            f=work/"public"/path.lstrip("/")
            f.parent.mkdir(parents=True,exist_ok=True)
            f.write_bytes(data)
        test=Path("tests/public/management-schedule-competition-attendance-polish.test.mjs")
        (work/test).parent.mkdir(parents=True,exist_ok=True)
        (work/test).write_bytes((root/test).read_bytes())
        subprocess.run(["node","--test",str(work/test)],check=True)
    print("PASS_LIVE_COMPETITION_CONTROLS_AND_PRESENTATION")

def verify_main_assets(root, assets):
    require(all((root/"public"/p.lstrip("/")).read_bytes() == raw for p,raw in assets.items()),
            "Main does not contain the exact reviewed files")

def current_main():
    req = Request(f"https://api.github.com/repos/{REPO}/git/ref/heads/main",
                  headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as res:
        sha = json.load(res)["object"]["sha"]
    require(sha == os.environ["CONFIRM_HEAD"],"Main advanced after dispatch")

def live_bytes(origin,path):
    require(origin in ORIGINS and path in PATHS,"Unapproved asset read")
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    req = Request(origin + served_path + "?" + urlencode({"managementschedulecompetitionattendance":time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            try:
                actual = git_blob(live_bytes(origin,path))
            except HTTPError as error:
                if error.code == 404 and baseline is None:
                    continue
                raise
            require(actual == baseline, f"Live baseline drift {origin}{path} {actual}")

def overlay(inventory, assets):
    require(len(PATHS)==5 and set(assets)==set(PATHS),"Unsafe release scope")
    require(all((p in inventory)==(old is not None) for p,(old,_) in PATHS.items()),
            "Existing/new asset inventory mismatch")
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(inventory)<=set(updated) and {p for p in updated if updated[p]!=inventory.get(p)}==set(PATHS),
            "Expected exactly five changes and zero deletions")
    return updated,uploads

def baseline(token):
    current_main()
    read.project_identity(token)
    prior = host.latest(token)
    require(prior[1] == PRIOR_VERSION,"Live Hosting version differs from last verified release")
    permissions = {"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted = read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(permissions))
    require(permissions<=set(granted.get("permissions",[])),"Existing Hosting identity lacks permissions")
    version = read.request(token,read.HOST+PRIOR_VERSION)
    config = version.get("config")
    require(version.get("name")==PRIOR_VERSION and version.get("status")=="FINALIZED"
            and isinstance(config,dict) and read.digest(config)==CONFIG,"Rollback/config drift")
    inventory = host.inventory(token,PRIOR_VERSION)
    require(len(inventory)==int(version["fileCount"]),"Rollback file count mismatch")
    verify_public_baseline()
    require(host.latest(token)==prior,"Hosting changed during baseline verification")
    log("ROLLBACK_VERIFIED",release=prior[0],version=PRIOR_VERSION,inventory=read.digest(inventory),config=CONFIG)
    return prior,config,inventory

def stage(token,prior,config,updated,uploads):
    require(host.latest(token)==prior,"Hosting changed before staging")
    version = host.post_host(token,host.SITE+"/versions",{"config":config})["name"]
    require(host.VERSION_PATTERN.fullmatch(version) and version!=PRIOR_VERSION,"Unexpected inactive version")
    log("INACTIVE_HOSTING_CANDIDATE",version=version,rollback=PRIOR_VERSION)
    entries,needed=sorted(updated.items()),set()
    for i in range(0,len(entries),900):
        response=host.post_host(token,version+":populateFiles",{"files":dict(entries[i:i+900])})
        missing=set(response.get("uploadRequiredHashes",[]))
        require(missing<=set(uploads) and (not missing or response.get("uploadUrl")==host.UPLOAD+version+"/files"),
                "Hosting requested an unrelated upload")
        needed.update(missing)
    for digest in sorted(needed):
        host.upload(token,version,digest,uploads[digest])
    final=host.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(final.get("name")==version and final.get("status")=="FINALIZED" and final.get("config")==config
            and host.inventory(token,version)==updated,"Inactive candidate mismatch")
    return version

def release(token,assets):
    prior,config,inventory=baseline(token)
    updated,uploads=overlay(inventory,assets)
    current_main()
    version=stage(token,prior,config,updated,uploads)
    require(host.latest(token)==prior and host.inventory(token,PRIOR_VERSION)==inventory
            and read.request(token,read.HOST+PRIOR_VERSION).get("config")==config,"Rollback drift before publish")
    verify_public_baseline()
    current_main()
    require(host.latest(token)==prior,"Hosting changed before publish")
    log("HOSTING_PROMOTION_ATTEMPT",version=version,rollback=PRIOR_VERSION)
    result=host.post_host(token,host.CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    receipt,published=host.live_identity(result)
    require(published==version,"Wrong published version")
    log("RELEASE_RETURNED",release=receipt,version=version,rollback=PRIOR_VERSION)
    host.reconcile(token,prior,receipt,version)
    for i in range(6):
        require(host.latest(token)==(receipt,version),"Unexpected Hosting advance")
        try:
            if all(live_bytes(origin,p)==raw for p,raw in assets.items() for origin in ORIGINS):
                break
        except (HTTPError,RuntimeError):
            if i==5: raise
        if i<5: time.sleep(4)
    else:
        raise RuntimeError("Published bytes not confirmed on both origins")
    require(host.inventory(token,version)==updated and host.inventory(token,PRIOR_VERSION)==inventory
            and read.request(token,read.HOST+version)["config"]==config
            and host.latest(token)==(receipt,version),"Post-release inventory/config drift")
    log("PASS_LIVE_MANAGEMENT_SCHEDULE_COMPETITION_ATTENDANCE",release=receipt,version=version,rollback=PRIOR_VERSION,
        paths=sorted(PATHS),writes=5,deletions=0,functionsChanged=0,recordWrites=0)

def selftest():
    import unittest
    from unittest.mock import patch
    mod=sys.modules[__name__]
    class Cases(unittest.TestCase):
        def test_guard(self):
            env={"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main",
                 "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{REPO}/{WORKFLOW}@refs/heads/main",
                 "CONFIRM_PROJECT":PROJECT,"RELEASE_APPROVAL":APPROVAL,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
            guard(env)
            for k in env:
                with self.subTest(k=k),self.assertRaises(RuntimeError): guard({**env,k:"wrong"})
        def test_overlay(self):
            assets={p:p.encode() for p in PATHS}
            pins={p:(old,git_blob(assets[p])) for p,(old,_) in PATHS.items()}
            before={p:"0"*64 for p,(old,_) in pins.items() if old} | {"/bulletin":"1"*64}
            with patch.object(mod,"PATHS",pins):
                after,uploads=overlay(before,assets)
                self.assertEqual(after["/bulletin"],before["/bulletin"])
                self.assertEqual(set(after),set(before)|set(pins))
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                for p,(old,_) in pins.items():
                    bad=dict(before)
                    if old: bad.pop(p)
                    else: bad[p]="0"*64
                    with self.assertRaises(RuntimeError): overlay(bad,assets)
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(assets)):b"tamper"})
        def test_public_baseline(self):
            missing=HTTPError("",404,"",{},None)
            with patch.object(mod,"PATHS",{"/new":(None,"x")}),patch.object(mod,"live_bytes",side_effect=missing):
                verify_public_baseline()
            with patch.object(mod,"PATHS",{"/new":(None,"x")}),patch.object(mod,"live_bytes",return_value=b"bad"):
                with self.assertRaises(RuntimeError): verify_public_baseline()
        def test_no_write_on_preflight_failure(self):
            with patch.object(mod,"baseline",side_effect=RuntimeError("stop")),patch.object(host,"post_host") as write:
                with self.assertRaises(RuntimeError): release("fixture",{})
                write.assert_not_called()
        def test_hosting_move_blocks_stage(self):
            with patch.object(host,"latest",return_value=("different",PRIOR_VERSION)),patch.object(host,"post_host") as write:
                with self.assertRaises(RuntimeError): stage("fixture",("original",PRIOR_VERSION),{}, {},{})
                write.assert_not_called()
        def test_unrelated_upload_blocked(self):
            v=host.SITE+"/versions/fixture"
            prior=("old",PRIOR_VERSION)
            with patch.object(host,"latest",return_value=prior),patch.object(host,"post_host",side_effect=[{"name":v},{"uploadRequiredHashes":["unrelated"]}]) as write,patch.object(host,"upload") as upload,patch.object(mod,"log"):
                with self.assertRaises(RuntimeError): stage("fixture",prior,{}, {"/same":"0"*64},{})
                self.assertEqual(write.call_count,2)
                upload.assert_not_called()
        def test_preservation_fails_closed(self):
            with self.assertRaises(RuntimeError): preserved_overlay({})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"other"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("missing","replacement")]}):
                with self.assertRaises(RuntimeError): preserved_overlay({"/x":b"expected"})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"kept"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("expected","kept")]}):
                self.assertEqual(preserved_overlay({"/x":b"expected"}),{"/x":b"kept"})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"wrong"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("expected","kept")]}):
                with self.assertRaises(RuntimeError): preserved_overlay({"/x":b"expected"})
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(),"Offline checks failed")

def main():
    if sys.argv[1:]==["selftest"]: return selftest()
    require(len(sys.argv)==3 and sys.argv[1] in {"verify","protected"},"Unknown mode")
    assets=candidate(Path(sys.argv[2]))
    verify_main_assets(Path.cwd(),assets)
    assets=preserved_overlay(assets)
    verify_release_presentation(Path(sys.argv[2]),assets)
    if sys.argv[1]=="verify":
        print("PASS_EXACT_FIVE_MANAGEMENT_SCHEDULE_COMPETITION_ATTENDANCE_ASSETS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()

