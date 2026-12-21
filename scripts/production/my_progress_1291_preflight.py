"""Read-only production baseline and rollback receipt for My Progress #1291."""
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import Request, build_opener

import leaderboard_1092_readiness as read
import leaderboard_1092_publish as hosting

TARGET = "118bd41ea98e2d457adf988df096255ddf699e96"
BASE = "5fdca6b5124d70752787b468ae9dbcd6a5a868f2"
PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/my-progress-1291-preflight.yml"
ENDPOINT = "getAthleteSkillsSummary"
FUNCTION = f"projects/{PROJECT}/locations/us-central1/functions/{ENDPOINT}"
BUCKET = "gcf-v2-sources-889326401061-us-central1"
SOURCE_PATH = "src/modules/athlete/getAthleteSkillsSummary.ts"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
BLOBS = {
    "/athletes/profile/adult-profile.html": ("b7d0e244f04da135e7fc6c46cb1dad4fe1de909b", "aaf6f31b2c1116899ee58b55985b8f52937c344c"),
    "/athletes/profile/adult-profile.js": ("e4d4cb753f2a232772f37f27d72576c36886eb40", "296833f8b172ea8e40b44c47cdb89fc663ad220f"),
    "/athletes/profile/athlete-profile.html": ("b73aa3a71f455e5ee05f55924b0fa91e196e0dec", "ee0054cc32b4f84a3230814bd24a8c2f13e31cad"),
    "/athletes/profile/development-progress.js": ("9f2610ba2dec96449e166e5b51edf98ef5edbf78", "8b4a36182adc458efbaa503c139be9a4ecc77e17"),
    # Both production origins serve this exact older script; keep the reviewed target unchanged.
    "/athletes/profile/path2legend-skills.js": ("7afcbe6e910d96b38da292a9ba37938efa113b3f", "0f9e559b827a643a3789a012bcf64e890159ab68"),
    "/athletes/profile/profile-core.js": ("a12bf22cd2850526ef70444487756ca79778a568", "6100e48917e917bf27e14fb9f4dfddb087111878"),
    "/athletes/profile/profile.css": ("b8dab09e6b9f941d3bcf64998b8aea03a28d90ad", "ce9a1ebded67333c600661148a0642053d11cec5"),
    "/athletes/profile/profile.js": ("5c1078e28429c6da79fe2c0b654d02df51356bbd", "7de330a72a22970d7483ea4267d55efed672a38a"),
}
CALLABLE_BLOBS = ("cb16a27f1fd0b3f226c913c6f6788bc016eb4734", "e1f1385def6dbe481673fccf67f36418a9e534bc")
MAX_ARCHIVE = 80_000_000


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()


def guard(env):
    expected = {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "CONFIRM_PROJECT": PROJECT, "CONFIRM_TARGET": TARGET,
    }
    require(all(env.get(k) == v for k, v in expected.items())
            and re.fullmatch(r"[a-f0-9]{40}", env.get("GITHUB_SHA", ""))
            and env.get("CONFIRM_HEAD") == env["GITHUB_SHA"],
            "Wrong repository, protected workflow or approved commit")


def candidate(root):
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == TARGET, "Reviewed checkout is not the pinned commit")
    files = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in BLOBS}
    require(all(blob(raw) == BLOBS[path][1] for path, raw in files.items()), "Unreviewed Hosting bytes")
    raw = (root / "functions" / SOURCE_PATH).read_bytes()
    require(blob(raw) == CALLABLE_BLOBS[1], "Unreviewed skills callable bytes")
    return files, raw


def get_bytes(url, cap, token=None):
    headers = {"Accept-Encoding": "identity", "Cache-Control": "no-cache"}
    if token:
        headers["Authorization"] = "Bearer " + token
    with build_opener(read.NoRedirect()).open(Request(url, headers=headers, method="GET"), timeout=45) as res:
        data = res.read(cap + 1)
        require(0 < len(data) <= cap, "Unexpected response length")
        return data, res.headers


def source_locator(row):
    build = row.get("buildConfig", {})
    service = row.get("serviceConfig", {})
    require(row.get("name") == FUNCTION and row.get("state") == "ACTIVE"
            and row.get("environment") == "GEN_2" and build.get("entryPoint") == ENDPOINT
            and service.get("service") in {
                f"projects/{project}/locations/us-central1/services/getathleteskillssummary"
                for project in (PROJECT, read.NUMBER)
            }, "Unexpected skills callable identity or health")
    source = build.get("sourceProvenance", {}).get("resolvedStorageSource", {})
    key, generation = source.get("object", ""), str(source.get("generation", ""))
    require(source.get("bucket") == BUCKET and isinstance(key, str) and 0 < len(key) < 1025
            and "\\" not in key and not any(part in {"", ".", ".."} for part in key.split("/"))
            and re.fullmatch(r"[1-9][0-9]{0,20}", generation), "Unverified rollback source generation")
    return key, generation


def archive_baseline(data):
    # Never extract or upload production source. Read only the expected source member.
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        matches = [name for name in z.namelist() if name in {SOURCE_PATH, "./" + SOURCE_PATH}]
        require(len(matches) == 1, "Cannot prove the deployed callable against reviewed source")
        entry = z.getinfo(matches[0])
        require(0 < entry.file_size <= 1_000_000, "Unexpected skills callable source size")
        require(blob(z.read(entry)) == CALLABLE_BLOBS[0], "Live skills callable differs from reviewed baseline")


