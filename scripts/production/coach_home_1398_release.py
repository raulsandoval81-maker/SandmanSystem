"""Protected six-file #1398 Coach Hosting overlay."""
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
WORKFLOW = ".github/workflows/coach-home-1398-production.yml"
RELEASE_ID = "coach-home-1398"
TARGET = "c1e5b71458ca680fc5d72b8bcef0cb319b4d15f8"
APPROVAL = "APPROVE_COACH_HOME_1398_PRODUCTION"
PRIOR_VERSION = "sites/sandman-main/versions/86c52b49116d73a1"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
# Protected run 51744030118. Confirm these pins against live before writing.
PRIOR = ("1798182277362000", PRIOR_VERSION)
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
TREE = "064d0960be5c7a3ba6baf05dfc1f0b52843d9892"
PATHS = {
    "/coaches/_ui/coach-shell.css": ('d3406842d3cbd48dc249d99b8e53003ac922dc2f', 'bd8f59ca69c60054b44558a62a4a3c77c349b7d5'),
    "/coaches/_ui/coach-shell.js": ('25fd6b6c1f9ecd8e940cc555d234062509241926', 'a07675b1dd2df31b47093aa11b3f3fa12945c6fc'),
    "/coaches/hub/Coach-Commitment-Hub-Poster.png": (None, '557ca4541182d5c6bdf899899215754086c17ba3'),
    "/coaches/hub/hub.css": ('843da926153f1dc0d9042be89ab0e3eb84f86402', '0f031961ec58fe620d0cc5028a3338b1e8930b04'),
    "/coaches/hub/index.html": ('39c0c5d23a4671f8e527f731ac35482f87ae9bdf', 'd733c5e620ba1dbaf2bb14b1c4dd0c87cefa0626'),
    "/coaches/hub/operation-counts.js": ('6e0109250441d3e6d573e2c3d37733cd37e499c1', '0c222428b6f9262fea2135bf0ef7f11c4e7bd140'),
}
JOURNAL = Path("coach-home-1398-production.jsonl")
CAP = 3_000_000
require = read.require


def log(stage, **data):
    line = json.dumps({"stage": stage, **data}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)


def git_blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()


def guard(env):
    mode = env.get("MODE")
    require(mode in ("preflight", "release"), "Unknown operation")
    if mode == "release":
        require(re.fullmatch("[0-9a-f]{64}", env.get("BASELINE_DIGEST", "")), "Missing preflight inventory")
    values = {
        "GITHUB_ACTOR": REPO.split("/")[0],
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "CONFIRM_PROJECT": PROJECT, "RELEASE_ID": RELEASE_ID, "RELEASE_APPROVAL": APPROVAL if mode == "release" else "CHECK_COACH_HOME_1398",
    }
    sha = env.get("GITHUB_SHA", "")
    require(re.fullmatch(r"[a-f0-9]{40}", sha) and sha == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k, v in values.items()), "Exact protected approval is required")


def candidate(root):
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == TARGET, "Wrong pinned #1398 source")
    tree = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD^{tree}"], text=True).strip()
    require(tree == TREE, "App tree mismatch")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the six approved #1398 files")
    return assets


def live_bytes(origin, path):
    require(origin in ORIGINS and path in PATHS, "Unapproved asset read")
    # Firebase serves directory index assets at their canonical trailing-slash URL.
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    url = origin + served_path + "?" + urlencode({"coachHome1398": time.time_ns()})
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
            "Expected exactly six approved #1398 assets to change")
    return updated, uploads


def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            try:
                actual = git_blob(live_bytes(origin, path))
            except HTTPError as error:
                if error.code == 404 and baseline is None:
                    continue
                raise
            require(actual == baseline, f"Live baseline drift {origin}{path} {actual}")
    print("PASS_FIVE_PREVIOUS_AND_ONE_ABSENT_BOTH_ORIGINS",flush=True)


