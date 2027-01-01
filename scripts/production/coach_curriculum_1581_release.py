"""Protected Hosting-only overlay of seven reviewed Coach Curriculum navigation assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/coach-curriculum-1581-production.yml"
APPROVAL = "APPROVE_COACH_CURRICULUM_1581_SEVEN_FILES"
TARGET = "6c5eb8b5546e0979ba7fdf14d381cec7b05c8ec9"
PRIOR_VERSION = "sites/sandman-main/versions/9e2504375834b689"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
# Five replacements and two new Curriculum navigation/style assets; None means path must be absent.
PATHS = {
    '/coaches/cards/adult/index.html': ('1fe37f14e0e830d28eddff8c13720701add5b35ad6f8af21fc626e90e39ba359', 'd5e92bd8b10d4d8860ac75f3fdddda45f8a5c6765a8984e729b0920822377184'),
    '/coaches/cards/coach-curriculum-workspace.css': (None, '8eaa1a81655649f6c272f404db481bed188cf9f520d0d8ace073c5bde0a8bc35'),
    '/coaches/cards/index.html': ('dfff2d3d516ee6065372f97f271aa2661b4e08650af9fea27334cf65b3c7cef3', '9f08e30c73b0b3b29090b482dc9709739d6e6e92fc4c7573bc88792c37f5fcdb'),
    '/coaches/cards/master/index.html': ('1dad428651158b916662ad4086e5700788a7adf556d4e9c34a399fd65c773479', '5f2cdc525d4adb7537cbb98d74fdfad4027577ec0d128eb798d8fd75662bf669'),
    '/coaches/cards/teen/index.html': ('514afa22af7d209ef04c7477f39efe58db24860b3b8bd4f3795e437509c51e68', '4a77f993fe2fd08f67d31021c4930e44fb9a3828ffc4cb1a71e9f46cc7cfb281'),
    '/coaches/cards/warmup/index.html': (None, '8cf0cc15a64ff572ebb12c7eea56db5ff67b937c3745d2f753f3151c3fc8b8e2'),
    '/coaches/cards/youth/index.html': ('b37d6cf872210c9eed4d715734faec68107aed9740368d3ffa6aa16089f3aa48', '3801b154d936d5b1457aa90b949b376d0d41e1213ca9461b6930af250c6388cd'),
}
DEPENDENCIES = {
    '/assets/css/site.css': '88437e0e71b78633134ff2079e4a5e86c9013743c5e66e75ac8135b6e9565514',
    '/assets/data/youth-boxing-placement-manifest.json': 'd645f5c1b955a5a09a045cd62df008826bdf73604586426a1f73dddd94d8e6cb',
    '/assets/data/youth-muay-thai-placement-manifest.json': 'cd544316f964a5b237cacec96da056addbb44739ef5564bcaa474da5a5b1b8b7',
    '/assets/data/youth-wrestling-placement-manifest.json': '8e16c86518257ce96eb89b2e89d58d6b8a05843a16958f54f9c5c568ca3af2ce',
    '/coaches/_ui/coach-shell.css': 'f35be6de0cf7b19bdaafed0617e5be02bcdcab327f65b9795b1c76cfc81bfe44',
    '/coaches/_ui/coach-shell.js': 'a61cb04cf54430ba37e0aece6416f125194bccb30efbdb63ed1e7e3aca078d1d',
    '/coaches/cards/adult/q2m-mma/index.html': '8ca93fcae008791d52949211fb09a95376995c4f49584f913104df93c48f2413',
    '/coaches/cards/card-actions.js': '324af794326768f5897adb44a3bf8e9287d16a391c8b9891338a31aba9ce5c12',
    '/coaches/cards/card-hub.css': 'e6d2c146c09b6448cddbab69f86d0994d4323f7e6a3542094d68ba5490df2084',
    '/coaches/cards/card-renderer.js': '81b33fb48b5f0652a1ed086f81cdeb153b09a17de9fbf60c390964a82b513a3e',
    '/coaches/cards/coach-curriculum-shell.css': 'f40a3326dff718b333bbb006359fdd3fc6ce7e333a924f11611847ef267371c1',
    '/coaches/cards/conditioning/index.html': 'b0a6a74619ef44329cce48cb8b9b23bca3e3a01b81cbb7b7ab59d64f9a333da0',
    '/coaches/cards/games/index.html': '0dadb61ff8508ea4074f48bd5f41ed5fc54979d4ebb7385699c5de23b4e70a55',
    '/coaches/cards/mat-talk/index.html': 'c324f4565fe90af525a1930bd5fc602fd5ceae9c06ff75b65a8ea42a2b95acac',
    '/coaches/cards/support/grappling/warmups/index.html': '36e20bacf6f7d6098376b56ee834057328497074494f55318ad680f2e5c61d38',
    '/coaches/cards/support/mma/warmups/index.html': 'b63c0910018f58b0c94252a9b32105581727dea503a83a68043efd93ebfa91dc',
    '/coaches/cards/support/striking/warmups/index.html': '4c6dac365cd312aa8974158389381f5507d052c1840957b12c847284f9bcb3dc',
    '/coaches/cards/teen/p2l-boxing/index.html': '48c2e89f9e18a79d67ae3db0ac67dd8b5eb1f7cbb20edfe6083a60a89fb7dfc8',
    '/coaches/cards/teen/p2l-kickboxing/index.html': '82adf228e15b9f0335e1d0ae4f5bfd85fffaa2056fb192d880720787c98f99b3',
    '/coaches/cards/teen/p2l-wrestling/index.html': '0dd190af8360aecf6e90f85de13241c0f338a639ad7efd933a50bfb116e34d5e',
    '/coaches/cards/youth/road2champion-placement-index.js': 'bbd83ddbd724fbfe8890a69f8a28ad3ed29e6d9bac09f79c55f6e30a2aecf9b9',
    '/coaches/cards/youth/road2champion-placement-page.js': '06de9b031d349938ec666605787f7d06c1b3d8b2d56116dcbc213d827a2576da',
    '/coaches/cards/youth/z2h-boxing/index.html': 'b38dc351b0ee7242eab48caac76cb707dbedc8e5dcdcbb9f8885d1fa7490efd4',
    '/coaches/cards/youth/z2h-kickboxing/index.html': '01616bf0db918dfd90cdc43701850d9cc7e563cb15d94df6c7095c071a4a0d2a',
    '/coaches/cards/youth/z2h-wrestling/index.html': 'f4f36d21da30601cbcf3392e3ea17d684ce9053a888fe48a5aa2a337b3913b95',
    '/coaches/execution/clipboard-2.0/index.html': '252fa7a349d9f2277ce0c903108faf5b4f44962227142572c7f576964244f9a3',
    '/coaches/system/index.html': '2ac4da92413e8739a1af9cb2fbe6c7c92aea84514efa3935a6f1e479f729766a',
    '/communications/coach/coach-comms-workspace.css': 'a3c466aa0e054ce33b2a30cbc75f49be964f2923e1cf8c3987e6290bd4e7222a',
    '/sw.js': 'c94c49bf1afc4ebea358b5cd19311541bd06bb487f6f9c53184c1ec6d115ebf7',
}
# PASS_LIVE_COACH_COMMUNICATIONS_1579, run 53096452512 (compact canonical JSON).
PRIOR_RELEASE = "1798782690818000"
PRIOR_FILE_COUNT = 3241
INVENTORY = "66f3bda48f7fd025d2134bc7ec08db630a16080f7bd0fd74cca7461a9a155ab5"
INSPECT = "INSPECT_COACH_CURRICULUM_1581_ONLY"
JOURNAL = Path("coach-curriculum-1581-production.jsonl")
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
    require(head == TARGET, "Wrong approved immutable Curriculum source")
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
    req = Request(origin + served_path + "?" + urlencode({"curriculum1581":time.time_ns()}),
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
    require(len(PATHS)==7 and set(assets)==set(PATHS),"Unsafe release scope")
    replacements = {p for p,(old,_) in PATHS.items() if old is not None}
    additions = set(PATHS)-replacements
    require(len(replacements)==5 and len(additions)==2 and replacements<=inventory.keys()
            and not (additions & inventory.keys()),"Expected five replacements and two absent paths")
    require(all(sha(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(updated)==set(inventory)|additions and len(updated)==len(inventory)+2
            and {p for p in inventory if updated[p]!=inventory[p]}==replacements,
            "Expected five replacements, two additions, zero deletions")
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
    log("PASS_LIVE_COACH_CURRICULUM_1581",release=receipt,version=version,rollback=PRIOR_VERSION,
        inventory=read.digest(updated),config=read.digest(config),paths=sorted(PATHS),writes=7,replacements=5,additions=2,deletions=0,functionsChanged=0,recordWrites=0)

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
        def test_exact_seven_asset_sources(self):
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
                self.assertEqual(len(after),PRIOR_FILE_COUNT+2)
                self.assertEqual(set(after)-set(before),additions)
                self.assertEqual({p:h for p,h in after.items() if p not in pins},{p:h for p,h in before.items() if p not in pins})
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(pins)):b"tamper"})
                with self.assertRaises(RuntimeError): overlay({p:h for p,h in before.items() if p!=next(iter(replacements))},assets)
                for addition in additions:
                    with self.assertRaises(RuntimeError): overlay({**before,addition:"2"*64},assets)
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
        print("PASS_EXACT_SEVEN_COACH_CURRICULUM_ASSETS")
        return
    guard(os.environ,sys.argv[1])
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: execute(sys.argv[1],token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
