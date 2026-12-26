"""Protected 17-file #1400 Portal Frame Hosting overlay."""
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
WORKFLOW = ".github/workflows/portal-frame-1400-production.yml"
RELEASE_ID = "portal-frame-1400"
TARGET = "7f6a975ff9bb88f993ece77426dd8f15517eb6eb"
APPROVAL = "APPROVE_PORTAL_FRAME_1400_17_FILES_PRODUCTION"
PRIOR_VERSION = "sites/sandman-main/versions/c528b1363f575896"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
# Protected run 51860539586. Confirm these pins against live before writing.
PRIOR = ("1798240159038000", PRIOR_VERSION)
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
TREE = "a30a976157bfe0a66d7aeffc2ff2d00c1d93341b"
# Preserve the live pre-#1012 page. Its planning module has never been
# part of this approved overlay. Neither path may enter the upload set.
CEREMONY = "/coaches/ceremonies/index.html"
PLANNER = "/coaches/ceremonies/ceremony-planning-state.js"
LIVE_CEREMONY = "a8ee77c0cf03933d7a589ad55e70ee969c02f692"
PATHS = {
    "/admin/gatekeeper/index.html": ('1161e80d9edd43937905a7ae54fa20878c9b0fbd', 'c4904240a0de50fbd552a8c4c2c7e528ad429b02'),
    "/admin/hub/dashboard.html": ('c7c239fcc549eef1bbe33d850ea8a78776052a23', '2a967f5dca16fac1c7380be6f9f4eb333f30da33'),
    "/admin/system/snapshot.html": ('e332d9952dd6b6460558b91cbf8fe7a9de124779', 'dc733cc388b67305079e4ca39bbf6413f118fad5'),
    "/assets/css/portal-frame.css": (None, 'de0666088f36b39670f6957f794f6dce1997bc8b'),
    "/assets/js/admin-nav.js": ('67cc9e9d74321ce26a685a5b28cf6faaf1cad3a8', '222f141d812e8d29badf66370712f04886ff1ca4'),
    "/assets/js/athlete-nav.js": ('cfd4253c449b6ed38163aa8251acf5b51ec5609e', '9ad75db0803cf37daad626d7628831d720c28f81'),
    "/assets/js/parent-nav.js": ('b4d7f90a18dfb89ded0d5783e436f1e90ff8f9e0', '792438c98e9c8d27ef1ed815ebbf1293ee003192'),
    "/assets/js/portal-frame.js": (None, '7025cc6fbb44da155e2dafc46ba3845d049b2757'),
    "/athletes/hub/full-hub.html": ('eb558c4841b378e1cf364d4dfa1fa8f0ee30fe79', '9517ff419f061fc3e35bcd2b0e81c8d3c1a53fb6'),
    "/athletes/hub/mini-hub.html": ('9a0a11a816d665c4555fdbbcab7cff008d7b097e', '180506c2cbb7a8613ef17e547ecb510bd8aa3c7d'),
    "/coaches/_ui/coach-shell.js": ('a07675b1dd2df31b47093aa11b3f3fa12945c6fc', '033d38efb505adc3ddb05020f1cc3dbb0261aa09'),
    "/coaches/ceremonies/certificates/generator.html": ('5717b1e9f1ce10ce8f7fac97ab1d24873206acc2', '30341e0cda45afc99aac7ef5a600936f4f354dfd'),
    "/coaches/management-notice/index.html": ('c0b993395b03700f5b16168970236141ca2ec471', '94365f1de51874f461a74c030d879ee68c063fb3'),
    "/communications/coach/coach-thread.html": ('6043a633f19a60e06606488cc02a266cab954bf3', '66ee20487942a09947116dac2b913c4401bda4fe'),
    "/management/hub/index.html": ('ac3c954f9095354d5cb5203e1ce19b4f7ac0902c', 'a690d7bc82899078d76705e7c90394ded7fdfb46'),
    "/management/shared/management-shell.js": ('1cbe43a40e7ac0358790b793ce4308ff020e8e09', '1cdb8a8fda927847412824354b52321b36cdaea3'),
    "/parent/index.html": ('100e65dcc8e1fc35e1d4152398c41d0b7d6620fe', '6b0b75bff9612cbc2c940ed46e7c39d2da0f06b6'),
}
JOURNAL = Path("portal-frame-1400-production.jsonl")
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
    else:
        require(not env.get("BASELINE_DIGEST"), "Preflight takes no digest")
    values = {
        "GITHUB_ACTOR": REPO.split("/")[0],
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
        "CONFIRM_PROJECT": PROJECT, "RELEASE_ID": RELEASE_ID, "RELEASE_APPROVAL": APPROVAL if mode == "release" else "CHECK_PORTAL_FRAME_1400_17_FILES",
    }
    sha = env.get("GITHUB_SHA", "")
    require(re.fullmatch(r"[a-f0-9]{40}", sha) and sha == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k, v in values.items()), "Exact protected approval is required")


