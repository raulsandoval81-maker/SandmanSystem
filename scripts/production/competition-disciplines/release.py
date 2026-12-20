#!/usr/bin/env python3
"""Pinned three-file Competition Hosting release. No Function, database or IAM writes."""
import gzip
import hashlib
import json
import re
from pathlib import Path
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

HOST = "https://firebasehosting.googleapis.com/v1beta1/"
SITE = "sites/sandman-main"
BASE = SITE + "/versions/3fc182c825584676"
DOMAINS = ("sandmancombat.com", "sandman-main.web.app")
PINS = {
    "/coaches/competition-schedule/competition-schedule.js": {
        "before": "bf542de29f118f116ab814531ccb75adecb7b24d5dc176391926c9de97905d3e",
        "after": "213980434b8d56ef7c11badd94a2b0d320dc5e578de7b61780488a0a2741d9f3"
    },
    "/coaches/competition-schedule/index.html": {
        "before": "b9430ad5d401b7128b7c11029e12cd7c7f5074e4e96756d84a3c18541d14941c",
        "after": "262f1360aa7dac9e29d46be3712d68f7dc1430ca9f5f23a686e6ae5790aec35e"
    },
    "/management/competition/index.html": {
        "before": "e9dd1d33b7818f08c5244b709802592490db07774ce5e5ad63d5cffa2a01a102",
        "after": "00e223e276afe3626dd81ea87645dfaec53417c01d663c8fc3d2da5d8e6659ca"
    }
}
ROOT = Path(__file__).resolve().parent

def need(ok, why):
    if not ok:
        raise RuntimeError(why)

def sha(data):
    return hashlib.sha256(data).hexdigest()

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

opener = build_opener(NoRedirect())

def call(url, method="GET", data=None, token=None):
    headers = {"Cache-Control": "no-cache", "Accept-Encoding": "identity"}
    if token:
        u = urlsplit(url)
        need(u.scheme == "https" and u.netloc in
             {"firebasehosting.googleapis.com", "upload-firebasehosting.googleapis.com"},
             "Unexpected authenticated endpoint")
        headers["Authorization"] = "Bearer " + token
    if data is not None:
        headers["Content-Type"] = "application/octet-stream" if isinstance(data, bytes) else "application/json"
        if not isinstance(data, bytes):
            data = json.dumps(data, separators=(",", ":")).encode()
    with opener.open(Request(url, data=data, headers=headers, method=method), timeout=35) as response:
        return response.read()

def api(path, token, method="GET", data=None):
    raw = call(HOST + path, method, data, token)
    return json.loads(raw) if raw else {}

def active(token):
    releases = api(SITE + "/channels/live/releases?pageSize=1", token).get("releases", [])
    need(bool(releases), "No live release found")
    row = releases[0]
    version = row.get("version", {}).get("name", "")
    need(re.fullmatch(re.escape(SITE) + r"/versions/[a-zA-Z0-9-]+", version), "Invalid live version")
    return row["name"], version

def manifest(version, token):
    out = {}
    page = None
    seen = set()
    while True:
        query = {"pageSize": 1000}
        if page:
            query["pageToken"] = page
        response = api(version + "/files?" + urlencode(query), token)
        for entry in response.get("files", []):
            path, hash_ = entry["path"], entry["hash"]
            need(path.startswith("/") and path not in out and re.fullmatch(r"[0-9a-f]{64}", hash_),
                 "Invalid or duplicate Hosting manifest entry")
            out[path] = hash_
        page = response.get("nextPageToken")
        if not page:
            return out
        need(page not in seen and len(seen) < 100, "Invalid Hosting pagination")
        seen.add(page)


def payload():
    out = {p:(ROOT / ("public" + p)).read_bytes() for p in PINS}
    need(all(sha(data) == PINS[p]["after"] for p, data in out.items()),
         "Reviewed candidate bytes do not match")
    return out

def matches(key):
    return all(sha(call("https://" + domain + path + "?competitionDisciplinesVerify=" + str(time.time_ns())))
               == pin[key] for domain in DOMAINS for path, pin in PINS.items())

