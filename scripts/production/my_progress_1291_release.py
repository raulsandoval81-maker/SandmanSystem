"""Protected release for the eight My Progress assets and one existing callable."""
import gzip
import io
import json
import os
import re
import stat
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener

import leaderboard_1092_create as source_upload
import my_progress_1291_preflight as check

read, hosting = check.read, check.hosting
require = check.require
WORKFLOW = ".github/workflows/my-progress-1291-release.yml"
RECEIPT_HEAD = "e995f1a5fc945f2a9384bdde765963c17e849bff"
RECEIPT_HASH = "1b93d0291dca77149036e626031da106334dba21c01fbf53be0d48ba0a5d7250"
APPROVAL = "APPROVE_MY_PROGRESS_1291_PRODUCTION"
FUNCTION_URL = read.CF + check.FUNCTION
FUNCTION_PATCH = FUNCTION_URL + "?" + urlencode({"updateMask": "buildConfig.source"})
CALLABLE_URL = f"https://us-central1-{check.PROJECT}.cloudfunctions.net/{check.ENDPOINT}"
JOURNAL = Path("my-progress-1291-release.jsonl")
MAX_UNPACKED = 250_000_000


def guard(env):
    fixed = {
        "GITHUB_REPOSITORY": check.REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": f"{check.REPO}/{WORKFLOW}@refs/heads/main",
        "CONFIRM_PROJECT": check.PROJECT, "CONFIRM_TARGET": check.TARGET,
        "REVIEWED_RECEIPT": RECEIPT_HASH, "RELEASE_APPROVAL": APPROVAL,
    }
    head = env.get("GITHUB_SHA", "")
    require(all(env.get(k) == v for k, v in fixed.items())
            and re.fullmatch(r"[a-f0-9]{40}", head) and env.get("CONFIRM_HEAD") == head,
            "Exact protected production approval required")


def journal(stage, **fields):
    line = json.dumps({"stage": stage, **fields}, sort_keys=True)
    with JOURNAL.open("a") as handle:
        handle.write(line + "\n")
    print(line, flush=True)


def validated_candidate(raw, expected):
    require(re.fullmatch(r"[0-9a-f]{64}", expected or "") and 0 < len(raw) <= 1_000_000
            and check.sha(raw) == expected and check.sha(raw) != check.LIVE_COMPILED_SHA
            and b"assessedAt" in raw and b"getAthleteSkillsSummary" in raw,
            "Compiled candidate must be the reviewed build introducing assessedAt")


def archive_entries(z):
    entries = {}
    unpacked = 0
    for entry in z.infolist():
        name = entry.filename.removeprefix("./")
        parts = name.rstrip("/").split("/")
        mode = entry.external_attr >> 16
        require(name not in entries and not stat.S_ISLNK(mode)
                and all(p not in {"", ".", ".."} and "\\" not in p for p in parts)
                and not entry.flag_bits & 1, "Unexpected source archive entry")
        unpacked += entry.file_size
        require(unpacked <= MAX_UNPACKED and len(entries) < 15_000, "Source archive exceeds safety limits")
        entries[name] = entry
    return entries


def replace_module(original, compiled):
    check.archive_baseline(original)
    old_manifest = {}
    output = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(original)) as src, zipfile.ZipFile(output, "w") as out:
        members = archive_entries(src)
        require(check.COMPILED_MEMBER in members and "index.cjs" in members and "package.json" in members,
                "Rollback package layout differs")
        for name, entry in members.items():
            data = src.read(entry)
            old_manifest[name] = check.sha(data)
            out.writestr(entry, compiled if name == check.COMPILED_MEMBER else data)
    payload = output.getvalue()
    require(len(payload) <= check.MAX_ARCHIVE, "Candidate source archive exceeds safety limits")
    expected = {**old_manifest, check.COMPILED_MEMBER: check.sha(compiled)}
    require(package_manifest(payload) == expected and expected[check.COMPILED_MEMBER] != old_manifest[check.COMPILED_MEMBER],
            "Source package changed outside the reviewed module")
    return payload, expected