def candidate(root):
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    require(head == TARGET, "Wrong pinned #1400 source")
    tree = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD^{tree}"], text=True).strip()
    require(tree == TREE, "App tree mismatch")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the 17 approved #1400 files")
    require(all(b"ceremony-planning-state.js" not in data for data in assets.values()),
            "Candidate requires the excluded planner")
    return assets


def live_bytes(origin, path, *, direct=False):
    require(origin in ORIGINS and (path in PATHS or path in (CEREMONY, PLANNER)), "Unapproved asset read")
    # Firebase serves directory index assets at their canonical trailing-slash URL.
    served_path = path.removesuffix("index.html") if not direct and path.endswith("/index.html") else path
    url = origin + served_path + "?" + urlencode({"portalFrame1400": time.time_ns()})
    req = Request(url, headers={"Accept-Encoding": "identity", "Cache-Control": "no-cache"})
    with build_opener(read.NoRedirect()).open(req, timeout=35) as res:
        raw = res.read(CAP + 1)
        require(0 < len(raw) <= CAP, "Unexpected live asset size")
        return raw


def verify_ceremony():
    for origin in ORIGINS:
        for direct in (False, True):
            require(git_blob(live_bytes(origin, CEREMONY, direct=direct)) == LIVE_CEREMONY,
                    f"Excluded ceremony page drift at {origin}, direct={direct}")
        try:
            live_bytes(origin, PLANNER)
        except HTTPError as error:
            if error.code == 404:
                continue
            raise
        raise RuntimeError(f"Unexpected ceremony planner at {origin}")


def preserve(inventory, result):
    require(CEREMONY in inventory and result.get(CEREMONY) == inventory[CEREMONY]
            and PLANNER not in inventory and PLANNER not in result,
            "Excluded ceremony inventory drift")


def overlay(inventory, assets):
    require(len(PATHS) == 17 and not {CEREMONY, PLANNER}.intersection(PATHS), "Unsafe release scope")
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
            "Expected exactly 17 approved #1400 assets to change")
    preserve(inventory, updated)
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