def preflight(token):
    read.project_identity(token)
    prior=host.latest(token)
    require(prior == PRIOR, "Live release or version differs from run 51744030118")
    need={"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted=read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(need))
    require(need<=set(granted.get("permissions",[])), "Existing release identity lacks Hosting permissions")
    version=read.request(token,read.HOST+PRIOR_VERSION)
    require(version.get("name")==PRIOR_VERSION and version.get("status")=="FINALIZED" and isinstance(version.get("config"),dict),"Rollback version not finalized or readable")
    require(read.digest(version["config"]) == CONFIG, "Hosting configuration drift")
    files=host.inventory(token,PRIOR_VERSION)
    require(len(files)>500 and all((p in files) == bool(old) for p, (old, _) in PATHS.items()),"Rollback inventory incomplete")
    require(len(files) == int(version["fileCount"]),"Rollback inventory count differs")
    verify_public_baseline()
    require(host.latest(token)==prior,"Hosting changed during baseline verification")
    return prior,version["config"],files


def stage(token, prior, old_config, updated, uploads):
    require(host.latest(token) == prior, "Hosting changed before staging")
    version = host.post_host(token, host.SITE + "/versions", {"config": old_config})["name"]
    require(host.VERSION_PATTERN.fullmatch(version) and version != PRIOR_VERSION, "Unexpected inactive version")
    log("INACTIVE_HOSTING_CANDIDATE", version=version, rollback=PRIOR_VERSION)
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


def release(token, assets, expected):
    prior, config, inventory = preflight(token)
    target, uploads = overlay(inventory, assets)
    log("ROLLBACK_VERIFIED", release=prior[0], rollback=PRIOR_VERSION,
        inventory=read.digest(inventory), config=read.digest(config), paths=sorted(PATHS))
    if expected is None:
        return
    require(read.digest(inventory) == expected, "Inventory differs from protected preflight")
    version = stage(token, prior, config, target, uploads)
    require(host.latest(token) == prior and host.inventory(token, PRIOR_VERSION) == inventory
            and read.request(token, read.HOST + PRIOR_VERSION).get("config") == config,
            "Live Hosting or rollback drifted before publishing")
    require(host.latest(token) == PRIOR, "Release changed during rollback check")
    log("HOSTING_PROMOTION_ATTEMPT", version=version, rollback=PRIOR_VERSION)
    result = host.post_host(token, host.CHANNEL + "/releases?" + urlencode({"versionName": version}), {})
    receipt, published = host.live_identity(result)
    require(published == version, "Unexpected published Hosting version")
    log("RELEASE_RETURNED", release=receipt, version=version, rollback=PRIOR_VERSION)
    host.reconcile(token, prior, receipt, version)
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
    log("PASS_LIVE_COACH_HOME_1398", release=receipt, version=version,
        rollback=PRIOR_VERSION, paths=sorted(PATHS), signedInAcceptance=False, functionsChanged=0, recordWrites=0)


def selftest():
    import unittest
    from unittest.mock import patch

    class Cases(unittest.TestCase):
        def test_gate_pins_every_input_and_run_context(self):
            env = {"GITHUB_ACTOR": "raulsandoval81-maker", "MODE": "release", "BASELINE_DIGEST": "a"*64,
                   "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
                   "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                   "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                   "CONFIRM_PROJECT": PROJECT, "RELEASE_ID": RELEASE_ID, "RELEASE_APPROVAL": APPROVAL,
                   "CONFIRM_HEAD": "a" * 40, "GITHUB_SHA": "a" * 40}
            guard(env)
            check = {**env, "MODE": "preflight", "RELEASE_APPROVAL": "CHECK_COACH_HOME_1398", "BASELINE_DIGEST": ""}
            guard(check)
            with self.assertRaises(RuntimeError):
                guard({**check, "MODE": "release", "BASELINE_DIGEST": "0"*64})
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

        def test_readonly_and_digest_mismatch_never_stage(self):
            before = {p: "0"*64 for p, (old, _) in PATHS.items() if old}
            assets = {p: p.encode() for p in PATHS}
            module = sys.modules[__name__]
            with patch.object(module, "preflight", return_value=(PRIOR, {}, before)), patch.object(module, "log"), patch.object(host, "post_host") as write:
                release("fixture", assets, None)
                with self.assertRaisesRegex(RuntimeError, "Inventory differs"):
                    release("fixture", assets, "0"*64)
                write.assert_not_called()

        def test_stale_release_blocks_staging(self):
            with patch.object(host, "latest", return_value=("other", PRIOR_VERSION)), patch.object(host, "post_host") as write:
                with self.assertRaisesRegex(RuntimeError, "before staging"):
                    stage("fixture", PRIOR, {}, {}, {})
                write.assert_not_called()

        def test_stage_rejects_unrelated_upload_and_inventory_drift(self):
            version = host.SITE + "/versions/fixture"
            final = {"name": version, "status": "FINALIZED", "config": {}}
            target = {"/unchanged": "0" * 64}
            for replies, reason in [
                ([{"name": version}, {"uploadRequiredHashes": ["unexpected"]}], "unrelated upload"),
                ([{"name": version}, {}, final], "Inactive candidate"),
            ]:
                with self.subTest(reason=reason), (
                    patch.object(host, "latest", return_value=PRIOR)
                ), patch.object(host, "post_host", side_effect=replies) as write, patch.object(
                    host, "inventory", return_value={}
                ), patch.object(host, "upload") as upload, patch.object(sys.modules[__name__], "log"):
                    with self.assertRaisesRegex(RuntimeError, reason):
                        stage("fixture", PRIOR, {}, target, {})
                    upload.assert_not_called()
                    self.assertFalse(any("/releases" in call.args[1] for call in write.call_args_list))

        def test_rollback_drift_after_stage_blocks_promotion(self):
            before = {p: "0"*64 for p, (old, _) in PATHS.items() if old}
            assets = {p: p.encode() for p in PATHS}
            module = sys.modules[__name__]
            with (
                patch.object(module, "preflight", return_value=(PRIOR, {}, before)),
                patch.object(module, "stage", return_value="inactive"),
                patch.object(module, "log"),
                patch.object(host, "latest", return_value=PRIOR),
                patch.object(host, "inventory", return_value={}),
                patch.object(host, "post_host") as write,
            ):
                with self.assertRaisesRegex(RuntimeError, "rollback drifted"):
                    release("fixture", assets, read.digest(before))
                write.assert_not_called()

        def test_failed_read_only_gate_cannot_stage_or_write(self):
            with patch.object(sys.modules[__name__], "preflight", side_effect=RuntimeError("stop")) as gate, \
                    patch.object(host, "post_host") as write:
                with self.assertRaisesRegex(RuntimeError, "stop"):
                    release("fixture", {}, "a"*64)
                gate.assert_called_once()
                write.assert_not_called()

    result = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(), "Offline checks failed")


def main():
    if sys.argv[1:] == ["verify-public"]:
        return verify_public_baseline()
    if sys.argv[1:] == ["selftest"]:
        return selftest()
    if sys.argv[1:] == ["guard-only"]:
        guard(os.environ)
        print("PASS_EXACT_COACH_HOME_1398_RELEASE_GUARD")
        return
    require(len(sys.argv) == 3 and sys.argv[1] in {"verify", "protected"}, "Unknown release mode")
    assets = candidate(Path(sys.argv[2]))
    if sys.argv[1] == "verify":
        print("PASS_OFFLINE_COACH_HOME_1398_6_ASSETS")
        return
    guard(os.environ)
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    try:
        require(token, "No existing protected identity token")
        release(token, assets, os.environ["BASELINE_DIGEST"] if os.environ["MODE"] == "release" else None)
    except Exception:
        log("STOP_NO_RETRY", note="Inspect live Hosting and rollback journal before any retry.")
        raise


if __name__ == "__main__":
    main()
