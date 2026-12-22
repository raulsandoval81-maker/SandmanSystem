"""Protected Hosting-only release for the exact Youth My Progress avatar alignment assets."""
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
from urllib.parse import urlencode
from urllib.request import Request, build_opener

import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/youth-progress-1314-release.yml"
TARGET = "d0d3280e061d40c5fd7ce28cd0bf39e99248d197"
APPROVAL = "APPROVE_YOUTH_PROGRESS_1314_HOSTING"
PRIOR = ("1797923182310000", "sites/sandman-main/versions/0f6560bf88ed4296")
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    "/athletes/profile/mini-profile.js": ("a1da8af86feadc8ff1ac8f385168ed320e9d3f0d", "c62c460425f74618c746a5a53dcc35cf90aedf8b"),
    "/athletes/profile/mini-profile.css": ("c3af2066a912eb2250cce001d5277dff8a8b2fc6", "3badf56c68909da62bd5187a90e73d93ee0ec287"),
    "/athletes/profile/mini-profile.html": ("192d0533328846fdb833e2fc6ad476a9412b3b6b", "019951f98d0d70714e86b97c94a6788e7cd6b167"),
}
JOURNAL = Path("youth-progress-1314-release.jsonl")
CAP = 1_000_000
require = read.require


def log(stage, **data):
    line = json.dumps({"stage": stage, **data}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)


def git_blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()


def guard(env):
    values = {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "CONFIRM_PROJECT": PROJECT, "CONFIRM_TARGET": TARGET, "RELEASE_APPROVAL": APPROVAL,
    }
    sha = env.get("GITHUB_SHA", "")
    require(re.fullmatch(r"[a-f0-9]{40}", sha) and sha == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k, v in values.items()), "Exact protected approval is required")


def candidate(root):
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == TARGET, "Wrong pinned Youth My Progress source")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the reviewed avatar alignment files")
    return assets


def live_bytes(origin, path):
    require(origin in ORIGINS and path in PATHS, "Unapproved asset read")
    url = origin + path + "?" + urlencode({"youthProgress1314": time.time_ns()})
    req = Request(url, headers={"Accept-Encoding": "identity", "Cache-Control": "no-cache"})
    with build_opener(read.NoRedirect()).open(req, timeout=35) as res:
        raw = res.read(CAP + 1)
        require(0 < len(raw) <= CAP, "Unexpected live asset size")
        return raw


def overlay(inventory, assets):
    require(set(assets) == set(PATHS) and set(PATHS) <= set(inventory), "Wrong change scope")
    updated, uploads = dict(inventory), {}
    for path, data in assets.items():
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[path] = digest
        uploads[digest] = compressed
    require({path for path in updated if updated[path] != inventory[path]} == set(PATHS),
            "Expected exactly three existing files to change")
    return updated, uploads


def preflight(token):
    read.project_identity(token)
    require(host.latest(token) == PRIOR, "Live Hosting release differs from the approved rollback version")
    need = {"firebasehosting.sites.get", "firebasehosting.sites.update"}
    granted = read.request(token, read.CRM + f"projects/{PROJECT}:testIamPermissions", sorted(need))
    require(need <= set(granted.get("permissions", [])), "Existing release identity lacks Hosting permissions")
    version = read.request(token, read.HOST + PRIOR[1])
    require(version.get("name") == PRIOR[1] and version.get("status") == "FINALIZED"
            and isinstance(version.get("config"), dict), "Rollback version not finalized or readable")
    files = host.inventory(token, PRIOR[1])
    require(set(PATHS) <= set(files), "Rollback version lacks a reviewed path")
    for path in PATHS:
        for origin in ORIGINS:
            require(git_blob(live_bytes(origin, path)) == PATHS[path][0], "Live baseline drift: " + path)
    require(host.latest(token) == PRIOR, "Hosting changed during baseline verification")
    return version["config"], files


def stage(token, old_config, updated, uploads):
    require(host.latest(token) == PRIOR, "Hosting changed before staging")
    version = host.post_host(token, host.SITE + "/versions", {"config": old_config})["name"]
    require(host.VERSION_PATTERN.fullmatch(version) and version != PRIOR[1], "Unexpected inactive version")
    log("INACTIVE_HOSTING_CANDIDATE", version=version, rollback=PRIOR[1])
    entries, needed = sorted(updated.items()), set()
    for i in range(0, len(entries), 900):
        response = host.post_host(token, version + ":populateFiles", {"files": dict(entries[i:i + 900])})
        missing = set(response.get("uploadRequiredHashes", []))
        require(missing <= set(uploads) and (not missing or response.get("uploadUrl") == host.UPLOAD + version + "/files"),
                "Hosting requested an unrelated upload")
        needed.update(missing)
    for digest in sorted(needed):
        host.upload(token, version, digest, uploads[digest])
    final = host.post_host(token, version + "?updateMask=status", {"status": "FINALIZED"}, method="PATCH")
    require(final.get("name") == version and final.get("status") == "FINALIZED"
            and final.get("config") == old_config and host.inventory(token, version) == updated,
            "Inactive candidate does not match the exact overlay")
    return version


