"""Build from a clean checkout of the immutable application. No cloud access."""

import json, os, subprocess, sys, tempfile
from pathlib import Path
from scope import APP, HERE, ROOT, DELETE, git, manifest, need, rules, sha

sys.path.insert(0, str(HERE.parent / "bulletin-diagnostic-1394"))
import package as pack

TARGETS = {
    "bulletin": ("modules/parent/bulletin.js", "permission-denied"),
    "getMyAthlete": ("modules/parent/getMyAthlete.js", "unauthenticated"),
}


def checked():
    plan = json.loads((HERE / "inventory.json").read_text())
    need(plan == manifest(), "reviewed inventory mismatch")
    return plan


def assemble(out):
    need(
        not any(
            os.getenv(k)
            for k in (
                "GOOGLE_APPLICATION_CREDENTIALS",
                "FIREBASE_CONFIG",
                "FIREBASE_TOKEN",
            )
        ),
        "offline only",
    )
    need(
        subprocess.check_output(["node", "-p", "process.versions.node"]).startswith(
            b"22."
        ),
        "Node 22 required",
    )
    plan = checked()
    out.mkdir(exist_ok=False)
    source = ROOT / "functions"
    for name in ("src", "package.json", "package-lock.json", "tsconfig.json"):
        need(not git("diff", APP, "--", "functions/" + name), "source drift")
    need(not git("ls-files", "--others", "--", "functions/src"), "untracked sources")
    pack.MODULES = TARGETS
    pack.ALLOWED = pack.ALLOWED | {
        "modules/parent/" + name + ".js"
        for name in ("getMyAthlete", "bulletinAudience", "bulletinPublisher")
    }
    bundles = {
        name: pack.build(source, name, out / (name + ".zip")) for name in TARGETS
    }
    original = git(
        "show",
        APP + ":scripts/production/communications-1374/candidate.firestore.rules",
    )
    (out / "firestore.rules").write_bytes(rules(original))
    for path, (_, expected) in plan["changes"].items():
        if path.startswith("public/") and expected:
            raw = git("show", APP + ":" + path)
            need(sha(raw) == expected, "asset drift")
            dest = out / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw)
    need(
        len(list((out / "public").rglob("*.*"))) == 19
        and not (out / "public" / DELETE[1:]).exists(),
        "invalid Hosting package",
    )
    result = {
        "app": APP,
        "functions": bundles,
        "delete": DELETE,
        "deploymentAuthorized": False,
    }
    (out / "receipt.json").write_text(
        json.dumps(result, sort_keys=True, indent=2) + "\n"
    )
    return result


if __name__ == "__main__":
    actual = assemble(Path(sys.argv[1]))
    need(
        actual == json.loads((HERE / "receipt.json").read_text()),
        "candidate byte mismatch",
    )
    print("Verified 19 assets, one removal, two callable archives and reconciled rules")