def run(token, publish):
    data = payload()
    current = active(token)
    need(current[1] == BASE, "Live Hosting version changed; did not write")
    config_meta = api(BASE, token)
    config = config_meta.get("config")
    need(config_meta.get("status") == "FINALIZED" and isinstance(config, dict), "Rollback version is not ready")
    files = manifest(BASE, token)
    need(len(files) == 3151 and PINS.keys() <= files.keys(), "Baseline manifest differs")
    need(matches("before"), "Live schedule bytes differ from the reviewed baseline")
    need(active(token) == current, "Live release changed during preflight")
    print("PASS_READ_ONLY rollback=" + BASE + " liveRelease=" + current[0], flush=True)
    if not publish:
        return
    compressed = {p:gzip.compress(raw, mtime=0) for p, raw in data.items()}
    changed = {p:sha(body) for p,body in compressed.items()}
    expected = {**files, **changed}
    uploads = {changed[p]:body for p,body in compressed.items()}
    need({p for p in expected if expected[p] != files[p]} == set(PINS), "Wrong Hosting diff")
    version = api(SITE + "/versions", token, "POST", {"config":config}).get("name", "")
    need(re.fullmatch(re.escape(SITE) + r"/versions/[a-zA-Z0-9-]+", version) and version != BASE, "Invalid candidate")
    print("CANDIDATE " + version, flush=True)
    items = list(expected.items())
    for i in range(0, len(items), 900):
        req = api(version + ":populateFiles", token, "POST", {"files":dict(items[i:i+900])})
        required = req.get("uploadRequiredHashes", [])
        need(set(required) <= uploads.keys(), "Hosting requested an unrelated upload")
        if required:
            url = req["uploadUrl"]
            u = urlsplit(url)
            need(u.scheme == "https" and u.netloc == "upload-firebasehosting.googleapis.com"
                 and u.path.rstrip("/") == "/upload/" + version + "/files" and not u.query and not u.fragment,
                 "Unexpected Hosting upload destination")
            for digest in required:
                call(url.rstrip("/") + "/" + digest, "POST", uploads[digest], token)
    api(version + "?updateMask=status", token, "PATCH", {"status":"FINALIZED"})
    for _ in range(20):
        meta = api(version, token)
        if meta.get("status") == "FINALIZED" and str(meta.get("fileCount")) == str(len(expected)):
            break
        time.sleep(3)
    else:
        raise RuntimeError("Candidate finalization not verified; not promoted")
    need(meta.get("config") == config, "Candidate changed Hosting configuration")
    need(manifest(version, token) == expected, "Candidate manifest differs from exact overlay")
    need(active(token) == current, "Live release moved; not promoted")
    print("PROMOTING " + version, flush=True)
    result = api(SITE + "/channels/live/releases?" + urlencode({"versionName":version}), token, "POST")
    print("HOSTING_RELEASE " + result.get("name", ""), flush=True)
    for _ in range(12):
        release, now = active(token)
        if now == version and matches("after"):
            print("PASS_LIVE " + release + " version=" + version + " rollback=" + BASE, flush=True)
            return
        time.sleep(3)
    raise RuntimeError("Promotion requested but not verified; inspect before retry")

if __name__ == "__main__":
    try:
        need(len(sys.argv) == 2 and sys.argv[1] in {"verify", "preflight", "publish"}, "Invalid release mode")
        payload()
        if sys.argv[1] == "verify":
            print("PASS: reviewed payload checked")
        else:
            import google.auth
            from google.auth.transport.requests import Request as AuthRequest
            credentials, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/firebase"])
            credentials.refresh(AuthRequest())
            need(bool(credentials.token), "Production identity unavailable")
            run(credentials.token, sys.argv[1] == "publish")
    except HTTPError as exc:
        sys.exit(f"STOP_NO_RETRY HTTP {exc.code}; inspect the last phase")
    except Exception as exc:
        sys.exit(f"STOP_NO_RETRY {type(exc).__name__}: {exc}")
