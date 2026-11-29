"""Assemble a reviewed operator package from two immutable production receipts."""
import argparse
import importlib
import io
import json
from pathlib import Path
import sys
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "staging"))
gate = importlib.import_module("command-center-v1-production-release-gate")
preflight = gate.preflight
VERIFICATION_RUN = 46299564571
VERIFICATION_ARTIFACT = 15324904049
VERIFICATION_SHA = "216c5f5c73934dc6a4fb977631e344b5889768e4b24c3b90d058248b65540b3c"
OPERATOR = "raulsandoval81@gmail.com"
OPERATOR_PERMISSIONS = frozenset({
    "firebaserules.releases.update", "firebaserules.rulesets.create", "run.services.setIamPolicy",
})
VERIFICATION_FILE = "command-center-production-release-gate.json"


def require_verification(blob):
    gate.require(preflight.digest(blob) == VERIFICATION_SHA, "Verification artifact digest mismatch")
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        gate.require(archive.namelist() == [VERIFICATION_FILE], "Unexpected verification files")
        proof = json.loads(archive.read(VERIFICATION_FILE))
    inv = proof["functionInventory"]
    gate.require(proof["preflightRun"] == gate.RUN and proof["preflightArtifact"] == gate.ARTIFACT
                 and proof["founderVerificationFromPinnedPreflight"] is True
                 and proof["deploymentAuthorized"] is False
                 and inv["expectedCount"] == inv["liveCount"] == 129
                 and not any(inv[key] for key in ("added", "missing", "unresolvedFingerprintDrift"))
                 and all(row["matchesBaselineAfterEventFilterReordering"] is True for row in inv["changed"])
                 and proof["readOnlyChecks"] == dict.fromkeys(("inventory", "rollback", "permissions"), "CHECK_COMPLETED")
                 and set(proof["missingProjectPermissions"]) == OPERATOR_PERMISSIONS,
                 "Verification does not establish the approved operator split")


def prepare(baseline_blob, verification_blob, output):
    baseline = gate.load_contract(baseline_blob)
    require_verification(verification_blob)
    output.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(io.BytesIO(baseline_blob)) as archive:
        for name in ("candidate.firestore.rules", "rollback.firestore.rules"):
            (output / name).write_bytes(archive.read(name))
    for name, expected in baseline["hostingOverlayRawSha256"].items():
        content = preflight.git_source("public" + name)
        gate.require(preflight.digest(content) == expected, "Hosting overlay changed")
        target = output / "public" / name.lstrip("/")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    with (output / "operator-contract.json").open("w") as handle:
        json.dump({
            "status": "PREPARED_FOR_PROTECTED_RELEASE_REVIEW",
            "deploymentAuthorized": False,
            "project": preflight.PROJECT, "site": preflight.SITE,
            "sourceSha": preflight.SOURCE,
            "baselineRun": gate.RUN, "baselineArtifact": gate.ARTIFACT,
            "verificationRun": VERIFICATION_RUN, "verificationArtifact": VERIFICATION_ARTIFACT,
            "preserveFunctionCount": 129, "createOnly": list(preflight.FUNCTIONS),
            "expectedFinalFunctionCount": 132,
            "ownerOperator": OPERATOR,
            "ownerOperations": {
                "firestoreRelease": f"projects/{preflight.PROJECT}/releases/cloud.firestore",
                "cloudRunTransport": [f"projects/{preflight.PROJECT}/locations/us-central1/services/{f.lower()}"
                                      for f in preflight.FUNCTIONS],
                "permissions": sorted(OPERATOR_PERMISSIONS),
            },
            "firestore": baseline["firestore"], "hosting": baseline["hosting"],
            "hostingOverlayRawSha256": baseline["hostingOverlayRawSha256"],
        }, handle, indent=2, sort_keys=True)
        handle.write("\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("preflight", type=Path)
    parser.add_argument("verification", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    prepare(args.preflight.read_bytes(), args.verification.read_bytes(), args.output)
