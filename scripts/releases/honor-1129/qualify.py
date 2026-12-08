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


def qualify(repo, output):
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
    output.mkdir(parents=True, exist_ok=True)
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
    args = parser.parse_args()
    qualify(args.source_repository, args.output)
