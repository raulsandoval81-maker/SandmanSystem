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
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, unquote, urlencode, urlsplit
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
# The exact archive and member digests observed in protected diagnostic run 50918776100.
# A separate unprivileged build must independently recreate the callable digest.
LIVE_ARCHIVE_SHA = "ebc7634442cc8825cc1d4842ac7c6913d43e2e7ec24e8da1c0cdad7cbdf78e26"
COMPILED_MEMBER = "lib/modules/athlete/getAthleteSkillsSummary.js"
LIVE_COMPILED_SHA = "55f3341cf27c9f0204fdd329190a37d8f8812821d17d29ad760fd763db66e8f2"
LIVE_ENTRY_SHA = "7b73aca9d2f7d8b07172f3e7d0756db493819074bfda87a725edd521c0a757b9"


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


def get_bytes(url, cap):
    headers = {"Accept-Encoding": "identity", "Cache-Control": "no-cache"}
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


def signed_generation(url, key, generation):
    require(isinstance(url, str) and 0 < len(url) <= 16_384, "Missing or oversized signed rollback URL")
    try:
        parsed = urlsplit(url)
        fields = parse_qs(parsed.query, keep_blank_values=True, max_num_fields=32)
    except ValueError:
        raise RuntimeError("Invalid signed rollback URL") from None
    def present_once(field):
        values = fields.get(field, [])
        return len(values) == 1 and bool(values[0])

    signed = (
        all(present_once(field) for field in ("X-Goog-Signature", "X-Goog-Credential", "X-Goog-Expires"))
        or all(present_once(field) for field in ("Signature", "GoogleAccessId", "Expires"))
    )
    require(parsed.scheme == "https" and parsed.netloc == "storage.googleapis.com" and not parsed.fragment
            and unquote(parsed.path) == f"/{BUCKET}/{key}" and signed, "Unverified signed rollback URL")
    pinned = fields.get("generation")
    require(pinned is None or pinned == [generation], "Signed rollback URL names an unexpected generation")
    return pinned == [generation]


def download_rollback(token, key, generation):
    # Ask Cloud Functions for its standard read-only download URL. This is the only POST,
    # it carries no body, and the bearer token is never used on the resulting Storage URL.
    request = Request(read.CF + FUNCTION + ":generateDownloadUrl",
                      headers={"Authorization": "Bearer " + token}, method="POST")
    try:
        with build_opener(read.NoRedirect()).open(request, timeout=35) as res:
            payload = res.read(32_769)
            require(len(payload) <= 32_768, "Unexpected source-download response size")
            url = json.loads(payload).get("downloadUrl")
    except HTTPError as error:
        raise RuntimeError(f"Cloud Functions source-download request rejected (HTTP {error.code})") from None
    except (URLError, ValueError, AttributeError, TimeoutError):
        raise RuntimeError("Cloud Functions did not return a valid source-download response") from None

    pinned = signed_generation(url, key, generation)
    try:
        archive, headers = get_bytes(url, MAX_ARCHIVE)
    except HTTPError as error:
        # The short-lived signed URL is a credential: never print it or attach it.
        raise RuntimeError(f"Signed rollback archive download rejected (HTTP {error.code})") from None
    except (URLError, TimeoutError, ValueError):
        raise RuntimeError("Could not download the signed rollback archive") from None
    got = headers.get("x-goog-generation")
    require((got is None or got == generation) and (pinned or got == generation),
            "Rollback download generation was not verified")
    return archive


def compiled_baseline(root):
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == BASE, "Rollback build must use the exact reviewed baseline commit")
    require(blob((root / "functions" / SOURCE_PATH).read_bytes()) == CALLABLE_BLOBS[0],
            "Rollback build input differs from reviewed TypeScript")
    compiled_hash = sha((root / "functions" / COMPILED_MEMBER).read_bytes())
    require(compiled_hash == LIVE_COMPILED_SHA,
            f"Reviewed rollback build does not match the observed live JavaScript (rebuilt SHA-256 {compiled_hash})")
    print("PASS_REBUILT_MY_PROGRESS_1291_BASELINE", compiled_hash, flush=True)


