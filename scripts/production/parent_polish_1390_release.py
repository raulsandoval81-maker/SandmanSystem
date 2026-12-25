"""Protected four-file #1390 Parent presentation Hosting overlay."""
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
WORKFLOW = ".github/workflows/parent-polish-1390-production.yml"
RELEASE_ID = "parent-polish-1390"
TARGET = "fc67803aebd1f3f3568d1afd81d4f87714ac7018"
APPROVAL = "APPROVE_PARENT_POLISH_1390_PRODUCTION"
PRIOR_VERSION = "sites/sandman-main/versions/2f0d1698bb008ddf"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {
    "/parent/system/handouts/how-the-system-works.html": ("0b3a65517c656027e3f53ee96644c587927aedf6", "36fd83858561ddecae3093d642566283a4312423"),
    "/parent/updates/index.html": ("c79c18bb60f92622d189bf8689b5e46889672041", "97370e96122e3f2673796a91698b102ee2aa1f16"),
    "/parent/updates/updates.js": ("61f2affff9e2fb5554f4a8ddc1c03d9ee49f68c5", "e6b88dabd00f59647cabc33737c079bf7366559d"),
    "/assets/css/pillars.css": ("5f5075638a4529ebe9e2c0e97232ae80f6dc23c0", "525672b3f5dc89e7597a79fb1b15bf4545377168"),
}
JOURNAL = Path("parent-polish-1390-production.jsonl")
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
    require(head == TARGET, "Wrong pinned #1390 source")
    assets = {path: (root / "public" / path.lstrip("/")).read_bytes() for path in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == PATHS[path][1] for path, raw in assets.items()),
            "Candidate bytes differ from the four approved #1390 files")
    return assets


def live_bytes(origin, path):
    require(origin in ORIGINS and path in PATHS, "Unapproved asset read")
    # Firebase serves directory index assets at their canonical trailing-slash URL.
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    url = origin + served_path + "?" + urlencode({"parentPolish1390": time.time_ns()})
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
            "Expected exactly four approved #1390 assets to change")
    return updated, uploads


def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            actual=git_blob(live_bytes(origin,path))
            require(actual==baseline,"Live baseline drift: "+path+" "+origin+" actual="+actual+" expected="+baseline)
    print("PASS_PUBLIC_PREVIOUS_8",flush=True)


def preflight(token):
    read.project_identity(token)
    prior=host.latest(token)
    require(prior[1]==PRIOR_VERSION, "Live Hosting version differs from verified #1388")
    need={"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted=read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(need))
    require(need<=set(granted.get("permissions",[])), "Existing release identity lacks Hosting permissions")
    version=read.request(token,read.HOST+PRIOR_VERSION)
    require(version.get("name")==PRIOR_VERSION and version.get("status")=="FINALIZED" and isinstance(version.get("config"),dict),"Rollback version not finalized or readable")
    files=host.inventory(token,PRIOR_VERSION)
    require(len(files)>500 and set(PATHS)<=set(files),"Rollback inventory incomplete")
    if version.get("fileCount") is not None:
        require(len(files)==int(version["fileCount"]),"Rollback inventory count differs")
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


def release(token, assets):
    prior, config, inventory = preflight(token)
    target, uploads = overlay(inventory, assets)
    log("ROLLBACK_VERIFIED", release=prior[0], rollback=PRIOR_VERSION,
        inventory=read.digest(inventory), config=read.digest(config), paths=sorted(PATHS))
    version = stage(token, prior, config, target, uploads)
    require(host.latest(token) == prior and host.inventory(token, PRIOR_VERSION) == inventory
            and read.request(token, read.HOST + PRIOR_VERSION).get("config") == config,
            "Live Hosting or rollback drifted before publishing")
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
    log("PASS_LIVE_PARENT_POLISH_1390", release=receipt, version=version,
        rollback=PRIOR_VERSION, paths=sorted(PATHS), signedInAcceptance=False, functionsChanged=0, recordWrites=0)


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
    if sys.argv[1:] == ["verify-public"]:
        return verify_public_baseline()
    if sys.argv[1:] == ["selftest"]:
        return selftest()
    if sys.argv[1:] == ["guard-only"]:
        guard(os.environ)
        print("PASS_EXACT_PARENT_POLISH_1390_RELEASE_GUARD")
        return
    require(len(sys.argv) == 3 and sys.argv[1] in {"verify", "release"}, "Unknown release mode")
    assets = candidate(Path(sys.argv[2]))
    if sys.argv[1] == "verify":
        print("PASS_OFFLINE_PARENT_POLISH_1390_4_ASSETS")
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