def package_manifest(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return {name: check.sha(z.read(entry)) for name, entry in archive_entries(z).items()}


def overlay(inventory, assets):
    require(set(assets) == set(check.BLOBS) and set(assets) <= set(inventory),
            "Only the eight reviewed existing Hosting paths may change")
    target, payloads = dict(inventory), {}
    for path, data in assets.items():
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        digest = check.sha(compressed)
        target[path] = digest
        payloads[digest] = compressed
    require({p for p in target if target[p] != inventory.get(p)} == set(check.BLOBS),
            "Expected exactly eight changed Hosting files")
    return target, payloads


def stage_hosting(token, prior, config, inventory, assets):
    target, payloads = overlay(inventory, assets)
    require(hosting.latest(token) == prior, "Hosting changed before staging")
    version = hosting.post_host(token, hosting.SITE + "/versions", {"config": config})["name"]
    require(hosting.VERSION_PATTERN.fullmatch(version) and version != prior[1], "Unexpected Hosting candidate")
    journal("INACTIVE_HOSTING_CANDIDATE", version=version, rollback=prior[1])
    entries = sorted(target.items())
    needed = set()
    for start in range(0, len(entries), 900):
        response = hosting.post_host(token, version + ":populateFiles", {"files": dict(entries[start:start + 900])})
        more = set(response.get("uploadRequiredHashes", []))
        require(more <= set(payloads) and (not more or response.get("uploadUrl") == hosting.UPLOAD + version + "/files"),
                "Hosting requested an unrelated asset")
        needed.update(more)
    for digest in sorted(needed):
        hosting.upload(token, version, digest, payloads[digest])
    state = hosting.post_host(token, version + "?updateMask=status", {"status": "FINALIZED"}, method="PATCH")
    require(state.get("name") == version and state.get("status") == "FINALIZED" and state.get("config") == config
            and hosting.inventory(token, version) == target, "Inactive Hosting version verification failed")
    return version, target


def operation_name(value):
    p = r"projects/(?:" + re.escape(check.PROJECT) + "|" + re.escape(read.NUMBER) + r")/locations/us-central1/operations/[A-Za-z0-9_-]+"
    require(isinstance(value, str) and re.fullmatch(p, value), "Unexpected Cloud Functions operation")
    return value


def update_source(token, storage):
    require(isinstance(storage, dict) and set(storage) <= {"bucket", "object", "generation"}
            and storage.get("bucket") == source_upload.BUCKET
            and re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_./-]+", storage.get("object", ""))
            and not any(p in {"", ".", ".."} for p in storage["object"].split("/"))
            and ("generation" not in storage or re.fullmatch(r"[1-9][0-9]{0,20}", str(storage["generation"]))),
            "Unexpected signed upload source")
    payload = {"name": check.FUNCTION, "buildConfig": {"source": {"storageSource": storage}}}
    request = Request(FUNCTION_PATCH, method="PATCH", data=json.dumps(payload).encode(),
                      headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    journal("FUNCTION_UPDATE_ATTEMPT", function=check.ENDPOINT)
    with build_opener(read.NoRedirect()).open(request, timeout=45) as answer:
        op = operation_name(json.load(answer).get("name"))
    journal("FUNCTION_UPDATE_SUBMITTED", operation=op)
    for _ in range(110):
        result = read.request(token, read.CF + op)
        require(operation_name(result.get("name")).split("/")[-1] == op.split("/")[-1],
                "Cloud Functions operation identity changed")
        if result.get("done"):
            require(not result.get("error") and result.get("response", {}).get("name") == check.FUNCTION,
                    "Function update failed; Hosting remains unchanged. Inspect operation before retry.")
            resolved = result["response"].get("buildConfig", {}).get("sourceProvenance", {}).get("resolvedStorageSource")
            require(isinstance(resolved, dict), "Updated function has no source provenance")
            return resolved
        time.sleep(5)
    raise RuntimeError("Cloud Functions operation unresolved. Do not retry.")


def unchanged_settings(old, new):
    # Ignore output-only deployment selectors, not runtime, identity, limits,
    # environment variables, ingress, trigger, labels, or app configuration.
    def selected(row):
        return {
            "name": row.get("name"), "environment": row.get("environment"),
            "labels": row.get("labels"), "eventTrigger": row.get("eventTrigger"),
            "build": {k: v for k, v in row.get("buildConfig", {}).items()
                      if k not in {"source", "sourceProvenance", "build"}},
            "service": {k: v for k, v in row.get("serviceConfig", {}).items()
                        if k not in {"revision"}},
        }
    return selected(old) == selected(new)


def signed_out_smoke():
    request = Request(CALLABLE_URL, data=b'{"data":{}}', headers={"Content-Type": "application/json"}, method="POST")
    try:
        with build_opener(read.NoRedirect()).open(request, timeout=25):
            raise RuntimeError("Skills callable unexpectedly allowed signed-out access")
    except HTTPError as error:
        require(error.code == 401, "Skills callable did not return the expected signed-out denial")
        response = json.loads(error.read(65536))
        require(response.get("error", {}).get("status") == "UNAUTHENTICATED",
                "Skills callable signed-out response changed")


def still_current(token, prior, receipt, old):
    require(hosting.latest(token) == prior and read.request(token, FUNCTION_URL) == old,
            "Live Hosting or function changed; stop without retry")
    require(read.digest(hosting.inventory(token, prior[1])) == receipt["hostingInventoryDigest"]
            and read.digest(read.request(token, read.HOST + prior[1])["config"]) == receipt["hostingConfigDigest"],
            "Hosting rollback version changed")


def release(token, root, compiled):
    assets, _ = check.candidate(root)
    receipt = check.preflight(token, root, RECEIPT_HEAD)
    require(read.digest(receipt) == RECEIPT_HASH, "Live state no longer matches the reviewed rollback receipt")
    prior = receipt["priorHostingRelease"], receipt["rollbackHostingVersion"]
    old = read.request(token, FUNCTION_URL)
    require(read.digest(old) == receipt["functionMetadataDigest"], "Function baseline changed")
    key, generation = check.source_locator(old)
    original = check.download_rollback(token, key, generation)
    payload, expected = replace_module(original, compiled)
    inventory = hosting.inventory(token, prior[1])
    configuration = read.request(token, read.HOST + prior[1])["config"]
    require(read.digest(inventory) == receipt["hostingInventoryDigest"]
            and read.digest(configuration) == receipt["hostingConfigDigest"], "Unexpected Hosting baseline")
    needed = {"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet",
              "cloudfunctions.functions.sourceCodeGet", "cloudfunctions.operations.get",
              "firebasehosting.sites.get", "firebasehosting.sites.update"}
    permissions = read.request(token, read.CRM + f"projects/{check.PROJECT}:testIamPermissions", sorted(needed))
    require(needed <= set(permissions.get("permissions", [])), "Existing release identity lacks required permissions; no grants")
    signed_out_smoke()
    still_current(token, prior, receipt, old)
    journal("ROLLBACK_VERIFIED", receipt=RECEIPT_HASH, hosting=prior[1], source=receipt["rollbackSource"])
    version, expected_assets = stage_hosting(token, prior, configuration, inventory, assets)
    still_current(token, prior, receipt, old)
    slot = source_upload.upload(token, payload)
    still_current(token, prior, receipt, old)
    resolved = update_source(token, slot)
    new = read.request(token, FUNCTION_URL)
    key, generation = check.source_locator(new)
    require(new.get("buildConfig", {}).get("sourceProvenance", {}).get("resolvedStorageSource") == resolved
            and unchanged_settings(old, new), "Function source or deployment settings changed unexpectedly; Hosting held")
    require(package_manifest(check.download_rollback(token, key, generation)) == expected,
            "Updated callable does not match the exact prepared source; Hosting held")
    signed_out_smoke()
    require(hosting.latest(token) == prior and read.request(token, FUNCTION_URL) == new
            and hosting.inventory(token, version) == expected_assets
            and read.request(token, read.HOST + version)["config"] == configuration,
            "Function or Hosting drifted before promotion")
    journal("HOSTING_PROMOTION_ATTEMPT", version=version, rollback=prior[1])
    row = hosting.post_host(token, hosting.CHANNEL + "/releases?" + urlencode({"versionName": version}), {})
    published, live_version = hosting.live_identity(row)
    require(live_version == version, "Unexpected Hosting release response; do not retry")
    hosting.reconcile(token, prior, published, version)
    for _ in range(6):
        require(hosting.latest(token) == (published, version), "Another Hosting release appeared; do not retry")
        if all(check.get_bytes(origin + path + "?" + urlencode({"myProgressRelease": time.time_ns()}), 2_000_000)[0] == data
               for path, data in assets.items() for origin in check.ORIGINS):
            break
        time.sleep(4)
    else:
        raise RuntimeError("Live Hosting bytes not confirmed; inspect release and rollback journal")
    require(read.request(token, FUNCTION_URL) == new, "Function changed after Hosting publication")
    signed_out_smoke()
    journal("PASS_LIVE_MY_PROGRESS_1291", release=published, version=version, hostingRollback=prior[1],
            functionRollback=receipt["rollbackSource"], signedInAcceptance=False)


def selftest():
    import unittest
    from unittest.mock import patch

    class Tests(unittest.TestCase):
        def test_gate_rejects_every_changed_value(self):
            env = {"GITHUB_REPOSITORY": check.REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
                   "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1", "GITHUB_SHA": "1"*40,
                   "GITHUB_WORKFLOW_REF": f"{check.REPO}/{WORKFLOW}@refs/heads/main",
                   "CONFIRM_PROJECT": check.PROJECT, "CONFIRM_TARGET": check.TARGET,
                   "CONFIRM_HEAD": "1"*40, "REVIEWED_RECEIPT": RECEIPT_HASH, "RELEASE_APPROVAL": APPROVAL}
            guard(env)
            for key in env:
                with self.subTest(key=key), self.assertRaises(RuntimeError):
                    guard({**env, key: "wrong"})

        def test_only_the_compiled_module_changes(self):
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as z:
                z.writestr("package.json", b"{}")
                z.writestr("index.cjs", b"existing wrapper")
                z.writestr(check.COMPILED_MEMBER, b"old")
                z.writestr("lib/other.js", b"preserve")
            with patch.object(check, "archive_baseline") as verify_rollback:
                payload, manifest = replace_module(buf.getvalue(), b"new")
                verify_rollback.assert_called_once_with(buf.getvalue())
            self.assertEqual(manifest, {**package_manifest(buf.getvalue()), check.COMPILED_MEMBER: check.sha(b"new")})
            self.assertEqual(package_manifest(payload), manifest)

        def test_overlay_keeps_every_unrelated_file(self):
            assets = {p: p.encode() for p in check.BLOBS}
            inventory = {**{p: "old" for p in assets}, "/other": "unchanged"}
            target, blobs = overlay(inventory, assets)
            self.assertEqual(target["/other"], "unchanged")
            self.assertEqual({p for p in target if target[p] != inventory[p]}, set(assets))
            self.assertTrue(all(check.sha(b) == h for h, b in blobs.items()))
            with self.assertRaises(RuntimeError):
                overlay(inventory, {**assets, "/unexpected": b"extra"})

        def test_scope_and_archive_traversal_fail_closed(self):
            self.assertTrue(operation_name(f"projects/{check.PROJECT}/locations/us-central1/operations/abc"))
            with self.assertRaises(RuntimeError):
                operation_name("projects/other/locations/us-central1/operations/abc")
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as z:
                z.writestr("../index.cjs", b"bad")
            with self.assertRaises(RuntimeError):
                package_manifest(buf.getvalue())

        def test_candidate_and_mutation_boundaries(self):
            code = b"getAthleteSkillsSummary assessedAt"
            validated_candidate(code, check.sha(code))
            with self.assertRaises(RuntimeError):
                validated_candidate(code, "f"*64)
            with patch.object(check, "candidate", return_value=({}, b"")), \
                 patch.object(check, "preflight", return_value={"wrong": "receipt"}), \
                 patch(__name__ + ".stage_hosting") as stage, patch(__name__ + ".update_source") as update:
                with self.assertRaisesRegex(RuntimeError, "no longer matches"):
                    release("test", Path("."), code)
                stage.assert_not_called()
                update.assert_not_called()

    require(unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)).wasSuccessful(),
            "Release contract tests failed")


def main():
    if sys.argv[1:] == ["selftest"]:
        selftest()
        return
    require(len(sys.argv) == 3 and sys.argv[1] == "release", "Unknown release mode")
    guard(os.environ)
    compiled = (Path(sys.argv[2]) / Path(check.COMPILED_MEMBER).name).read_bytes()
    validated_candidate(compiled, os.environ.get("CANDIDATE_COMPILED_SHA"))
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    try:
        release(token, Path("reviewed"), compiled)
    except Exception:
        journal("STOP_NO_RETRY", note="Inspect Hosting and the function operation before any retry.")
        raise


if __name__ == "__main__":
    main()