def release(token, assets):
    config, inventory = preflight(token)
    target, uploads = overlay(inventory, assets)
    log("ROLLBACK_VERIFIED", release=PRIOR[0], rollback=PRIOR[1],
        inventory=read.digest(inventory), config=read.digest(config), paths=sorted(PATHS))
    version = stage(token, config, target, uploads)
    require(host.latest(token) == PRIOR and host.inventory(token, PRIOR[1]) == inventory
            and read.request(token, read.HOST + PRIOR[1]).get("config") == config,
            "Live Hosting or rollback drifted before publishing")
    log("HOSTING_PROMOTION_ATTEMPT", version=version, rollback=PRIOR[1])
    result = host.post_host(token, host.CHANNEL + "/releases?" + urlencode({"versionName": version}), {})
    receipt, published = host.live_identity(result)
    require(published == version, "Unexpected published Hosting version")
    log("RELEASE_RETURNED", release=receipt, version=version, rollback=PRIOR[1])
    host.reconcile(token, PRIOR, receipt, version)
    for i in range(6):
        require(host.latest(token) == (receipt, version), "Hosting advanced during verification")
        try:
            if all(live_bytes(origin, path) == data for path, data in assets.items() for origin in ORIGINS):
                break
        except HTTPError:
            if i == 5:
                raise
        if i < 5:
            time.sleep(4)
    else:
        raise RuntimeError("Published files were not confirmed on both domains")
    require(host.latest(token) == (receipt, version), "Hosting changed after readback")
    log("PASS_LIVE_YOUTH_PROGRESS_1314", release=receipt, version=version,
        rollback=PRIOR[1], paths=sorted(PATHS), signedInAcceptance=False)


def selftest():
    import unittest
    from unittest.mock import patch

    class Cases(unittest.TestCase):
        def test_gate_pins_every_input_and_run_context(self):
            env = {"GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
                   "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                   "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                   "CONFIRM_PROJECT": PROJECT, "CONFIRM_TARGET": TARGET, "RELEASE_APPROVAL": APPROVAL,
                   "CONFIRM_HEAD": "a" * 40, "GITHUB_SHA": "a" * 40}
            guard(env)
            for key in env:
                with self.subTest(key=key), self.assertRaises(RuntimeError):
                    guard({**env, key: "wrong"})

        def test_overlay_preserves_every_other_path(self):
            assets = {p: ("candidate" + p).encode() for p in PATHS}
            before = dict.fromkeys((*PATHS, "/unrelated"), "0" * 64)
            after, uploads = overlay(before, assets)
            self.assertEqual(after["/unrelated"], before["/unrelated"])
            self.assertEqual(set(after), set(before))
            self.assertEqual(set(uploads), {after[p] for p in PATHS})
            self.assertEqual({gzip.decompress(blob) for blob in uploads.values()}, set(assets.values()))
            with self.assertRaises(RuntimeError):
                overlay(before, {**assets, "/unrelated": b"no"})

        def test_failed_read_only_gate_cannot_stage_or_write(self):
            with patch.object(sys.modules[__name__], "preflight", side_effect=RuntimeError("stop")) as gate, \
                    patch.object(host, "post_host") as write:
                with self.assertRaisesRegex(RuntimeError, "stop"):
                    release("fixture", {})
                gate.assert_called_once()
                write.assert_not_called()

    result = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(), "Offline checks failed")


def main():
    if sys.argv[1:] == ["selftest"]:
        return selftest()
    require(len(sys.argv) == 3 and sys.argv[1] in {"verify", "release"}, "Unknown release mode")
    assets = candidate(Path(sys.argv[2]))
    if sys.argv[1] == "verify":
        print("PASS_OFFLINE_YOUTH_PROGRESS_1314_THREE_ASSETS")
        return
    guard(os.environ)
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    try:
        require(token, "No existing protected identity token")
        release(token, assets)
    except Exception:
        log("STOP_NO_RETRY", note="Inspect live Hosting and rollback journal before any retry.")
        raise


if __name__ == "__main__":
    main()
