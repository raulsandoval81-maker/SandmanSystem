"""Protected Hosting-only release for exact Youth Arsenal and My Progress #1309/#1310 assets."""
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
WORKFLOW = ".github/workflows/youth-home-1309_1310-release.yml"
TARGET = "66faa896b007fa04800d15e2b1baf22ce043d5c0"
APPROVAL = "APPROVE_YOUTH_HOME_1309_1310_HOSTING"
PRIOR = ("1797920984641000", "sites/sandman-main/versions/9f5f1e7b35fbc377")
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    "/athletes/arsenal/mini-arsenal.html": ("1aed1659d8a20a9d8298e142f1fd65d991fefb43", "2780ffbb2d6b280325b7d7d3c6f80a00d0afa195"),
    "/athletes/arsenal/mini-arsenal.css": ("0fb3f067dc7b9286d36d44ecdd683f1fefefb99f", "7ade4287bc73db7df74117548e7430b2bf6765d9"),
    "/athletes/arsenal/mini-arsenal.app.js": ("3136a35b113afed98fd6733a7707814379996810", "97e22e768ff07f57d0ad47a20ca7d6d45c4d6ecb"),
    "/assets/js/athlete-shadow-route.js": ("1f4df129bcf6fe4e5eacfcb1d40744f454a5abd8", "a647c0515a95329f34eb8eb4b648517d8522a532"),
    "/assets/js/athlete-nav.js": ("63d6ec288f4275f5382127b831b0fb3bf017a052", "338956a2827ddd62792297fa1c89c756898a8bb7"),
    "/athletes/profile/mini-profile.html": ("c7f130e2941758e122bac71ee3ce2d412682eedd", "192d0533328846fdb833e2fc6ad476a9412b3b6b"),
    "/athletes/profile/mini-profile.css": ("1cbe9462b61ff269748a2bd84695595fab0f6a72", "c3af2066a912eb2250cce001d5277dff8a8b2fc6"),
    "/athletes/profile/mini-profile.js": ("65ba4219a7680db3916602aacd9845a820ca6ba1", "a1da8af86feadc8ff1ac8f385168ed320e9d3f0d"),
    "/athletes/profile/road2champion-skills.js": ("dc6a5ac2768c7000987a7c654282244ca49d4e56", "c62c8272a236b15760e3641b4a2202484be518de"),
    "/athletes/profile/youth-progress-display.js": (None, "2d2cdf27d477dc2a716922b1fcf45525f5986aac"),
}
READ_ONLY_DEPS = {
    "/assets/js/athlete-profile-read.js": "38e450dca41f4ec9dee7387e23a65086123c5981",
    "/assets/js/athlete-collection-belt-art.js": "402b7219dbe7bcffb3519f14faeb2ca1c7176592",
    "/assets/js/athlete-rank-portrait.js": "2a0a4a796373bcf290f33298d0c91893ff3db944",
    "/assets/js/athlete-cleanup-copy.js": "53af0062a222832b5ef66362ebbc0673392f548c",
    "/athletes/profile/profile-core.js": "6100e48917e917bf27e14fb9f4dfddb087111878",
    "/athletes/profile/sport-banners.js": "85da5eda64496c6beb2ac68d41eff849be715f8d",
    "/athletes/profile/earned-collections.js": "940fffc285cd0bb2237abf791000568aaba86a82",
    "/athletes/profile/development-progress.js": "8b4a36182adc458efbaa503c139be9a4ecc77e17",
    "/assets/js/discipline-policy.js": "7e765ffaf08857234b65566f811676d78cd4d9f3",
    "/assets/js/road2champion-progression.js": "9e41eae755a7e3db7fff4ba84bf4f37fece6ead9",
    "/assets/img/pillars/arsenal-combat-panel-v1.png": "82427b9189463cdc89428083ddee4e2a95cc8423",
    "/assets/img/pillars/arsenal-strength-panel-v1.png": "90b8efc9eb6b975a4e68d97dbb2d57e65cbdb23b",
    "/assets/img/pillars/arsenal-honor-panel-v1.png": "3611194ea2c12a427c49d8759d4c705e500a00f9",
}
JOURNAL = Path("youth-home-1309_1310-release.jsonl")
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
    require(head == TARGET, "Wrong pinned Youth Home Base source")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the reviewed #1309_1310 files")
    return assets


def live_bytes(origin, path):
    require(origin in ORIGINS and (path in PATHS or path in READ_ONLY_DEPS), "Unapproved asset read")
    url = origin + path + "?" + urlencode({"youthHome1309_1310": time.time_ns()})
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
            "Expected exactly the ten approved Youth assets to change")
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
    require(all((path in files) == (baseline is not None) for path, (baseline, _) in PATHS.items()),
            "Rollback inventory does not match reviewed path existence")
    for path, (baseline, _) in PATHS.items():
        if baseline is not None:
            for origin in ORIGINS:
                require(git_blob(live_bytes(origin, path)) == baseline, "Live baseline drift: " + path)
    require(set(READ_ONLY_DEPS) <= set(files), "A required existing dependency is missing")
    for path, baseline in READ_ONLY_DEPS.items():
        for origin in ORIGINS:
            require(git_blob(live_bytes(origin, path)) == baseline, "Live dependency drift: " + path)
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
    log("PASS_LIVE_YOUTH_HOME_1309_1310", release=receipt, version=version,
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
    require(len(sys.argv) == 3 and sys.argv[1] in {"verify", "release"}, "Unknown release mode")
    assets = candidate(Path(sys.argv[2]))
    if sys.argv[1] == "verify":
        print("PASS_OFFLINE_YOUTH_HOME_1309_1310_TEN_ASSETS")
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
