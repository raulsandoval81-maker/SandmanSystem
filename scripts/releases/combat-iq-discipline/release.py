"""Publish just the reviewed Combat IQ discipline and tier labels."""
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import runpy
import sys
import time
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode, urlsplit

ROOT = Path(__file__).resolve().parent
REPO = "raulsandoval81-maker/SandmanSystem"
PROJECT = "sandmandashboard"
STAGE_PROJECT = "sandman-combat-staging"
CDNS = ("https://sandmancombat.com", "https://sandman-main.web.app")
STAGING = "https://sandman-combat-staging.web.app"
HOST_PATH = "/v1beta1/sites/sandman-main/"
PINS = {"/athletes/combat-iq/combat-iq.js": "747763ae5388802907cb948eb3e3bcab917e57e9",
        "/assets/js/combat-iq/access-policy.js": "0e0ecca25f15d75f902fe069feb892878b56d279"}
OLD = {"/athletes/combat-iq/combat-iq.js": "6c0626834d0e7a6668b0d894cb0532e505b2562d5c238d0f3f0f18918b6ea164",
       "/assets/js/combat-iq/access-policy.js": "e2e43d11a638261ee5a9e26c57d719b81463b4a89a42ac0546506c0b46299388"}
helper = runpy.run_path(str(ROOT.parent / "arsenal-router-staging/publish.py"))
require, sha, active, files, res, public, read, api, overlay, verify_public = (
    helper[k] for k in ("require", "sha", "active", "files", "res", "public", "read", "api", "overlay", "verify_public")
)

def check_boundary(marker, runtime):
    require(marker.get("environment") == "staging" and marker.get("projectId") == STAGE_PROJECT
            and marker.get("syntheticDataOnly") is True, "Staging marker missing or incorrect")
    start = 'export const runtimeEnvironment = "staging";\nexport const runtimeFirebaseConfig = Object.freeze('
    end = ");"
    runtime = runtime.strip()
    require(runtime.startswith(start) and runtime.endswith(end), "Unexpected staging runtime JS")
    config = json.loads(runtime[len(start):-len(end)])
    require(config.get("projectId") == STAGE_PROJECT and config.get("authDomain") == STAGE_PROJECT + ".firebaseapp.com"
            and str(config.get("appId", "")).startswith("1:991554514268:")
            and "sandmandashboard" not in runtime, "Runtime is not isolated from production")


def allowed_write(url):
    address = urlsplit(url)
    if address.scheme != "https" or address.fragment:
        return False
    path = address.path
    if address.netloc == "firebasehosting.googleapis.com" and path.startswith(HOST_PATH):
        return bool(re.fullmatch(r"releases|versions(?:/[A-Za-z0-9_-]+(?::populateFiles)?)?", path[len(HOST_PATH):]))
    return address.netloc == "upload-firebasehosting.googleapis.com" and bool(re.fullmatch(
        r"/upload/sites/sandman-main/versions/[A-Za-z0-9_-]+/files/[a-f0-9]{64}", path))


