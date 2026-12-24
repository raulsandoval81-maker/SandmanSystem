"""Protected Hosting-only release for Member attention #1366 and IQ age gate (15 files)."""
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
WORKFLOW = ".github/workflows/competition-disciplines-production.yml"
RELEASE_ID = "member-attention-1366"
TARGET = "c2955b5ea2645fee87caf2f5f8e2c2a1739c0d9c"
APPROVAL = "APPROVE_MEMBER_ATTENTION_1366_PRODUCTION"
PRIOR = ("1798072400427000", "sites/sandman-main/versions/a9ae75a6ec02f297")
PRIOR_MANIFEST = "150b37a47fe3fc635527cc2a9a109ab944e41019912ce10c41c8aa8342781c8c"
PRIOR_CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
PRIOR_COUNT = 3192
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    "/assets/js/athlete-attention.js": (None, "3f3638458b6bc381e656dcc7fd7341ad45527732"),
    "/assets/js/athlete-nav.js": ("338956a2827ddd62792297fa1c89c756898a8bb7", "cf135fc5fec41375577207a552d04061d60cce96"),
    "/assets/js/combat-iq/access-policy.js": ("0e0ecca25f15d75f902fe069feb892878b56d279", "2d96139ef74c19fcedd7959b07cb0536095862c7"),
    "/assets/js/member-attention-badges.js": (None, "a26ebe8424a9313fc3f00d9b892ebf25faaf27f6"),
    "/assets/js/member-attention-policy.js": (None, "1fb9276c6c58e449d39447464d922c6ab4bbb7a8"),
    "/assets/js/parent-attention.js": (None, "9c6e8542db38221a3e306f695755f92a9d5f878b"),
    "/assets/js/parent-nav.js": ("3a898dc72782a2220ee2faa47f8352c4c076cf13", "f8a635b3f6cf24d115541c8eceecbd6dfbe9a1f2"),
    "/athletes/hub/full-hub.html": ("889358c1ea8e3a85728407a5e191f4b6b9fc23ab", "02e9a8e1304f9f3742fcf51fd4c2919b57073899"),
    "/athletes/hub/mini-hub.html": ("6524968920d76ee7e4886302f19993a5a2d5bcd9", "9a0a11a816d665c4555fdbbcab7cff008d7b097e"),
    "/communications/athlete/announcements-feed.js": ("a08cc0c37a479227de20895103f1dd354944ecd6", "a3690a4d227b3183b8db254a85ae5771ee4a0d9c"),
    "/parent/index.html": ("8c74a6cbeb14bdfae5cdd2f6e8be7f3bd75b79da", "ff71b26f5e568b806c1bbdb7ff9a700806309f84"),
    "/parent/messages/conversations.js": (None, "eff4fad67fce048e5427e97a0875d788c9f80a03"),
    "/parent/messages/index.html": ("05a8d49d564a8af423c2e48d164a9993128898d8", "f8788dcaf52a49dc83b1123c90e96e1633558a9b"),
    "/parent/parent.css": ("f25a23fdd61c39a427589cacc8a2f6fa9a3d9928", "b72bb8a496d2459e6c1243e214e0256acfb17010"),
    "/parent/updates/updates.js": ("9ceb38ca4640e7adad9c4087ff0e5602ff292ac8", "3d816a4f8f17030960fadf141a294097c3e4852b"),
}
DEPENDENCIES = {
    "/assets/js/firebase-init-para.js": "8a8380ebf9903953e8d3fb402e1c40504971e93b",
    "/assets/js/f8-strength-honor-access.js": "507e3008406d1cf08c717cdd74026735aa0ef631",
    "/assets/js/athlete-honor-card-context.js": "ec3c23e5ff863d2a7da6df9bfabcdd969e6418c4",
    "/assets/js/spartan-session-client.js": "1e3331eb6e0ef039877e4e130b841e8ab9562a72",
    "/assets/js/competition-events.js": "f7a89737dab83d06ce5dedaac1471b9fa9dd387c",
}
JOURNAL = Path("member-attention-1366-production.jsonl")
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
        "CONFIRM_PROJECT": PROJECT, "RELEASE_ID": RELEASE_ID, "RELEASE_APPROVAL": APPROVAL,
    }
    sha = env.get("GITHUB_SHA", "")
    require(re.fullmatch(r"[a-f0-9]{40}", sha) and sha == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k, v in values.items()), "Exact protected approval is required")


def candidate(root):
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == TARGET, "Wrong pinned Member attention source")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the reviewed #1366 files and authorized IQ policy")
    return assets


