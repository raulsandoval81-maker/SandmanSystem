"""Protected Hosting-only overlay of the five approved City Finder and signup files plus isolated newsletter Rules."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/search-first-newsletter-production.yml"
APPROVAL = "APPROVE_SEARCH_FIRST_NEWSLETTER_RULES_FIVE_FILES"
TARGET = "2d2db2c761e44ba60003ec063af4d17fc183a66f"
PRIOR_VERSION = "sites/sandman-main/versions/c693ab9e9fd12a84"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    "/index.html": [
        "81ab80a3c963480ac11df367ef17e077417a1cb0",
        "a0daf2fe43ffb63065310c41ed3a4ba979bf0e67"
    ],
    "/components/footer.html": [
        "ac52bf9d8e2033bc0a2c3e26cd1439e16943778f",
        "72c02dfe582bfbf7ed51a1e2f0ebc631b8533f47"
    ],
    "/assets/js/component-loader.js": [
        "0c23af50d739d9281b52b812f541043c3ccb87e2",
        "698b95b841f9eb7018de68b5c9fa0a4eafaaa5dc"
    ],
    "/assets/js/home-newsletter.js": [
        "ba930fcefc59f5ae4fc8cfdf99b976e963f16eb5",
        "d9e0d86d317423f3141565e11abc04b34a408123"
    ],
    "/assets/css/home-newsletter.css": [
        "981e59b6ad6733fd70439bf64ae4b5678963f659",
        "329710d1f24266c579578631b5b5e6c8b01a240b"
    ]
}
SOURCE_PINS = {p:pair[1] for p,pair in PATHS.items()}
PRESERVE_LIVE = {}
RULES_API = "https://firebaserules.googleapis.com/v1/"
RULES_ROOT = f"projects/{PROJECT}/rulesets"
RULES_RELEASE = f"projects/{PROJECT}/releases/cloud.firestore"
HISTORICAL_PATH = "scripts/production/communications-1374/candidate.firestore.rules"
HISTORICAL_SHA = "a0beded2afaab1fe63a9c5d601b58eecb948820e73df24b00179eb4dde59173c"
PRIOR_RULES_SHA = "5222070f1f33e7578a29dd9941d25a286de025a23ed33db1960929d525ec1b20"
CANDIDATE_RULES_SHA = "196ecc01f6f7b684812a783d4551c668c6dc40a9b35766ff0c48254d1049a7c7"
APP_RULES_BLOB = "9c7e6e359edcfe84705c0c64196503ce98b3aea6"
RULE_READS = {"firebaserules.rulesets.get", "firebaserules.releases.get"}
RULE_WRITES = {"firebaserules.rulesets.create", "firebaserules.releases.update"}

JOURNAL = Path("search-first-newsletter-production.jsonl")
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
    require(head == TARGET, "Wrong approved immutable City Finder and newsletter source")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed five files")
    return assets

def preserved_overlay(source):
    # All five candidate files match reviewed source exactly.
    # Every other live Hosting path remains byte-for-byte untouched.
    require(set(source)==set(PATHS) and all(git_blob(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Unreviewed source for contact-only overlay")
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

def rule_sha(raw):
    return hashlib.sha256(raw).hexdigest()


def exact_block(raw, marker, end):
    require(raw.count(marker) == 1, "Ambiguous rules block")
    start = raw.index(marker)
    return raw[start:raw.index(end, start)+len(end)]


def announcements(raw):
    return exact_block(raw, b"    match /paraAnnouncements/{id} {", b"\n    }")


def newsletter(raw):
    return exact_block(raw, b"match /newsletter_subscribers/{subscriberId} {", b"\n}")


def rules_candidate(root):
    reviewed = (root/"firestore.rules").read_bytes()
    historical = (root/HISTORICAL_PATH).read_bytes()
    require(git_blob(reviewed) == APP_RULES_BLOB
            and rule_sha(historical) == HISTORICAL_SHA, "Reviewed/historical Rules drift")
    prior = historical.replace(announcements(historical), announcements(reviewed))
    require(rule_sha(prior) == PRIOR_RULES_SHA, "Last verified production Rules cannot be reconstructed")
    old_block, new_block = newsletter(prior), newsletter(reviewed)
    require(old_block != new_block and b"allow read, update, delete: if false;" in old_block
            and b"allow read, update, delete: if false;" in new_block, "Invalid newsletter-only Rules change")
    result = prior.replace(old_block, new_block)
    require(rule_sha(result) == CANDIDATE_RULES_SHA
            and result.replace(new_block,old_block) == prior, "Rules overlay not exactly reviewed")
    require((Path.cwd()/"firestore.rules").read_bytes() == reviewed, "Main Rules differ from reviewed source")
    return prior, result


def valid_ruleset(name):
    return bool(re.fullmatch(re.escape(RULES_ROOT)+r"/[a-zA-Z0-9_-]+", name or ""))


def rules_api(token, path, method="GET", payload=None):
    good = (
        (method == "GET" and payload is None and (path == RULES_RELEASE or valid_ruleset(path)))
        or (method == "POST" and path == RULES_ROOT and isinstance(payload,dict)
            and set(payload) == {"source"} and set(payload["source"]) == {"files"}
            and len(payload["source"]["files"]) == 1
            and set(payload["source"]["files"][0]) == {"name","content"}
            and payload["source"]["files"][0]["name"] == "firestore.rules"
            and rule_sha(payload["source"]["files"][0]["content"].encode()) == CANDIDATE_RULES_SHA)
        or (method == "PATCH" and path == RULES_RELEASE and isinstance(payload,dict)
            and set(payload) == {"release","updateMask"} and payload["updateMask"] == "rulesetName"
            and set(payload["release"]) == {"name","rulesetName"}
            and payload["release"]["name"] == RULES_RELEASE
            and valid_ruleset(payload["release"]["rulesetName"]))
    )
    require(good, "Unapproved Rules API route or source")
    req = Request(RULES_API+path,data=None if payload is None else json.dumps(payload).encode(),
                  method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
    with build_opener(read.NoRedirect()).open(req, timeout=40) as res:
        return json.load(res)


def rules_pointer(token):
    result = rules_api(token,RULES_RELEASE)
    name = result.get("rulesetName")
    require(result.get("name") == RULES_RELEASE and valid_ruleset(name),"Unexpected Rules release")
    return name


def rules_source(token,name):
    result = rules_api(token,name)
    files = result.get("source",{}).get("files",[])
    require(result.get("name") == name and len(files)==1 and files[0].get("name")=="firestore.rules"
            and isinstance(files[0].get("content"),str),"Unexpected Rules source inventory")
    return files[0]["content"].encode()


def conditional_rules_permission(token,permission):
    require(permission in RULE_WRITES,"Unapproved conditional IAM probe")
    now = datetime.now(timezone.utc)
    query = {"principal":host.PRODUCTION_PRINCIPAL,
             "fullResourceName":"//cloudresourcemanager.googleapis.com/projects/"+PROJECT,
             "permission":permission,"conditionContext":{"request":{"receiveTime":now.isoformat()}}}
    req = Request("https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot",
                  data=json.dumps({"accessTuple":query}).encode(),
                  headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","x-goog-user-project":PROJECT})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as response:
        verdict=json.load(response)
    echoed=verdict.get("accessTuple",{})
    try:
        received=datetime.fromisoformat(echoed["conditionContext"]["request"]["receiveTime"].replace("Z","+00:00"))
    except (KeyError,TypeError,ValueError,AttributeError):
        return False
    return (verdict.get("overallAccessState")=="CAN_ACCESS"
            and all(echoed.get(k)==query[k] for k in ("principal","fullResourceName","permission"))
            and received==now)


def verify_rules_permissions(token):
    granted = read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(RULE_READS|RULE_WRITES))
    missing=(RULE_READS|RULE_WRITES)-set(granted.get("permissions",[]))
    for permission in sorted(missing):
        require(permission in RULE_WRITES and conditional_rules_permission(token,permission),
                "Protected Rules identity cannot access "+permission)


def require_rule(token,name,expected):
    require(rules_pointer(token)==name and rules_source(token,name)==expected, "Rules release/source drift")


def stage_newsletter_rules(token,raw):
    require(rule_sha(raw)==CANDIDATE_RULES_SHA,"Unexpected candidate Rules")
    name=rules_api(token,RULES_ROOT,"POST",{"source":{"files":[{"name":"firestore.rules","content":raw.decode()}]}})["name"]
    require(valid_ruleset(name) and rules_source(token,name)==raw,"Created Ruleset mismatch")
    return name


def install_newsletter_rules(token,prior,prior_raw,name,new_raw):
    require(valid_ruleset(prior) and valid_ruleset(name) and name!=prior
            and rule_sha(prior_raw)==PRIOR_RULES_SHA and rule_sha(new_raw)==CANDIDATE_RULES_SHA,
            "Unexpected Rules release scope")
    require_rule(token,prior,prior_raw)
    require(rules_source(token,name)==new_raw,"Inactive Rules source changed")
    verify_rules_permissions(token)
    current_main()
    require_rule(token,prior,prior_raw)
    log("NEWSLETTER_RULES_PROMOTION_ATTEMPT",ruleset=name,rollback=prior)
    rules_api(token,RULES_RELEASE,"PATCH",{"release":{"name":RULES_RELEASE,"rulesetName":name},"updateMask":"rulesetName"})
    require_rule(token,name,new_raw)
    log("NEWSLETTER_RULES_INSTALLED",ruleset=name,rollback=prior,sha256=CANDIDATE_RULES_SHA)


def current_main():
    req = Request(f"https://api.github.com/repos/{REPO}/git/ref/heads/main",
                  headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as res:
        sha = json.load(res)["object"]["sha"]
    require(sha == os.environ["CONFIRM_HEAD"],"Main advanced after dispatch")

def live_bytes(origin,path):
    require(origin in ORIGINS and path in PATHS,"Unapproved asset read")
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    req = Request(origin + served_path + "?" + urlencode({"contactlayout":time.time_ns()}),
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
    require(prior[1] == PRIOR_VERSION,"Live Hosting version differs from last verified public layout release")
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

def release(token,assets,prior_rules,new_rules):
    prior,config,inventory=baseline(token)
    verify_rules_permissions(token)
    previous_rule=rules_pointer(token)
    require(rule_sha(prior_rules)==PRIOR_RULES_SHA and rules_source(token,previous_rule)==prior_rules,
            "Live production Rules differ from the last verified source")
    log("RULES_ROLLBACK_VERIFIED",ruleset=previous_rule,sha256=PRIOR_RULES_SHA)
    updated,uploads=overlay(inventory,assets)
    current_main()
    version=stage(token,prior,config,updated,uploads)
    require_rule(token,previous_rule,prior_rules)
    verify_rules_permissions(token)
    candidate_rule=stage_newsletter_rules(token,new_rules)
    require(candidate_rule!=previous_rule,"Rules candidate equals previous version")
    log("INACTIVE_NEWSLETTER_RULES",ruleset=candidate_rule,rollback=previous_rule)
    require(host.latest(token)==prior and host.inventory(token,PRIOR_VERSION)==inventory
            and read.request(token,read.HOST+PRIOR_VERSION).get("config")==config,"Rollback drift before publish")
    verify_public_baseline()
    current_main()
    require(host.latest(token)==prior,"Hosting changed before publish")
    install_newsletter_rules(token,previous_rule,prior_rules,candidate_rule,new_rules)
    require(host.latest(token)==prior,"Hosting advanced after Rules promotion")
    require_rule(token,candidate_rule,new_rules)
    current_main()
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
    require_rule(token,candidate_rule,new_rules)
    log("PASS_LIVE_SEARCH_FIRST_NEWSLETTER",release=receipt,version=version,rollback=PRIOR_VERSION,
        ruleset=candidate_rule,rulesRollback=previous_rule,rulesSha256=CANDIDATE_RULES_SHA,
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
                with self.assertRaises(RuntimeError): release("fixture",{},b"",b"")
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
        def test_rules_api_scope(self):
            with patch.object(mod,"build_opener") as client:
                for method,path,payload in [
                    ("GET","projects/wrong/releases/cloud.firestore",None),
                    ("POST",RULES_ROOT,{"source":{"files":[{"name":"firestore.rules","content":"tampered"}]}}),
                    ("PATCH",RULES_RELEASE,{"release":{"name":RULES_RELEASE,"rulesetName":"projects/wrong/rulesets/other"},"updateMask":"rulesetName"})
                ]:
                    with self.assertRaises(RuntimeError): rules_api("fixture",path,method,payload)
                client.assert_not_called()
        def test_rules_install_stops_on_live_drift(self):
            prior=RULES_ROOT+"/before"
            after=RULES_ROOT+"/after"
            with patch.object(mod,"PRIOR_RULES_SHA",rule_sha(b"prior")),patch.object(mod,"CANDIDATE_RULES_SHA",rule_sha(b"new")),patch.object(mod,"require_rule",side_effect=RuntimeError("drift")),patch.object(mod,"rules_api") as api:
                with self.assertRaises(RuntimeError): install_newsletter_rules("fixture",prior,b"prior",after,b"new")
                api.assert_not_called()
        def test_missing_rules_permission_fails_closed(self):
            with patch.object(read,"request",return_value={"permissions":list(RULE_READS)}),patch.object(mod,"conditional_rules_permission",return_value=False):
                with self.assertRaises(RuntimeError): verify_rules_permissions("fixture")
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(),"Offline checks failed")

def main():
    if sys.argv[1:]==["selftest"]: return selftest()
    require(len(sys.argv)==3 and sys.argv[1] in {"verify","protected"},"Unknown mode")
    assets=candidate(Path(sys.argv[2]))
    verify_main_assets(Path.cwd(),assets)
    assets=preserved_overlay(assets)
    old_rules,new_rules=rules_candidate(Path(sys.argv[2]))
    if sys.argv[1]=="verify":
        Path("candidate-newsletter.firestore.rules").write_bytes(new_rules)
        print("PASS_EXACT_NEWSLETTER_RULES_OVERLAY")
        print("PASS_EXACT_FIVE_SEARCH_FIRST_NEWSLETTER_ASSETS")
        return
    guard(os.environ)
    cred=json.loads(Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"]).read_text())
    require(cred.get("project_id")==PROJECT and cred.get("type")=="service_account"
            and cred.get("client_email")==host.PRODUCTION_PRINCIPAL,"Wrong protected release identity")
    token=subprocess.check_output(["gcloud","auth","print-access-token","--account",host.PRODUCTION_PRINCIPAL],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets,old_rules,new_rules)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and Rules pointers and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
