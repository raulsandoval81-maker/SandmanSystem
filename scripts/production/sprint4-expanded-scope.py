"""Extend the immutable Sprint 4 baseline by exactly two reviewed Hosting dependencies.
Offline only: this module never accesses Google APIs or authorizes deployment.
"""
import importlib
import io
import json
from pathlib import Path
import sys
import zipfile

baseline = importlib.import_module("sprint4-preflight")
require = baseline.require
BASELINE_RUN = 46506639790
BASELINE_ARTIFACT = 15420971987
BASELINE_SHA = "ac0494ede018a3b2ff7658d719fcab99b4d71b7e35d7bb3b06dea2d0b1d5096e"
ADDITIONS = {
    "public/assets/js/athlete-self-context.js":
        "db9622c4b18d15a94f19ac628514b50e599740b35a1ecf37ba4e8501e83d6c7a",
    "public/assets/js/immutable-lane-archive.js":
        "3d0dab09d084a4ac35d01d81f84e083cd5b20a1f37a49da8153defeaa0e679ff",
}


def expand(record, assets, inherited):
    require(record["status"] == "PASS_READ_ONLY_BASELINE"
            and record["deploymentAuthorized"] is False
            and record["project"] == baseline.cloud.PROJECT
            and record["site"] == baseline.cloud.SITE,
            "Production baseline not qualified")
    require(record["hostingAssets"] == assets
            and record["inheritedHostingDependencies"] == inherited
            and len(assets) == 15 and len(inherited) == 17,
            "Original Hosting scope differs")
    require(set(record["callableSource"]) == baseline.TARGETS
            and len(record["callableSource"]) == 7,
            "Callable scope differs")
    overlay, remaining = dict(assets), dict(inherited)
    for path, digest in ADDITIONS.items():
        served = path.removeprefix("public")
        require(served not in overlay and remaining.get(path) == digest,
                "Dependency was not inherited at the approved fingerprint: " + path)
        require(baseline.cloud.digest(baseline.git("show", baseline.SPARTAN + ":" + path)) == digest,
                "Pinned dependency bytes differ: " + path)
        overlay[served] = {"sha": baseline.SPARTAN, "sha256": digest}
        del remaining[path]
    require(len(overlay) == 17 and len(remaining) == 15,
            "Expanded Hosting scope differs")
    return {
        "status": "PASS_OFFLINE_EXPANDED_SCOPE",
        "deploymentAuthorized": False,
        "project": record["project"],
        "site": record["site"],
        "baselineRun": BASELINE_RUN,
        "baselineArtifact": BASELINE_ARTIFACT,
        "baselineArtifactSha256": BASELINE_SHA,
        "stagingEvidence": record["stagingEvidence"],
        "callableSource": record["callableSource"],
        "hostingAssets": overlay,
        "inheritedHostingDependencies": remaining,
        "addedHostingPaths": sorted(path.removeprefix("public") for path in ADDITIONS),
        "productionChecksPending": [
            "fresh rollback hashes for both added Hosting paths",
            "live baseline and dependency drift reconciliation",
            "production Rules emulator acceptance",
            "deployment permissions and rollback archive retrieval",
            "protected production approval",
        ],
    }


def prepare(blob):
    require(baseline.cloud.digest(blob) == BASELINE_SHA, "Production artifact digest differs")
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        names = archive.namelist()
        receipts = [name for name in names if name.rsplit("/", 1)[-1] == "receipt.json"]
        rules = [name for name in names if name.rsplit("/", 1)[-1] == "rollback.firestore.rules"]
        require(len(receipts) == len(rules) == 1, "Unexpected baseline artifact contents")
        record = json.loads(archive.read(receipts[0]))
        require(baseline.cloud.digest(archive.read(rules[0])) ==
                record["firestore"]["baselineSha256"], "Baseline Rules bytes differ")
    return expand(record, *baseline.source_scope())


if __name__ == "__main__":
    require(len(sys.argv) == 2, "Expected exactly one immutable baseline ZIP")
    print(json.dumps(prepare(Path(sys.argv[1]).read_bytes()), indent=2, sort_keys=True))
