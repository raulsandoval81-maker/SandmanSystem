"""Verify and publish only the pinned COMBAT_IQ Hosting overlay on staging."""
import json
import os
from pathlib import Path
import runpy
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent
helper = runpy.run_path(str(ROOT.parent / "arsenal-router-staging/publish.py"))
require, sha, active, files, res, public, read, api, overlay, verify_public = (
    helper[key] for key in ("require", "sha", "active", "files", "res", "public", "read", "api", "overlay", "verify_public")
)
PROJECT = "sandman-combat-staging"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/staging-xp-http-bootstrap.yml"
ACTION = "combat-iq-hosting-install"
APPROVAL = "COMBAT_IQ_1159_STAGE_HOSTING"
APP = "65d207044e6449feb499c196eff2285648a04826"
DRAWER = "/assets/js/athlete-nav.js"
RUNTIME = "/assets/js/runtime-environment.js"
MARKER = "/staging-environment.json"
ASSETS = {DRAWER, "/data/combat-iq/v1/wrestling-pilot.json"} | {
    "/assets/js/combat-iq/" + name + ".js" for name in ("engine", "access-policy", "question-bank")
} | {"/athletes/combat-iq/" + name for name in ("index.html", "combat-iq.css", "combat-iq.js")}
DEPENDENCIES = {"/assets/css/athlete-ui.css"} | {
    "/assets/js/" + name + ".js" for name in ("athlete-dashboard-data", "athlete-journey-routes",
    "athlete-self-context", "athlete-shadow-route", "discipline-policy", "firebase-init")
}


def guard(env):
    for key, expected in {
        "GITHUB_REPOSITORY": REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "IQ_ACTION": ACTION, "IQ_CONFIRM_PROJECT": PROJECT, "IQ_APPROVAL": APPROVAL,
    }.items():
        require(env.get(key) == expected, "Unexpected " + key)


def package(candidate):
    plan = json.loads((ROOT / "manifest.json").read_bytes())
    require(plan["applicationSha"] == APP and set(plan["assets"]) == ASSETS
            and set(plan["dependencies"]) == DEPENDENCIES, "Manifest scope differs")
    payload = {}
    for path, digest in {**plan["assets"], **plan["dependencies"]}.items():
        data = (candidate / "public" / path.lstrip("/")).read_bytes()
        require(sha(data) == digest, f"Pinned source differs: {path}")
        if path in ASSETS:
            payload[path] = data
    return plan, payload


def check_boundary(marker, runtime):
    require(marker.get("environment") == "staging" and marker.get("projectId") == PROJECT
            and marker.get("syntheticDataOnly") is True, "Staging marker missing or incorrect")
    start = 'export const runtimeEnvironment = "staging";\nexport const runtimeFirebaseConfig = Object.freeze('
    end = ");"
    runtime = runtime.strip()
    require(runtime.startswith(start) and runtime.endswith(end), "Unexpected staging runtime JS")
    config = json.loads(runtime[len(start):-len(end)])
    require(config.get("projectId") == PROJECT and config.get("authDomain") == PROJECT + ".firebaseapp.com"
            and str(config.get("appId", "")).startswith("1:991554514268:")
            and "sandmandashboard" not in runtime, "Runtime is not isolated from production")


def drawer_with_iq(plan, current):
    digest = sha(current)
    if digest in {plan["assets"][DRAWER], plan["stagedDrawerWithIqSha256"]}:
        return current
    require(digest == plan["stagedDrawerSha256"],
            "Staging Athlete Drawer changed since review; don't overwrite it")
    require(b"/athletes/combat-iq/" not in current, "Unexpected existing IQ link")
    link = b'  ["COMBAT_IQ", "/athletes/combat-iq/"]'
    arsenal = b'  ["Arsenal", "/athletes/arsenal/"]'
    # Change exactly the Mini and Full menu entries, without reserializing the Drawer.
    edits = (
        (arsenal + b"\n];\n\nconst fullItems = [", arsenal + b",\n" + link + b"\n];\n\nconst fullItems = ["),
        (arsenal + b',\n  ["Schedule",', arsenal + b",\n" + link + b',\n  ["Schedule",'),
    )
    updated = current
    for original, replacement in edits:
        require(updated.count(original) == 1, "Expected Drawer insertion point missing or repeated")
        updated = updated.replace(original, replacement, 1)
    require(sha(updated) == plan["stagedDrawerWithIqSha256"], "Patched staging Drawer bytes differ")
    return updated


