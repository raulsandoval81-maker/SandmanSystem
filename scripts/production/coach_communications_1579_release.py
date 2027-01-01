"""Protected Hosting-only overlay of nine reviewed Coach Communications presentation assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/coach-communications-1579-production.yml"
APPROVAL = "APPROVE_COACH_COMMUNICATIONS_1579_NINE_FILES"
TARGET = "400818e9b4ebc9411ce9d8f656d81e589e369bc2"
PRIOR_VERSION = "sites/sandman-main/versions/5a04043aaae074ca"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
# Eight replacements and one new Coach stylesheet; None means path must be absent.
PATHS = {
    '/coaches/support/index.html': ('3d7369f27e20e05f5ebfe571fe3c6868d11007b7973c99914e35574efd50d271', '0bddb71ac6af2d7e05679266f94404677b105333763a81475b22641647ac4cd8'),
    '/coaches/team/communication.html': ('aedb33ebefd3a23e9b4360b12167f90cb30730c501c83bf54c254a4423f98c57', '9ac5c9d9d65301531e677b8692e36e5d3d53ca2e97134c13f96e8960f0557289'),
    '/communications/coach/announcements-feed.html': ('f34f7496b4f3e21a8d7b0d9d47790c3ff2cc765b8338a1f228f53ff32dc62d06', '04b8f73adf47a3093d6b0d1230668d12fd61a53fa0df83dc3da8ad8185289a46'),
    '/communications/coach/bilingual-comms.html': ('9fd5aa2deacb2c47e2befc3e2970dacbca2596dde762e31f4d0b07b3bf6f3eef', 'ca8ecf1be62f1a1a9370a980b87a58ab4e66c9f17f3a3791a19c4ff1027bb227'),
    '/communications/coach/broadcast.html': ('68c02bbbafadb3f1feead4541c93e74692b1b3c6e31369f48b6fe1bef2065600', '98912a2b18f6ed8c12ca79679bb0023ce24d5186349dff09d9079562a2e6fd78'),
    '/communications/coach/coach-comms-workspace.css': (None, 'a3c466aa0e054ce33b2a30cbc75f49be964f2923e1cf8c3987e6290bd4e7222a'),
    '/communications/coach/coach-thread.html': ('c100143247996c61b0c388dfdf09834d9f496f21a10a20385fb80914d1f6e414', 'de2aa01fe4a62dbb21efb792858f0030add81f5d259ba6e5c42215b446776816'),
    '/communications/coach/hub.html': ('c90e7be0d82975a89138d0cd9182b261c9249160f643b90092873c389c89d446', '6c68cdb612b9d271e4377e1dc2ea120c4848d55c56f6c857207d8d868abb7d80'),
    '/communications/coach/hub.js': ('4ca4b6ec8b8162c861778d7debc2e6ab362ec25ba19b4e931770ba18be7aa150', 'fe0012140e9ba8d6ef16fdb9a428ff96ff4a9f3a3b30a59f57ea0a54f5be637b'),
}
DEPENDENCIES = {
    '/assets/css/site.css': '88437e0e71b78633134ff2079e4a5e86c9013743c5e66e75ac8135b6e9565514',
    '/assets/js/coach-guard.js': '38a87b8c39cfcdc21785db706f25dcd30ff862fbaa123f4e82c9144c13f59898',
    '/assets/js/firebase-init-para.js': '0752db0e42703b38309d0052a2d51bb48c81dd22137f55eacf6eab654a8a901c',
    '/assets/js/member-attention-badges.js': 'a51330ba6fac32b82c265c7e13eb61be9613557d60f3693bd8eb82268516f571',
    '/assets/js/notice-attention.js': 'de891c89f3443c8765a4075ba7c86caa4f655b3e631169bf847ad42b088063b0',
    '/coaches/_ui/coach-shell.css': 'f35be6de0cf7b19bdaafed0617e5be02bcdcab327f65b9795b1c76cfc81bfe44',
    '/coaches/_ui/coach-shell.js': 'a61cb04cf54430ba37e0aece6416f125194bccb30efbdb63ed1e7e3aca078d1d',
    '/coaches/_ui/operations-hub.css': '278295c8dd6e57e2ad8556fa02ab7f10328bfc741077c7b94c0e47c3a1351ce7',
    '/coaches/academy-xp-reconciliation/report.js': '089603bcd0c4c0ab14810103266774646b13b62a8040c982a50b1ee7c734560e',
    '/coaches/system/xp-corrections/index.html': '633799b5f3df487690d799f34e4e12b4f43077732685eeb3dc63d2b9276716a4',
    '/coaches/team/team.css': '03ffd9a3e312928640abec22a65ac29fe138f0594a957f0c7766dd6f01912bce',
    '/coaches/tools/index.html': '55542595acaf090235dcb79e119e5ea13f233b51b5fd2bb8d9ebac23ac0de299',
    '/coaches/xp-recovery/recovery.js': 'd3e694206be8c0c0a37c24cc36ce1292f604e9395fb68ba6bc2959d13828e166',
    '/communications/coach/announcements-feed.js': '92ef151e681a8205e22bb0d15a6f7953832b2404dd6d7bf9fe06624ad7082246',
    '/communications/coach/bilingual-comms.js': 'c099650ca8aa23fb3412c032b44f1d5dd464b76f2a2907f93280f99ee9274529',
    '/communications/coach/broadcast.js': '98c3f2daea6b2acc2aa1932354f42c9399008f65e63f9a5bacc7fb3dfb050a5f',
    '/communications/coach/bulletin-console.js': '1a534190eb618ca5d581631a1e0641f3422251478b01f63bda76ea4dfc0c7e3b',
    '/communications/coach/coach-comms-shell.css': '2966fcc05fd0e49d89a74a782a1604060c2cb85da6d24b7c03d4a95d24793c25',
    '/communications/shared/bulletin-board.js': '6727b6fa1b0118fd5c908395b858199a3fc61618b6cee7f134107e8d9ef54b18',
    '/communications/shared/bulletin.css': 'f8d4175d491a1c1610da6fb336e931b2b9cb4f2fc1f897312cb8dd160a26a618',
    '/communications/shared/comms.css': '1d7e961589b56cfacb5557c5c4f16a3ba3b96c3eed7c55c8965f737e8026252c',
    '/parent/messages/conversations.js': '31ff65a6f33c7c3de08bb98a4089145a3cd3fcb70813c907f72dc705a2fbb7bb',
    '/parent/messages/quick.css': '2b06eb5f6bc64400ae11ff54df3ff2fbf6a52adfda060310ede732bc1f66f8e8',
    '/parent/parent.css': 'f009e8dd972943ba19894ac10947ffc5feb2de9e00184fc9eb4fc07c74fc8005',
    '/sw.js': 'c94c49bf1afc4ebea358b5cd19311541bd06bb487f6f9c53184c1ec6d115ebf7',
}
# PASS_LIVE_COACH_HEADER_CACHE_1577, run 53092014052 (compact canonical JSON).
PRIOR_RELEASE = "1798780189966000"
PRIOR_FILE_COUNT = 3240
INVENTORY = "9eec29690a5cccdb9d856ad0be5998701a422a7749858a30dc57708af2a4abc5"
INSPECT = "INSPECT_COACH_COMMUNICATIONS_1579_ONLY"
JOURNAL = Path("coach-communications-1579-production.jsonl")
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
    require(head == TARGET, "Wrong approved immutable Communications source")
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
    req = Request(origin + served_path + "?" + urlencode({"communications1579":time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            if baseline is None:
                try:
                    live_bytes(origin,path)
                except HTTPError as exc:
                    require(exc.code==404, f"Expected absent path, got {exc.code}: {origin}{path}")
                else:
                    raise RuntimeError(f"Expected absent path exists: {origin}{path}")
            else:
                require(sha(live_bytes(origin,path)) == baseline, f"Live baseline drift {origin}{path}")

def verify_dependencies():
    for path,expected in DEPENDENCIES.items():
        for origin in ORIGINS:
            require(sha(live_bytes(origin,path))==expected,"Protected live dependency changed: "+path)

def overlay(inventory, assets):
    require(len(PATHS)==9 and set(assets)==set(PATHS),"Unsafe release scope")
    replacements = {p for p,(old,_) in PATHS.items() if old is not None}
    additions = set(PATHS)-replacements
    require(len(replacements)==8 and len(additions)==1 and replacements<=inventory.keys()
            and not (additions & inventory.keys()),"Expected eight replacements and one absent path")
    require(all(sha(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(updated)==set(inventory)|additions and len(updated)==len(inventory)+1
            and {p for p in inventory if updated[p]!=inventory[p]}==replacements,
            "Expected eight replacements, one addition, zero deletions")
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
    log("PASS_LIVE_COACH_COMMUNICATIONS_1579",release=receipt,version=version,rollback=PRIOR_VERSION,
        inventory=read.digest(updated),config=read.digest(config),paths=sorted(PATHS),writes=9,replacements=8,additions=1,deletions=0,functionsChanged=0,recordWrites=0)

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
        def test_exact_nine_asset_sources(self):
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
                self.assertEqual(len(after),PRIOR_FILE_COUNT+1)
                self.assertEqual(set(after)-set(before),additions)
                self.assertEqual({p:h for p,h in after.items() if p not in pins},{p:h for p,h in before.items() if p not in pins})
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(pins)):b"tamper"})
                with self.assertRaises(RuntimeError): overlay({p:h for p,h in before.items() if p!=next(iter(replacements))},assets)
                with self.assertRaises(RuntimeError): overlay({**before,next(iter(additions)):"2"*64},assets)
        def test_new_path_must_be_404(self):
            new=next(p for p,(old,_) in PATHS.items() if old is None)
            with patch.object(mod,"PATHS",{new:(None,"candidate")}),patch.object(mod,"live_bytes",side_effect=HTTPError("fixture",404,"absent",{},None)):
                verify_public_baseline()
            with patch.object(mod,"PATHS",{new:(None,"candidate")}),patch.object(mod,"live_bytes",return_value=b"unexpected"):
                with self.assertRaises(RuntimeError): verify_public_baseline()
            with patch.object(mod,"PATHS",{new:(None,"candidate")}),patch.object(mod,"live_bytes",side_effect=HTTPError("fixture",403,"denied",{},None)):
                with self.assertRaises(RuntimeError): verify_public_baseline()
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
        print("PASS_EXACT_NINE_COACH_COMMUNICATIONS_ASSETS")
        return
    guard(os.environ,sys.argv[1])
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: execute(sys.argv[1],token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
