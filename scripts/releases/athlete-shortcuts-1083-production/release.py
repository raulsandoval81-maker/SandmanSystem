"""Release only the nine #1083 Hosting assets verified by staging run #609."""
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import quote, urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SITE = "sites/sandman-main"
API = "https://firebasehosting.googleapis.com/v1beta1/"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/athlete-shortcuts-1083-production.yml"
APPROVAL = "APPROVE_1083_PRODUCTION_9_HOSTING_FILES"
ACCOUNT = "github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
JOURNAL = Path("athlete-shortcuts-1083-production.jsonl")
OLD = "/lab/timer-engine/ui/athlete/sandman-timer-mobile."
REPLACE = frozenset({
    '/assets/css/skilltree.css',
    '/assets/js/athlete-nav.js',
    '/assets/js/athlete-shadow-route.js',
    '/assets/js/simplified-skill-tree-presentation.js',
    '/assets/js/youth-simplified-skill-tree.js',
    '/athletes/arsenal/arsenal.app.js',
    '/athletes/arsenal/combat/p2l/path2legend-simplified-skill-tree.js',
    '/athletes/arsenal/mini-arsenal.app.js',
    '/athletes/hub/full-hub.html',
})
ADD = frozenset()
PROTECTED = {
    "/assets/js/combat-lock.js": "62e7e0678dedec271932d4d3682bf945b0ff121ca88010c2021b3a2e88cfed45",
    OLD + "html": "3e033dbee2135335ff14e0edd8df44516a542cea8f15cdff777373fbd4fda3fd",
    OLD + "js": "f12eafcc0aa24b9cd15fc81cb5073b6728f56ff2820ddaf77a5fe5178e895a4e",
    OLD + "css": "aa7c499304a9b02ff2cf7d0ff9ef7f86b9b335ba55c746d963439ad010c434bf",
}


def require(ok, label):
    if not ok:
        raise ValueError(label)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(row):
    return digest(json.dumps(row, sort_keys=True, separators=(",", ":")).encode())


def git_blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()


def shape(plan):
    require(set(plan["paths"]) == REPLACE and len(plan["paths"]) == 9
            and set(plan["priorRawSha256"]) == REPLACE
            and set(plan["rawSha256"]) == REPLACE
            and all(re.fullmatch(r"[a-f0-9]{64}", v) for v in plan["rawSha256"].values())
            and all(re.fullmatch(r"[a-f0-9]{64}", v) for v in plan["priorRawSha256"].values())
            and all(re.fullmatch(r"[a-f0-9]{40}", v) for v in plan["paths"].values())
            and plan["candidate"] == "bc32a3bfdf33ce3ed23fdfc9e8d7f397f2529405"
            and plan["stagingRun"] == "47845814549" and plan["stagingJob"] == "146721178164",
            "Reviewed package does not match the nine-file allowlist and signed-in staging receipt")


def package(root, plan):
    shape(plan)
    result = {}
    for path, expected in sorted(plan["paths"].items()):
        raw = (root / ("public" + path)).read_bytes()
        require(git_blob(raw) == expected and digest(raw) == plan["rawSha256"][path],
                "File differs from signed-in staging: " + path)
        result[path] = raw
    return result


def guard(env, head):
    require(all(env.get(k) == v for k, v in {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_SHA": head, "CONFIRM_HEAD": head, "CONFIRM_PROJECT": "sandmandashboard",
        "CONFIRM_APPROVAL": APPROVAL,
    }.items()) and re.fullmatch(r"[a-f0-9]{40}", head), "Exact protected production request not confirmed")


def resource(name, kind):
    require(re.fullmatch(re.escape(SITE) + "/" + kind + r"/[A-Za-z0-9_-]+", name or ""),
            "Unexpected production Hosting resource")
    return name


def latest(get):
    rows = get(SITE + "/releases?pageSize=1").get("releases", [])
    require(len(rows) == 1 and rows[0].get("type") in {"DEPLOY", "ROLLBACK"}, "No active Hosting release")
    return resource(rows[0]["name"], "releases"), resource(rows[0]["version"]["name"], "versions")


