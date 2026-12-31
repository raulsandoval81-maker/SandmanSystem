"""Protected Hosting-only overlay of four reviewed Athlete Operations assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/coach-athlete-1550-production.yml"
APPROVAL = "APPROVE_COACH_ATHLETE_1550_FOUR_FILES"
TARGET = "0f70888fc0ff0117176805b6f8e5fa357036cd33"
PRIOR_VERSION = "sites/sandman-main/versions/4eb0de703a35d10f"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
# Both production origins matched after Competition #1548 publication.
PATHS = {
 "/coaches/athletes/index.html": ("b49fd85921ba3493450ebe41b6a1a3a4d8be50fa50d3acb609baccd721510431", "9fd9968d62577d6db984c18fa1401b5798fc13b3325a284b965f36b9b8fc069c"),
 "/coaches/progression/index.html": ("d7dbc632c8a336fb4e365699ce57fbda4832a20bf874960313d78b85f792d56a", "bc130fed080d6392f576bf9a632c3b4f3f3e870078b108c92a403df99ab2ed9c"),
 "/coaches/recognition/index.html": ("5229e81ce363c2a5e48b45fb9283f9f496c5fe0f7c969401cfe6b6999227ae0d", "33307ff476197487c13b08305bca87594639ae013b19c5c501796aeff53ac04b"),
 "/coaches/recognition/recognition.js": ("7089b63393182259e304ae52d5df9cc5ff1acc72d9f8a0f91ea1a65d5a19b43c", "8b50c9866facd896f319b9dd286a231ad081557a32f8be06c0da080fdf5371e9"),
}
LANDING = "/coaches/athletes/index.html"
SOURCE_PINS = {p:pair[1] for p,pair in PATHS.items()}
SOURCE_PINS[LANDING] = "c526c80d7714eb7357b72df2b5da7f98f5c4933ae504fc6c2db7691edee80240"
# The unrelated unreleased seventh link remains in the repository. Selectively
# exclude only the exact byte sequence already reviewed in #1550 from Hosting.
NUTRITION_LINK = b'    <a class="card" href="/coaches/athletes/nutrition-plan/"><h2>Teen Nutrition Plan Requests</h2><p>Propose a goal for teen and parent review.</p></a>\n'
DEPENDENCIES = {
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
REVISION = "testrecognitionqueue-00040-taj"
SOURCE = {"bucket":"gcf-v2-sources-889326401061-us-central1","object":"testRecognitionQueue/function-source.zip","generation":"1798584026513705"}
# PASS_LIVE_COACH_COMPETITION_1548, run 52915908391 (compact canonical JSON).
PRIOR_RELEASE = "1798698744842000"
PRIOR_FILE_COUNT = 3229
INVENTORY = "5194f5fb4f8b7eb7b87c3709b2ec6e77ddaebbc6f71d3f765f3942bdea28e3eb"
INSPECT = "INSPECT_COACH_ATHLETE_1550_ONLY"
JOURNAL = Path("coach-athlete-1550-production.jsonl")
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
    require(all(sha(raw)==PATHS[p][1] for p,raw in assets.items()),"Candidate differs from reviewed four files")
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
    req = Request(origin + served_path + "?" + urlencode({"athlete1550":time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            require(sha(live_bytes(origin,path)) == baseline, f"Live baseline drift {origin}{path}")

def backend_matches(function, service):
    source = function.get("buildConfig",{}).get("sourceProvenance",{}).get("resolvedStorageSource",{})
    status = service.get("status",{})
    traffic = status.get("traffic",[])
    require(function.get("state")=="ACTIVE" and function.get("serviceConfig",{}).get("revision")==REVISION
            and all(str(source.get(k))==v for k,v in SOURCE.items())
            and status.get("latestReadyRevisionName")==REVISION
            and len(traffic)==1 and traffic[0].get("revisionName")==REVISION and traffic[0].get("percent")==100,
            "Live Recognition backend differs from verified source/traffic")

def verify_backend(token):
    # Owner's read-only archive check matched the full candidate archive and module hashes.
    # A signed-in Coach query verified the readiness queue and Patricia's existing eligibility.
    # Recheck the same immutable source generation and 100% active revision before publication.
    function=read.request(token,read.CF+f"projects/{PROJECT}/locations/us-central1/functions/testRecognitionQueue")
    # Use the regional CLI lookup verified by Coach, under the existing protected
    # workflow identity. This avoids the malformed Cloud Run v1 REST route.
    service=json.loads(subprocess.check_output(
        ["gcloud","run","services","describe","testrecognitionqueue",
         "--project="+PROJECT,"--region=us-central1",
         "--format=json(status.traffic,status.latestReadyRevisionName)","--quiet"],
        text=True,timeout=45))
    backend_matches(function,service)

def verify_dependencies():
    for path,expected in DEPENDENCIES.items():
        for origin in ORIGINS:
            require(sha(live_bytes(origin,path))==expected,"Protected live dependency changed: "+path)

def overlay(inventory, assets):
    require(len(PATHS)==4 and set(assets)==set(PATHS),"Unsafe release scope")
    require(set(PATHS)<=inventory.keys(), "Expected all four existing Athlete Operations paths")
    require(all(sha(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(updated)==set(inventory) and len(updated)==len(inventory) and {p for p in updated if updated[p]!=inventory[p]}==set(PATHS),
            "Expected four replacements, zero additions or deletions")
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
    verify_backend(token)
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
    return {"head":os.environ["GITHUB_SHA"],"release":prior[0],"version":prior[1],"config":read.digest(config),"inventory":read.digest(inventory),"source":TARGET,"backendRevision":REVISION,"backendSource":SOURCE,"candidate":{p:sha(raw) for p,raw in assets.items()}}

def release(token,assets):
    prior,config,inventory=baseline(token)
    require(os.environ.get("REVIEWED")==read.digest(evidence(prior,config,inventory,assets)),"Inspected evidence differs")
    updated,uploads=overlay(inventory,assets)
    current_main()
    version=stage(token,prior,config,updated,uploads)
    require(host.latest(token)==prior and snapshot(token,PRIOR_VERSION)==(config,inventory),"Rollback drift before publish")
    verify_public_baseline()
    verify_dependencies()
    verify_backend(token)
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
    verify_backend(token)
    log("PASS_LIVE_COACH_ATHLETE_1550",release=receipt,version=version,rollback=PRIOR_VERSION,
        inventory=read.digest(updated),config=read.digest(config),paths=sorted(PATHS),writes=4,additions=0,deletions=0,functionsChanged=0,recordWrites=0)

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
            before={p:"0"*64 for p in pins}|{f"/{i}":"1"*64 for i in range(PRIOR_FILE_COUNT-4)}
            with patch.object(mod,"PATHS",pins):
                after,uploads=overlay(before,assets)
                self.assertEqual(len(after),PRIOR_FILE_COUNT)
                self.assertEqual({p:h for p,h in after.items() if p not in pins},{p:h for p,h in before.items() if p not in pins})
                self.assertEqual(set(after),set(before))
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(pins)):b"tamper"})
                with self.assertRaises(RuntimeError): overlay({p:h for p,h in before.items() if p!=next(iter(pins))},assets)
        def test_backend_drift(self):
            f={"state":"ACTIVE","serviceConfig":{"revision":REVISION},"buildConfig":{"sourceProvenance":{"resolvedStorageSource":SOURCE}}}
            r={"status":{"latestReadyRevisionName":REVISION,"traffic":[{"revisionName":REVISION,"percent":100}]}}
            backend_matches(f,r)
            with self.assertRaises(RuntimeError): backend_matches({**f,"state":"FAILED"},r)
            with self.assertRaises(RuntimeError): backend_matches({**f,"buildConfig":{}},r)
            with self.assertRaises(RuntimeError): backend_matches(f,{"status":{**r["status"],"traffic":[{"revisionName":REVISION,"percent":99}]}})
        def test_backend_lookup_uses_regional_read_only_cli(self):
            f={"state":"ACTIVE","serviceConfig":{"revision":REVISION},"buildConfig":{"sourceProvenance":{"resolvedStorageSource":SOURCE}}}
            r={"status":{"latestReadyRevisionName":REVISION,"traffic":[{"revisionName":REVISION,"percent":100}]}}
            args=["gcloud","run","services","describe","testrecognitionqueue","--project="+PROJECT,
                  "--region=us-central1","--format=json(status.traffic,status.latestReadyRevisionName)","--quiet"]
            with patch.object(read,"request",return_value=f) as function_read,patch.object(subprocess,"check_output",return_value=json.dumps(r)) as cli:
                verify_backend("fixture")
                function_read.assert_called_once_with("fixture",read.CF+f"projects/{PROJECT}/locations/us-central1/functions/testRecognitionQueue")
                cli.assert_called_once_with(args,text=True,timeout=45)
                cli.return_value=json.dumps({"status":{"latestReadyRevisionName":REVISION,"traffic":[{"revisionName":REVISION,"percent":99}]}})
                with self.assertRaises(RuntimeError): verify_backend("fixture")
                cli.side_effect=subprocess.CalledProcessError(1,args)
                with self.assertRaises(subprocess.CalledProcessError): verify_backend("fixture")
                cli.side_effect=None
                cli.return_value="not JSON"
                with self.assertRaises(json.JSONDecodeError): verify_backend("fixture")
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
        print("PASS_EXACT_FOUR_COACH_ATHLETE_ASSETS")
        return
    guard(os.environ,sys.argv[1])
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: execute(sys.argv[1],token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
