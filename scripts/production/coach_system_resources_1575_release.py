"""Protected Hosting-only overlay of eleven reviewed Coach System and Communications assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/coach-system-resources-1575-production.yml"
APPROVAL = "APPROVE_COACH_SYSTEM_RESOURCES_1575_ELEVEN_FILES"
TARGET = "651c4c84b045faff2720f78f789878395992146d"
PRIOR_VERSION = "sites/sandman-main/versions/4d5508d3f3f53c6c"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
# Eleven exact replacements; no additions or deletions.
PATHS = {
    '/coaches/_ui/coach-shell.js': ('62e7eeb4d51bb2bcf82bfe01c9f813c3609b2604ba3289d6a0752b2f4fabf507', 'a61cb04cf54430ba37e0aece6416f125194bccb30efbdb63ed1e7e3aca078d1d'),
    '/coaches/index.html': ('842498392b609fb1933a5c2bece918766c11ed13e6060a04a2266c42adedc62f', 'f1c2b24d9129f23ca8fb69326b20f20b473452c25794c9a524a484df703f013d'),
    '/coaches/support/index.html': ('cee0f06dfa5b3c9b0a2c2faa5f5599d4f8c4a799c369d6c4d502e3a399bde155', '3d7369f27e20e05f5ebfe571fe3c6868d11007b7973c99914e35574efd50d271'),
    '/coaches/system/index.html': ('76c64b2464536141d9acee4594eeed4cf4f626c58261263cb70e5a27f758e2cf', '2ac4da92413e8739a1af9cb2fbe6c7c92aea84514efa3935a6f1e479f729766a'),
    '/coaches/team/communication.html': ('c366bd4f7e4fc4c7c3e28443b9ba4f6ebcbe3946c9f37d5e5e0b1b0e8952beec', 'aedb33ebefd3a23e9b4360b12167f90cb30730c501c83bf54c254a4423f98c57'),
    '/coaches/today/index.html': ('d4366c4f850f97e39847b9a700e8caf76782a73bf866ba266e1f0b86547a5fb5', '5680142cc1a27c7a4c210fa7e24c1a5777b644eea22470745bd7caf7bf8012ce'),
    '/coaches/tools/index.html': ('47bcb47d8ad0fffba1835f30101f1bb2c3c7a28e9e26003593869e52c6ff9d35', '55542595acaf090235dcb79e119e5ea13f233b51b5fd2bb8d9ebac23ac0de299'),
    '/communications/coach/announcements-feed.html': ('debcb49b96a275d94807e439e745aed55223f455361505ac04360ae3b2d1f287', 'f34f7496b4f3e21a8d7b0d9d47790c3ff2cc765b8338a1f228f53ff32dc62d06'),
    '/communications/coach/broadcast.html': ('0eb79a9c637d17ff9d326d42766ed7f3ae6c37d6f3d9c68d29ff547f536ae7a1', '68c02bbbafadb3f1feead4541c93e74692b1b3c6e31369f48b6fe1bef2065600'),
    '/communications/coach/hub.html': ('0e5f03414fe539b25ed2f246bc0dfbfeaa842bab184fb45c521dbdbff0343938', 'c90e7be0d82975a89138d0cd9182b261c9249160f643b90092873c389c89d446'),
    '/coaches/forms/index.html': ('af97f29a40c3d4c9248d12ba18b79e158de0f78834ab5d53c189318ac204a7fd', 'dec21be184857aa9d97587c3da9d39148d50c469e312ac62131844fd39fea7f0'),
}
DEPENDENCIES = {
    '/coaches/academy-xp-reconciliation/index.html': '6ae53bf01066b52cc8f28fbf16847bb0fee91a949af904163398f6ee90c057a6',
    '/coaches/system/xp-corrections/index.html': '633799b5f3df487690d799f34e4e12b4f43077732685eeb3dc63d2b9276716a4',
    '/coaches/xp-recovery/index.html': '5c527fdfbbc85affe6c561f429ee345b9a691cc499eef2396dae9686970c3af0',
    '/coaches/_ui/coach-shell.css': 'f35be6de0cf7b19bdaafed0617e5be02bcdcab327f65b9795b1c76cfc81bfe44',
    '/coaches/team/team.css': '03ffd9a3e312928640abec22a65ac29fe138f0594a957f0c7766dd6f01912bce',
    '/coaches/_ui/operations-hub.css': '278295c8dd6e57e2ad8556fa02ab7f10328bfc741077c7b94c0e47c3a1351ce7',
    '/assets/css/site.css': '88437e0e71b78633134ff2079e4a5e86c9013743c5e66e75ac8135b6e9565514',
    '/communications/coach/coach-comms-shell.css': '2966fcc05fd0e49d89a74a782a1604060c2cb85da6d24b7c03d4a95d24793c25',
    '/communications/shared/bulletin.css': 'f8d4175d491a1c1610da6fb336e931b2b9cb4f2fc1f897312cb8dd160a26a618',
    '/coaches/hub/hub.css': '1e060c245b0ccb405a63e1fdc561d97a9ce1e77634135a485db89e3d88ac6488',
    '/assets/css/member-home-pass1.css': '5fcebb6650a4b45a078ddf36c31cdc853897d18a7dff8bdff8f2292d23320a72',
    '/coaches/today/today.css': 'f02c4a8d74caa33c402e359a8a2f06c2da9388da186df5eda0e7115417faca62',
    '/coaches/xp-recovery/recovery.js': 'd3e694206be8c0c0a37c24cc36ce1292f604e9395fb68ba6bc2959d13828e166',
    '/coaches/academy-xp-reconciliation/report.js': '089603bcd0c4c0ab14810103266774646b13b62a8040c982a50b1ee7c734560e',
    '/coaches/team/index.html': '830300aefb1a4f4819064da887ed1a1f87fe7ea356621ccca82ae116be983d21',
    '/coaches/team/logistics.html': '67147d6ec897fc4bc49360f3f4d7bdb05b32707b9291c3818753a5a68c382637',
    '/coaches/team/progress.html': 'b0f64b1910fa634c70d5dbedd752563cd01c366a98e7769957ca7c5ada85b5c3',
    '/coaches/team/culture.html': '58bf0ec964f4de48caa4427f364bef6d3d1f86467eb63b23a8d0584d58fde6e7',
    '/coaches/hub/index.html': '3dd96e6e61b8df1b196a514cc5e6e2a1b6cb0fc5a3e38837f73c45adac236fd8',
    '/coaches/management-notice/index.html': '4c2ad0b5af6a9c648feb525d3e25d0c6430019dcbefe51503a27af296ecc92a0',
    '/communications/coach/schedule.html': '51f7b9f2c07dbe50ba7602e0e9da5adb0d18545244d2d97320e998bb6af88421',
    '/communications/coach/bilingual-comms.html': '9fd5aa2deacb2c47e2befc3e2970dacbca2596dde762e31f4d0b07b3bf6f3eef',
    '/communications/coach/hub.js': '4ca4b6ec8b8162c861778d7debc2e6ab362ec25ba19b4e931770ba18be7aa150',
    '/communications/coach/broadcast.js': '98c3f2daea6b2acc2aa1932354f42c9399008f65e63f9a5bacc7fb3dfb050a5f',
    '/communications/coach/announcements-feed.js': '92ef151e681a8205e22bb0d15a6f7953832b2404dd6d7bf9fe06624ad7082246',
    '/coaches/today/today.js': '893d4b7f31a096e2f31800361614b40a5be4207afe11254f2a350a014ec3a695',
    '/coaches/today/daily-clarity.js': 'eba5f2db92aead9e289d95e3f5da8d20de0cb16774406b7d2d99479492cd2997',
    '/assets/js/coach-guard.js': '38a87b8c39cfcdc21785db706f25dcd30ff862fbaa123f4e82c9144c13f59898',
    '/assets/js/portal-frame.js': '18a905d3c3b652cd61421b5f5d649c55b6796d32ff4ab412344392f30dc01a1e',
    '/assets/js/notice-attention.js': 'de891c89f3443c8765a4075ba7c86caa4f655b3e631169bf847ad42b088063b0',
    '/assets/js/firebase-init.js': '3b723e8db7f8b5dede2e3580bd3681e40cccd2544491ad75d82becc03713a831',
    '/coaches/cards/index.html': 'dfff2d3d516ee6065372f97f271aa2661b4e08650af9fea27334cf65b3c7cef3',
    '/lab/arena-track/engine/templates/match-sheet-print.html': '15dffbf1d160de163fe51d03283f250f76ef8dcfbf63e8f2c8380c26331c5aef',
    '/lab/arena-track/engine/templates/dual-meet-sheet.html': '20301d0e100a952e0daae3cd81ca9f57ceca1d9e453b23f1203620101066fc45',
}
# PASS_LIVE_COACH_TEAM_XP_1571, run 53077653356 (compact canonical JSON).
PRIOR_RELEASE = "1798772256909000"
PRIOR_FILE_COUNT = 3240
INVENTORY = "59fac0df4611bc9d67574ba35aa809d11f71d14464c62381bfa22b1ee8db24c0"
INSPECT = "INSPECT_COACH_SYSTEM_RESOURCES_1575_ONLY"
JOURNAL = Path("coach-system-resources-1575-production.jsonl")
CAP = 3_000_000
require = read.require

def log(stage, **data):
    line = json.dumps({"stage":stage, **data}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def guard(env, mode="protected"):
    require(mode in {"inspect","protected"}, "Unknown mode")
    expected = {"GITHUB_ACTOR": REPO.split("/")[0], "GITHUB_REPOSITORY": REPO,
                "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                "CONFIRM_PROJECT": PROJECT, "RELEASE_APPROVAL": INSPECT if mode=="inspect" else APPROVAL}
    head = env.get("GITHUB_SHA","")
    require(re.fullmatch("[a-f0-9]{40}",head) and head == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k,v in expected.items()), "Exact protected approval required")
    if mode=="protected":
        require(re.fullmatch("[a-f0-9]{64}",env.get("REVIEWED","")),"Missing reviewed inspection digest")

def select_assets(root):
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and sha(raw)==PATHS[p][1] for p,raw in assets.items()), "Wrong reviewed immutable source bytes")
    return assets

def candidate(root):
    head = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    require(head == TARGET, "Wrong approved immutable Coach System/Comms source")
    return select_assets(root)

def verify_main_assets(root, assets):
    require(select_assets(root)==assets, "Main does not contain reviewed exact source")

def current_main():
    req = Request(f"https://api.github.com/repos/{REPO}/git/ref/heads/main",
                  headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as res:
        sha = json.load(res)["object"]["sha"]
    require(sha == os.environ["CONFIRM_HEAD"],"Main advanced after dispatch")

def live_bytes(origin,path):
    require(origin in ORIGINS and path in (set(PATHS)|set(DEPENDENCIES)),"Unapproved asset read")
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    req = Request(origin + served_path + "?" + urlencode({"systemresources1575":time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            require(baseline is not None, "No absent paths permitted")
            require(sha(live_bytes(origin,path)) == baseline, f"Live baseline drift {origin}{path}")

def verify_dependencies():
    for path,expected in DEPENDENCIES.items():
        for origin in ORIGINS:
            require(sha(live_bytes(origin,path))==expected,"Protected live dependency changed: "+path)

def overlay(inventory, assets):
    require(len(PATHS)==11 and set(assets)==set(PATHS),"Unsafe release scope")
    replacements = set(PATHS)
    require(all(old is not None for old,_ in PATHS.values()) and replacements<=inventory.keys(),
            "Expected eleven existing replacements, no absent paths")
    require(all(sha(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(updated)==set(inventory) and len(updated)==len(inventory)
            and {p for p in inventory if updated[p]!=inventory[p]}==replacements,
            "Expected eleven replacements, zero additions or deletions")
    return updated,uploads

def check_inventory(inventory):
    require(len(inventory)==PRIOR_FILE_COUNT and read.digest(inventory)==INVENTORY,
            "Full rollback inventory mismatch")

def snapshot(token,version):
    meta = read.request(token,read.HOST+version)
    config = meta.get("config")
    require(meta.get("name")==version and meta.get("status")=="FINALIZED" and isinstance(config,dict),"Invalid finalized version")
    inventory = host.inventory(token,version)
    if "fileCount" in meta:
        require(len(inventory)==int(meta["fileCount"]),"Metadata file count mismatch")
    return config,inventory

def baseline(token):
    current_main()
    read.project_identity(token)
    prior = host.latest(token)
    require(prior == (PRIOR_RELEASE, PRIOR_VERSION),"Live Hosting version differs from last verified release")
    permissions = {"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted = read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(permissions))
    require(permissions<=set(granted.get("permissions",[])),"Existing Hosting identity lacks permissions")
    config,inventory = snapshot(token,PRIOR_VERSION)
    require(read.digest(config)==CONFIG,"Rollback/config drift")
    check_inventory(inventory)
    verify_public_baseline()
    verify_dependencies()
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
        chunk=dict(entries[i:i+900])
        response=host.post_host(token,version+":populateFiles",{"files":chunk})
        missing=set(response.get("uploadRequiredHashes",[]))
        require(missing<=set(uploads)&set(chunk.values()) and (not missing or response.get("uploadUrl")==host.UPLOAD+version+"/files"),
                "Hosting requested an unrelated upload")
        needed.update(missing)
    for digest in sorted(needed):
        host.upload(token,version,digest,uploads[digest])
    host.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(snapshot(token,version)==(config,updated),"Inactive candidate mismatch")
    return version

def evidence(prior,config,inventory,assets):
    return {"head":os.environ["GITHUB_SHA"],"release":prior[0],"version":prior[1],"config":read.digest(config),"inventory":read.digest(inventory),"source":TARGET,"candidate":{p:sha(raw) for p,raw in assets.items()}}

def release(token,assets):
    prior,config,inventory=baseline(token)
    require(os.environ.get("REVIEWED")==read.digest(evidence(prior,config,inventory,assets)),"Inspected evidence differs")
    updated,uploads=overlay(inventory,assets)
    current_main()
    version=stage(token,prior,config,updated,uploads)
    require(host.latest(token)==prior and snapshot(token,PRIOR_VERSION)==(config,inventory),"Rollback drift before publish")
    verify_public_baseline()
    verify_dependencies()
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
    require(snapshot(token,version)==(config,updated) and snapshot(token,PRIOR_VERSION)==(config,inventory)
            and host.latest(token)==(receipt,version),"Post-release inventory/config drift")
    verify_dependencies()
    log("PASS_LIVE_COACH_SYSTEM_RESOURCES_1575",release=receipt,version=version,rollback=PRIOR_VERSION,
        inventory=read.digest(updated),config=read.digest(config),paths=sorted(PATHS),writes=11,replacements=11,additions=0,deletions=0,functionsChanged=0,recordWrites=0)

def selftest():
    import unittest
    from unittest.mock import patch
    mod=sys.modules[__name__]
    class Cases(unittest.TestCase):
        def env(self,approval):
            return {"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main",
                 "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{REPO}/{WORKFLOW}@refs/heads/main",
                 "CONFIRM_PROJECT":PROJECT,"RELEASE_APPROVAL":approval,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40,"REVIEWED":"b"*64}
        def test_guard(self):
            env=self.env(APPROVAL)
            guard(env)
            for k in env:
                with self.subTest(k=k),self.assertRaises(RuntimeError): guard({**env,k:"wrong"})
        def test_inspect_only(self):
            env=self.env(INSPECT)
            guard(env,"inspect")
            with self.assertRaises(RuntimeError): guard(env,"protected")
            with patch.object(mod,"baseline",return_value=(("release",PRIOR_VERSION),{},{})),patch.object(mod,"overlay"),patch.object(mod,"log"),patch.object(mod,"release") as publish,patch.dict(os.environ,env):
                execute("inspect","fixture",{})
                publish.assert_not_called()
        def test_exact_eleven_asset_sources(self):
            import tempfile
            assets={p:("approved bytes "+p).encode() for p in PATHS}
            pins={p:(old,sha(assets[p])) for p,(old,_) in PATHS.items()}
            with tempfile.TemporaryDirectory() as folder:
                root=Path(folder)
                for p,raw in assets.items():
                    path=root/"public"/p.lstrip("/")
                    path.parent.mkdir(parents=True,exist_ok=True)
                    path.write_bytes(raw)
                with patch.object(mod,"PATHS",pins):
                    self.assertEqual(select_assets(root),assets)
                    verify_main_assets(root,assets)
                    for p,raw in assets.items():
                        path=root/"public"/p.lstrip("/")
                        path.write_bytes(raw+b"changed")
                        with self.assertRaises(RuntimeError): select_assets(root)
                        path.write_bytes(raw)
        def test_inventory_drift(self):
            files={f"/{i}":"0"*64 for i in range(PRIOR_FILE_COUNT)}
            with patch.object(mod,"INVENTORY",read.digest(files)):
                check_inventory(files)
                for bad in [dict(files,extra="1"*64),{**files,"/1":"a"*64},{}]:
                    with self.assertRaises(RuntimeError): check_inventory(bad)
        def test_exact_overlay(self):
            assets={p:p.encode() for p in PATHS}
            pins={p:(old,sha(assets[p])) for p,(old,_) in PATHS.items()}
            replacements={p for p,(old,_) in pins.items() if old is not None}
            additions=set(pins)-replacements
            before={p:"0"*64 for p in replacements}|{f"/{i}":"1"*64 for i in range(PRIOR_FILE_COUNT-len(replacements))}
            with patch.object(mod,"PATHS",pins):
                after,uploads=overlay(before,assets)
                self.assertEqual(len(after),PRIOR_FILE_COUNT)
                self.assertEqual(set(after),set(before))
                self.assertEqual({p:h for p,h in after.items() if p not in pins},{p:h for p,h in before.items() if p not in pins})
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(pins)):b"tamper"})
                with self.assertRaises(RuntimeError): overlay({p:h for p,h in before.items() if p!=next(iter(replacements))},assets)
                with patch.object(mod,"PATHS",{**pins,next(iter(pins)):(None,pins[next(iter(pins))][1])}):
                    with self.assertRaises(RuntimeError): overlay(before,assets)
        def test_existing_path_must_not_be_absent(self):
            path=next(iter(PATHS))
            with patch.object(mod,"PATHS",{path:(sha(b"baseline"),"candidate")}),patch.object(mod,"live_bytes",return_value=b"baseline"):
                verify_public_baseline()
            with patch.object(mod,"PATHS",{path:(sha(b"baseline"),"candidate")}),patch.object(mod,"live_bytes",side_effect=HTTPError("fixture",404,"absent",{},None)):
                with self.assertRaises(HTTPError): verify_public_baseline()
            with patch.object(mod,"PATHS",{path:(sha(b"baseline"),"candidate")}),patch.object(mod,"live_bytes",side_effect=HTTPError("fixture",403,"denied",{},None)):
                with self.assertRaises(HTTPError): verify_public_baseline()
        def test_missing_metadata_count(self):
            rows={"/a":"0"*64}
            fixture={"name":PRIOR_VERSION,"status":"FINALIZED","config":{}}
            with patch.object(read,"request",return_value=fixture),patch.object(host,"inventory",return_value=rows):
                self.assertEqual(snapshot("fixture",PRIOR_VERSION),({},rows))
            with patch.object(read,"request",return_value={**fixture,"fileCount":2}),patch.object(host,"inventory",return_value=rows):
                with self.assertRaises(RuntimeError): snapshot("fixture",PRIOR_VERSION)
        def test_unexpected_public_baseline(self):
            with patch.object(mod,"live_bytes",return_value=b"wrong"):
                with self.assertRaises(RuntimeError): verify_public_baseline()
        def test_protected_dependencies(self):
            with patch.object(mod,"live_bytes",return_value=b"wrong"):
                with self.assertRaises(RuntimeError): verify_dependencies()
        def test_no_write_on_preflight_failure(self):
            with patch.object(mod,"baseline",side_effect=RuntimeError("stop")),patch.object(host,"post_host") as write:
                with self.assertRaises(RuntimeError): release("fixture",{})
                write.assert_not_called()
        def test_stale_approval_blocks(self):
            with patch.object(mod,"baseline",return_value=(("release",PRIOR_VERSION),{},{})),patch.object(host,"post_host") as write,patch.dict(os.environ,self.env(APPROVAL)):
                with self.assertRaisesRegex(RuntimeError,"Inspected evidence differs"): release("fixture",{})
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
                upload.assert_not_called()
        def test_inactive_candidate_mismatch(self):
            v=host.SITE+"/versions/fixture"
            prior=("old",PRIOR_VERSION)
            with patch.object(host,"latest",return_value=prior),patch.object(host,"post_host",side_effect=[{"name":v},{},{}]),patch.object(mod,"snapshot",return_value=({},{"other":"hash"})),patch.object(mod,"log"):
                with self.assertRaisesRegex(RuntimeError,"Inactive candidate mismatch"): stage("fixture",prior,{}, {"/same":"0"*64},{})
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(),"Offline checks failed")

def execute(mode,token,assets):
    if mode=="inspect":
        prior,config,inventory=baseline(token)
        overlay(inventory,assets)
        receipt=evidence(prior,config,inventory,assets)
        log("INSPECTION_PASSED",**receipt,reviewed=read.digest(receipt))
        return
    require(mode=="protected","Unknown operation")
    release(token,assets)

def main():
    if sys.argv[1:]==["selftest"]: return selftest()
    if sys.argv[1:]==["public-check"]:
        verify_public_baseline()
        verify_dependencies()
        print("PASS_BOTH_PUBLIC_ORIGINS")
        return
    require(len(sys.argv)==3 and sys.argv[1] in {"verify","inspect","protected"},"Unknown mode")
    assets=candidate(Path(sys.argv[2]))
    verify_main_assets(Path.cwd(),assets)
    if sys.argv[1]=="verify":
        print("PASS_EXACT_ELEVEN_COACH_SYSTEM_RESOURCES_1575_ASSETS")
        return
    guard(os.environ,sys.argv[1])
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: execute(sys.argv[1],token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
