"""Read-only baseline then exact Hosting overlay for athlete lessons #1116."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROJECT = "sandman-combat-staging"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = "staging-exact-sha-release.yml"
SOURCE = "43b212ba11202367dff39856bb8562c8b33e7a80"
SITE = f"sites/{PROJECT}"
CHANNEL = SITE + "/channels/live"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/"
ORIGIN = f"https://{PROJECT}.web.app"
APPROVAL = "APPROVE_1116_STAGING_TWENTY_FOUR_HOSTING_FILES"
PLAN = json.loads(Path(__file__).with_suffix(".json").read_text())
RECEIPT = Path("athlete-1116-staging-receipt.jsonl")
PATHS = {
    "/assets/css/athlete-lanes.css",
    "/assets/css/athlete-rank-portrait.css",
    "/assets/js/athlete-honor-card-context.js",
    "/assets/js/athlete-shadow-route.js",
    "/assets/js/spartan-first-session.js",
    "/athletes/arsenal/arsenal.app.js",
    "/athletes/arsenal/arsenal.css",
    "/athletes/arsenal/arsenal.html",
    "/athletes/lanes/f4-conditioning/f4-conditioning.js",
    "/athletes/lanes/f4-conditioning/index.html",
    "/athletes/lanes/honor/honor.js",
    "/athletes/lanes/honor/index.html",
    "/athletes/profile/adult-profile.html",
    "/athletes/profile/adult-profile.js",
    "/athletes/profile/athlete-profile.html",
    "/athletes/profile/development-progress.js",
    "/athletes/profile/profile.css",
    "/athletes/profile/profile.js",
    "/athletes/shadow-trainer/auth-context.js",
    "/athletes/shadow-trainer/bootstrap.js",
    "/athletes/shadow-trainer/index.html",
    "/athletes/shadow-trainer/lesson-theme.js",
    "/athletes/shadow-trainer/pilot-timer-v1.css",
    "/athletes/shadow-trainer/pilot-timer-v1.js",
}
DEPENDENCIES = {
    "/assets/css/athlete-ui.css",
    "/assets/css/belts.css",
    "/assets/css/f4-athlete.css",
    "/assets/css/site.css",
    "/assets/img/pillars/combat-hero-en-v1.png",
    "/assets/img/pillars/honor-hero-en-v1.png",
    "/assets/img/pillars/strength-hero-en-v1.png",
    "/assets/js/athlete-cleanup-copy.js",
    "/assets/js/athlete-dashboard-data.js",
    "/assets/js/athlete-journey-routes.js",
    "/assets/js/athlete-lane-context.js",
    "/assets/js/athlete-nav.js",
    "/assets/js/athlete-pillar-card-labels.js",
    "/assets/js/athlete-portrait-editor.js",
    "/assets/js/athlete-portrait-style.js",
    "/assets/js/athlete-profile-read.js",
    "/assets/js/athlete-rank-portrait.js",
    "/assets/js/athlete-self-context.js",
    "/assets/js/authoritative-xp-client.js",
    "/assets/js/challenge-block-client.js",
    "/assets/js/coach-endpoints.js",
    "/assets/js/coach-guard.js",
    "/assets/js/coach-lane-submissions.js",
    "/assets/js/digital-belt.js",
    "/assets/js/discipline-policy.js",
    "/assets/js/f8-strength-honor-access.js",
    "/assets/js/firebase-init.js",
    "/assets/js/immutable-lane-archive.js",
    "/assets/js/include.js",
    "/assets/js/ladder.service.js",
    "/assets/js/lane-dashboard-state.js",
    "/assets/js/lane-release-schedule.js",
    "/assets/js/road2champion-progression.js",
    "/assets/js/runtime-environment.js",
    "/assets/js/spartan-curriculum.js",
    "/assets/js/spartan-session-client.js",
    "/assets/js/staff-context.js",
    "/athletes/arsenal/arsenal-access-retry.js",
    "/athletes/profile/path2legend-skills.js",
    "/athletes/profile/profile-core.js",
    "/coaches/_ui/coach-shell.css",
    "/coaches/_ui/coach-shell.js",
    "/coaches/lanes/conditioning/index.html",
    "/coaches/lanes/conditioning/review.js",
    "/communications/shared/comms.css",
    "/lab/timer-engine/data/combat-discipline-library.js",
    "/lab/timer-engine/data/combat-training-policy.js",
    "/lab/timer-engine/engine/combat-training-preset-resolver.js",
    "/lab/timer-engine/engine/shadow-sequence-builder.js",
    "/lab/timer-engine/engine/shadow-training-engine.js",
    "/vault/conditioning/f4/segment1/sessions.json",
    "/vault/honor/segment1/segment.meta.json",
    "/vault/honor/segment1/sessions.json",
    "/vault/system-status.json",
    "/vault/vault.js",
}


RELEASE_ID = "athlete-lessons-1116"
RELEASE_NUMBER = "1116"
if os.environ.get("ATHLETE_OS_RELEASE_ID") == "spartan-clock-1122":
    RELEASE_ID = "spartan-clock-1122"
    RELEASE_NUMBER = "1122"
    SOURCE = "ef5cf98e7193168e25ebd6ed1c7f1c215739ad77"
    APPROVAL = "APPROVE_1122_STAGING_ONE_HOSTING_FILE"
    PLAN = json.loads(Path(__file__).with_name("spartan_clock_1122_hosting.json").read_text())
    RECEIPT = Path("spartan-1122-staging-receipt.jsonl")
    PATHS = {"/athletes/lanes/f4-conditioning/f4-conditioning.js"}
    DEPENDENCIES = DEPENDENCIES | PATHS | {
        "/athletes/lanes/f4-conditioning/index.html",
        "/assets/js/spartan-first-session.js",
        "/assets/js/spartan-curriculum.js",
    }


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(value):
    return sha(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())


def log(status, **fields):
    line = json.dumps({"status": status, **fields}, sort_keys=True)
    with RECEIPT.open("a", encoding="utf-8") as stream:
        stream.write(line + "\n")
    print(line, flush=True)


def package(root):
    require(PLAN["source"] == SOURCE and set(PLAN["files"]) == PATHS and len(PATHS) == (1 if RELEASE_NUMBER == "1122" else 24), "Exact reviewed paths are required")
    actual = {}
    for path, hashes in sorted(PLAN["files"].items()):
        f = root / "public" / path.lstrip("/")
        require(f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(root.resolve()), "Invalid source path: " + path)
        raw = f.read_bytes()
        blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
        require(blob == hashes["blob"] and sha(raw) == hashes["sha256"], "Reviewed bytes differ: " + path)
        actual[path] = raw
    return actual


def guard(mode, env):
    controlled_action = "athlete-os-cleanup-hosting-resume" if mode == "publish" else "athlete-os-compare-readonly"
    require(env.get("ATHLETE_OS_ACTION") == controlled_action
            and env.get("ATHLETE_OS_RELEASE_ID") == RELEASE_ID,
            "Exact staging action and release selection required")
    expected = {"GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                "GITHUB_WORKFLOW_REF": f"{REPO}/.github/workflows/{WORKFLOW}@refs/heads/main",
                "CONFIRM_PROJECT": PROJECT, "STAGING_OPERATION": mode}
    require(all(env.get(k) == v for k, v in expected.items()), "Protected staging invocation required")
    head = env.get("GITHUB_SHA", "")
    require(re.fullmatch(r"[0-9a-f]{40}", head) and env.get("CONFIRM_HEAD") == head, "Exact workflow SHA required")
    approval = env.get("STAGING_APPROVAL", "")
    baseline = env.get("BASELINE_SHA256", "")
    if mode == "publish":
        require(approval == APPROVAL and re.fullmatch(r"[0-9a-f]{64}", baseline), "Exact approval and read-only baseline digest required")
    else:
        require(not approval and not baseline, "Read-only preflight must not carry publish inputs")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = build_opener(NoRedirect())


def request(token, url, method="GET", body=None):
    require(url.startswith((HOST + SITE + "/", UPLOAD + SITE + "/")), "Unexpected API destination")
    binary = isinstance(body, bytes)
    data = body if binary else (json.dumps(body).encode() if body is not None else None)
    headers = {"Authorization": "Bearer " + token,
               "Content-Type": "application/octet-stream" if binary else "application/json"}
    with OPENER.open(Request(url, data=data, method=method, headers=headers), timeout=45) as response:
        if binary:
            return None
        raw = response.read()
        return json.loads(raw) if raw else {}


def latest(token):
    row = request(token, HOST + CHANNEL + "/releases?pageSize=1")["releases"][0]
    release, version = row["name"], row["version"]["name"]
    require(re.fullmatch(re.escape(CHANNEL) + r"/releases/[0-9]+", release)
            and re.fullmatch(re.escape(SITE) + r"/versions/[a-zA-Z0-9_-]+", version),
            "Unexpected version or channel")
    return release, version


def inventory(token, version):
    require(re.fullmatch(re.escape(SITE) + r"/versions/[a-zA-Z0-9_-]+", version), "Invalid inventory version")
    rows, seen = {}, set()
    page_token = None
    while True:
        params = {"pageSize": 500, **({"pageToken": page_token} if page_token else {})}
        page = request(token, HOST + version + "/files?" + urlencode(params))
        for row in page.get("files", []):
            path, file_hash = row["path"], row["hash"]
            require(path.startswith("/") and path not in rows and re.fullmatch(r"[0-9a-f]{64}", file_hash), "Invalid Hosting inventory")
            rows[path] = file_hash
        page_token = page.get("nextPageToken")
        if not page_token:
            return rows
        require(page_token not in seen, "Repeated inventory page")
        seen.add(page_token)


def snapshot(token):
    release, version = latest(token)
    meta = request(token, HOST + version)
    require(meta["name"] == version and meta["status"] == "FINALIZED" and isinstance(meta["config"], dict), "Rollback version not finalized")
    files = inventory(token, version)
    require(len(files) > 500, "Staging inventory unexpectedly small")
    missing = DEPENDENCIES - files.keys()
    require(not missing, "Required staging dependencies are missing: " + ", ".join(sorted(missing)))
    require(latest(token) == (release, version), "Staging moved during preflight")
    return release, version, meta["config"], files


def receipt(old):
    release, version, config, files = old
    return {"project": PROJECT, "source": SOURCE, "files": len(files), "release": release, "rollbackVersion": version,
            "inventorySha256": digest(files), "configSha256": digest(config), "packageSha256": digest(PLAN)}


def overlay(old, assets):
    require(set(assets) == PATHS, "Unexpected overlay assets")
    target, blobs = dict(old), {}
    for path, raw in assets.items():
        require(sha(raw) == PLAN["files"][path]["sha256"], "Overlay not reviewed")
        data = gzip.compress(raw, compresslevel=9, mtime=0)
        target[path] = sha(data)
        blobs[target[path]] = data
    return target, blobs


def served(path, data, version):
    allowed = {path}
    if path.endswith("/index.html"):
        allowed.add(path.removesuffix("index.html"))
    elif path.endswith(".html"):
        allowed.add(path.removesuffix(".html"))
    dest = ORIGIN + path + "?release=" + version.rsplit("/", 1)[-1]
    for _ in range(2):
        check = urlsplit(dest)
        require(check.scheme == "https" and check.netloc == urlsplit(ORIGIN).netloc and check.path in allowed,
                "Unexpected staging asset redirect")
        try:
            with OPENER.open(Request(dest, headers={"Cache-Control": "no-cache"}), timeout=20) as response:
                return response.read(len(data) + 1) == data
        except HTTPError as err:
            if err.code not in (301, 302, 307, 308):
                raise
            from urllib.parse import urljoin
            dest = urljoin(dest, err.headers.get("Location", ""))
    return False


def publish(token, old, assets):
    release, rollback, config, files = old
    require(digest(receipt(old)) == os.environ["BASELINE_SHA256"], "Staging no longer matches the reviewed baseline")
    target, blobs = overlay(files, assets)
    require(latest(token) == (release, rollback), "Staging moved before candidate creation")
    version = request(token, HOST + SITE + "/versions", "POST", {"config": config})["name"]
    require(re.fullmatch(re.escape(SITE) + r"/versions/[a-zA-Z0-9_-]+", version) and version != rollback, "Unexpected candidate")
    log("CANDIDATE_CREATED", version=version, rollbackVersion=rollback)
    upload = UPLOAD + version + "/files"
    needed = set()
    entries = sorted(target.items())
    for index in range(0, len(entries), 900):
        result = request(token, HOST + version + ":populateFiles", "POST", {"files": dict(entries[index:index + 900])})
        more = set(result.get("uploadRequiredHashes", []))
        require(more <= blobs.keys() and (not more or result.get("uploadUrl") == upload), "Unrelated Hosting upload requested")
        needed.update(more)
    for file_hash in sorted(needed):
        request(token, upload + "/" + file_hash, "POST", blobs[file_hash])

    final = request(token, HOST + version + "?updateMask=status", "PATCH", {"status": "FINALIZED"})
    require(final.get("name") == version and final.get("status") == "FINALIZED"
            and final.get("config") == config and inventory(token, version) == target, "Inactive overlay inventory or config differs")
    require(snapshot(token) == old, "Staging drifted before publication")
    log("REQUESTING_STAGING_RELEASE", version=version, rollbackVersion=rollback)
    row = request(token, HOST + CHANNEL + "/releases?" + urlencode({"versionName": version}), "POST", {})
    name, published = latest(token)
    require(published == version and row["name"] == name and row["version"]["name"] == version,
            "Publication not reconciled; inspect Hosting before retrying")
    log("STAGING_RELEASE_RECORDED", version=version, release=name, rollbackVersion=rollback)
    for attempt in range(5):
        try:
            if all(served(path, raw, version) for path, raw in assets.items()):
                require(latest(token) == (name, version), "Staging moved during CDN verification")
                log(f"PASS_{RELEASE_NUMBER}_STAGING_HOSTING", release=name, version=version, rollbackVersion=rollback, files=len(assets),
                    signedInAcceptance="pending")
                return
        except HTTPError:
            pass
        require(latest(token) == (name, version), "Staging moved during CDN verification")
        if attempt < 4:
            time.sleep(4)
    raise RuntimeError("Candidate published; CDN check failed. Inspect the recorded release before any retry.")


def main(mode, root):
    require(mode in {"verify", "preflight", "publish"}, "Unknown operation")
    require(subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip() == SOURCE, "Source checkout drift")
    assets = package(root)
    if mode == "verify":
        overlay({"/unrelated": "unchanged"}, assets)
        print(f"PASS_{RELEASE_NUMBER}_OFFLINE_PACKAGE")
        return
    guard(mode, os.environ)
    token = os.environ["STAGING_HOSTING_TOKEN"]
    require(bool(token), "Missing staging token")
    old = snapshot(token)
    if mode == "preflight":
        value = receipt(old)
        log(f"PASS_READ_ONLY_{RELEASE_NUMBER}_STAGING", **value, baselineSha256=digest(value))
    else:
        publish(token, old, assets)


if __name__ == "__main__":
    try:
        main(sys.argv[1], Path(sys.argv[2]))
    except HTTPError as err:
        sys.exit(f"STOP_NO_RETRY: HTTP {err.code}")
    except (RuntimeError, OSError, ValueError, KeyError) as err:
        sys.exit("STOP_NO_RETRY: " + (str(err) if isinstance(err, RuntimeError) else type(err).__name__))
