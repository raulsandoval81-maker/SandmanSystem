"""Protected adult COMBAT_IQ pilot, eight Hosting assets only."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
STAGE = ROOT.parent / "combat-iq-staging"
PROJECT, REPO = "sandmandashboard", "raulsandoval81-maker/SandmanSystem"
APP = "65d207044e6449feb499c196eff2285648a04826"
ACTION = "COMBAT_IQ_1159_ADULT_PILOT"
DRAWER_ACTION = "COMBAT_IQ_ACADEMY_DRAWER_ONLY"
PILOT_DRAWER = "18db3221ca01d44ccc6af5978d5551f39079ce08b384a4bc22129a78f851f93c"
WORKFLOW = ".github/workflows/combat-iq-production.yml"
DRAWER = "/assets/js/athlete-nav.js"
CSS = "/assets/css/athlete-ui.css"
JS_IMPORT = b'import { combatIqAthleteAge } from "/assets/js/combat-iq/access-policy.js";\n'
ITEMS = b'    items=experience==="mini"?youthItems:fullItems;'
ACTIVE = b'  if(path==="/athletes/hub/") return here.startsWith("/athletes/hub/");'
PLAN = json.loads((STAGE / "manifest.json").read_bytes())
PINNED_DRAWER = "ad65ca9a494fe19eb4af29111864f93b4f553ac5c643c348988392334dae7fce"
PINNED_CSS = "3e0b79e8b2ec6e06323b84f3cb85b7e7774be8ff0ed2ec97f56d655f69de5624"
CDNS = ("https://sandmancombat.com", "https://sandman-main.web.app")
STAGING = "https://sandman-combat-staging.web.app"
HOST_PATH = "/v1beta1/sites/sandman-main/"


def require(ok, label):
    if not ok:
        raise ValueError(label)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def guard(env, action=ACTION):
    values = {"GITHUB_REPOSITORY": REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
              "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
              "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
              "IQ_CONFIRM_PROJECT": PROJECT, "IQ_CONFIRM_APPLICATION": APP, "IQ_APPROVAL": action}
    require(all(env.get(k) == v for k,v in values.items()), "Wrong exact production workflow scope")


def patch_drawer(original):
    require(sha(original) == PINNED_DRAWER, "Live production Drawer changed; stop before writes")
    require(b"/athletes/combat-iq/" not in original and original.count(ITEMS) == original.count(ACTIVE) == 1,
            "Production Drawer insertion points changed")
    return (JS_IMPORT + original
            .replace(ITEMS, ITEMS + b'''
    const iqAge = combatIqAthleteAge(resolved.athlete);
    if (experience === "full" && iqAge !== null && iqAge >= 20 && iqAge <= 99) {
      items = [...items.slice(0, 3), ["COMBAT_IQ", "/athletes/combat-iq/"], ...items.slice(3)];
    }''')
            .replace(ACTIVE, ACTIVE + b'\n  if(path==="/athletes/combat-iq/") return here.startsWith("/athletes/combat-iq/");'))


def patch_academy_drawer(original):
    require(sha(original) == PILOT_DRAWER, "Production Drawer drifted; no write")
    age_block = ITEMS + b'''
    const iqAge = combatIqAthleteAge(resolved.athlete);
    if (experience === "full" && iqAge !== null && iqAge >= 20 && iqAge <= 99) {
      items = [...items.slice(0, 3), ["COMBAT_IQ", "/athletes/combat-iq/"], ...items.slice(3)];
    }'''
    open_block = ITEMS + b'''
    // Menu visibility follows the verified Academy athlete experience, not question eligibility.
    items = [...items.slice(0, 3), ["COMBAT_IQ", "/athletes/combat-iq/"], ...items.slice(3)];'''
    require(original.count(JS_IMPORT) == original.count(age_block) == 1,
            "Unexpected adult-pilot Drawer source")
    require(original.index(age_block) > original.index(b"if(!experience)"),
            "Missing authenticated athlete-experience gate")
    return original.replace(JS_IMPORT, b"", 1).replace(age_block, open_block, 1)


def allowed_write(url):
    address = urlsplit(url)
    if address.scheme != "https" or address.fragment:
        return False
    path = address.path
    if address.netloc == "firebasehosting.googleapis.com" and path.startswith(HOST_PATH):
        return bool(re.fullmatch(r"releases|versions(?:/[A-Za-z0-9_-]+(?::populateFiles)?)?", path[len(HOST_PATH):]))
    return address.netloc == "upload-firebasehosting.googleapis.com" and bool(re.fullmatch(
        r"/upload/sites/sandman-main/versions/[A-Za-z0-9_-]+/files/[a-f0-9]{64}", path))


def candidate(root):
    require(PLAN["applicationSha"] == APP and len(PLAN["assets"]) == 8 and DRAWER in PLAN["assets"],
            "Unexpected reviewed Hosting scope")
    for path, digest in {**PLAN["assets"], **PLAN["dependencies"]}.items():
        require(sha((root / "public" / path.lstrip("/")).read_bytes()) == digest, "Source mismatch: " + path)
    return {path: digest for path,digest in PLAN["assets"].items() if path != DRAWER}


def publish(root, logpath, drawer_only=False):
    guard(os.environ, DRAWER_ACTION if drawer_only else ACTION)
    quiz_assets = candidate(root)
    payload = {} if drawer_only else dict(quiz_assets)
    prior_drawer = PILOT_DRAWER if drawer_only else PINNED_DRAWER
    patch = patch_academy_drawer if drawer_only else patch_drawer
    sys.path.insert(0, str(ROOT.parent / "honor-1129"))
    r = importlib.import_module("release-split-functions-hosting")
    p = r.p
    api = p.auth()
    writer = r.Writes(api)

    def write(url, label, **kwargs):
        require(allowed_write(url), "Write forbidden outside exact production Hosting site")
        return writer(url, label, **kwargs)

    def log(stage, **details):
        event = json.dumps({"stage": stage, "project": PROJECT, "applicationSha": APP, **details}, sort_keys=True)
        with logpath.open("a") as fp:
            fp.write(event + "\n")
        print(event, flush=True)

    nonce = os.environ["GITHUB_RUN_ID"]

    def raw(cdn, path):
        with api.session.get(cdn + path + "?iqpilot=" + nonce, headers={"Cache-Control": "no-cache"},
                             allow_redirects=False, timeout=(10, 25)) as res:
            require(res.status_code == 200, f"Missing expected Hosting asset: {path}")
            return res.content

    def check(cdns, files):
        def match(item):
            cdn, path, digest = item
            require(sha(raw(cdn, path)) == digest, "Unexpected live Hosting bytes: " + path)
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(match, ((c, path, h) for c in cdns for path, h in files.items())))

    props = api.get("https://firebase.googleapis.com/v1beta1/projects/" + PROJECT, "Verify production project")
    require(props["projectId"] == PROJECT and str(props["projectNumber"]) == p.NUMBER, "Wrong production project")
    check((STAGING,), {**quiz_assets, DRAWER: PLAN["stagedDrawerWithIqSha256"]})
    production_deps = {**PLAN["dependencies"], CSS: PINNED_CSS}
    if drawer_only:
        production_deps.update(quiz_assets)
    check(CDNS, {**production_deps, DRAWER: prior_drawer})
    dock = patch(raw(CDNS[0], DRAWER))
    (root / "public" / DRAWER.lstrip("/")).write_bytes(dock)
    payload[DRAWER] = sha(dock)
    before = p.base.latest(api.get)
    baseline = api.get(p.base.HOSTING + before[1], "Read exact rollback Hosting version")
    manifest = p.base.inventory(api.get, before[1])
    require(baseline["name"] == before[1] and baseline["status"] == "FINALIZED" and len(manifest) > 100
            and len(manifest) == int(baseline["fileCount"]), "No complete production rollback manifest")
    require(set(production_deps) | {DRAWER} <= manifest.keys(), "Missing live dependency")
    if not drawer_only:
        require(not ((set(payload) - {DRAWER}) & manifest.keys()), "Production already has quiz files; reconcile first")
    api.permits("https://cloudresourcemanager.googleapis.com/v1/projects/" + PROJECT,
                {"firebasehosting.sites.update"}, "Production Hosting publish and rollback")
    require(p.base.latest(api.get) == before, "Live Hosting changed during preflight")
    log("PASS_COMBAT_IQ_PRODUCTION_PREFLIGHT", oldRelease=before[0], rollbackVersion=before[1])
    target, blobs = r.old_apply.safe_overlay(manifest, payload, root)
    r.old_apply.save = log
    version = r.old_apply.prepare_hosting(api.get, write, baseline["config"], target, blobs)
    require(p.base.latest(api.get) == before, "Live Hosting changed before publish")
    log("RECONCILE_IF_INTERRUPTED", rollbackVersion=before[1], candidateVersion=version)
    released = r.publish_hosting(api, write, before[0], version)
    try:
        for delay in (0, 3, 8):
            if delay:
                time.sleep(delay)
            try:
                check(CDNS, {**payload, **production_deps})
                break
            except (OSError, ValueError) as error:
                if delay == 8:
                    raise error
        require(p.base.latest(api.get) == (released, version), "Live Hosting moved while checking")
    except Exception:
        require(p.base.latest(api.get) == (released, version), "Live Hosting changed; stop to reconcile")
        log("RECONCILE_IF_INTERRUPTED", rollbackVersion=before[1], candidateVersion=version)
        restored = r.publish_hosting(api, write, released, before[1])
        check(CDNS, {**production_deps, DRAWER: prior_drawer})
        log("STOP_NO_RETRY_ROLLBACK_VERIFIED", release=restored, rollbackVersion=before[1])
        raise
    log("PASS_COMBAT_IQ_ACADEMY_DRAWER_HOSTING" if drawer_only else "PASS_COMBAT_IQ_ADULT_PRODUCTION_HOSTING", release=released, version=version, assets=len(payload))


if __name__ == "__main__":
    mode, check_root, *args = sys.argv[1:]
    if mode == "verify" and not args:
        candidate(Path(check_root))
        print("PASS: eight pinned application source assets")
    elif mode in ("publish", "publish-drawer") and len(args) == 1:
        publish(Path(check_root), Path(args[0]), drawer_only=mode == "publish-drawer")
    else:
        raise SystemExit("Unknown COMBAT_IQ release mode")