def github(path):
    req = Request(f"https://api.github.com/repos/{REPO}/{path}",
                  headers={"Authorization": "Bearer " + os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req, timeout=25) as response:
        return json.load(response)


BASE = "6b2cd3ed15d1cadf2eaede7f51841a486fea0ea5"
REVIEWED = "6875b244529f07eb437bc9e4d06f931c71ba0d89"


def current_main():
    require(github("git/ref/heads/main")["object"]["sha"] == os.environ["CONFIRM_HEAD"],
            "Main advanced after dispatch")


def provenance():
    current_main()
    merge = github("git/commits/" + TARGET)
    require(merge["sha"] == TARGET and merge["tree"]["sha"] == TREE
            and [p["sha"] for p in merge["parents"]] == [BASE, REVIEWED]
            and github("git/commits/" + REVIEWED)["tree"]["sha"] == TREE,
            "Merge provenance mismatch")
    run = github("actions/runs/51860539586")
    require(run["head_sha"] == BASE and run["conclusion"] == "success"
            and run["path"] == ".github/workflows/coach-home-1398-production.yml"
            and run["event"] == "workflow_dispatch" and run["head_branch"] == "main",
            "Coach release run mismatch")
    artifact = github("actions/artifacts/17878372372")
    require(artifact["workflow_run"]["id"] == run["id"] == 51860539586
            and artifact["digest"] == "sha256:e88a87cdaf8b0e65c61f8bc878b3298ceb5134a7de0541b80bf0b436bdcd0b18",
            "Coach journal mismatch")
    log("PROVENANCE_VERIFIED", main=os.environ["CONFIRM_HEAD"], source=TARGET,
        reviewed=REVIEWED, coachRun=run["id"], journalDigest=artifact["digest"])


def preflight(token):
    provenance()
    read.project_identity(token)
    prior=host.latest(token)
    require(prior == PRIOR, "Live release or version differs from run 51860539586")
    need={"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted=read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(need))
    require(need<=set(granted.get("permissions",[])), "Existing release identity lacks Hosting permissions")
    version=read.request(token,read.HOST+PRIOR_VERSION)
    require(version.get("name")==PRIOR_VERSION and version.get("status")=="FINALIZED" and isinstance(version.get("config"),dict),"Rollback version not finalized or readable")
    require(read.digest(version["config"]) == CONFIG, "Hosting configuration drift")
    files=host.inventory(token,PRIOR_VERSION)
    require(len(files)>500 and all((p in files) == bool(old) for p, (old, _) in PATHS.items()),"Rollback inventory incomplete")
    require(len(files) == int(version["fileCount"]),"Rollback inventory count differs")
    preserve(files, files)
    verify_ceremony()
    verify_public_baseline()
    log("PASS_15_PREVIOUS_AND_TWO_ABSENT_BOTH_ORIGINS")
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
    current_main()
    version = stage(token, prior, config, target, uploads)
    require(host.latest(token) == prior and host.inventory(token, PRIOR_VERSION) == inventory
            and read.request(token, read.HOST + PRIOR_VERSION).get("config") == config,
            "Live Hosting or rollback drifted before publishing")
    verify_ceremony()
    current_main()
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
    verify_ceremony()
    published_files = host.inventory(token, version)
    preserve(inventory, published_files)
    require(published_files == target and host.inventory(token, PRIOR_VERSION) == inventory
            and read.request(token, read.HOST + version)["config"] == config
            and host.latest(token) == (receipt, version), "Post-release inventory or configuration drift")
    log("PASS_LIVE_PORTAL_FRAME_1400", release=receipt, version=version,
        rollback=PRIOR_VERSION, paths=sorted(PATHS), preservedCeremony=LIVE_CEREMONY, plannerAbsent=True,
        signedInAcceptance=False, functionsChanged=0, recordWrites=0)


def selftest():
    import unittest
    from unittest.mock import patch

    class Cases(unittest.TestCase):
        def test_alias_and_absence(self):
            module = sys.modules[__name__]
            with patch.object(module, "build_opener") as opener:
                opener.return_value.open.return_value.__enter__.return_value.read.return_value = b"fixture"
                for origin in ORIGINS:
                    for path in PATHS:
                        live_bytes(origin, path)
                        url = opener.return_value.open.call_args.args[0].full_url
                        self.assertEqual(url.split("?")[0], origin + path.removesuffix("index.html"))
            with patch.object(module, "PATHS", {"/new": (None, "new")}), patch.object(module, "live_bytes") as fetch:
                fetch.side_effect = HTTPError("", 404, "", {}, None)
                verify_public_baseline()
                self.assertEqual(fetch.call_count, 2)
                fetch.side_effect = None
                fetch.return_value = b"unexpected"
                with self.assertRaisesRegex(RuntimeError, "baseline drift"):
                    verify_public_baseline()

        def test_excluded_inventory(self):
            self.assertEqual(len(PATHS), 17)
            self.assertFalse({CEREMONY, PLANNER}.intersection(PATHS))
            before = {CEREMONY: "a"*64}
            preserve(before, dict(before))
            for bad in ({}, {CEREMONY: "b"*64}, {**before, PLANNER: "c"*64}):
                with self.assertRaises(RuntimeError):
                    preserve(before, bad)
            with self.assertRaises(RuntimeError):
                preserve({}, {})

        def test_excluded_public_bytes_and_absence(self):
            module = sys.modules[__name__]
            missing = HTTPError("", 404, "", {}, None)
            good = [b"page", b"page", missing] * 2
            with patch.object(module, "LIVE_CEREMONY", git_blob(b"page")), patch.object(module, "live_bytes") as fetch:
                fetch.side_effect = good
                verify_ceremony()
                self.assertEqual(fetch.call_count, 6)
                for i in range(6):
                    bad = good.copy()
                    bad[i] = b"unexpected"
                    fetch.side_effect = bad
                    with self.assertRaises(RuntimeError):
                        verify_ceremony()

        def test_main_moved(self):
            with patch.dict(os.environ, CONFIRM_HEAD="a"*40), patch.object(
                sys.modules[__name__], "github", return_value={"object": {"sha": "b"*40}}
            ):
                with self.assertRaisesRegex(RuntimeError, "Main advanced"):
                    current_main()

        def test_gate_pins_every_input_and_run_context(self):
            env = {"GITHUB_ACTOR": "raulsandoval81-maker", "MODE": "release", "BASELINE_DIGEST": "a"*64,
                   "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
                   "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                   "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                   "CONFIRM_PROJECT": PROJECT, "RELEASE_ID": RELEASE_ID, "RELEASE_APPROVAL": APPROVAL,
                   "CONFIRM_HEAD": "a" * 40, "GITHUB_SHA": "a" * 40}
            guard(env)
            check = {**env, "MODE": "preflight", "RELEASE_APPROVAL": "CHECK_PORTAL_FRAME_1400_17_FILES", "BASELINE_DIGEST": ""}
            guard(check)
            with self.assertRaises(RuntimeError):
                guard({**check, "MODE": "release", "BASELINE_DIGEST": "0"*64})
            for key in env:
                with self.subTest(key=key), self.assertRaises(RuntimeError):
                    guard({**env, key: "wrong"})

        def test_overlay_preserves_every_other_path(self):
            assets = {p: ("candidate" + p).encode() for p in PATHS}
            before = dict.fromkeys((*[p for p, (baseline, _) in PATHS.items() if baseline is not None], CEREMONY, "/unrelated"), "0" * 64)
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
            before = {p: "0"*64 for p, (old, _) in PATHS.items() if old} | {CEREMONY: "1"*64}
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
            before = {p: "0"*64 for p, (old, _) in PATHS.items() if old} | {CEREMONY: "1"*64}
            assets = {p: p.encode() for p in PATHS}
            module = sys.modules[__name__]
            with (
                patch.object(module, "preflight", return_value=(PRIOR, {}, before)),
                patch.object(module, "current_main"),
                patch.object(module, "verify_ceremony"),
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
    if sys.argv[1:] == ["selftest"]:
        return selftest()
    if sys.argv[1:] == ["guard-only"]:
        guard(os.environ)
        print("PASS_EXACT_PORTAL_FRAME_1400_RELEASE_GUARD")
        return
    require(len(sys.argv) == 3 and sys.argv[1] in {"verify", "protected"}, "Unknown release mode")
    assets = candidate(Path(sys.argv[2]))
    if sys.argv[1] == "verify":
        print("PASS_OFFLINE_PORTAL_FRAME_1400_17_ASSETS")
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