def staging(data):
    token = os.environ["IQ_STAGING_ACCESS_TOKEN"].strip()
    require(token and not any(ch.isspace() for ch in token), "Missing staging access token")
    os.environ["AVATAR_MODE"] = "verify"
    prior = active(token)
    _, current_version = prior
    row = api(token, "GET", current_version)
    current = files(token, current_version)
    require(row["status"] == "FINALIZED" and len(current) == int(row["fileCount"]) and len(current) > 100 and PINS.keys() <= current.keys(), "Incomplete staging rollback baseline")
    check_boundary(json.loads(public("/staging-environment.json", current_version)),
                   public("/assets/js/runtime-environment.js", current_version).decode())
    require(not verify_public(OLD, current_version) and active(token) == prior, "Staging prior bytes changed")
    config = row["config"]
    payload = data
    checks = {path: sha(blob) for path, blob in data.items()}
    expected, blobs = overlay(current, payload)
    if expected == current:
        print("COMBAT_IQ_STAGING_ALREADY_CURRENT", flush=True)
        raise ValueError("No expected staging delta")
    os.environ["AVATAR_MODE"] = "deploy"
    version = res(api(token, "POST", f"sites/{STAGE_PROJECT}/versions", {"config": config})["name"], "versions")
    endpoint = "https://upload-firebasehosting.googleapis.com/upload/" + version + "/files"
    entries, needed = sorted(expected.items()), set()
    for start in range(0, len(entries), 900):
        answer = api(token, "POST", version + ":populateFiles", {"files": dict(entries[start:start + 900])})
        batch = set(answer.get("uploadRequiredHashes", []))
        require(batch <= blobs.keys() and (not batch or answer.get("uploadUrl") == endpoint),
                "Unexpected upload scope or destination")
        needed.update(batch)
    for digest in sorted(needed):
        read(endpoint + "/" + digest, "POST", blobs[digest], token, "application/octet-stream")
    finished = api(token, "PATCH", version + "?updateMask=status", {"status": "FINALIZED"})
    require(finished.get("status") == "FINALIZED" and finished.get("config") == config
            and files(token, version) == expected, "Prepared staging config or files differ")
    require(active(token) == prior, "Staging changed before publish; no live switch")
    print(json.dumps({"stage": "RECONCILE_IF_INTERRUPTED", "candidateVersion": version,
                      "rollbackVersion": prior[1]}, sort_keys=True), flush=True)
    result = api(token, "POST", f"sites/{STAGE_PROJECT}/releases?" + urlencode({"versionName": version}), {})
    released = res(result["name"], "releases")
    require(active(token) == (released, version), "Staging release readback differs; do not retry")
    for delay in (0, 3, 7):
        if delay:
            time.sleep(delay)
        diffs = verify_public(checks, version)
        if not diffs:
            break
    require(not diffs, "Staged asset readback differs; do not retry: " + ", ".join(diffs))
    require(active(token) == (released, version), "Staging changed during readback")
    print(json.dumps({"stage": "PASS_COMBAT_IQ_DISCIPLINE_STAGING", "release": released, "version": version,
                      "project": STAGE_PROJECT, "applicationSha": os.environ["GITHUB_SHA"], "rollbackVersion": prior[1]}, sort_keys=True), flush=True)