def inventory(get, version):
    cursor, seen, entries = "", set(), {}
    while True:
        require(cursor not in seen and len(seen) < 100, "Invalid Hosting inventory pagination")
        seen.add(cursor)
        query = {"pageSize": 1000}
        if cursor:
            query["pageToken"] = cursor
        row = get(resource(version, "versions") + "/files?" + urlencode(query))
        for file in row.get("files", []):
            path, hashed = file["path"], file["hash"]
            require(path.startswith("/") and path not in entries and re.fullmatch(r"[a-f0-9]{64}", hashed),
                    "Invalid Hosting inventory entry")
            entries[path] = hashed
        cursor = row.get("nextPageToken", "")
        if not cursor:
            return entries


def baseline(get, plan):
    expected = (plan["release"], plan["version"])
    require(latest(get) == expected, "Live release changed since rollback verification")
    meta = get(resource(plan["version"], "versions"))
    files = inventory(get, plan["version"])
    require(meta.get("name") == plan["version"] and meta.get("status") == "FINALIZED"
            and isinstance(meta.get("config"), dict) and canonical(meta["config"]) == plan["configSha256"]
            and str(meta.get("fileCount")) == str(plan["fileCount"]) and len(files) == plan["fileCount"]
            and REPLACE <= files.keys(),
            "Production rollback inventory or routing config drifted")
    require(latest(get) == expected, "Live release changed during baseline verification")
    return meta["config"], files


def overlay(files, payload):
    require(set(payload) == REPLACE | ADD and REPLACE <= files.keys()
            and ADD.isdisjoint(files) and PROTECTED.keys() <= files.keys(), "Unsafe Hosting overlay scope")
    target, blobs = dict(files), {}
    for path, raw in payload.items():
        compressed = gzip.compress(raw, compresslevel=9, mtime=0)
        hashed = digest(compressed)
        target[path] = hashed
        blobs[hashed] = compressed
    require(len(target) == len(files) + len(ADD)
            and all(target[p] == h for p, h in files.items() if p not in REPLACE), "Unrelated Hosting file changed")
    return target, blobs


class Hosting:
    def __init__(self, session, token):
        self.session = session
        self.headers = {"Authorization": "Bearer " + token}

    def req(self, method, url, body=None, data=None):
        headers = dict(self.headers)
        if data is not None:
            headers["Content-Type"] = "application/octet-stream"
        with self.session.request(method, url, headers=headers, json=body, data=data,
                                  timeout=(10, 110), allow_redirects=False) as r:
            require(r.status_code in (200, 201, 204), f"{method} Hosting API: HTTP {r.status_code}")
            return r.json() if r.content and data is None else {}

    def get(self, relative):
        return self.req("GET", API + relative)

    def post(self, relative, body):
        return self.req("POST", API + relative, body=body)

    def finalize(self, version):
        return self.req("PATCH", API + resource(version, "versions") + "?updateMask=status",
                        body={"status": "FINALIZED"})

    def upload(self, version, hashed, data):
        require(re.fullmatch(r"[a-f0-9]{64}", hashed) and digest(data) == hashed, "Invalid candidate upload")
        return self.req("POST", UPLOAD + resource(version, "versions") + "/files/" + hashed, data=data)


def log(stage, **details):
    row = json.dumps(dict(stage=stage, **details), sort_keys=True)
    with JOURNAL.open("a") as f:
        f.write(row + "\n")
    print(row, flush=True)


def inspect_cdn(rel_version, hashes):
    import requests

    def match(item):
        path, expected = item
        # Use the literal file path, as in the production baseline check.
        with requests.get("https://sandmancombat.com" + quote(path, safe="/"),
                          params={"athleteShortcuts1083": rel_version.rsplit("/", 1)[-1]},
                          headers={"Cache-Control": "no-cache"}, timeout=25, allow_redirects=False) as r:
            return path, r.status_code == 200 and digest(r.content) == expected

    with ThreadPoolExecutor(max_workers=8) as pool:
        bad = [p for p, match in pool.map(match, hashes.items()) if not match]
    require(not bad, "Public Hosting hash verification failed for: " + ", ".join(bad))


