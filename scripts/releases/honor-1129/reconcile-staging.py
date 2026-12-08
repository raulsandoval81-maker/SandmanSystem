"""Build the Honor-only Rules overlay on either verified live audit source."""
import argparse
import json
import subprocess
from pathlib import Path

from qualify import MANIFEST, digest, require, split_rule_matches

RULESET = "projects/sandman-combat-staging/rulesets/b53fe042-e7b0-4b17-b3be-2986e96b0bb0"
BASELINE_SHA256 = "3eff260992afbe90d5973b50dba51eb51b8ed25370df67c4917fc3844b7df36f"
SOURCE_RUN = 48180512740
SOURCE_ARTIFACT = 16228335505


def prepare(repository, baseline, output, environment="staging"):
    if environment == "production":
        ruleset = "projects/sandmandashboard/rulesets/ec1d8209-4d35-4650-b0cb-e6f304d04216"
        baseline_hash = "d64698dfc0a9845c25fcb990d4cb262ba6184a7fe23e511e0d436b1d9e1bba22"
        source_run, source_artifact = 48183863371, 16229401622
    else:
        ruleset, baseline_hash = RULESET, BASELINE_SHA256
        source_run, source_artifact = SOURCE_RUN, SOURCE_ARTIFACT
    active = baseline.read_bytes()
    require(digest(active) == baseline_hash, f"{environment} audit Rules hash mismatch")
    rules = MANIFEST["rules"]
    candidate = subprocess.check_output([
        "git", "-C", repository, "show", f"{MANIFEST['applicationSha']}:{rules['path']}",
    ])
    require(digest(candidate) == rules["candidateSha256"], "Pinned Honor Rules changed")
    matches = rules["affectedMatches"]
    active_blocks, active_outside = split_rule_matches(active, matches)
    target_blocks, _ = split_rule_matches(candidate, matches)
    match = "/laneSubmissions/{athleteId}"
    old = active_blocks[match]
    source = target_blocks[match]
    helper_start = source.index(b"      // Athlete writes")
    helper_end = source.index(b"      allow get:", helper_start)
    helper = source[helper_start:helper_end]
    changes = [
        (b"      allow get:", helper),
        (b"            // The first document write", b"            && allowsAthleteLaneChanges(request.resource.data.keys())\n"),
        (b"            && preservesCoachOwnedConditioningAssignment()",
         b"            && allowsAthleteLaneChanges(request.resource.data.diff(resource.data).affectedKeys())\n"),
    ]
    updated = old
    for anchor, addition in changes:
        require(old.count(anchor) == 1 and source.count(addition) == 1, "Unreviewed Rules edit or anchor drift")
        updated = updated.replace(anchor, addition + anchor, 1)
    where = active.replace(old, updated, 1)
    after_blocks, after_outside = split_rule_matches(where, matches)
    require(active_outside == after_outside, "Permissions changed outside approved matches")
    require(after_blocks["/laneHistory/{docId}"] == active_blocks["/laneHistory/{docId}"],
            "Existing lane history containment changed")
    require(where.replace(updated, old, 1) == active, "Rollback did not recover exact Rules bytes")
    output.mkdir(parents=True, exist_ok=True)
    (output / "candidate.firestore.rules").write_bytes(where)
    (output / "rollback.firestore.rules").write_bytes(active)
    (output / f"{environment}-rules-reconciliation.json").write_text(json.dumps({
        "status": "OFFLINE_RECONCILED",
        "applicationSha": MANIFEST["applicationSha"],
        "sourceRun": source_run,
        "sourceArtifact": source_artifact,
        "rollbackRuleset": ruleset,
        "rollbackSha256": baseline_hash,
        "candidateSha256": digest(where),
    }, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("repository")
    parser.add_argument("baseline", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--environment", choices=("staging", "production"), default="staging")
    args = parser.parse_args()
    prepare(args.repository, args.baseline, args.output, args.environment)
