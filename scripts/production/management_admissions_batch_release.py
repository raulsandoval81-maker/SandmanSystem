"""Protected Hosting-only overlay of the seven approved Management Admissions Batch presentation assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/management-admissions-batch-production.yml"
APPROVAL = "APPROVE_MANAGEMENT_ADMISSIONS_BATCH_SEVEN_FILES"
TARGET = "79e0632d869a22d938f3915a13de63776920284f"
PRIOR_VERSION = "sites/sandman-main/versions/04158c45a8c90771"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {'/connect/admissions/index.html': ['78a6a449bf268f6bad72614e878c2a2d8d06876b', '67dcc8a8fefc71a62dc9d6e1e7ad89e5c0aa1bc3'], '/connect/admissions/admissions.css': ['af40d7e6f159398d33b60d44d9b5e3d7359b3af1', '2a2ea60cf4d4c2a6b651fc89724f1ec59c9f1d6c'], '/connect/admissions/admissions.js': ['e5f0a13e488b6cd814215e3bef3c1b53f6e5d623', '4751dbdb943b044a7c619242059c1c4bd205fd12'], '/connect/proposals/index.html': ['9f8b8f5c1c08606b5d82e06ba75c8f1d2cb721be', '69dc825fdcd78fc405c80fc810bcfcfd2deefa3f'], '/connect/proposals/proposals.js': ['d1c2d111370b2e41f898defa13266dc0bc01d2cd', '32a776d3cb61cbbd66b1b24885980f393a6e9d12'], '/connect/admissions/calculator/index.html': ['5723ba86f0c74394e636381de1430ff30b74a3d6', '2eedddcf33f0446cb7c8c2235df925f5de7a88ad'], '/connect/admissions/calculator/calculator.css': ['9254c99a28ad579e0263443fdfa8d5c8f1295290', 'fe7ae7c501fbb65f1ac15c7ac4b62dfb4e21fa68']}
SOURCE_PINS = {'/connect/admissions/index.html': '67dcc8a8fefc71a62dc9d6e1e7ad89e5c0aa1bc3', '/connect/admissions/admissions.css': '2a2ea60cf4d4c2a6b651fc89724f1ec59c9f1d6c', '/connect/admissions/admissions.js': '4751dbdb943b044a7c619242059c1c4bd205fd12', '/connect/proposals/index.html': '9b12d65ba707bddb7a69e75a49b3a6b98c3f6229', '/connect/proposals/proposals.js': '32a776d3cb61cbbd66b1b24885980f393a6e9d12', '/connect/admissions/calculator/index.html': 'eece0f6edb7e43c4d6d1d8bc2a69943dc5918648', '/connect/admissions/calculator/calculator.css': 'fe7ae7c501fbb65f1ac15c7ac4b62dfb4e21fa68'}
PRESERVE_LIVE = {'/connect/proposals/index.html': [('  <link rel="stylesheet" href="/management/shared/management-engine-workspace.css">\n', ''), ('  <main class="hub" data-management-engine="proposal">\n\n    <header class="management-engine-banner">\n      <div>\n        <p class="management-engine-kicker">Engine 02 · Execute</p>\n        <h1>Proposal Management</h1>\n        <p class="management-engine-summary">Review active proposals and move each family to its next approved step.</p>\n      </div>\n      <div class="management-engine-identity" aria-label="Engine responsibility">\n        <small>Canonical responsibility</small>\n        <strong>Proposal execution</strong>\n        <small>Review · Confirm · Pay · Handoff</small>\n      </div>\n    </header>\n', '  <main class="hub">\n'), ('    <header class="hero management-workspace-header" hidden>', '    <header class="hero management-workspace-header">'), ('Manage final confirmation, checkout, payment, and enrollment handoff.', 'Review active proposals and move each family to its next approved step.'), ('<script type="module" src="/management/shared/management-engine-workspace.js"></script>\n', '')], '/connect/admissions/calculator/index.html': [('    <link rel="stylesheet" href="/management/shared/management-engine-workspace.css" />\n', ''), ('<body data-management-area="pricing">\n\n  <main class="page" data-management-engine="pricing">\n    <header class="topbar management-engine-banner">\n      <div>\n        <p class="management-engine-kicker">Engine 01 · Configure · Prospect Builder</p>\n        <h1>Prospect Builder</h1>\n        <p class="lead management-engine-summary">\n          Configure the family, training access, and payment terms before preparing the offer.\n        </p>\n      </div>\n\n      <div class="management-engine-identity" aria-label="Engine responsibility">\n        <small>Canonical responsibility</small>\n        <strong>Offer configuration</strong>\n        <small>Pricing prepares · Proposal executes</small>\n        <a id="backToProposalBtn" class="back-link" href="/connect/admissions/">Admissions Decision</a>\n      </div>\n    </header>', '<body data-management-area="proposals">\n\n  <main class="page">\n    <header class="topbar">\n      <div>\n        <p class="eyebrow">Sandman Admissions 3.0</p>\n        <h1>Prospect Builder</h1>\n        <p class="lead">\n          Configure the family, training access, and payment terms before preparing the offer.\n        </p>\n      </div>\n\n      <a\n        id="backToProposalBtn"\n        class="back-link"\n        href="/connect/admissions/"\n      >\n        ← Admissions Decision\n      </a>\n    </header>'), ('    <script type="module" src="/management/shared/management-engine-workspace.js"></script>\n', '')]}
JOURNAL = Path("management-admissions-batch-production.jsonl")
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
    require(head == TARGET, "Wrong approved immutable Management Admissions Batch source")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed seven files")
    return assets

def preserved_overlay(source):
    # Reviewed source is exact; preserve the current live headers and drawer scope on two HTML files.
    # Every other live Hosting path remains byte-for-byte untouched.
    require(set(source)==set(PATHS) and all(git_blob(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Unreviewed source for Management Admissions Batch overlay")
    result = dict(source)
    for p, pairs in PRESERVE_LIVE.items():
        for old, new in pairs:
            old, new = old.encode(), new.encode()
            require(result[p].count(old)==1, "Preservation hunk drift: "+p)
            result[p] = result[p].replace(old,new)
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in result.items()), "Unexpected release overlay bytes")
    return result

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
    req = Request(origin + served_path + "?" + urlencode({"managementadmissionsbatch":time.time_ns()}),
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
    require(len(PATHS)==7 and set(assets)==set(PATHS),"Unsafe release scope")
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
            "Expected exactly seven changes and zero deletions")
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
    log("PASS_LIVE_MANAGEMENT_ADMISSIONS_BATCH",release=receipt,version=version,rollback=PRIOR_VERSION,
        paths=sorted(PATHS),writes=7,deletions=0,functionsChanged=0,recordWrites=0)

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
    if sys.argv[1]=="verify":
        print("PASS_EXACT_SEVEN_MANAGEMENT_ADMISSIONS_BATCH_ASSETS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()