def archive_baseline(data):
    # Source is only read in memory. Bind the receipt to the full observed source
    # archive as well as its entrypoint and the independently rebuilt callable.
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name, expected in ((COMPILED_MEMBER, LIVE_COMPILED_SHA), ("index.cjs", LIVE_ENTRY_SHA)):
            matches = [info for info in z.infolist() if info.filename.removeprefix("./") == name]
            require(len(matches) == 1 and not matches[0].is_dir(),
                    "Cannot prove the deployed callable against reviewed source")
            entry = matches[0]
            require(0 < entry.file_size <= 1_000_000, "Unexpected rollback source member size")
            require(sha(z.read(entry)) == expected, "Live skills callable archive member differs: " + name)
    require(sha(data) == LIVE_ARCHIVE_SHA, "Live rollback archive changed after the reviewed diagnostic")


def archive_diagnostic(data):
    # Only allowlisted member paths and digests: never list unrelated files,
    # emit source, print signed URLs, or write any archive contents to disk.
    names = {ENDPOINT + suffix for suffix in (".ts", ".js", ".cjs", ".mjs")}
    entrypoints = {"index.js", "index.cjs", "index.mjs", "lib/index.js", "dist/index.js",
                   "functions/index.js", "functions/lib/index.js", "functions/dist/index.js"}
    members = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        relevant = []
        for info in z.infolist():
            name = info.filename.removeprefix("./")
            parts = name.split("/")
            if (info.is_dir() or len(name) > 180 or len(parts) > 12
                    or not all(re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", piece) for piece in parts)):
                continue
            if parts[-1] in names or name in entrypoints:
                relevant.append((name, info))
        for name, info in relevant[:12]:
            item = {"file": name}
            # Bound the maximum diagnostic read even for a malformed archive.
            if not 0 < info.file_size <= 2_000_000:
                item["status"] = "not_hashed_size_limit"
            else:
                try:
                    item["sha256"] = sha(z.read(info))
                except (RuntimeError, ValueError, zipfile.BadZipFile, NotImplementedError, OSError):
                    item["status"] = "not_hashed_unreadable"
            members.append(item)
    return {"archiveSha256": sha(data), "relevantCount": len(relevant), "members": members}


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
    archive = download_rollback(token, key, generation)
    try:
        archive_baseline(archive)
    except (RuntimeError, zipfile.BadZipFile):
        try:
            diagnostic = archive_diagnostic(archive)
        except (RuntimeError, ValueError, zipfile.BadZipFile, OSError):
            diagnostic = {"archiveSha256": sha(archive), "status": "cannot_inspect_archive"}
        print("MY_PROGRESS_1291_ARCHIVE_DIAGNOSTIC " + json.dumps(diagnostic, sort_keys=True), flush=True)
        raise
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

        def test_signed_url_is_validated_before_download(self):
            root = f"https://storage.googleapis.com/{BUCKET}/function/source.zip"
            sig = "?GoogleAccessId=service&Expires=123&Signature=mock"
            self.assertFalse(signed_generation(root + sig, "function/source.zip", "123"))
            self.assertTrue(signed_generation(root + sig + "&generation=123", "function/source.zip", "123"))
            for wrong in (root + sig + "&generation=999", root + sig + "&generation=123&generation=123",
                          root + sig + "#fragment", root.replace("source.zip", "other.zip") + sig,
                          root.replace("storage.googleapis.com", "not-google.test") + sig, root):
                with self.subTest(wrong=wrong), self.assertRaises(RuntimeError):
                    signed_generation(wrong, "function/source.zip", "123")

        def test_rollback_does_not_forward_token_and_requires_generation(self):
            from unittest.mock import MagicMock
            url = (f"https://storage.googleapis.com/{BUCKET}/function/source.zip"
                   "?GoogleAccessId=service&Expires=123&Signature=mock")
            opener = MagicMock()
            opener.open.return_value.__enter__.return_value.read.return_value = json.dumps(
                {"downloadUrl": url}).encode()
            with patch(__name__ + ".build_opener", return_value=opener), \
                 patch(__name__ + ".get_bytes", return_value=(b"archive", {"x-goog-generation": "123"})) as fetch:
                self.assertEqual(download_rollback("fake-token", "function/source.zip", "123"), b"archive")
                fetch.assert_called_once_with(url, MAX_ARCHIVE)
                sent = opener.open.call_args.args[0]
                self.assertEqual(sent.full_url, read.CF + FUNCTION + ":generateDownloadUrl")
                self.assertEqual(sent.get_method(), "POST")
                self.assertIsNone(sent.data)
                self.assertEqual(sent.get_header("Authorization"), "Bearer fake-token")
                for headers in ({}, {"x-goog-generation": "999"}):
                    fetch.return_value = (b"archive", headers)
                    with self.assertRaisesRegex(RuntimeError, "generation was not verified"):
                        download_rollback("fake-token", "function/source.zip", "123")

        def test_diagnostic_reports_only_allowlisted_paths_and_digests(self):
            stream = io.BytesIO()
            with zipfile.ZipFile(stream, "w") as f:
                f.writestr("functions/lib/modules/athlete/getAthleteSkillsSummary.js", b"compiled module")
                f.writestr("lib/index.js", b"entrypoint")
                f.writestr("private-configuration.json", b"sensitive contents")
                f.writestr("../getAthleteSkillsSummary.js", b"unsafe path")
            raw = stream.getvalue()
            result = archive_diagnostic(raw)
            self.assertEqual(result, {"archiveSha256": sha(raw), "relevantCount": 2, "members": [
                {"file": "functions/lib/modules/athlete/getAthleteSkillsSummary.js", "sha256": sha(b"compiled module")},
                {"file": "lib/index.js", "sha256": sha(b"entrypoint")},
            ]})
            with self.assertRaisesRegex(RuntimeError, "Cannot prove the deployed callable"):
                archive_baseline(raw)

        def test_archive_passes_only_with_exact_compiled_bytes_and_archive(self):
            def make(module, entry=b"wrapper", extra=False, duplicate=False):
                stream = io.BytesIO()
                with zipfile.ZipFile(stream, "w") as file:
                    file.writestr(COMPILED_MEMBER, module)
                    file.writestr("index.cjs", entry)
                    if extra:
                        file.writestr("other.js", b"drift")
                    if duplicate:
                        file.writestr("./" + COMPILED_MEMBER, module)
                return stream.getvalue()
            code = b"reviewed compiled baseline"
            expected = make(code)
            with patch(__name__ + ".LIVE_COMPILED_SHA", sha(code)), \
                 patch(__name__ + ".LIVE_ENTRY_SHA", sha(b"wrapper")), \
                 patch(__name__ + ".LIVE_ARCHIVE_SHA", sha(expected)):
                archive_baseline(expected)
                for bad in [make(b"wrong"), make(code, entry=b"wrong"), make(code, extra=True), make(code, duplicate=True)]:
                    with self.subTest(size=len(bad)), self.assertRaises(RuntimeError):
                        archive_baseline(bad)
            self.assertEqual(len(BLOBS), 8)

        def test_rebuild_requires_reviewed_source_and_exact_compiled_bytes(self):
            from tempfile import TemporaryDirectory
            with TemporaryDirectory() as temp:
                root = Path(temp)
                source = root / "functions" / SOURCE_PATH
                compiled = root / "functions" / COMPILED_MEMBER
                for path in (source, compiled):
                    path.parent.mkdir(parents=True, exist_ok=True)
                source.write_bytes(b"baseline source")
                compiled.write_bytes(b"baseline code")
                with patch(__name__ + ".subprocess.check_output", return_value=BASE + "\n") as rev, \
                     patch(__name__ + ".CALLABLE_BLOBS", (blob(b"baseline source"), "unused")), \
                     patch(__name__ + ".LIVE_COMPILED_SHA", sha(b"baseline code")):
                    compiled_baseline(root)
                    compiled.write_bytes(b"other code")
                    with self.assertRaisesRegex(RuntimeError, "does not match"):
                        compiled_baseline(root)
                    source.write_bytes(b"other source")
                    with self.assertRaisesRegex(RuntimeError, "differs from reviewed TypeScript"):
                        compiled_baseline(root)
                    rev.return_value = "unreviewed\n"
                    with self.assertRaisesRegex(RuntimeError, "exact reviewed baseline"):
                        compiled_baseline(root)

    suite = unittest.defaultTestLoader.loadTestsFromTestCase(Tests)
    require(unittest.TextTestRunner().run(suite).wasSuccessful(), "Offline preflight tests failed")


def main():
    if sys.argv[1:] == ["selftest"]:
        selftest()
    elif len(sys.argv) == 3 and sys.argv[1] == "candidate":
        candidate(Path(sys.argv[2]))
    elif len(sys.argv) == 3 and sys.argv[1] == "compiled-baseline":
        compiled_baseline(Path(sys.argv[2]))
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
