"""Protected Hosting-only overlay of the ten approved visual alignment assets (#1417), with the existing live Youth eligibility preserved."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/clock-alignment-1417-production.yml"
APPROVAL = "APPROVE_CLOCK_ALIGNMENT_1417_TEN_FILES"
TARGET = "9008d71803ec17f934954c0327f150e69c37f2bb"
PRIOR_VERSION = "sites/sandman-main/versions/564cfd52fb730de9"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    '/assets/css/spartan-workout-clock.css': ('7d2e592328539b458c70d7f2a75c76803b6bef74', 'eae0840feab7f7afb688c0c161c1f0378a660de7'),
    '/assets/js/spartan-workout-clock.js': ('4960eb712c308f9ac8cd401dc784c821cfed125b', '5db76986a0721867f313e6ad11f496093f2e93d0'),
    '/athletes/lanes/f4-conditioning/f4-conditioning.js': ('6a524b89a67e9d3e0e92b540bec58e6a5c0cd20d', '2848439464dc663e4cfcb4cdfd6002b2cc6f15b8'),
    '/athletes/lanes/f4-conditioning/index.html': ('0fda9ea04a8cf139c09b180844f4569c17cfe23d', '7363712d768966df2b624611a8363f62877d5a1d'),
    '/athletes/lanes/f8-conditioning/f8-conditioning.js': ('8cf999c3c19692399b4a03d0d767678c595af0e4', 'a1d5783d637329fb19fae3d4539a3e018c456740'),
    '/athletes/lanes/f8-conditioning/index.html': ('ef4a4a1c5d414f6cf488f8854ae77894cfe1dd76', '2dd630f264cf511ea1b6fcc1aaeb4ac234d2e1ab'),
    '/athletes/shadow-trainer/bootstrap.js': ('a8ddb7c89635d5bb4a2767b44482aa962dc90681', '97b6e661b61707a91b1624dbc2a7b55a1bf347f9'),
    '/athletes/shadow-trainer/index.html': ('76d410fbb407ea75db7b7ab6c4ee70bdcd33997c', 'dc4c10dcf8d5d6b31b7c9e4a48f1ef3ca355a160'),
    '/athletes/shadow-trainer/pilot-timer-v1.css': ('b11d5dabbaa206c9e20f945d7e9ce7bffd3a570b', 'eb6e3ef5333da6abb019f93e2f0c257244d3e009'),
    '/athletes/shadow-trainer/pilot-timer-v1.js': ('78672b32a6c957fe74d82c5676f284d58d94884e', 'eea1bed5fb0131477525af5b7f78e14d1b432616'),
}
SOURCE_PINS = {
    '/assets/css/spartan-workout-clock.css': 'eae0840feab7f7afb688c0c161c1f0378a660de7',
    '/assets/js/spartan-workout-clock.js': '5db76986a0721867f313e6ad11f496093f2e93d0',
    '/athletes/lanes/f4-conditioning/f4-conditioning.js': '1b768f0b372f9ef81e7c937cd9931344a22c2035',
    '/athletes/lanes/f4-conditioning/index.html': '7363712d768966df2b624611a8363f62877d5a1d',
    '/athletes/lanes/f8-conditioning/f8-conditioning.js': '686c8ce3de3b8f4a1ce534295ce4f6d49e6a5f04',
    '/athletes/lanes/f8-conditioning/index.html': '2dd630f264cf511ea1b6fcc1aaeb4ac234d2e1ab',
    '/athletes/shadow-trainer/bootstrap.js': '97b6e661b61707a91b1624dbc2a7b55a1bf347f9',
    '/athletes/shadow-trainer/index.html': 'dc4c10dcf8d5d6b31b7c9e4a48f1ef3ca355a160',
    '/athletes/shadow-trainer/pilot-timer-v1.css': 'eb6e3ef5333da6abb019f93e2f0c257244d3e009',
    '/athletes/shadow-trainer/pilot-timer-v1.js': 'eea1bed5fb0131477525af5b7f78e14d1b432616',
}
PRESERVE_LIVE = {
    '/athletes/lanes/f4-conditioning/f4-conditioning.js': [('? Number(existing?.awardedXp) > 0 ? "XP earned." : "Approved."', '? "Approved."')],
    '/athletes/lanes/f8-conditioning/f8-conditioning.js': [('if (!remoteAccess.strength || (!assignedSpartan && !remoteAccess.honor)) {', 'if (!remoteAccess.strength || !remoteAccess.honor) {'), ('Remote assignment is not available yet. Check your Arsenal eligibility.', 'Strength and Honor assignments unlock together at Prospect Stripe 1.'), ('? Number(existing?.awardedXp) > 0 ? "XP earned." : "Approved."', '? "Approved."')],
}

JOURNAL = Path("clock-alignment-1417-production.jsonl")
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
    require(head == TARGET, "Wrong approved #1417 merge")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed ten files")
    return assets

def preserved_overlay(source):
    # Only these two pinned scripts contain a future, unshipped policy/wording difference.
    # Reverse those exact hunks in the reviewed source; do not change main or any live policy.
    require(set(source)==set(PATHS) and all(git_blob(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Unreviewed source for visual-only overlay")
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
    req = Request(origin + served_path + "?" + urlencode({"clock1417":time.time_ns()}),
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
    require(len(PATHS)==10 and set(assets)==set(PATHS),"Unsafe release scope")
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
            "Expected exactly ten changes and zero deletions")
    return updated,uploads

def baseline(token):
    current_main()
    read.project_identity(token)
    prior = host.latest(token)
    require(prior[1] == PRIOR_VERSION,"Live Hosting version differs from successful Parent polish release")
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
    log("PASS_LIVE_CLOCK_ALIGNMENT_1417",release=receipt,version=version,rollback=PRIOR_VERSION,
        paths=sorted(PATHS),writes=10,deletions=0,functionsChanged=0,recordWrites=0)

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
        print("PASS_EXACT_TEN_CLOCK_ASSETS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
