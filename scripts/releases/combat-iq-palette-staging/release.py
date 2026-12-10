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
ACTION = "combat-iq-palette-stage"
APPROVAL = "COMBAT_IQ_1173_PALETTE_STAGE"
APP = "af1a077e11d8295f14873212089cb42b3e1d9467"
DRAWER = "/assets/js/athlete-nav.js"
RUNTIME = "/assets/js/runtime-environment.js"
MARKER = "/staging-environment.json"
ASSETS = {DRAWER, "/data/combat-iq/v1/wrestling-pilot.json"} | {
    "/assets/js/combat-iq/" + name + ".js" for name in ("engine", "access-policy", "question-bank", "progress")
} | {"/data/combat-iq/v2/" + name for name in ("catalog.json", "usaw-kids-folkstyle-2027.json", "ifma-youth-core-2026.json", "usa-boxing-core-2026.json")} | {"/athletes/combat-iq/" + name for name in ("index.html", "combat-iq.css", "combat-iq.js")}
ASSETS |= {"/assets/css/skilltree.css", "/athletes/arsenal/combat/p2l/wrestling/study/skilltree.html", "/athletes/arsenal/combat/p2l/boxing/study/skilltree.html", "/athletes/arsenal/combat/p2l/kickboxing/study/skilltree.html"}
TREE_CSS = "/assets/css/skilltree.css"
TREE_PAGES = {"/athletes/arsenal/combat/p2l/wrestling/study/skilltree.html", "/athletes/arsenal/combat/p2l/boxing/study/skilltree.html", "/athletes/arsenal/combat/p2l/kickboxing/study/skilltree.html"}
DEPENDENCIES = {"/assets/css/athlete-ui.css", "/assets/css/f4-athlete.css"} | {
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
            and set(plan["dependencies"]) == DEPENDENCIES and set(plan["priorAssets"]) == ASSETS
            and set(plan["priorAssets"]) <= ASSETS and DRAWER in plan["priorAssets"], "Manifest scope differs")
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


def stage_transform(path, current, new):
    if path == DRAWER:
        return current
    if path == TREE_CSS:
        mark = b"/* Path2Legend uses the same palette as the older Athlete Profile. */"
        require(new.count(mark) == 1 and mark not in current, "Tree palette anchor differs")
        return current.rstrip() + b"\n\n" + mark + new.split(mark, 1)[1]
    require(path in TREE_PAGES, "Unexpected stage transform")
    marker = b'<link rel="stylesheet" href="/assets/css/skilltree.css">'
    require(current.count(marker) == 1 and current.count(b"<body>") == 1, "Older staged tree markup differs")
    return current.replace(marker, b'<link rel="stylesheet" href="/assets/css/athlete-ui.css">' + marker + b'<link rel="stylesheet" href="/assets/css/f4-athlete.css">').replace(b"<body>", b'<body class="f4-athlete">')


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
    require((ASSETS & manifest.keys()) == plan["priorAssets"].keys(), "Unexpected installed IQ asset set; reconcile first")
    diffs = verify_public(plan["priorAssets"], version)
    require(not diffs, "Different COMBAT_IQ files already staged: " + ", ".join(diffs))
    require(active(token) == prior, "Staging changed during read-only preflight")
    live = {path: public(path, version) for path in TREE_PAGES | {TREE_CSS, DRAWER}}
    require(all(sha(data) == plan["priorAssets"][path] for path,data in live.items()), "Staging source changed")
    return prior, row["config"], manifest, shared, live


def publish(plan, payload, token):
    os.environ["AVATAR_MODE"] = "verify"  # existing helper refuses writes until preflight passes
    prior, config, current, shared, live = baseline(plan, token)
    payload = {**payload, **{path: stage_transform(path, data, payload[path]) for path,data in live.items()}}
    require(sha(payload[DRAWER]) == plan["targetDrawer"], "Drawer bytes changed")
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
    print(json.dumps({"stage": "PASS_COMBAT_IQ_1173_PALETTE_STAGING", "release": released, "version": version,
                      "project": PROJECT, "applicationSha": APP, "rollbackVersion": prior[1]}, sort_keys=True), flush=True)


def verify_installed(plan, payload, token):
    expected = ("sites/sandman-combat-staging/releases/1796940590657000",
                "sites/sandman-combat-staging/versions/20241042a35872ee")
    require(active(token) == expected, "Staging no longer serves the verified run 37 release")
    manifest = files(token, expected[1])
    require((ASSETS | DEPENDENCIES | {MARKER, RUNTIME}) <= manifest.keys(), "Installed dependency missing")
    marker, runtime = public(MARKER, expected[1]), public(RUNTIME, expected[1])
    check_boundary(json.loads(marker), runtime.decode())
    checks = {**plan["dependencies"], **{path: sha(data) for path, data in payload.items()
              if path not in TREE_PAGES | {TREE_CSS, DRAWER}}, DRAWER: plan["targetDrawer"]}
    diffs = verify_public(checks, expected[1])
    require(not diffs and active(token) == expected, "Version or asset readback changed")
    print("PASS_COMBAT_IQ_1173_PALETTE_STAGING_READBACK", flush=True)


if __name__ == "__main__":
    try:
        mode, checkout = sys.argv[1:]
        require(mode in {"verify", "publish", "verify-installed"}, "Invalid release mode")
        if mode != "verify":
            guard(os.environ)
        plan, payload = package(Path(checkout))
        if mode == "verify":
            print(f"Verified {len(payload)} COMBAT_IQ files without cloud access.")
        else:
            token = os.environ.get("IQ_STAGING_ACCESS_TOKEN", "").strip()
            require(token and not any(ch.isspace() for ch in token), "Missing staging access token")
            if mode == "verify-installed":
                verify_installed(plan, payload, token)
            else:
                publish(plan, payload, token)
    except (HTTPError, URLError, OSError, ValueError, KeyError) as error:
        raise SystemExit(f"STOP_NO_RETRY: {error}. Check staging before any retry.")
