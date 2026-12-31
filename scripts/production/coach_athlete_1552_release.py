"""Protected Hosting-only overlay of one reviewed Athlete Operations hub asset."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/coach-athlete-1552-production.yml"
APPROVAL = "APPROVE_COACH_ATHLETE_1552_ONE_FILE"
TARGET = "1e4ede898dbcfc346f5bd7a4a0d6f61050ed2d71"
PRIOR_VERSION = "sites/sandman-main/versions/25320f52cae22073"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
# Last verified Athlete Operations production baseline.
PATHS = {
 "/coaches/athletes/index.html": ("9fd9968d62577d6db984c18fa1401b5798fc13b3325a284b965f36b9b8fc069c", "e77e971c6cbbae13f74a8ce5dbd68fe67be667011b68b7174e196f1384291334"),
}
LANDING = "/coaches/athletes/index.html"
SOURCE_PINS = {p:pair[1] for p,pair in PATHS.items()}
SOURCE_PINS[LANDING] = "a5760d9822091c42765696fad2f3d70f343f5adef73bd2fde53aece4d301e02e"
# The unrelated unreleased nutrition link remains in the repository. Selectively
# exclude only the exact byte sequence already reviewed in #1550 from Hosting.
NUTRITION_LINK = b'    <a class="card" href="/coaches/athletes/nutrition-plan/"><h2>Teen Nutrition Plan Requests</h2><p>Propose a goal for teen and parent review.</p></a>\n'
DEPENDENCIES = {
 "/coaches/progression/index.html": "bc130fed080d6392f576bf9a632c3b4f3f3e870078b108c92a403df99ab2ed9c",
 "/coaches/recognition/index.html": "33307ff476197487c13b08305bca87594639ae013b19c5c501796aeff53ac04b",
 "/coaches/recognition/recognition.js": "8b50c9866facd896f319b9dd286a231ad081557a32f8be06c0da080fdf5371e9",
 "/coaches/recognition/recognition.css": "118d40d86c7ea18ac8d25b36f02e07bb207e9279d465cddeb6110527003f13ac",
 "/coaches/_ui/coach-shell.js": "0e1eceb4283877bb80fbe7a8fcf6b1a7e37cb540ed89272c0b102e633ab5f633",
 "/coaches/_ui/coach-shell.css": "f35be6de0cf7b19bdaafed0617e5be02bcdcab327f65b9795b1c76cfc81bfe44",
 "/assets/css/site.css": "88437e0e71b78633134ff2079e4a5e86c9013743c5e66e75ac8135b6e9565514",
 "/assets/js/coach-guard.js": "38a87b8c39cfcdc21785db706f25dcd30ff862fbaa123f4e82c9144c13f59898",
 "/assets/js/portal-frame.js": "18a905d3c3b652cd61421b5f5d649c55b6796d32ff4ab412344392f30dc01a1e",
 "/assets/js/firebase-init.js": "3b723e8db7f8b5dede2e3580bd3681e40cccd2544491ad75d82becc03713a831",
 "/coaches/ceremonies/certificates/queue.js": "bfdbd805ff447d312d2a5830359f68e16503a2b6a3a0156c88ef02c3259765bd",
 "/coaches/ceremonies/certificates/queue.html": "ffe0e74e6d9823b0ed83bf2e23c5882bbec40911b5e58219005c6d71445b3386",
 "/coaches/progression/queue.js": "d3408e46e77e5318acaeb8700f1991bc2a95c25b1dddd14d6200cd70509b2eed",
 "/coaches/testing/index.html": "9a0d5ed13c25006cf2bd9bb4edd72892446e4efc79dbbe8fd4a1bb751d74b1cf",
 "/coaches/roster/index.html": "6e5a33e4976d7b2de1e6dc9d606e0c71ffabd3a9a3a80e058a5663efe35dd543",
 "/coaches/ceremonies/ceremonies.service.js": "882456c3d9c43f7c5e21002b00b7a59fc5cdb4b8baaab887c6af84f8be9479ba",
}
# PASS_LIVE_COACH_ATHLETE_1550, run 52918932612 (compact canonical JSON).
PRIOR_RELEASE = "1798700182727000"
PRIOR_FILE_COUNT = 3229
INVENTORY = "c6d3cb9728acee85d4b956bc28278dbf7c40293ce5b362bf9d1d08ae2195344f"
INSPECT = "INSPECT_COACH_ATHLETE_1552_ONLY"
JOURNAL = Path("coach-athlete-1552-production.jsonl")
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
    source = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(set(source)==set(SOURCE_PINS) and all(0 < len(raw) <= CAP and sha(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Wrong reviewed immutable source bytes")
    assets = dict(source)
    require(assets[LANDING].count(NUTRITION_LINK)==1, "Unreleased nutrition link preservation drift")
    assets[LANDING] = assets[LANDING].replace(NUTRITION_LINK,b"",1)
    require(all(sha(raw)==PATHS[p][1] for p,raw in assets.items()),"Candidate differs from reviewed one file")
    return assets

def candidate(root):
    head = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    require(head == TARGET, "Wrong approved immutable Athlete Operations source")
    return select_assets(root)

def verify_main_assets(root, assets):
    require(select_assets(root)==assets, "Main does not contain reviewed source and exact selective overlay")

def current_main():
    req = Request(f"https://api.github.com/repos/{REPO}/git/ref/heads/main",
                  headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as res:
        sha = json.load(res)["object"]["sha"]
    require(sha == os.environ["CONFIRM_HEAD"],"Main advanced after dispatch")

def live_bytes(origin,path):
    require(origin in ORIGINS and path in (set(PATHS)|set(DEPENDENCIES)),"Unapproved asset read")
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    req = Request(origin + served_path + "?" + urlencode({"athlete1552":time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            require(sha(live_bytes(origin,path)) == baseline, f"Live baseline drift {origin}{path}")

def verify_dependencies():
    for path,expected in DEPENDENCIES.items():
        for origin in ORIGINS:
            require(sha(live_bytes(origin,path))==expected,"Protected live dependency changed: "+path)

def overlay(inventory, assets):
    require(len(PATHS)==1 and set(assets)==set(PATHS),"Unsafe release scope")
    require(set(PATHS)<=inventory.keys(), "Expected existing Athlete Operations hub path")
    require(all(sha(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(updated)==set(inventory) and len(updated)==len(inventory) and {p for p in updated if updated[p]!=inventory[p]}==set(PATHS),
            "Expected one replacement, zero additions or deletions")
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
    log("PASS_LIVE_COACH_ATHLETE_1552",release=receipt,version=version,rollback=PRIOR_VERSION,
        inventory=read.digest(updated),config=read.digest(config),paths=sorted(PATHS),writes=1,additions=0,deletions=0,functionsChanged=0,recordWrites=0)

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
        def test_selective_landing_overlay(self):
            import tempfile
            raw=b"before\n"+NUTRITION_LINK+b"after\n"
            expected=b"before\nafter\n"
            with tempfile.TemporaryDirectory() as folder:
                root=Path(folder)
                path=root/"public"/LANDING.lstrip("/")
                path.parent.mkdir(parents=True)
                path.write_bytes(raw)
                with patch.object(mod,"PATHS",{LANDING:("old",sha(expected))}),patch.object(mod,"SOURCE_PINS",{LANDING:sha(raw)}):
                    self.assertEqual(select_assets(root),{LANDING:expected})
                    self.assertEqual(path.read_bytes(),raw)
                    verify_main_assets(root,{LANDING:expected})
                    path.write_bytes(raw+b"changed")
                    with self.assertRaises(RuntimeError): select_assets(root)
                path.write_bytes(expected)
                with patch.object(mod,"PATHS",{LANDING:("old",sha(expected))}),patch.object(mod,"SOURCE_PINS",{LANDING:sha(expected)}):
                    with self.assertRaises(RuntimeError): select_assets(root)
        def test_inventory_drift(self):
            files={f"/{i}":"0"*64 for i in range(PRIOR_FILE_COUNT)}
            with patch.object(mod,"INVENTORY",read.digest(files)):
                check_inventory(files)
                for bad in [dict(files,extra="1"*64),{**files,"/1":"a"*64},{}]:
                    with self.assertRaises(RuntimeError): check_inventory(bad)
        def test_exact_overlay(self):
            assets={p:p.encode() for p in PATHS}
            pins={p:(old,sha(assets[p])) for p,(old,_) in PATHS.items()}
            before={p:"0"*64 for p in pins}|{f"/{i}":"1"*64 for i in range(PRIOR_FILE_COUNT-1)}
            with patch.object(mod,"PATHS",pins):
                after,uploads=overlay(before,assets)
                self.assertEqual(len(after),PRIOR_FILE_COUNT)
                self.assertEqual({p:h for p,h in after.items() if p not in pins},{p:h for p,h in before.items() if p not in pins})
                self.assertEqual(set(after),set(before))
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(pins)):b"tamper"})
                with self.assertRaises(RuntimeError): overlay({p:h for p,h in before.items() if p!=next(iter(pins))},assets)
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
        print("PASS_EXACT_ONE_COACH_ATHLETE_ASSET")
        return
    guard(os.environ,sys.argv[1])
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: execute(sys.argv[1],token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
