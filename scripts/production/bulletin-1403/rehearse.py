"""Local emulator only. Execute the three pinned revisions of two callables."""

import json, os, subprocess, sys, tempfile, zipfile
from pathlib import Path
from scope import BASE, DELETE, HERE, ROOT, git, need, sha, rules
from kit import checked, TARGETS


def rehearse(kit):
    need(os.environ.get("FIRESTORE_EMULATOR_HOST") == "127.0.0.1:8187", "loopback only")
    need(not os.getenv("GOOGLE_APPLICATION_CREDENTIALS"), "offline only")
    plan = checked()
    receipt = json.loads((HERE / "receipt.json").read_text())
    need(
        set(TARGETS) == set(receipt["functions"]) == {"bulletin", "getMyAthlete"},
        "targets",
    )
    need(
        (kit / "firestore.rules").read_bytes()
        == rules(
            (HERE.parent / "communications-1374/candidate.firestore.rules").read_bytes()
        ),
        "rules",
    )
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / "node_modules").symlink_to(ROOT / "functions/node_modules")
        for name in (*TARGETS, "held-bulletin"):
            path = kit / (name + ".zip")
            expected = (
                receipt["heldBulletinSha256"]
                if name == "held-bulletin"
                else receipt["functions"][name]["archiveSha256"]
            )
            need(sha(path.read_bytes()) == expected, "package drift")
            with zipfile.ZipFile(path) as z:
                files = receipt["functions"][name.removeprefix("held-")]["files"]
                need(sorted(z.namelist()) == sorted(files), "package closure")
                for key, digest in files.items():
                    if name == "held-bulletin" and key.endswith(
                        "/bulletinPublisher.js"
                    ):
                        digest = sha((HERE / "held-publisher.cjs").read_bytes())
                    need(sha(z.read(key)) == digest, "module drift")
                z.extractall(root / name)
        for path, (_, digest) in plan["changes"].items():
            if path.startswith("public/") and digest:
                need(sha((kit / path).read_bytes()) == digest, "asset mismatch")
        # Reconstruct prior and promoted Hosting views outside the checkout.
        for key, (prior, target) in plan["changes"].items():
            if key.startswith("public/") and prior:
                previous = root / key
                previous.parent.mkdir(exist_ok=True, parents=True)
                previous.write_bytes(git("show", BASE + ":" + key))
                need(sha(previous.read_bytes()) == prior, "prior Hosting drift")
        cached = git("show", BASE + ":public" + DELETE)
        need(sha(cached) == plan["changes"]["public" + DELETE][0], "cached archive")
        (root / "archive.js").write_bytes(cached)
        subprocess.run(
            [
                "node",
                "--experimental-vm-modules",
                str(HERE / "rehearse.cjs"),
                str(root),
                str(kit.resolve()),
            ],
            check=True,
            cwd=ROOT,
        )


if __name__ == "__main__":
    rehearse(Path(sys.argv[1]))
