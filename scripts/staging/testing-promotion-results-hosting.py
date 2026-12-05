#!/usr/bin/env python3
"""Publish only one reviewed Coach asset to isolated staging, then let acceptance test it."""
from pathlib import Path
import json
import os
import re
import runpy
import sys
import time
import urllib.error
import urllib.parse

ASSET = "/coaches/testing/results-live.js"
BEFORE = "cb902815d232b811c1dfb20f0f9aed11060748e60780d1fdbd7dce67bb11e0de"
AFTER = "2dbe7800fefc360aa206f8ee1d16e5301d343ed4ba7cb125a14e8d5f28b97afa"
ROOT = Path(__file__).resolve().parents[2]
SITE = "sandman-combat-staging"
REPO = "raulsandoval81-maker/SandmanSystem"
RESULTS_APPROVAL = "APPROVE_TESTING_PROMOTION_BROWSER_AND_RESULTS_HOSTING"
CEREMONY_APPROVAL = "APPROVE_TESTING_PROMOTION_BROWSER_AND_CEREMONY_ROSTER"
if os.environ.get("FIXTURE_APPROVAL") == CEREMONY_APPROVAL:
    ASSET = "/coaches/ceremonies/index.html"
    BEFORE = "ec1efd195cb7de9e35b903e3bc8a69b7e912aced6d78e11cdf6528c1ceb2709e"
    AFTER = "514094d1ef7be04a77f354d83a06c2614a35ad57b55d96b79ee78402a0ca444a"
    APPROVAL = CEREMONY_APPROVAL
else:
    APPROVAL = RESULTS_APPROVAL

def main():
    api_helpers = runpy.run_path(str(Path(__file__).with_name("testing-promotion-ceremony-hosting.py")))
    api, active, files, public, overlay, read, res, sha, require = (
        api_helpers[k] for k in ("api", "active", "files", "public", "overlay", "read", "res", "sha", "require")
    )
    source = os.environ.get("GITHUB_SHA", "")
    require(re.fullmatch(r"[a-f0-9]{40}", source) and os.environ.get("RESULTS_EXACT_SHA") == source,
            "Staging publish does not match the exact reviewed merge")
    require(os.environ.get("GITHUB_REPOSITORY") == REPO
            and os.environ.get("GITHUB_REF") == "refs/heads/main"
            and os.environ.get("GITHUB_WORKFLOW_REF") == REPO + "/.github/workflows/staging-exact-sha-release.yml@refs/heads/main"
            and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
            and os.environ.get("GITHUB_RUN_ATTEMPT") == "1"
            and os.environ.get("SANDMAN_STAGING_ACK") == SITE
            and os.environ.get("FIXTURE_APPROVAL") == APPROVAL
            and os.environ.get("AVATAR_MODE") == "deploy", "Wrong protected staging context")
    data = (ROOT / "public" / ASSET.lstrip("/")).read_bytes()
    require(sha(data) == AFTER, "Reviewed single-file checksum mismatch")
    token = os.environ.get("SANDMAN_STAGING_ACCESS_TOKEN", "")
    require(token and not any(c.isspace() for c in token), "Missing staging credentials")

    old_release, old_version = active(token)
    marker = json.loads(public("/staging-environment.json", old_version))
    require(marker.get("projectId") == SITE and marker.get("environment") == "staging"
            and marker.get("syntheticDataOnly") is True, "Target not verified as isolated staging")
    old = api(token, "GET", old_version)
    require(old.get("status") == "FINALIZED" and isinstance(old.get("config"), dict),
            "Missing finalized Hosting baseline or config")
    manifest = files(token, old_version)
    require(len(manifest) == int(old.get("fileCount", 0)) and len(manifest) > 100 and ASSET in manifest,
            "Incomplete staging file inventory")
    prior = sha(public(ASSET, old_version))
    require(prior in (BEFORE, AFTER) and active(token) == (old_release, old_version),
            "Staging changed from the reviewed baseline; stopped before publishing")
    receipt = dict(project=SITE, source=source, rollbackRelease=old_release, rollbackVersion=old_version,
                   path=ASSET, priorSha256=prior, proposedSha256=AFTER, released=False, verified=False)
    out = Path("testing-promotion-results-hosting.json")
    def save():
        out.write_text(json.dumps(receipt, indent=2) + "\n")
    save()
    print("Recorded staging rollback version: " + old_version, flush=True)
    if prior == AFTER:
        receipt.update(verified=True, alreadyServed=True)
        save()
        print("Reviewed asset already served; skipping publish.", flush=True)
        return
    expected, blobs = overlay(manifest, {ASSET: data})
    require(set(expected) == set(manifest) and [p for p in expected if expected[p] != manifest[p]] == [ASSET],
            "Expected exactly one changed asset")
    candidate = res(api(token, "POST", f"sites/{SITE}/versions", {"config": old["config"]})["name"], "versions")
    ordered = sorted(expected.items())
    needed = set()
    endpoint = "https://upload-firebasehosting.googleapis.com/upload/" + candidate + "/files"
    for start in range(0, len(ordered), 900):
        result = api(token, "POST", candidate + ":populateFiles", {"files": dict(ordered[start:start+900])})
        batch = set(result.get("uploadRequiredHashes", []))
        require(batch <= blobs.keys() and (not batch or result.get("uploadUrl") == endpoint),
                "Unexpected upload request; stopped before release")
        needed.update(batch)
    for digest in needed:
        read(endpoint + "/" + digest, "POST", blobs[digest], token, "application/octet-stream")
    packaged = api(token, "PATCH", candidate + "?updateMask=status", {"status": "FINALIZED"})
    require(packaged.get("status") == "FINALIZED" and packaged.get("config") == old["config"]
            and files(token, candidate) == expected and active(token) == (old_release, old_version),
            "Staging drift or unrelated changes; stopped before release")
    receipt.update(candidateVersion=candidate, releaseAttempted=True)
    save()
    released = api(token, "POST", f"sites/{SITE}/releases?" + urllib.parse.urlencode({"versionName": candidate}), {})
    name = res(released["name"], "releases")
    receipt.update(released=True, newRelease=name)
    save()
    require(active(token) == (name, candidate), "Release state unverified; do not retry")
    for delay in (0, 3, 7):
        if delay:
            time.sleep(delay)
        if sha(public(ASSET, candidate)) == AFTER:
            receipt.update(verified=True)
            save()
            print("Verified only the reviewed asset was published to staging: " + ASSET, flush=True)
            return
    raise ValueError("Release was created; public asset is not verified. Do not retry.")

if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as error:
        sys.exit(f"STOP: Hosting HTTP {error.code}. Check the rollback receipt before any retry.")
    except (ValueError, KeyError, urllib.error.URLError) as error:
        sys.exit("STOP: " + str(error))
