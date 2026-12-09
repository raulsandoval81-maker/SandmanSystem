"""Qualify the immutable source and produce its exact Rules patch offline."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
MANIFEST = json.loads((HERE / "candidate.json").read_text())


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def digest(body):
    return hashlib.sha256(body).hexdigest()


def split_rule_matches(source, matches):
    bodies = {}
    outside = source
    for match in matches:
        header = f"    match {match} {{".encode()
        require(source.count(header) == 1, f"Missing or ambiguous Rules match: {match}")
        start = source.index(header)
        end = source.find(b"\n    }", start)
        require(end >= 0, f"Unterminated Rules match: {match}")
        block = source[start:end + len(b"\n    }")]
        bodies[match] = block
        outside = outside.replace(block, header + b"\n    }", 1)
    return bodies, outside


def reconcile_rules(baseline, candidate, active, matches):
    old_blocks, old_outside = split_rule_matches(baseline, matches)
    new_blocks, new_outside = split_rule_matches(candidate, matches)
    require(old_outside == new_outside, "Candidate changes Rules outside the approved matches")
    active_blocks, _ = split_rule_matches(active, matches)
    result = active
    for match in matches:
        require(active_blocks[match] == old_blocks[match], f"Active Rules match differs: {match}")
        result = result.replace(active_blocks[match], new_blocks[match], 1)
    restored = result
    for match in matches:
        restored = restored.replace(new_blocks[match], old_blocks[match], 1)
    require(restored == active, "Rules rollback did not recover the exact input")
    return result


def qualify(repo, output, active_rules=None):
    def git(*args):
        return subprocess.check_output(["git", "-C", repo, *args])

    base = MANIFEST["baseSha"]
    sha = MANIFEST["applicationSha"]
    require(git("rev-parse", sha).decode().strip() == sha, "Candidate SHA mismatch")
    changed = git("diff", "--name-only", base, sha).decode().splitlines()
    require(changed == MANIFEST["allowedChangedFiles"], "Candidate path scope drift")
    for path, expected in MANIFEST["hosting"].items():
        require(digest(git("show", f"{sha}:{path}")) == expected, f"Hosting source mismatch: {path}")

    rules = MANIFEST["rules"]
    path = rules["path"]
    before = git("show", f"{base}:{path}")
    after = git("show", f"{sha}:{path}")
    require(digest(before) == rules["baselineSha256"], "Repository Rules baseline mismatch")
    require(digest(after) == rules["candidateSha256"], "Repository Rules candidate mismatch")
    matches = rules["affectedMatches"]
    require(reconcile_rules(before, after, before, matches) == after, "Rules round trip mismatch")
    reconciled = None
    if active_rules is not None:
        active = active_rules.read_bytes()
        reconciled = reconcile_rules(before, after, active, matches)
    output.mkdir(parents=True, exist_ok=True)
    if reconciled is not None:
        (output / "reconciled.firestore.rules").write_bytes(reconciled)
        (output / "rollback.firestore.rules").write_bytes(active)
        (output / "rules-input-reconciliation.json").write_text(json.dumps({
            "inputSha256": digest(active),
            "reconciledSha256": digest(reconciled),
            "rollbackSha256": digest(active),
            "activeRulesetVerified": False,
        }, indent=2) + "\n")
    patch = git("diff", "--no-ext-diff", "--binary", base, sha, "--", path)
    (output / "firestore.patch").write_bytes(patch)
    receipt = {
        "status": "SOURCE_QUALIFIED",
        "applicationSha": sha,
        "manifestSha256": digest((HERE / "candidate.json").read_bytes()),
        "rulesPatchSha256": digest(patch),
        "liveBaselineCaptured": False,
        "activated": False,
    }
    (output / "qualification.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source_repository")
    parser.add_argument("output", type=Path)
    parser.add_argument("--rules-input", type=Path)
    args = parser.parse_args()
    qualify(args.source_repository, args.output, args.rules_input)