def live_bytes(origin, path):
    require(origin in ORIGINS and (path in PATHS or path in DEPENDENCIES), "Unapproved asset read")
    # Firebase serves directory index assets at their canonical trailing-slash URL.
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    url = origin + served_path + "?" + urlencode({"memberAttention1366": time.time_ns()})
    req = Request(url, headers={"Accept-Encoding": "identity", "Cache-Control": "no-cache"})
    with build_opener(read.NoRedirect()).open(req, timeout=35) as res:
        raw = res.read(CAP + 1)
        require(0 < len(raw) <= CAP, "Unexpected live asset size")
        return raw


def overlay(inventory, assets):
    require(set(assets) == set(PATHS), "Wrong change scope")
    require(all((path in inventory) == (baseline is not None) for path, (baseline, _) in PATHS.items()),
            "Expected exact existing and new asset scope")
    updated, uploads = dict(inventory), {}
    for path, data in assets.items():
        compressed = gzip.compress(data, compresslevel=9, mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[path] = digest
        uploads[digest] = compressed
    require(set(inventory) <= set(updated) and {path for path in updated if updated[path] != inventory.get(path)} == set(PATHS),
            "Expected exactly the 15 approved member assets to change")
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
    require(len(files) == PRIOR_COUNT and read.digest(files) == PRIOR_MANIFEST and read.digest(version["config"]) == PRIOR_CONFIG,
            "Live rollback inventory or configuration differs from verified Pass 1 receipt")
    require(all((path in files) == (baseline is not None) for path, (baseline, _) in PATHS.items()),
            "Rollback inventory does not match reviewed path existence")
    for path, (baseline, _) in PATHS.items():
        if baseline is not None:
            for origin in ORIGINS:
                actual = git_blob(live_bytes(origin, path))
                require(actual == baseline, "Live baseline drift: " + path + " " + origin + " actual=" + actual + " expected=" + baseline)
    for path, expected in DEPENDENCIES.items():
        require(path in files, "Required dependency missing from live Hosting: " + path)
        for origin in ORIGINS:
            require(git_blob(live_bytes(origin, path)) == expected, "Live dependency drift: " + path + " " + origin)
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
        except (HTTPError, RuntimeError):
            if i == 5:
                raise
        if i < 5:
            time.sleep(4)
    else:
        raise RuntimeError("Published files were not confirmed on both domains")
    require(host.latest(token) == (receipt, version), "Hosting changed after readback")
    log("PASS_LIVE_MEMBER_ATTENTION_1366", release=receipt, version=version,
        rollback=PRIOR[1], paths=sorted(PATHS), signedInAcceptance=False, functionsChanged=0, recordWrites=0)


def selftest():
    import unittest
    from unittest.mock import patch

    class Cases(unittest.TestCase):
        def test_gate_pins_every_input_and_run_context(self):
            env = {"GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
                   "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                   "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                   "CONFIRM_PROJECT": PROJECT, "RELEASE_ID": RELEASE_ID, "RELEASE_APPROVAL": APPROVAL,
                   "CONFIRM_HEAD": "a" * 40, "GITHUB_SHA": "a" * 40}
            guard(env)
            for key in env:
                with self.subTest(key=key), self.assertRaises(RuntimeError):
                    guard({**env, key: "wrong"})

        def test_overlay_preserves_every_other_path(self):
            assets = {p: ("candidate" + p).encode() for p in PATHS}
            before = dict.fromkeys((*[p for p, (baseline, _) in PATHS.items() if baseline is not None], "/unrelated"), "0" * 64)
            after, uploads = overlay(before, assets)
            self.assertEqual(after["/unrelated"], before["/unrelated"])
            self.assertEqual(set(after), set(before) | set(PATHS))
            for p, (baseline, _) in PATHS.items():
                mismatched = dict(before)
                if baseline is None:
                    mismatched[p] = "0" * 64
                else:
                    mismatched.pop(p)
                with self.assertRaises(RuntimeError):
                    overlay(mismatched, assets)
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
    if sys.argv[1:] == ["guard-only"]:
        guard(os.environ)
        print("PASS_EXACT_HOME_RELEASE_GUARD")
        return
    require(len(sys.argv) == 3 and sys.argv[1] in {"verify", "release"}, "Unknown release mode")
    assets = candidate(Path(sys.argv[2]))
    if sys.argv[1] == "verify":
        print("PASS_OFFLINE_MEMBER_ATTENTION_1366_15_ASSETS")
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
