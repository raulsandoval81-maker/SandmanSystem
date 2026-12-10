"""Publish just the reviewed Combat IQ access-policy module."""
import importlib
import json
import os
from pathlib import Path
import re
import runpy
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode, urlsplit

ROOT = Path(__file__).resolve().parent
REPO = "raulsandoval81-maker/SandmanSystem"
PROJECT = "sandmandashboard"
STAGE_PROJECT = "sandman-combat-staging"
CDNS = ("https://sandmancombat.com", "https://sandman-main.web.app")
STAGING = "https://sandman-combat-staging.web.app"
HOST_PATH = "/v1beta1/sites/sandman-main/"
ASSET = "/assets/js/combat-iq/access-policy.js"
OLD = "80a79dc7933ded893fc485895c217f5792e0adcfd23e36d5e1b57d3ce710e4b0"
NEW = "e2e43d11a638261ee5a9e26c57d719b81463b4a89a42ac0546506c0b46299388"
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
    require(prior == ("sites/sandman-combat-staging/releases/1796940590657000", "sites/sandman-combat-staging/versions/20241042a35872ee"), "Staging baseline drifted")
    _, current_version = prior
    row = api(token, "GET", current_version)
    current = files(token, current_version)
    require(row["status"] == "FINALIZED" and len(current) == int(row["fileCount"]) and len(current) > 100 and ASSET in current, "Incomplete staging rollback baseline")
    check_boundary(json.loads(public("/staging-environment.json", current_version)),
                   public("/assets/js/runtime-environment.js", current_version).decode())
    require(not verify_public({ASSET: OLD}, current_version) and active(token) == prior, "Staging prior bytes changed")
    config = row["config"]
    payload = {ASSET: data}
    checks = {ASSET: NEW}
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
    print(json.dumps({"stage": "PASS_COMBAT_IQ_PROFILE_AGE_STAGING", "release": released, "version": version,
                      "project": STAGE_PROJECT, "applicationSha": os.environ["GITHUB_SHA"], "rollbackVersion": prior[1]}, sort_keys=True), flush=True)


def production(root):
    payload = {ASSET: NEW}
    sys.path.insert(0, str(ROOT.parent / "honor-1129"))
    r = importlib.import_module("release-split-functions-hosting")
    p = r.p
    api = p.auth()
    writer = r.Writes(api)

    def write(url, label, **kwargs):
        require(allowed_write(url), "Write forbidden outside exact production Hosting site")
        return writer(url, label, **kwargs)

    def log(stage, **details):
        event = json.dumps({"stage": stage, "project": PROJECT, "applicationSha": os.environ["GITHUB_SHA"], **details}, sort_keys=True)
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
    check((STAGING,), payload)
    production_deps = {}
    old_assets = {ASSET: OLD}
    check(CDNS, old_assets)
    before = p.base.latest(api.get)
    require(before == ("sites/sandman-main/releases/1796942361150000", "sites/sandman-main/versions/22f68a226ca1559a"), "Production baseline drifted")
    baseline = api.get(p.base.HOSTING + before[1], "Read exact rollback Hosting version")
    manifest = p.base.inventory(api.get, before[1])
    require(baseline["name"] == before[1] and baseline["status"] == "FINALIZED" and len(manifest) > 100
            and len(manifest) == int(baseline["fileCount"]), "No complete production rollback manifest")
    require(ASSET in manifest, "Missing live dependency")
    require((set(payload) & manifest.keys()) == old_assets.keys(), "Production quiz/Skill Tree inventory differs; reconcile first")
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
        check(CDNS, {**production_deps, **old_assets})
        log("STOP_NO_RETRY_ROLLBACK_VERIFIED", release=restored, rollbackVersion=before[1])
        raise
    log("PASS_COMBAT_IQ_PROFILE_AGE_PRODUCTION", release=released, version=version, assets=len(payload))


if __name__ == "__main__":
    mode, = sys.argv[1:]
    root = ROOT.parents[2]
    data = (root / "public" / ASSET.lstrip("/")).read_bytes()
    require(sha(data) == NEW and NEW != OLD, "Wrong reviewed single-file package")
    if mode == "verify":
        print("PASS: exact single-file Combat IQ profile-age package")
    else:
        wanted = {
            "GITHUB_REPOSITORY": REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": REPO + "/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
            "IQ_ACTION": "combat-iq-profile-age-release", "IQ_CONFIRM_PROJECT": "sandman-combat-staging",
            "IQ_APPROVAL": "COMBAT_IQ_PROFILE_AGE_STAGING_AND_PRODUCTION",
        }
        require(all(os.environ.get(k) == v for k, v in wanted.items()), "Incorrect protected release context")
        if mode == "staging":
            staging(data)
        elif mode == "production":
            production(root)
        else:
            raise ValueError("Unknown release mode")
