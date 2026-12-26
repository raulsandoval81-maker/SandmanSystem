"""Build from a clean checkout of the immutable application. No cloud access."""

import json, os, subprocess, sys, tempfile, zipfile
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


def held_archive(out):
    # Keep the scoped reader and staff auth. The temporary publisher has
    # no write implementation, runtime switch or client-controlled escape.
    publisher = "lib/modules/parent/bulletinPublisher.js"
    with zipfile.ZipFile(out / "bulletin.zip") as src:
        files = {key: src.read(key) for key in src.namelist()}
    need(sha(files[publisher]) == "96eb9838016324917d1aaa1a8e45d3e8094225de7a221cb6e74512034483ba59",
         "publisher changed")
    files[publisher] = (HERE / "held-publisher.cjs").read_bytes()
    dest = out / "held-bulletin.zip"
    with zipfile.ZipFile(dest, "w") as z:
        for key, data in sorted(files.items()):
            z.writestr(zipfile.ZipInfo(key), data)
    return sha(dest.read_bytes())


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
    pins = json.loads((HERE / "reader.json").read_text())
    allowed = {"functions/src/modules/parent/" + n + ".ts" for n in ("bulletin","bulletinAudience")}
    need(set(pins) == allowed == set(git("diff","--no-renames","--name-only",APP,"--","functions/src").decode().splitlines()), "reader scope drift")
    need(all(sha((ROOT / path).read_bytes()) == digest for path,digest in pins.items()), "reader source drift")
    for name in ("package.json", "package-lock.json", "tsconfig.json"):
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
        "delete": None,
        "retain": DELETE,
        "heldBulletinSha256": held_archive(out),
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
    print("Verified 19 assets, zero removals, two callables (including held variant) and reconciled rules")
