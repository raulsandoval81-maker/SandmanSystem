"""Register the cumulative Edge Case candidate for protected read-only preflight."""
import importlib.util
import json
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("protected_release", HERE / "pr622-staging-release.py")
protected = importlib.util.module_from_spec(spec)
spec.loader.exec_module(protected)

manifest = json.loads((HERE / "edge-case-v1-release.json").read_text())
SHA = "954962c6739a08932ae5e5c0ed56ed9842709674"
ACTION = "edge-case-v1-readonly-preflight"
ROOT = Path("pr614-candidate")
EVIDENCE = Path("edge-case-v1-preflight.json")
require = protected.require


def guard(env):
    inventory = protected.inventory
    for key, expected in {
        "GITHUB_REPOSITORY": inventory.REPO,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": inventory.WORKFLOW,
        "CONFIRM_PROJECT": protected.PROJECT,
        "CONFIRM_SHA": SHA,
        "REQUESTED_ACTION": ACTION,
    }.items():
        require(env.get(key) == expected, f"Unexpected {key}")


def offline():
    require(manifest["applicationSha"] == SHA and manifest["project"] == protected.PROJECT,
            "Unexpected release manifest identity")
    require(len(manifest["functions"]) == 14 and len(manifest["hostingAssets"]) == 10,
            "Unexpected release manifest size")
    require(protected.git(ROOT, "rev-parse", "HEAD") == SHA, "Candidate checkout SHA mismatch")
    require(not protected.git(ROOT, "status", "--porcelain"), "Candidate checkout modified")
    hashes = {}
    for path, expected in manifest["hostingAssets"].items():
        actual = protected.inventory.sha((ROOT / path).read_bytes())
        require(actual == expected, f"Changed Hosting asset: {path}")
        hashes[path] = actual
    for module in manifest["functions"].values():
        path = f"functions/src/{module}.ts"
        hashes[path] = protected.inventory.sha((ROOT / path).read_bytes())
    return hashes


def run_preflight():
    protected.SHA = SHA
    protected.ENTRY_POINTS = manifest["functions"]
    protected.ASSETS = tuple(path.removeprefix("public") for path in manifest["hostingAssets"])
    protected.offline = offline
    protected.bind_scope()
    result = protected.preflight.live(include_rules=False, output=EVIDENCE)
    if result == 0:
        digest = protected.inventory.sha(EVIDENCE.read_bytes())
        print(json.dumps({"applicationSha": SHA, "preflightSha256": digest}), flush=True)
    return result


if __name__ == "__main__":
    guard(os.environ)
    if sys.argv[1:] == ["--guard-only"]:
        sys.exit(0)
    if sys.argv[1:] == ["--offline"]:
        print(json.dumps(offline(), sort_keys=True))
    else:
        require(not sys.argv[1:], "Unexpected preflight arguments")
        sys.exit(run_preflight())
