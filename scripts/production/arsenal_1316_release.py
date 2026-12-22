"""Protected Hosting-only release for the exact Arsenal shared presentation assets."""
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
WORKFLOW = ".github/workflows/arsenal-1316-release.yml"
TARGET = "d1e13e753824b36827f4fcdf67e5e19052626af9"
APPROVAL = "APPROVE_ARSENAL_1316_HOSTING"
PRIOR = ("1797923607116000", "sites/sandman-main/versions/8f58bf0dfe060534")
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    "/athletes/arsenal/arsenal.html": ("47af22bda4b0438c316a324dac8250a1debfa266", "474855a549731ba6d6232407f84c67248641fd7a"),
    "/athletes/arsenal/mini-arsenal.html": ("2780ffbb2d6b280325b7d7d3c6f80a00d0afa195", "c5c786e4ed165bceae331eddfb36798162f66b33"),
    "/athletes/arsenal/mini-arsenal.css": ("7ade4287bc73db7df74117548e7430b2bf6765d9", "6c29fa96b0921014c6f4ba3729df7b5d9211dbfb"),
    "/athletes/arsenal/arsenal.css": ("9bb0d01765eedd64df47e6fe71f16c916b206368", "096806046fbba787ef7943ebe505535378c29d57"),
    "/athletes/arsenal/mini-arsenal.app.js": ("97e22e768ff07f57d0ad47a20ca7d6d45c4d6ecb", "e423a014b452f28f0489a2bc415c036d958b4f07"),
}
JOURNAL = Path("arsenal-1316-release.jsonl")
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
    require(head == TARGET, "Wrong pinned Arsenal source")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the reviewed Arsenal presentation files")
    return assets


def live_bytes(origin, path):
    require(origin in ORIGINS and path in PATHS, "Unapproved asset read")
    url = origin + path + "?" + urlencode({"arsenal1316": time.time_ns()})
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
            "Expected exactly five existing files to change")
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
    log("PASS_LIVE_ARSENAL_1316", release=receipt, version=version,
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
        print("PASS_OFFLINE_ARSENAL_1316_FIVE_ASSETS")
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
