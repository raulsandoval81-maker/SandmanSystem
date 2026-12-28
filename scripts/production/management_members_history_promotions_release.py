"""Protected Hosting-only overlay of the six approved Management Members History Promotions presentation assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/management-members-history-promotions-production.yml"
APPROVAL = "APPROVE_MANAGEMENT_MEMBERS_HISTORY_PROMOTIONS_SIX_FILES"
TARGET = "21623516e3bfcc5ead3fb8c47f8ad76675ad576d"
PRIOR_VERSION = "sites/sandman-main/versions/b22b291c9d73bfc5"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {'/management/members/index.html': ['81ddc8d01095d141aa37a5cbd0ff56dcca80b297', '0829926aaa6dcdef5b1be57971c45ddbadccf6c5'], '/management/members/members.css': ['cbec4f5e7cb3cd15dfe745dafe18388a5f8dd4d1', '5e667dce715b980f67983b668462e6ad6e6f6111'], '/management/pipeline-history/index.html': ['b65fe572c044ae7fd1da59cbe7aed850179d0835', '235d903e99bc39ced60246eefd8ba2e8172f5d52'], '/management/pipeline-history/pipeline-history.css': ['03df4b7bb0af47c72bf451598df5a34d1cf0ff74', '248bf6154baef9464e419b74cdb51b0f24b9720e'], '/connect/admissions-requests/index.html': ['b46f61e53c498fe7080a946dff851989c961bdcb', '48b7fbf65e1f987465c6d2a340f3609491f980b8'], '/connect/admissions-requests/admissions-requests.css': ['509fbda2648532b4dd25612562a19d6d732d348d', 'daef6de31753d17f745ee58f7ae8e590449ffc6d']}
SOURCE_PINS = {'/management/members/index.html': '0829926aaa6dcdef5b1be57971c45ddbadccf6c5', '/management/members/members.css': '5e667dce715b980f67983b668462e6ad6e6f6111', '/management/pipeline-history/index.html': '235d903e99bc39ced60246eefd8ba2e8172f5d52', '/management/pipeline-history/pipeline-history.css': '248bf6154baef9464e419b74cdb51b0f24b9720e', '/connect/admissions-requests/index.html': '698c7e87ddc9c6d0218ad7def1005b7ed3352f69', '/connect/admissions-requests/admissions-requests.css': 'daef6de31753d17f745ee58f7ae8e590449ffc6d'}
PRESERVE_LIVE = {'/connect/admissions-requests/index.html': [('\n      <p class="eyebrow">Seasonal Campaigns</p>\n      <h2>Winter Wrestling · November 16, 2026–February 27, 2027</h2>\n      <p><strong>Four free introductory days:</strong> November 16–19, 2026. <strong>Core season:</strong> November 30, 2026–February 27, 2027. Ages 7–13. Limited to the first 40 athletes, subject to confirmation.</p>\n      <p><strong>Published offer:</strong> $320 early first athlete through November 30; $350 regular first athlete beginning December 1; $150 each additional sibling with verified household relationship. $30 annual enrollment fee waived per athlete. Pay in full or three separate payments at 14-day intervals; no recurring membership autopay.</p>\n      <p><strong>Practice groups:</strong> Group A — Monday/Wednesday 6:00–7:15 PM; Group B — Tuesday/Thursday 5:00–6:15 PM; Group C — request any two weekdays (Management confirms schedule). Saturdays are sparring or scheduled competitions; times TBA.</p>\n      <p><strong>Season structure:</strong> Free introduction November 16–19; Thanksgiving break November 22–28 (gear check, no practices); structured core training November 30–February 27, with holiday adjustments.</p>\n      <p><strong>Holiday adjustments:</strong> Regular training December 21–23; closed December 24–25; optional December 26. Regular weekday schedule around New Year\'s, except January 1 closed. Saturday scheduling remains TBA.</p>\n      <p>Competition fees and competition attire are separate. Family pricing, scholarships, availability, and late-enrollment adjustments require Management review. Saved request offer labels are historical and must not override current server-side proposal pricing.</p>\n      <p><strong>Management process:</strong> Confirm campaign attribution and the family\'s details. Route qualified seasonal inquiries to the verified Prospect Builder; do not apply a trial-offer discount or a monthly membership checkout automatically. An interest request does not reserve a roster space.</p>\n      <a class="btn" href="/promotions/winter-wrestling/">Open Winter Wrestling Interest Form</a><a class="btn" href="/connect/interest/">General Interest Form</a>\n      ', '\n      <p class="eyebrow">Seasonal Campaigns</p>\n      <h2>Winter Wrestling · November 16, 2026–February 14, 2027</h2>\n      <p><strong>$350 per athlete for the complete season.</strong> Schedule preference: Monday/Wednesday/Saturday or Tuesday/Thursday/Saturday. Saturdays are training or scheduled competitions.</p>\n      <p><strong>Season structure:</strong> Week 1, November 16–21, is Come As You Are — a flexible introduction. Week 2, November 22–28, is Thanksgiving break with no required practices. Weeks 3–13, November 29–February 14, are the eleven-week core wrestling program.</p>\n      <p><strong>Christmas week:</strong> Regular practice Monday, December 21 and Tuesday, December 22. Regular practice Wednesday, December 23; Thursday athletes may attend. Closed Thursday, December 24 and Friday, December 25. Optional training Saturday, December 26. <strong>New Year\'s:</strong> Maintain the regular training schedule; New Year\'s Day, January 1, falls on Friday.</p>\n      <p>Family pricing and scholarship inquiries may be reviewed by Management. Competition entry fees and competition attire are separate. Membership verification and enrollment remain within the existing Management process.</p>\n      <p><strong>Campaign setup:</strong> Seasonal interest intake and campaign attribution must be verified before publishing a campaign QR link. Do not send a seasonal lead through a trial-offer discount automatically.</p>\n      <a class="btn" href="/promotions/winter-wrestling/">Open Winter Wrestling Interest Form</a><a class="btn" href="/connect/interest/">General Interest Form</a>\n    '), ('admissions-requests.js?v=20261106-winter2', 'admissions-requests.js')]}
JOURNAL = Path("management-members-history-promotions-production.jsonl")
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
    require(head == TARGET, "Wrong approved immutable Management Members History Promotions source")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed six files")
    return assets

def preserved_overlay(source):
    # Exact reviewed source; retain live campaign terms and operational module reference.
    # Every other live Hosting path remains byte-for-byte untouched.
    require(set(source)==set(PATHS) and all(git_blob(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Unreviewed source for Management Members History Promotions overlay")
    result = dict(source)
    for p, pairs in PRESERVE_LIVE.items():
        for old, new in pairs:
            old, new = old.encode(), new.encode()
            require(result[p].count(old)==1, "Preservation hunk drift: "+p)
            result[p] = result[p].replace(old,new)
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in result.items()), "Unexpected release overlay bytes")
    return result

def verify_release_presentation(root, assets):
    # Run the focused page contract on the actual release bytes, not just the
    # reviewed repository source, so the preserved production campaign is tested.
    import tempfile
    path="/connect/admissions-requests/index.html"
    raw=assets[path].decode()
    require('admissions-requests.js?v=20261106-winter2' not in raw
            and 'src="/connect/admissions-requests/admissions-requests.js"' in raw,
            "Live promotional module reference changed")
    for old,new in PRESERVE_LIVE[path]:
        if "Winter Wrestling" in old:
            require(raw.count(new)==1, "Live campaign terms not preserved")
    with tempfile.TemporaryDirectory() as temporary:
        work=Path(temporary)
        for path,data in assets.items():
            f=work/"public"/path.lstrip("/")
            f.parent.mkdir(parents=True,exist_ok=True)
            f.write_bytes(data)
        test=Path("tests/public/management-members-history-promotions.test.mjs")
        (work/test).parent.mkdir(parents=True,exist_ok=True)
        (work/test).write_bytes((root/test).read_bytes())
        subprocess.run(["node","--test",str(work/test)],check=True)
    print("PASS_LIVE_PROMOTIONS_TERMS_AND_PRESENTATION")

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
    req = Request(origin + served_path + "?" + urlencode({"managementmembershistorypromotions":time.time_ns()}),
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
    require(len(PATHS)==6 and set(assets)==set(PATHS),"Unsafe release scope")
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
            "Expected exactly six changes and zero deletions")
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
    log("PASS_LIVE_MANAGEMENT_MEMBERS_HISTORY_PROMOTIONS",release=receipt,version=version,rollback=PRIOR_VERSION,
        paths=sorted(PATHS),writes=6,deletions=0,functionsChanged=0,recordWrites=0)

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
        print("PASS_EXACT_SIX_MANAGEMENT_MEMBERS_HISTORY_PROMOTIONS_ASSETS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()

