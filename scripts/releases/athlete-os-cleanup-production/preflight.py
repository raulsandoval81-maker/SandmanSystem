"""Capture a production baseline for the staged Athlete OS cleanup; no write API."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import quote, urlencode

ROOT = Path(__file__).resolve().parents[3]
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/athlete-os-cleanup-production-preflight.yml"
PROJECT = "sandmandashboard"
SITE = "sites/sandman-main"
FUNCTION = f"projects/{PROJECT}/locations/us-central1/functions/challengeBlockCall"
SOURCE_BUCKET = "gcf-v2-sources-889326401061-us-central1"
SOURCE_OBJECT = "challengeBlockCall/function-source.zip"
STAGED = "24a8e826f8dd08987d32301f8994df63aec72db9"
HOSTING = "https://firebasehosting.googleapis.com/v1beta1/"
FUNCTIONS = "https://cloudfunctions.googleapis.com/v2/"
STORAGE = "https://storage.googleapis.com/storage/v1/"
SHA256 = re.compile(r"[0-9a-f]{64}")
MAX_ARCHIVE = 150 * 1024 * 1024


def require(ok, why):
    if not ok:
        raise ValueError(why)


def guard(env, head):
    required = {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "CONFIRM_PROJECT": PROJECT, "EXPECTED_STAGED_CANDIDATE": STAGED,
    }
    require(all(env.get(k) == v for k, v in required.items()), "Wrong protected production preflight context")
    require(re.fullmatch(r"[0-9a-f]{40}", head or "") and env.get("GITHUB_SHA") == head
            and env.get("CONFIRM_HEAD") == head, "Exact reviewed preflight commit not confirmed")


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(value):
    return sha(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())


def load_package():
    path = ROOT / "scripts/releases/athlete-os-cleanup-staging/preflight.py"
    spec = importlib.util.spec_from_file_location("staged_package", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    plan = module.package(ROOT)
    # The staged candidate ref is fetched by the gated job; source must not drift
    # from what staging ran, even if the mutable staging manifest were amended.
    for item in sorted([f"public{p}" for p in plan["candidate"]] + ["functions/src/services/challengeBlock.ts"]):
        staged = subprocess.check_output(["git", "show", f"{STAGED}:{item}"])
        require((ROOT / item).read_bytes() == staged, f"Staged candidate drift: {item}")
    return plan


class Reads:
    def __init__(self, session, token):
        self.session = session
        self.headers = {"Authorization": f"Bearer {token}", "Accept-Encoding": "identity"}

    def get(self, url, label, media=False):
        with self.session.get(url, headers=self.headers, allow_redirects=False, timeout=(10, 60), stream=media) as response:
            require(response.status_code == 200, f"{label}: HTTP {response.status_code}")
            if not media:
                return response.json()
            h = hashlib.sha256()
            count = 0
            magic = b""
            for chunk in response.iter_content(65536):
                count += len(chunk)
                require(count <= MAX_ARCHIVE, "Production rollback archive exceeds read limit")
                if len(magic) < 4:
                    magic = (magic + chunk)[:4]
                h.update(chunk)
            require(count and magic == b"PK\x03\x04", "Production rollback archive is not a nonempty ZIP")
            return {"bytes": count, "sha256": h.hexdigest()}


def latest(get):
    rs = get(HOSTING + SITE + "/releases?pageSize=1", "Active production Hosting release")["releases"]
    require(len(rs) == 1, "Active production release missing")
    release, version = rs[0]["name"], rs[0]["version"]["name"]
    require(re.fullmatch(SITE + r"/releases/[A-Za-z0-9_-]+", release)
            and re.fullmatch(SITE + r"/versions/[A-Za-z0-9_-]+", version), "Not the expected production Hosting site")
    return release, version


def inventory(get, version):
    out, seen, cursor = {}, set(), ""
    while True:
        require(cursor not in seen and len(seen) < 100, "Production Hosting inventory pagination invalid")
        seen.add(cursor)
        args = {"pageSize": 1000}
        if cursor:
            args["pageToken"] = cursor
        page = get(HOSTING + version + "/files?" + urlencode(args), "Production Hosting inventory")
        for entry in page.get("files", []):
            path, digest = entry["path"], entry["hash"]
            require(path.startswith("/") and path not in out and SHA256.fullmatch(digest), "Invalid Hosting inventory entry")
            out[path] = digest
        cursor = page.get("nextPageToken")
        if not cursor:
            return out


def function(get):
    row = get(FUNCTIONS + FUNCTION, "Production Challenge Block metadata")
    build, svc = row["buildConfig"], row["serviceConfig"]
    src = (build.get("sourceProvenance") or {}).get("resolvedStorageSource") or (build.get("source") or {}).get("storageSource") or {}
    generation = str(src.get("generation", ""))
    require(row.get("name") == FUNCTION and row.get("state") == "ACTIVE" and row.get("environment") == "GEN_2"
            and build.get("entryPoint") == "challengeBlockCall"
            and svc.get("service") == f"projects/{PROJECT}/locations/us-central1/services/challengeblockcall"
            and re.fullmatch(r"challengeblockcall-[a-z0-9-]+", svc.get("revision", "")),
            "Expected active production Challenge Block callable or revision not verified")
    require(src.get("bucket") == SOURCE_BUCKET and src.get("object") == SOURCE_OBJECT
            and re.fullmatch(r"[1-9][0-9]{0,19}", generation),
            "Existing production Challenge Block source archive is outside the reviewed scope")
    return {"name": FUNCTION, "revision": svc["revision"], "generation": generation,
            "source": f"gs://{SOURCE_BUCKET}/{SOURCE_OBJECT}#{generation}",
            "configSha256": canonical({"build": build, "service": svc})}


def inspect(get, plan):
    release, version = latest(get)
    row = get(HOSTING + version, "Finalized production rollback version")
    files = inventory(get, version)
    count = str(row.get("fileCount", ""))
    require(row.get("name") == version and row.get("status") == "FINALIZED" and isinstance(row.get("config"), dict)
            and re.fullmatch(r"[0-9]{1,12}", count) and len(files) == int(count) and len(files) > 100,
            "Could not verify complete finalized production Hosting rollback inventory")
    candidate = plan["candidate"]
    missing = set(candidate) - files.keys()
    require(missing <= set(plan["additions"]), "A required existing production Hosting file is absent")
    print(f"PASS: production Hosting rollback version and {len(candidate)} target paths inventoried", flush=True)

    fn = function(get)
    target = (STORAGE + "b/" + SOURCE_BUCKET + "/o/" + quote(SOURCE_OBJECT, safe="")
              + "?" + urlencode({"alt": "media", "generation": fn["generation"]}))
    archive = get(target, "Read exact production Challenge Block rollback generation", media=True)
    require(latest(get) == (release, version) and function(get) == fn, "Production changed during preflight")
    print("PASS: read and hashed exact production Challenge Block rollback generation", flush=True)
    return {"project": PROJECT, "readOnly": True, "stagingCandidate": STAGED,
            "hosting": {"release": release, "rollbackVersion": version, "fileCount": len(files),
                        "inventorySha256": canonical(files), "configSha256": canonical(row["config"]),
                        "priorHashes": {p: files.get(p) for p in sorted(candidate)}},
            "callable": {**fn, "archive": archive}, "candidate": candidate}


def main():
    if sys.argv[1:] == ["verify"]:
        load_package()
        print("19 staged Hosting files and Challenge Block source verified")
        return
    require(not sys.argv[1:], "Unexpected args")
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    guard(os.environ, head)
    plan = load_package()
    import google.auth
    from google.auth.transport.requests import Request
    import requests
    creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    creds.refresh(Request())
    require(bool(creds.token), "Production preflight authentication did not return a token")
    with requests.Session() as session:
        result = inspect(Reads(session, creds.token).get, plan)
    result["reviewedPreflightCommit"] = head
    Path("athlete-os-cleanup-production-preflight.json").write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
    print("PASS: read-only production rollback baseline captured; no deployment attempted")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, subprocess.CalledProcessError) as exc:
        message = str(exc) if isinstance(exc, ValueError) else type(exc).__name__
        raise SystemExit("STOP: " + message) from None
    except Exception as exc:
        raise SystemExit("STOP: " + type(exc).__name__) from None
