"""Release the exact #598 Wrestling Shadow Trainer Hosting overlay, never the repo tree."""
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import quote, urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SITE = "sites/sandman-main"
API = "https://firebasehosting.googleapis.com/v1beta1/"
UPLOAD = "https://upload-firebasehosting.googleapis.com/upload/"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/wrestling-shadow-production-hosting.yml"
APPROVAL = "APPROVE_WRESTLING_SHADOW_PRODUCTION_4_HOSTING_FILES"
ACCOUNT = "github-action-1258739245@sandmandashboard.iam.gserviceaccount.com"
JOURNAL = Path("wrestling-shadow-production-hosting.jsonl")
COMBAT = "/athletes/arsenal/combat/"
OLD = "/lab/timer-engine/ui/athlete/sandman-timer-mobile."
REPLACE = frozenset(["/assets/js/athlete-shadow-route.js","/athletes/shadow-trainer/combat-entry.js","/athletes/arsenal/combat/p2l/wrestling/index.html","/athletes/arsenal/combat/z2h/wrestling/index.html"])
ADD = frozenset()
SUPPORT = frozenset(["/athletes/shadow-trainer/pilot-combat-lock-v1.js","/athletes/shadow-trainer/pilot-timer-v1.css","/athletes/shadow-trainer/pilot-timer-v1.js","/athletes/arsenal/combat/index.html","/athletes/arsenal/combat/p2l/boxing/index.html","/athletes/arsenal/combat/p2l/kickboxing/index.html","/athletes/shadow-trainer/auth-context.js","/athletes/shadow-trainer/bootstrap.js","/athletes/shadow-trainer/index.html"])
INVENTORY_PROTECTED = frozenset(["/assets/js/combat-lock.js","/athletes/arsenal/combat/p2l/boxing/index.html","/athletes/arsenal/combat/p2l/kickboxing/index.html","/athletes/shadow-trainer/pilot-combat-lock-v1.js","/athletes/shadow-trainer/pilot-timer-v1.js","/athletes/shadow-trainer/pilot-timer-v1.css","/lab/timer-engine/ui/athlete/sandman-timer-mobile.html","/lab/timer-engine/ui/athlete/sandman-timer-mobile.js","/lab/timer-engine/ui/athlete/sandman-timer-mobile.css"])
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
    require(set(plan["paths"]) == REPLACE and len(plan["paths"]) == 4
            and set(plan["support"]) == SUPPORT and len(plan["support"]) == 9
            and set(plan["priorHashes"]) == REPLACE | INVENTORY_PROTECTED
            and all(re.fullmatch(r"[a-f0-9]{64}", v) for v in plan["priorHashes"].values())
            and all(re.fullmatch(r"[a-f0-9]{40}", v) for v in
                    list(plan["paths"].values()) + list(plan["support"].values())),
            "Reviewed package does not match the four-file allowlist")


def package(root, plan):
    shape(plan)
    result, support = {}, {}
    for group, destination in ((plan["paths"], result), (plan["support"], support)):
        for path, expected in sorted(group.items()):
            raw = (root / ("public" + path)).read_bytes()
            require(git_blob(raw) == expected, "File differs from signed-in staging: " + path)
            destination[path] = raw
    return result, {path: digest(raw) for path, raw in support.items()}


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
            and canonical(files) == plan["inventorySha256"]
            and all(files.get(p) == h for p, h in plan["priorHashes"].items()),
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
                          params={"shadowRelease": rel_version.rsplit("/", 1)[-1]},
                          headers={"Cache-Control": "no-cache"}, timeout=25, allow_redirects=False) as r:
            return path, r.status_code == 200 and digest(r.content) == expected

    with ThreadPoolExecutor(max_workers=8) as pool:
        bad = [p for p, match in pool.map(match, hashes.items()) if not match]
    require(not bad, "Public Hosting hash verification failed for: " + ", ".join(bad))


def release(host, plan, payload, check_cdn=inspect_cdn, journal=log, support=None):
    config, files = baseline(host.get, plan)
    target, blobs = overlay(files, payload)
    unchanged = {**PROTECTED, **(support or {})}
    require(set(payload).isdisjoint(unchanged), "Protected dependencies must not be published")
    check_cdn(plan["version"], unchanged)
    journal("rollback-verified", release=plan["release"], rollback=plan["version"], fileCount=len(files))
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
    require(latest(host.get) == (plan["release"], plan["version"]), "Live release drifted; candidate not published")
    journal("publishing-verified-candidate", version=version, rollback=plan["version"])
    published = resource(host.post(SITE + "/releases?" + urlencode({"versionName": version}), {})["name"], "releases")
    journal("release-created", release=published, version=version, rollback=plan["version"])
    require(latest(host.get) == (published, version), "Live release readback differs; do not retry")
    check_cdn(version, {**unchanged, **{p: digest(data) for p, data in payload.items()}})
    require(latest(host.get) == (published, version), "Live release changed during CDN verification")
    journal("PASS", release=published, version=version, rollback=plan["version"], overlayFiles=len(payload))


def main():
    plan = json.loads((HERE / "receipt.json").read_text())
    payload, support = package(ROOT, plan)
    if sys.argv[1:] == ["verify"]:
        print("PASS: four replacement blobs and nine unchanged stage-tested dependencies; legacy timer excluded")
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
        release(Hosting(session, creds.token), plan, payload, support=support)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        raise SystemExit("STOP: " + (str(exc) if isinstance(exc, ValueError) else type(exc).__name__)) from None
