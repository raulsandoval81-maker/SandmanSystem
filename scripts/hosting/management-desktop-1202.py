"""Publish only the three reviewed Management layout assets for PR #1202."""
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

HOST = "https://firebasehosting.googleapis.com/v1beta1/"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/"
STAGING_ORIGIN = "https://sandman-combat-staging.web.app"
SOURCE = "96b66d4f7a3f8cb42a6b0acf821d51fdf01a1500"
ASSETS = {
    "/connect/connect-hub.css": "a7be28f57e80c85312e770530f75fd67d59306dba60dae6160b6ba13cbdb160e",
    "/management/billing/billing.css": "0f7ce39e887c44b487877c08487002b9e84a20e5b0bd69309308e3d950a72976",
    "/management/billing/index.html": "e15aacb18917fba546933a8021b13fcb3a4a82bc9d456572fecae1621d164b92",
}
BASELINE = {
    "/connect/connect-hub.css": "5e8e6e2bbda1c6b522ea8f10d046eaed3098797e6b4737d5b3b8584415d31287",
    "/management/billing/billing.css": "59e26befe0e8cf6bee75c027f3019ed7f34a695ea2b3b4f4d9b4a8da212036f6",
    "/management/billing/index.html": "8b6732d5607fea87ef095450cfa6de2199e27ed92c123fde4e0cb765b8ba9242",
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def log(event, **fields):
    print(json.dumps({"event": event, **fields}, sort_keys=True), flush=True)


def sha(data):
    return hashlib.sha256(data).hexdigest()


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


def served(origin, path, digest, marker):
    allowed = {path}
    if path.endswith("/index.html"):
        allowed.add(path.removesuffix("index.html"))
    elif path.endswith(".html"):
        allowed.add(path.removesuffix(".html"))
    dest = origin + path + "?release=" + marker
    for _ in range(2):
        check = urlsplit(dest)
        require(check.scheme == "https" and check.netloc == urlsplit(origin).netloc and check.path in allowed,
                "Unexpected Hosting asset redirect")
        try:
            with OPENER.open(Request(dest, headers={"Cache-Control": "no-cache"}), timeout=20) as response:
                data = response.read(1_000_001)
                return len(data) <= 1_000_000 and sha(data) == digest
        except HTTPError as err:
            if err.code not in (301, 302, 307, 308):
                raise
            from urllib.parse import urljoin
            dest = urljoin(dest, err.headers.get("Location", ""))
    return False



def publish(mode, assets):
    global SITE, CHANNEL
    staging = mode == "staging"
    SITE = "sites/sandman-combat-staging" if staging else "sites/sandman-main"
    CHANNEL = SITE + "/channels/live"
    origin = STAGING_ORIGIN if staging else "https://sandmancombat.com"
    filename = "management-desktop-1202-staging.yml" if staging else "management-desktop-1202-production.yml"
    repo = "raulsandoval81-maker/SandmanSystem"
    expected = {
        "GITHUB_REPOSITORY": repo,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": f"{repo}/.github/workflows/{filename}@refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_RUN_ATTEMPT": "1",
    }
    require(all(os.environ.get(key) == value for key, value in expected.items()), "Protected dispatch required")
    token = os.environ["HOSTING_TOKEN"]
    release, rollback = latest(token)
    meta = request(token, HOST + rollback)
    config = meta.get("config")
    require(meta["name"] == rollback and meta["status"] == "FINALIZED" and isinstance(config, dict),
            "Rollback version or Hosting config could not be verified")
    live = inventory(token, rollback)
    require(len(live) > 500 and ASSETS.keys() <= live.keys(), "Incomplete live Hosting inventory")
    require(all(served(origin, path, digest, rollback.rsplit("/", 1)[-1]) for path, digest in BASELINE.items()),
            "A live layout asset differs from the reviewed base. Review drift before replacing it.")
    if not staging:
        require(served(origin, "/connect/proposals/index.html", "9d8aa70deeccc6f43c1ea14ea6fd72b43a20ef97241502f4c75d0ec7921b0afe", SOURCE)
                and served(origin, "/connect/proposals/proposals.js", "75c31006e4261081d6fb36cfa04538d62a38c0129c80b382a449392002fb8b2e", SOURCE),
                "Production Proposals HTML or script drifted from the tested layout context")
    require(latest(token) == (release, rollback), "Live Hosting changed during baseline capture")
    log("rollback-target", release=release, version=rollback, source=SOURCE, candidateHashes=ASSETS)
    target, blobs = dict(live), {}
    for path, raw in assets.items():
        compressed = gzip.compress(raw, compresslevel=9, mtime=0)
        target[path] = sha(compressed)
        blobs[target[path]] = compressed
    candidate = request(token, HOST + SITE + "/versions", "POST", {"config": config})["name"]
    require(re.fullmatch(re.escape(SITE) + r"/versions/[a-zA-Z0-9_-]+", candidate) and candidate != rollback,
            "Invalid candidate Hosting version")
    entries = sorted(target.items())
    upload = UPLOAD + candidate + "/files"
    needed = set()
    for index in range(0, len(entries), 900):
        batch = dict(entries[index:index + 900])
        reply = request(token, HOST + candidate + ":populateFiles", "POST", {"files": batch})
        hashes = set(reply.get("uploadRequiredHashes", []))
        require(hashes <= blobs.keys() and (not hashes or reply.get("uploadUrl") == upload),
                "Hosting requested an unrelated upload")
        needed.update(hashes)
    for digest in sorted(needed):
        request(token, upload + "/" + digest, "POST", blobs[digest])
    final = request(token, HOST + candidate + "?updateMask=status", "PATCH", {"status": "FINALIZED"})
    require(final["name"] == candidate and final["status"] == "FINALIZED" and final["config"] == config
            and inventory(token, candidate) == target, "Candidate config or file inventory differs")
    require(latest(token) == (release, rollback), "Live Hosting changed before publication")
    log("publishing", version=candidate, rollback=rollback)
    row = request(token, HOST + CHANNEL + "/releases?" + urlencode({"versionName": candidate}), "POST", {})
    active = row["name"], candidate
    log("release-response", release=active[0], version=candidate, rollback=rollback)
    require(latest(token) == active, "Publish response could not be reconciled")
    for attempt in range(6):
        try:
            if all(served(origin, path, digest, candidate.rsplit("/", 1)[-1]) for path, digest in ASSETS.items()):
                require(latest(token) == active, "Live Hosting changed during verification")
                log("served-bytes-verified", release=active[0], version=candidate, rollback=rollback)
                return
        except HTTPError:
            pass
        require(latest(token) == active, "Live Hosting changed during verification")
        if attempt < 5:
            time.sleep(4)
    raise RuntimeError("Published version failed served-byte checks. Inspect the logged rollback target.")


def main():
    mode, directory = sys.argv[1:]
    root = Path(directory)
    commit = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(commit == SOURCE, "Wrong candidate checkout")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in ASSETS}
    require({path: sha(data) for path, data in assets.items()} == ASSETS, "Candidate hashes differ")
    if mode == "verify-staging":
        require(all(served(STAGING_ORIGIN, path, digest, SOURCE) for path, digest in ASSETS.items()),
                "Staging no longer serves the reviewed layout assets")
    elif mode in {"staging", "production"}:
        publish(mode, assets)
    else:
        require(mode == "verify", "Unknown release operation")


if __name__ == "__main__":
    try:
        main()
    except HTTPError as error:
        sys.exit(f"STOP: Hosting request returned HTTP {error.code}. Inspect the run before retrying.")
    except RuntimeError as error:
        sys.exit(f"STOP: {error}")
