"""Protected single-stylesheet Hosting overlay for Management header #1527."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/management-header-1527-production.yml"
APPROVAL = "APPROVE_MANAGEMENT_HEADER_1527_CSS"
TARGET = "374bee9daf6952c9e4d817d5d30c2b91413f26f7"
# Verified Hosting receipt from protected run 52695168169. Both digests
# use canonical compact JSON, the same encoding as read.digest.
PRIOR_VERSION = "sites/sandman-main/versions/651c83520193fe98"
PRIOR_RELEASE = "1798600339895000"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
INVENTORY = "0030ead99869e49622a10f31cbd6a71dd45b23cdd7b12212f3d9d13b832d50c5"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
CSS = "/management/hub/management.css"
LIVE = "ce2a0e1663b2258760026eb545b06abfa7f046cf29a42d207bf26b53d35f99ec"
CANDIDATE = "bc3260bf0a286c0191b4a7c84bae607c5366361d99d4c807c548b79190096d02"
JOURNAL = Path("management-header-1527-production.jsonl")
CAP = 15801
require = read.require

def log(stage, **data):
    line = json.dumps({"stage":stage, **data}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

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
    require(head == TARGET, "Wrong immutable #1527 source")
    raw = (root / "public" / CSS.lstrip("/")).read_bytes()
    require(sha(raw) == CANDIDATE and sha(raw[:13721]) == LIVE, "CSS or preserved prefix drift")
    return {CSS: raw}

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
    require(origin in ORIGINS and path == CSS, "Unapproved read")
    req = Request(origin + CSS + "?" + urlencode({"header1527": time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for origin in ORIGINS:
        require(sha(live_bytes(origin, CSS)) == LIVE, "Live CSS drift on " + origin)

def overlay(inventory, assets):
    require(set(assets) == {CSS} and CSS in inventory, "Only the existing stylesheet is allowed")
    require(sha(assets[CSS]) == CANDIDATE, "Unreviewed candidate")
    compressed = gzip.compress(assets[CSS], compresslevel=9, mtime=0)
    digest = sha(compressed)
    updated = {**inventory, CSS: digest}
    require(updated.keys() == inventory.keys() and
            {p for p in updated if updated[p] != inventory[p]} == {CSS}, "Unexpected Hosting delta")
    return updated, {digest: compressed}

def check_inventory(inventory):
    require(len(inventory) == 3227 and read.digest(inventory) == INVENTORY, "Rollback inventory drift")

def baseline(token):
    current_main()
    read.project_identity(token)
    prior = host.latest(token)
    require(prior == (PRIOR_RELEASE, PRIOR_VERSION),"Live Hosting version differs from last verified release")
    permissions = {"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted = read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(permissions))
    require(permissions<=set(granted.get("permissions",[])),"Existing Hosting identity lacks permissions")
    version = read.request(token,read.HOST+PRIOR_VERSION)
    config = version.get("config")
    require(version.get("name")==PRIOR_VERSION and version.get("status")=="FINALIZED"
            and isinstance(config,dict) and read.digest(config)==CONFIG,"Rollback/config drift")
    inventory = host.inventory(token,PRIOR_VERSION)
    check_inventory(inventory)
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
    log("PASS_LIVE_MANAGEMENT_HEADER_1527",release=receipt,version=version,rollback=PRIOR_VERSION,
        paths=[CSS],writes=1,deletions=0,functionsChanged=0,recordWrites=0)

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
            raw = b"synthetic"
            before = {f"/fixture/{i}":sha(str(i).encode()) for i in range(3226)}
            before[CSS] = sha(b"original")
            with patch.object(mod, "CANDIDATE", sha(raw)), patch.object(mod, "INVENTORY", read.digest(before)):
                check_inventory(before)
                after, uploads = overlay(before, {CSS:raw})
                self.assertEqual(len(uploads), 1)
                self.assertEqual(gzip.decompress(uploads[after.pop(CSS)]), raw)
                self.assertEqual(after, {k:v for k,v in before.items() if k != CSS})
                with self.assertRaises(RuntimeError): check_inventory({**before,"/fixture/0":sha(b"drift")})
                with self.assertRaises(RuntimeError): overlay(after, {CSS:raw})
                with self.assertRaises(RuntimeError): overlay(before, {CSS:raw,"/extra":raw})
                with self.assertRaises(RuntimeError): overlay(before, {CSS:b"tampered"})
        def test_inactive_unrelated_drift(self):
            prior=(PRIOR_RELEASE, PRIOR_VERSION)
            v=host.SITE+"/versions/fixture"
            snapshot={CSS:"1"*64,"/other":"2"*64}
            replies=[{"name":v},{},{"name":v,"config":{},"status":"FINALIZED"}]
            with patch.object(host,"latest",return_value=prior), patch.object(mod,"log"), \
                    patch.object(host,"post_host",side_effect=replies) as write, \
                    patch.object(host,"inventory",return_value={**snapshot,"/other":"3"*64}):
                with self.assertRaises(RuntimeError): stage("fixture",prior,{},snapshot,{})
                self.assertEqual(write.call_count,3)

        def test_public_baseline(self):
            with patch.object(mod,"LIVE",sha(b"ok")),patch.object(mod,"live_bytes",side_effect=[b"ok",b"bad"]):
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
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(),"Offline checks failed")

def main():
    if sys.argv[1:]==["selftest"]: return selftest()
    require(len(sys.argv)==3 and sys.argv[1] in {"verify","protected"},"Unknown mode")
    assets=candidate(Path(sys.argv[2]))
    verify_main_assets(Path.cwd(),assets)
    if sys.argv[1]=="verify":
        print("PASS_EXACT_MANAGEMENT_HEADER_1527_CSS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