def production(root, data, recover=False):
    payload = {path: sha(blob) for path, blob in data.items()}
    sys.path.insert(0, str(ROOT.parent / "honor-1129"))
    r = importlib.import_module("release-split-functions-hosting")
    p = r.p
    api = p.auth()
    writer = r.Writes(api)

    def write(url, label, **kwargs):
        require(allowed_write(url), "Write forbidden outside exact production Hosting site")
        if recover:
            parts = urlsplit(url)
            require(parts.netloc == "firebasehosting.googleapis.com" and parts.path == HOST_PATH + "releases"
                    and parts.query in (
                        urlencode({"versionName": "sites/sandman-main/versions/6bd1b6b2303fdfff"}),
                        urlencode({"versionName": "sites/sandman-main/versions/06cf359a736801a5"}),
                    ) and kwargs.get("body") == {} and kwargs.get("method", "POST") == "POST",
                    "Recovery can only publish the exact candidate or rollback release")
        return writer(url, label, **kwargs)

    def log(stage, **details):
        event = json.dumps({"stage": stage, "project": PROJECT, "applicationSha": os.environ["GITHUB_SHA"], **details}, sort_keys=True)
        print(event, flush=True)

    nonce = os.environ["GITHUB_RUN_ID"]

    def raw(cdn, path):
        with api.session.get(cdn + path + "?" + urlencode({"iqpilot": nonce + "-" + uuid4().hex}),
                             headers={"Cache-Control": "no-cache, no-store"},
                             allow_redirects=False, timeout=(10, 25)) as res:
            require(res.status_code == 200, f"Missing expected Hosting asset: {path}")
            return res.content

    def check(cdns, files):
        def match(item):
            cdn, path, digest = item
            observed = sha(raw(cdn, path))
            require(observed == digest, f"Hosting hash mismatch at {cdn}{path}: {observed}; expected {digest}")
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(match, ((c, path, h) for c in cdns for path, h in files.items())))

    props = api.get("https://firebase.googleapis.com/v1beta1/projects/" + PROJECT, "Verify production project")
    require(props["projectId"] == PROJECT and str(props["projectNumber"]) == p.NUMBER, "Wrong production project")
    check((STAGING,), payload)
    production_deps = {}
    old_assets = OLD
    check(CDNS, old_assets)
    before = p.base.latest(api.get)
    if recover:
        require(before == ("sites/sandman-main/releases/1796964306686000",
                           "sites/sandman-main/versions/06cf359a736801a5"),
                "Live release no longer matches the verified run 43 rollback")
    baseline = api.get(p.base.HOSTING + before[1], "Read exact rollback Hosting version")
    manifest = p.base.inventory(api.get, before[1])
    require(baseline["name"] == before[1] and baseline["status"] == "FINALIZED" and len(manifest) > 100
            and len(manifest) == int(baseline["fileCount"]), "No complete production rollback manifest")
    require(PINS.keys() <= manifest.keys() and p.base.latest(api.get) == before, "Incomplete or changed live baseline")
    check(CDNS, old_assets)
    require((set(payload) & manifest.keys()) == old_assets.keys(), "Production quiz/Skill Tree inventory differs; reconcile first")
    api.permits("https://cloudresourcemanager.googleapis.com/v1/projects/" + PROJECT,
                {"firebasehosting.sites.update"}, "Production Hosting publish and rollback")
    require(p.base.latest(api.get) == before, "Live Hosting changed during preflight")
    log("PASS_COMBAT_IQ_PRODUCTION_PREFLIGHT", oldRelease=before[0], rollbackVersion=before[1])
    target, blobs = r.old_apply.safe_overlay(manifest, payload, root)
    r.old_apply.save = log
    if recover:
        version = "sites/sandman-main/versions/6bd1b6b2303fdfff"
        candidate = api.get(p.base.HOSTING + version, "Read inactive candidate from run 43")
        require(candidate["name"] == version and candidate["status"] == "FINALIZED"
                and candidate["config"] == baseline["config"]
                and int(candidate["fileCount"]) == len(target) and p.base.inventory(api.get, version) == target,
                "Run 43 candidate does not exactly match the approved overlay")
        log("PASS_RUN_43_CANDIDATE_REVERIFIED", candidateVersion=version, assets=len(payload))
    else:
        version = r.old_apply.prepare_hosting(api.get, write, baseline["config"], target, blobs)
    require(p.base.latest(api.get) == before, "Live Hosting changed before publish")
    log("RECONCILE_IF_INTERRUPTED", rollbackVersion=before[1], candidateVersion=version)
    released = r.publish_hosting(api, write, before[0], version)
    try:
        delays = (0, 5, 10, 20, 30) if recover else (0, 3, 8)
        for delay in delays:
            if delay:
                time.sleep(delay)
            try:
                check(CDNS, {**payload, **production_deps})
                break
            except (OSError, ValueError) as error:
                if delay == delays[-1]:
                    raise error
                log("WAITING_FOR_CDN_READBACK", detail=str(error))
        require(p.base.latest(api.get) == (released, version), "Live Hosting moved while checking")
    except Exception:
        require(p.base.latest(api.get) == (released, version), "Live Hosting changed; stop to reconcile")
        log("RECONCILE_IF_INTERRUPTED", rollbackVersion=before[1], candidateVersion=version)
        restored = r.publish_hosting(api, write, released, before[1])
        check(CDNS, {**production_deps, **old_assets})
        log("STOP_NO_RETRY_ROLLBACK_VERIFIED", release=restored, rollbackVersion=before[1])
        raise
    log("PASS_COMBAT_IQ_DISCIPLINE_PRODUCTION", release=released, version=version, assets=len(payload))


if __name__ == "__main__":
    mode, = sys.argv[1:]
    root = ROOT.parents[2]
    data = {}
    for path, pin in PINS.items():
        blob = (root / "public" / path.lstrip("/")).read_bytes()
        header = f"blob {len(blob)}\0".encode()
        require(hashlib.sha1(header + blob).hexdigest() == pin and sha(blob) != OLD[path],
                "Wrong reviewed Hosting bytes: " + path)
        data[path] = blob
    if mode == "verify":
        print("PASS: exact two-file Combat IQ discipline package")
    else:
        wanted = {
            "GITHUB_REPOSITORY": REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": REPO + "/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
            "IQ_ACTION": "combat-iq-discipline-recover" if mode == "recover" else "combat-iq-discipline-release",
            "IQ_CONFIRM_PROJECT": "sandman-combat-staging",
            "IQ_APPROVAL": "COMBAT_IQ_DISCIPLINE_RECOVER_43" if mode == "recover"
                           else "COMBAT_IQ_DISCIPLINE_STAGING_AND_PRODUCTION",
        }
        require(all(os.environ.get(k) == v for k, v in wanted.items()), "Incorrect protected release context")
        if mode == "staging":
            staging(data)
        elif mode in ("production", "recover"):
            production(root, data, recover=mode == "recover")
        else:
            raise ValueError("Unknown release mode")