def baseline(plan, token):
    prior = active(token)
    release, version = prior
    row = api(token, "GET", version)
    manifest = files(token, version)
    require(row.get("name") == version and row.get("status") == "FINALIZED"
            and isinstance(row.get("config"), dict)
            and len(manifest) == int(row.get("fileCount", 0)) and len(manifest) > 100,
            "Incomplete finalized rollback baseline")
    require((DEPENDENCIES | {DRAWER, RUNTIME, MARKER}) <= manifest.keys(),
            "Missing staging dependency")
    marker, runtime = public(MARKER, version), public(RUNTIME, version)
    check_boundary(json.loads(marker), runtime.decode())
    shared = {**plan["dependencies"], MARKER: sha(marker), RUNTIME: sha(runtime)}
    diffs = verify_public(shared, version)
    require(not diffs, "Staging dependency bytes changed: " + ", ".join(diffs))
    drawer = drawer_with_iq(plan, public(DRAWER, version))
    existing_iq = {path: plan["assets"][path] for path in (ASSETS - {DRAWER}) & manifest.keys()}
    diffs = verify_public(existing_iq, version)
    require(not diffs, "Different COMBAT_IQ files already staged: " + ", ".join(diffs))
    require(active(token) == prior, "Staging changed during read-only preflight")
    return prior, row["config"], manifest, shared, drawer


def publish(plan, payload, token):
    os.environ["AVATAR_MODE"] = "verify"  # existing helper refuses writes until preflight passes
    prior, config, current, shared, drawer = baseline(plan, token)
    payload = {**payload, DRAWER: drawer}
    checks = {path: sha(data) for path, data in payload.items()}
    print(json.dumps({"stage": "COMBAT_IQ_PREFLIGHT_PASS", "project": PROJECT, "applicationSha": APP,
                      "oldRelease": prior[0], "rollbackVersion": prior[1], "drawerSha256": checks[DRAWER]}, sort_keys=True), flush=True)
    expected, blobs = overlay(current, payload)
    if expected == current:
        print("COMBAT_IQ_STAGING_ALREADY_CURRENT", flush=True)
        return
    os.environ["AVATAR_MODE"] = "deploy"
    version = res(api(token, "POST", f"sites/{PROJECT}/versions", {"config": config})["name"], "versions")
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
    result = api(token, "POST", f"sites/{PROJECT}/releases?" + urlencode({"versionName": version}), {})
    released = res(result["name"], "releases")
    require(active(token) == (released, version), "Staging release readback differs; do not retry")
    for delay in (0, 3, 7):
        if delay:
            time.sleep(delay)
        diffs = verify_public({**checks, **shared}, version)
        if not diffs:
            break
    require(not diffs, "Staged asset readback differs; do not retry: " + ", ".join(diffs))
    require(active(token) == (released, version), "Staging changed during readback")
    print(json.dumps({"stage": "PASS_COMBAT_IQ_STAGING_HOSTING", "release": released, "version": version,
                      "project": PROJECT, "applicationSha": APP, "rollbackVersion": prior[1]}, sort_keys=True), flush=True)


if __name__ == "__main__":
    try:
        mode, checkout = sys.argv[1:]
        require(mode in {"verify", "publish"}, "Invalid release mode")
        if mode == "publish":
            guard(os.environ)
        plan, payload = package(Path(checkout))
        if mode == "verify":
            print(f"Verified {len(payload)} COMBAT_IQ files without cloud access.")
        else:
            token = os.environ.get("IQ_STAGING_ACCESS_TOKEN", "").strip()
            require(token and not any(ch.isspace() for ch in token), "Missing staging access token")
            publish(plan, payload, token)
    except (HTTPError, URLError, OSError, ValueError, KeyError) as error:
        raise SystemExit(f"STOP_NO_RETRY: {error}. Check staging before any retry.")
