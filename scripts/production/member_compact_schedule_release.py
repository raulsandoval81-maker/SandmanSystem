"""Protected, six-file Parent and Teen Schedule presentation release."""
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
import parent_my_athlete_release as previous

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/competition-disciplines-production.yml"
RELEASE_ID = "member-compact-schedule"
TARGET = "63c9581198ddf1347414f9ef0d7a0a6b2d20986c"
APPROVAL = "APPROVE_MEMBER_COMPACT_SCHEDULE_PRODUCTION"
PRIOR = ("1798091068696000", "sites/sandman-main/versions/28fa69d0db5d88b1")
PREDECESSOR_MANIFEST = "0a0b21909d3c0e1da7664b7d0a1bbd66f6c3e0a08bcd28581a1469f34210f855"
PRIOR_CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
PRIOR_COUNT = 3197
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    '/parent/schedule/index.html': ('7cd5801297a1525bbdbc0a0c7bbc87a91022e96b', '75cc8d7bba32ce05c989b0066ab0907ecaa227ca'),
    '/parent/schedule/schedule.js': ('f0b31401dc16d759781ccc9db35f3e5236e7f0c8', 'e3447c8c4097214e69a703358752589813b50745'),
    '/communications/athlete/schedule.html': ('ee90758ed7adc75f21bf6bf05ea93afde2593d77', '25d886f12869e3be3c418331b191d41f6a37e899'),
    '/communications/athlete/schedule-feed.js': ('64c458ed70b6c402d779b045fe32fd06c9e73674', 'eea71796643f17ce81f68113a2547d96e4f03971'),
    '/assets/js/member-schedule-compact.js': (None, '3da4ee4fffc6ad383d2c8c465a50d9688e2f4d24'),
    '/assets/css/member-schedule-compact.css': (None, '21d785fb953d1255d363c907d4dc2af3bf2cc288'),
}
DEPENDENCIES = {
 "/parent/schedule/schedule.css": "e3f0e5542cfd474e74e893b585ceeac56470ebc8",
 "/parent/schedule/schedule-presentation.js": "b9b270772ba635b3d52a7e612272b19dcc01acbe",
 "/assets/js/competition-events.js": "f7a89737dab83d06ce5dedaac1471b9fa9dd387c",
 "/assets/js/location-schedule-live-state.js": "7133a1262f749f7c42aa52f728a78fc29421fdce",
 "/assets/css/competition-events.css": "4724d44a50e5c11919afb3b1308bfb2eb308c9a1",
}
JOURNAL = Path("member-compact-schedule-production.jsonl")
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
    require(head == TARGET, "Wrong pinned Parent and Teen Schedule source")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the six approved Parent and Teen Schedule files")
    return assets


def live_bytes(origin, path):
    require(origin in ORIGINS and (path in PATHS or path in DEPENDENCIES), "Unapproved asset read")
    # Firebase serves directory index assets at their canonical trailing-slash URL.
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    url = origin + served_path + "?" + urlencode({"memberCompactSchedule": time.time_ns()})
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
            "Expected exactly six approved Parent and Teen Schedule assets to change")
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
    # Re-derive the exact current inventory using the prior release’s verified
    # rollback manifest digest and three exact My Athlete bytes.
    predecessor_version = read.request(token, read.HOST + previous.PRIOR[1])
    predecessor = host.inventory(token, previous.PRIOR[1])
    require(predecessor_version.get("status") == "FINALIZED" and len(predecessor) == previous.PRIOR_COUNT
            and read.digest(predecessor) == PREDECESSOR_MANIFEST
            and read.digest(predecessor_version["config"]) == PRIOR_CONFIG,
            "Predecessor rollback evidence differs")
    prior_assets = {}
    for path, (_, expected) in previous.PATHS.items():
        for origin in ORIGINS:
            raw = previous.live_bytes(origin, path)
            require(previous.git_blob(raw) == expected, "Previous release readback drift: " + path + " " + origin)
            prior_assets[path] = raw
    expected_inventory, _ = previous.overlay(predecessor, prior_assets)
    require(len(files) == PRIOR_COUNT and files == expected_inventory
            and read.digest(version["config"]) == PRIOR_CONFIG,
            "Exact current rollback inventory or configuration differs from verified previous release")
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
    log("PASS_LIVE_MEMBER_COMPACT_SCHEDULE", release=receipt, version=version,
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
        print("PASS_EXACT_MEMBER_COMPACT_SCHEDULE_RELEASE_GUARD")
        return
    require(len(sys.argv) == 3 and sys.argv[1] in {"verify", "release"}, "Unknown release mode")
    assets = candidate(Path(sys.argv[2]))
    if sys.argv[1] == "verify":
        print("PASS_OFFLINE_MEMBER_COMPACT_SCHEDULE_6_ASSETS")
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
