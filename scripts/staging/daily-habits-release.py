"""Daily Habits staging only. All writes are scoped to the existing staging project."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

PROJECT = "sandman-combat-staging"
SHA = "19e670889f00a6e798b0b6bf1df865948e2714d3"
PARENT = "8565f162c1dd86741012156e6e7a5742bc6ae512"
CANDIDATE = Path("daily-habits-candidate")
RULE = "https://firebaserules.googleapis.com/v1/projects/" + PROJECT + "/"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
SITE = HOST + "sites/" + PROJECT + "/"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/sites/" + PROJECT + "/versions/"
WEB = "https://" + PROJECT + ".web.app/"
NAV = "/assets/js/athlete-nav.js"
ASSETS = ["/athletes/daily-habits/" + p for p in ("index.html", "habits.css", "habits.js", "model.mjs")] + [NAV]
START = "    // Daily Habits Core: owner-only, isolated from attendance and XP.\n"
ANCHOR = "    /* --------------------------------------\n       DEFAULT CLOSED\n    ---------------------------------------*/\n"
RULE_PATH = "releases/cloud.firestore"
MARK = "match /athleteDailyHabits/"

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def sha(value):
    return hashlib.sha256(value).hexdigest()

def overlay(old, block):
    require(old.count(ANCHOR) == 1 and MARK not in old, "Unexpected live Rules anchor or an existing Daily Habits rule")
    return old.replace(ANCHOR, block + ANCHOR, 1)

def source():
    def git(*args):
        return subprocess.check_output(["git", "-C", str(CANDIDATE), *args])
    require(git("rev-parse", "HEAD").decode().strip() == SHA, "Wrong candidate")
    require(git("rev-parse", "HEAD^").decode().strip() == PARENT, "Wrong candidate parent")
    base = git("show", PARENT + ":firestore.rules").decode()
    proposed = (CANDIDATE / "firestore.rules").read_bytes().decode()
    require(proposed.count(START) == 1 and proposed.count(MARK) == 1, "Bad draft rules")
    block = proposed[proposed.index(START):proposed.index(ANCHOR)]
    require(overlay(base, block) == proposed, "The draft Rules diff is not strictly additive")
    note = "\n// unrelated staging change\n"
    require(overlay(base + note, block) == proposed + note, "Unrelated Rules bytes changed")
    for bad in (proposed, base.replace(ANCHOR, ""), base + ANCHOR):
        try:
            overlay(bad, block)
        except RuntimeError:
            continue
        raise RuntimeError("Overlay did not refuse an unexpected baseline")
    return block, {p: (CANDIDATE / ("public" + p)).read_bytes() for p in ASSETS}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

www = urllib.request.build_opener(NoRedirect)

def api(token, url, method="GET", body=None):
    require(url.startswith((RULE, SITE, UPLOAD)), "Unexpected staging endpoint")
    raw = isinstance(body, bytes)
    hdr = {"Authorization": "Bearer " + token}
    if body is not None:
        hdr["Content-Type"] = "application/octet-stream" if raw else "application/json"
    data = body if raw or body is None else json.dumps(body).encode()
    try:
        with www.open(urllib.request.Request(url, data, hdr, method=method), timeout=45) as res:
            output = res.read()
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Firebase {method} returned HTTP {exc.code} for {urllib.parse.urlsplit(url).netloc}") from None
    return json.loads(output) if output and not raw else {}

def web(path):
    with www.open(urllib.request.Request(WEB + path.lstrip("/"), headers={"Cache-Control": "no-cache"}), timeout=35) as res:
        return res.read()

def pointers(token):
    rules = api(token, RULE + RULE_PATH)["rulesetName"]
    releases = api(token, SITE + "releases?pageSize=1")["releases"]
    release, version = releases[0]["name"], releases[0]["version"]["name"]
    require(re.fullmatch(rf"projects/{PROJECT}/rulesets/[\w-]+", rules)
            and re.fullmatch(rf"sites/{PROJECT}/releases/[\w-]+", release)
            and re.fullmatch(rf"sites/{PROJECT}/versions/[\w-]+", version), "Wrong live staging pointers")
    return rules, release, version

def read_rules(token, name):
    files = api(token, RULE + "rulesets/" + name.rsplit("/", 1)[-1])["source"]["files"]
    require(len(files) == 1 and isinstance(files[0]["content"], str), "Unexpected Rules source")
    return files[0]["name"], files[0]["content"]

def manifest(token, version):
    require(re.fullmatch(rf"sites/{PROJECT}/versions/[\w-]+", version), "Wrong Hosting manifest target")
    rows = {}
    cursors = set()
    params = {"pageSize": 1000}
    while True:
        page = api(token, HOST + version + "/files?" + urllib.parse.urlencode(params))
        for file in page.get("files", []):
            p, h = file["path"], file["hash"]
            require(p.startswith("/") and p not in rows and file["status"] == "ACTIVE"
                    and re.fullmatch("[a-fA-F0-9]{64}", h), "Invalid Hosting file record")
            rows[p] = h
        cursor = page.get("nextPageToken")
        if not cursor:
            return rows
        require(cursor not in cursors, "Repeated Hosting cursor")
        cursors.add(cursor)
        params["pageToken"] = cursor

def record(state):
    print(json.dumps(state, sort_keys=True), flush=True)

STAGING_NAV_SHA256 = "4f254d42c57b6076233c5e66405b9ef7af55e68b4aee5d349292bc66c164f7b6"

def nav_overlay(original):
    require(sha(original) == STAGING_NAV_SHA256, "Staging drawer changed again; refusing to overwrite")
    text = original.decode("utf-8")
    arsenal = '  ["Arsenal", "/athletes/arsenal/"],\n'
    link = '  ["Daily Habits", "/athletes/daily-habits/"],\n'
    lang = '  "Schedule":"Horario",'
    label = '  "Daily Habits":"Hábitos diarios",'
    require(link not in text and label not in text and text.count(arsenal) == 2
            and text.count(lang) == 1, "Unexpected drawer structure")
    for drawer in ("youthItems", "fullItems"):
        block = re.findall(rf"^const {drawer} = \[\n(.*?)^\];$", text, re.M | re.S)
        require(len(block) == 1 and block[0].count(arsenal) == 1, "Drawer anchor not unique")
    patched = text.replace(arsenal, arsenal + link).replace(lang, label + '"Schedule":"Horario",')
    require(patched.count(link) == 2 and patched.count(label) == 1
            and patched.replace(link, "").replace(label + '"Schedule":"Horario",', lang).encode() == original,
            "Drawer overlay changed unrelated bytes")
    return patched.encode()

def run(mode):
    block, assets = source()
    if mode == "self-test":
        record({"status": "PASS_LOCAL_OVERLAY", "candidate": SHA})
        return
    require(mode in ("daily-habits-preflight", "daily-habits-publish"), "Unknown mode")
    require(os.environ.get("GITHUB_WORKFLOW_REF") ==
            "raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
            and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch", "Wrong workflow context")
    require(json.loads(web("/staging-environment.json")) ==
            {"environment": "staging", "projectId": PROJECT, "syntheticDataOnly": True}, "Staging marker mismatch")
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    old_rules, old_release, old_version = baseline = pointers(token)
    name, original = read_rules(token, old_rules)
    patched = overlay(original, block)
    current = manifest(token, old_version)
    require(NAV in current, "Staging Hosting does not list the athlete drawer")
    assets[NAV] = nav_overlay(web(NAV))
    require(not (set(ASSETS) - {NAV}) & current.keys(), "Daily Habits paths already exist on staging")
    deployed = api(token, HOST + old_version)
    require(deployed["status"] == "FINALIZED" and "config" in deployed, "Invalid staging Hosting baseline")
    receipt = sha(json.dumps([SHA, baseline, current, deployed["config"], sha(patched.encode()), sha(assets[NAV])],
                             sort_keys=True).encode())
    require(pointers(token) == baseline, "Staging changed while reading baseline")
    record({"status": "PASS_STAGING_PREFLIGHT", "baseline": receipt, "project": PROJECT, "candidate": SHA,
            "previousRules": old_rules, "previousHosting": old_version})
    if mode == "daily-habits-preflight":
        return
    require(os.environ.get("BASELINE") == receipt, "Reviewed staging baseline no longer matches")
    zipped = {path: gzip.compress(raw, mtime=0) for path, raw in assets.items()}
    uploads = {sha(data): data for data in zipped.values()}
    proposed = current | {path: sha(data) for path, data in zipped.items()}
    v = api(token, SITE + "versions", "POST", {"config": deployed["config"]})["name"]
    require(re.fullmatch(rf"sites/{PROJECT}/versions/[\w-]+", v), "Wrong new Hosting version")
    entries = list(proposed.items())
    for i in range(0, len(entries), 900):
        part = api(token, HOST + v + ":populateFiles", "POST", {"files": dict(entries[i:i + 900])})
        addr = part.get("uploadUrl", "")
        require(addr.startswith(UPLOAD), "Wrong staging upload endpoint")
        for digest in part.get("uploadRequiredHashes", []):
            require(digest in uploads, "Unrelated Hosting file requested; refusing to upload")
            api(token, addr.rstrip("/") + "/" + digest, "POST", uploads[digest])
    require(manifest(token, v) == proposed, "Prepared Hosting delta is wrong")
    require(api(token, HOST + v + "?update_mask=status", "PATCH", {"status": "FINALIZED"})["status"]
            == "FINALIZED", "Failed to finalize staging Hosting")
    require(manifest(token, v) == proposed and pointers(token) == baseline, "Staging changed before activation")
    created = api(token, RULE + "rulesets", "POST",
                  {"source": {"files": [{"name": name, "content": patched}]}})["name"]
    require(re.fullmatch(rf"projects/{PROJECT}/rulesets/[\w-]+", created)
            and read_rules(token, created) == (name, patched), "Firebase Rules bytes mismatch")
    require(pointers(token) == baseline, "Staging changed before Rules activation")
    record({"status": "PREPARED", "oldRules": old_rules, "oldHosting": old_version,
            "newRules": created, "newHosting": v})
    api(token, RULE + RULE_PATH, "PATCH",
        {"release": {"name": "projects/" + PROJECT + "/" + RULE_PATH, "rulesetName": created},
         "updateMask": "rulesetName"})
    require(pointers(token) == (created, old_release, old_version), "Staging changed after Rules activation; no Hosting publish")
    released = api(token, SITE + "releases?" + urllib.parse.urlencode({"versionName": v}), "POST", {})
    require(pointers(token) == (created, released["name"], v), "Staging release pointer mismatch")
    expect = {k if not k.endswith("/index.html") else k[:-len("index.html")]: val for k, val in assets.items()}
    require(all(web(path) == val for path, val in expect.items()), "Staging Hosting bytes mismatch")
    record({"status": "PASS_SCOPED_STAGING_PUBLISH", "version": v,
            "rules": created, "signedInAcceptance": "NOT_RUN"})

if __name__ == "__main__":
    run(sys.argv[1])