def verify_public_after_publish(get, published, version, expected, check_cdn, journal, sleep=time.sleep):
    # Hosting is already published. Only retry reads while CDN edges catch up.
    # Never issue a second publish, and stop at once if another release appears.
    for attempt in range(1, 7):
        require(latest(get) == (published, version), "Live release changed during CDN verification")
        try:
            check_cdn(version, expected)
        except ValueError as exc:
            if attempt == 6 or not str(exc).startswith("Public Hosting hash verification failed for:"):
                raise
            journal("waiting-for-public-hosting-readback", attempt=attempt, version=version)
            sleep(10)
        else:
            require(latest(get) == (published, version), "Live release changed during CDN verification")
            return


def release(host, plan, payload, check_cdn=inspect_cdn, journal=log, support=None):
    config, files = baseline(host.get, plan)
    target, blobs = overlay(files, payload)
    unchanged = {**PROTECTED, **(support or {})}
    require(set(payload).isdisjoint(unchanged), "Protected dependencies must not be published")
    check_cdn(plan["version"], {**unchanged, **plan["priorRawSha256"]})
    journal("rollback-verified", release=plan["release"], rollback=plan["version"], fileCount=len(files), inventorySha256=canonical(files))
    require(latest(host.get) == (plan["release"], plan["version"]),
            "Live release drifted; no candidate written")
    version = resource(host.post(SITE + "/versions", {"config": config})["name"], "versions")
    require(version != plan["version"], "Unexpected rollback version returned as candidate")
    journal("candidate-created-not-live", version=version)
    entries, needed = sorted(target.items()), set()
    for offset in range(0, len(entries), 900):
        row = host.post(version + ":populateFiles", {"files": dict(entries[offset:offset + 900])})
        missing = set(row.get("uploadRequiredHashes", []))
        require(missing <= blobs.keys()
                and (not missing or row.get("uploadUrl") == UPLOAD + version + "/files"),
                "Hosting asked to upload an unreviewed blob or returned an unexpected upload destination")
        needed.update(missing)
    for hashed in sorted(needed):
        host.upload(version, hashed, blobs[hashed])
    final = host.finalize(version)
    require(final.get("name") == version and final.get("status") == "FINALIZED"
            and final.get("config") == config and inventory(host.get, version) == target,
            "Inactive Hosting candidate differs from the reviewed overlay")
    require(latest(host.get) == (plan["release"], plan["version"])
            and inventory(host.get, plan["version"]) == files, "Live release drifted; candidate not published")
    journal("publishing-verified-candidate", version=version, rollback=plan["version"])
    published = resource(host.post(SITE + "/releases?" + urlencode({"versionName": version}), {})["name"], "releases")
    journal("release-created", release=published, version=version, rollback=plan["version"])
    require(latest(host.get) == (published, version), "Live release readback differs; do not retry")
    verify_public_after_publish(host.get, published, version,
                                {**unchanged, **{p: digest(data) for p, data in payload.items()}},
                                check_cdn, journal)
    journal("PASS", release=published, version=version, rollback=plan["version"], overlayFiles=len(payload))


def main():
    release_receipt = json.loads((HERE / "receipt.json").read_text())
    candidate = json.loads((HERE / "candidate.json").read_text())
    require(set(release_receipt).isdisjoint(candidate), "Rollback and staging receipts overlap")
    plan = {**release_receipt, **candidate}
    payload = package(ROOT, plan)
    if sys.argv[1:] == ["verify"]:
        print("PASS: nine release asset hashes match the #1083 staged candidate")
        return
    require(sys.argv[1:] == ["release"], "Expected verify or release")
    guard(os.environ, subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip())
    import google.auth
    from google.auth.transport.requests import Request
    import requests
    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    require(getattr(creds, "service_account_email", None) == ACCOUNT, "Unexpected production identity")
    creds.refresh(Request())
    with requests.Session() as session:
        release(Hosting(session, creds.token), plan, payload)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        raise SystemExit("STOP: " + (str(exc) if isinstance(exc, ValueError) else type(exc).__name__)) from None
