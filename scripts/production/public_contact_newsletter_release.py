"""Protected Hosting-only overlay of the seven approved public contact and newsletter assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/public-contact-newsletter-production.yml"
APPROVAL = "APPROVE_PUBLIC_CONTACT_NEWSLETTER_SEVEN_FILES"
TARGET = "6cd87f04359082f36b3a1537553fb42490738c84"
PRIOR_VERSION = "sites/sandman-main/versions/6b1de5601d941b38"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    "/locations/santa-ynez-valley/index.html": ["b8cd8636d0a682805dcecea4bea9ec2373ce5b1d","79375e0164aae579beb0339cc57380c6264007be"],
    "/index.html": ["74d73136435c4aad85abc1099f9b268c5d84989b","ec4b050fad1695810dffce4cf2cda6fa4c49e5ca"],
    "/components/footer.html": ["b8cbbc40f5ed834947c484f1b3971ba51a5b3e92","99b1b9485810eb8163edba3514edf4b1d0d62b83"],
    "/assets/js/component-loader.js": ["991c37a947b7bf1c2430d2b19a156c2fb529bd56","0c23af50d739d9281b52b812f541043c3ccb87e2"],
    "/connect/message.html": ["ef4837f8983af03b7ca148baf7ab5bd1c1d2341c","c22461473629c2fa6d3067a37174abd775ce9646"],
    "/connect/message.js": ["4059a6681df2e2f5ddd0f6e6ffc4c2f93ba503ff","e587a70e73451ff0a34020ec30a28729d4ac259f"],
    "/parent/system/index.html": ["72973f73d13c1a8d9656d3b2e626024bd0d51b0a","14c51e5f2a8a2c0fb10b63946e1f92d53f30ae74"],
}
SOURCE_PINS = {
    "/locations/santa-ynez-valley/index.html": "587b4ca8a55944d02f44a21a7ab962680dacb51a",
    "/index.html": "ec4b050fad1695810dffce4cf2cda6fa4c49e5ca",
    "/components/footer.html": "99b1b9485810eb8163edba3514edf4b1d0d62b83",
    "/assets/js/component-loader.js": "0c23af50d739d9281b52b812f541043c3ccb87e2",
    "/connect/message.html": "c22461473629c2fa6d3067a37174abd775ce9646",
    "/connect/message.js": "e587a70e73451ff0a34020ec30a28729d4ac259f",
    "/parent/system/index.html": "14c51e5f2a8a2c0fb10b63946e1f92d53f30ae74",
}
PRESERVE_LIVE = {
    "/locations/santa-ynez-valley/index.html": [["  <link rel=\"stylesheet\" href=\"/assets/css/home-newsletter.css?v=2\">\n  <link rel=\"canonical\" href=\"/locations/santa-ynez-valley/index.html\">\n  <style>\n    /* Restore the shared Combat = Character band on this location homepage only. */\n    body.local-home .local-combat-character { display: block; }\n  </style>\n</head>\n\n<body class=\"local-home\">\n\n  <!-- Shared site navigation -->\n","  <link rel=\"stylesheet\" href=\"/assets/css/home-newsletter.css?v=2\">\n  <link rel=\"canonical\" href=\"/locations/santa-ynez-valley/index.html\">\n  <style>\n    /* Restore the shared Combat = Character band on this location homepage only. */\n    body.local-home .local-combat-character { display: block; }\n  \n  /* SANDMAN-UNAVAILABLE-CARDS-2026 */\n  .local-program-card__journeys .local-program-card__unavailable {\n    display: block;\n    padding: .72rem .8rem;\n    border: 1px solid rgba(198,153,61,.35);\n    border-radius: 12px;\n  }\n\n  body.day-mode .local-program-card__journeys .local-program-card__unavailable {\n    background: #fffaf0;\n    border-color: rgba(136,101,35,.34);\n    color: #181818;\n  }\n\n</style>\n</head>\n\n<body class=\"local-home\">\n\n  <!-- Shared site navigation -->\n"],["          <p>Timing, balance, pressure, and composure.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/programs.html#road2champion\">\n              <strong>Road2Champion™</strong>\n              <span>Youth Muay Thai • Ages 7–13</span>\n            </a>\n\n          </div>\n        </div>\n      </article>\n\n\n","          <p>Timing, balance, pressure, and composure.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/programs.html#road2champion\">\n              <strong>Road2Champion™</strong>\n              <span>Youth Muay Thai • Ages 9–13</span>\n            </a>\n\n            <div class=\"local-program-card__unavailable\">\n              <strong>Path2Legend™</strong>\n              <span>Muay Thai • Ages 14+ — Not Offered Yet</span>\n            </div>\n          </div>\n        </div>\n      </article>\n\n\n"],["        <div class=\"local-program-card__body\">\n          <h2>Boxing</h2>\n          <p>Sharp hands. Strong decisions. Confidence under pressure.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/programs.html#path2legend\">\n              <strong>Path2Legend™</strong>\n              <span>Teen Boxing • Ages 14+</span>\n            </a>\n          </div>\n","        <div class=\"local-program-card__body\">\n          <h2>Boxing</h2>\n          <p>Sharp hands. Strong decisions. Confidence under pressure.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <div class=\"local-program-card__unavailable\">\n              <strong>Road2Champion™</strong>\n              <span>Boxing • Ages 9–13 — Not Offered Yet</span>\n            </div>\n            <a href=\"/locations/santa-ynez-valley/programs.html#path2legend\">\n              <strong>Path2Legend™</strong>\n              <span>Teen Boxing • Ages 14+</span>\n            </a>\n          </div>\n"],["          alt=\"Strength and conditioning training\"\n          class=\"local-program-card__image\"\n        />\n\n        <div class=\"local-program-card__body\">\n          <h2>Fitness</h2>\n          <p><strong>Strength that travels with you.</strong></p>\n          <p>In-person and remote training available.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/fitness.html\">\n              <strong>Explore Fitness</strong>\n              <span>Strength • Conditioning • Remote Training</span>\n            </a>\n          </div>\n        </div>\n      </article>\n\n","          alt=\"Strength and conditioning training\"\n          class=\"local-program-card__image\"\n        />\n\n        <div class=\"local-program-card__body\">\n          <h2>Everyday Fitness</h2>\n          <p><strong>Strength for everyday life.</strong></p>\n          <p>Limited classes currently available.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/fitness.html\">\n              <strong>Explore Everyday Fitness</strong>\n              <span>HIIT • Metabolic Training • Ages 13+</span>\n            </a>\n          </div>\n        </div>\n      </article>\n\n"],["          <p>Tiempo, equilibrio, presión y compostura.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/programs.html#road2champion\">\n              <strong>Road2Champion™</strong>\n              <span>Muay Thai Juvenil • Edades 7–13</span>\n            </a>\n\n            <a href=\"/locations/santa-ynez-valley/programs.html#path2legend\">\n              <strong>Path2Legend™</strong>\n              <span>Muay Thai Adolescente/Adulto • Edades 14+</span>\n            </a>\n          </div>\n        </div>\n      </article>\n\n\n","          <p>Tiempo, equilibrio, presión y compostura.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/programs.html#road2champion\">\n              <strong>Road2Champion™</strong>\n              <span>Muay Thai Juvenil • Edades 9–13</span>\n            </a>\n\n            <div class=\"local-program-card__unavailable\">\n              <strong>Path2Legend™</strong>\n              <span>Muay Thai • Edades 14+ — Aún No Disponible</span>\n            </div>\n          </div>\n        </div>\n      </article>\n\n\n"],["        <div class=\"local-program-card__body\">\n          <h2>Boxeo</h2>\n          <p>Manos rápidas. Decisiones firmes. Confianza bajo presión.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/programs.html#path2legend\">\n              <strong>Path2Legend™</strong>\n              <span>Boxeo Adolescente • Edades 14+</span>\n            </a>\n          </div>\n","        <div class=\"local-program-card__body\">\n          <h2>Boxeo</h2>\n          <p>Manos rápidas. Decisiones firmes. Confianza bajo presión.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <div class=\"local-program-card__unavailable\">\n              <strong>Road2Champion™</strong>\n              <span>Boxeo • Edades 9–13 — Aún No Disponible</span>\n            </div>\n            <a href=\"/locations/santa-ynez-valley/programs.html#path2legend\">\n              <strong>Path2Legend™</strong>\n              <span>Boxeo Adolescente • Edades 14+</span>\n            </a>\n          </div>\n"],["          alt=\"Entrenamiento de fuerza y acondicionamiento\"\n          class=\"local-program-card__image\"\n        />\n\n        <div class=\"local-program-card__body\">\n          <h2>Fitness</h2>\n          <p><strong>Fuerza que viaja contigo.</strong></p>\n          <p>Entrenamiento presencial y remoto disponible.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/fitness.html\">\n              <strong>Explorar Fitness</strong>\n              <span>Fuerza • Acondicionamiento • Entrenamiento Remoto</span>\n            </a>\n          </div>\n        </div>\n      </article>\n\n","          alt=\"Entrenamiento de fuerza y acondicionamiento\"\n          class=\"local-program-card__image\"\n        />\n\n        <div class=\"local-program-card__body\">\n          <h2>Everyday Fitness</h2>\n          <p><strong>Fuerza para la vida diaria.</strong></p>\n          <p>Clases limitadas disponibles actualmente.</p>\n\n          <div class=\"local-program-card__journeys\">\n            <a href=\"/locations/santa-ynez-valley/fitness.html\">\n              <strong>Explorar Everyday Fitness</strong>\n              <span>HIIT • Circuitos Metabólicos • 13+ años</span>\n            </a>\n          </div>\n        </div>\n      </article>\n\n"]],
}

JOURNAL = Path("public-contact-newsletter-production.jsonl")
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
    require(head == TARGET, "Wrong approved immutable public contact and newsletter source")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed seven files")
    return assets

def preserved_overlay(source):
    # Preserve existing live academy program availability and age restrictions.
    # Apply only reviewed contact and signup updates; do not alter offerings.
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

def current_main():
    req = Request(f"https://api.github.com/repos/{REPO}/git/ref/heads/main",
                  headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as res:
        sha = json.load(res)["object"]["sha"]
    require(sha == os.environ["CONFIRM_HEAD"],"Main advanced after dispatch")

def live_bytes(origin,path):
    require(origin in ORIGINS and path in PATHS,"Unapproved asset read")
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    req = Request(origin + served_path + "?" + urlencode({"publiccontact":time.time_ns()}),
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
    require(prior[1] == PRIOR_VERSION,"Live Hosting version differs from last verified Spartan release")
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
    log("PASS_LIVE_PUBLIC_CONTACT_NEWSLETTER",release=receipt,version=version,rollback=PRIOR_VERSION,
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
        print("PASS_EXACT_SEVEN_PUBLIC_CONTACT_NEWSLETTER_ASSETS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()