def preflight(token, root, head):
    files, source = candidate(root)
    read.project_identity(token)
    prior = hosting.latest(token)
    version = read.request(token, read.HOST + prior[1])
    require(version.get("name") == prior[1] and version.get("status") == "FINALIZED"
            and isinstance(version.get("config"), dict), "Hosting rollback version is not finalized")
    manifest = hosting.inventory(token, prior[1])
    require(BLOBS.keys() <= manifest.keys(), "One or more scoped files are absent from live Hosting")
    before = {}
    for path, (expected, _) in BLOBS.items():
        copies = [get_bytes(origin + path + "?" + urlencode({"preflight1291": time.time_ns()}),
                            2_000_000)[0] for origin in ORIGINS]
        require(copies[0] == copies[1] and blob(copies[0]) == expected, "Hosting baseline drift: " + path)
        before[path] = sha(copies[0])
    row = read.request(token, read.CF + FUNCTION)
    key, generation = source_locator(row)
    url = f"https://storage.googleapis.com/storage/v1/b/{BUCKET}/o/{quote(key, safe='')}"
    archive, headers = get_bytes(url + "?" + urlencode({"generation": generation, "alt": "media"}), MAX_ARCHIVE, token)
    require(not headers.get("x-goog-generation") or headers["x-goog-generation"] == generation,
            "Rollback download generation is inconsistent")
    archive_baseline(archive)
    require(hosting.latest(token) == prior and read.request(token, read.CF + FUNCTION) == row,
            "Hosting or callable changed during preflight")
    return {
        "mode": "preflight-only", "target": TARGET, "reviewedBase": BASE, "runnerHead": head,
        "priorHostingRelease": prior[0], "rollbackHostingVersion": prior[1],
        "hostingConfigDigest": read.digest(version["config"]), "hostingInventoryDigest": read.digest(manifest),
        "hostingBefore": before, "hostingCandidate": {p: sha(raw) for p, raw in files.items()},
        "function": ENDPOINT, "functionMetadataDigest": read.digest(row), "functionCandidateSource": sha(source),
        "rollbackSource": {"bucket": BUCKET, "object": key, "generation": generation, "sha256": sha(archive)},
    }


def selftest():
    import unittest
    from unittest.mock import patch

    class Tests(unittest.TestCase):
        def test_dispatch_is_exact(self):
            commit = "f" * 40
            env = dict(GITHUB_REPOSITORY=REPO, GITHUB_REF="refs/heads/main",
                       GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_RUN_ATTEMPT="1",
                       GITHUB_WORKFLOW_REF=f"{REPO}/{WORKFLOW}@refs/heads/main",
                       CONFIRM_PROJECT=PROJECT, CONFIRM_TARGET=TARGET, GITHUB_SHA=commit, CONFIRM_HEAD=commit)
            guard(env)
            for k in env:
                with self.subTest(k=k), self.assertRaises(RuntimeError):
                    guard({**env, k: "wrong"})

        def test_source_must_be_exact_and_active(self):
            row = {"name": FUNCTION, "state": "ACTIVE", "environment": "GEN_2",
                   "serviceConfig": {"service": f"projects/{PROJECT}/locations/us-central1/services/getathleteskillssummary"},
                   "buildConfig": {"entryPoint": ENDPOINT, "sourceProvenance": {"resolvedStorageSource": {
                       "bucket": BUCKET, "object": "function/source.zip", "generation": "123"}}}}
            self.assertEqual(source_locator(row), ("function/source.zip", "123"))
            with self.assertRaises(RuntimeError):
                source_locator({**row, "state": "FAILED"})
            row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]["generation"] = ""
            with self.assertRaises(RuntimeError):
                source_locator(row)

        def test_archive_fails_closed_on_drift(self):
            def make(data):
                stream = io.BytesIO()
                with zipfile.ZipFile(stream, "w") as file:
                    file.writestr(SOURCE_PATH, data)
                return stream.getvalue()
            baseline = b"reviewed source"
            with patch(__name__ + ".CALLABLE_BLOBS", (blob(baseline), "unused")):
                archive_baseline(make(baseline))
                with self.assertRaises(RuntimeError):
                    archive_baseline(make(b"wrong"))
            self.assertEqual(len(BLOBS), 8)

    suite = unittest.defaultTestLoader.loadTestsFromTestCase(Tests)
    require(unittest.TextTestRunner().run(suite).wasSuccessful(), "Offline preflight tests failed")


def main():
    if sys.argv[1:] == ["selftest"]:
        selftest()
    elif len(sys.argv) == 3 and sys.argv[1] == "candidate":
        candidate(Path(sys.argv[2]))
    elif len(sys.argv) == 3 and sys.argv[1] == "preflight":
        guard(os.environ)
        token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
        receipt = preflight(token, Path(sys.argv[2]), os.environ["GITHUB_SHA"])
        Path("my-progress-1291-preflight.json").write_text(json.dumps(receipt, sort_keys=True, indent=2) + "\n")
        print("PASS_READ_ONLY_MY_PROGRESS_1291", read.digest(receipt), flush=True)
    else:
        raise RuntimeError("Unknown command; this tool cannot release")


if __name__ == "__main__":
    main()
