"""Build only the reviewed callable and its TypeScript import closure."""
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

PIN = "188410cda6f4d4e06ddd0ea71623d5b72abf81a9"
NAME = "recoverGuardianInvitation21"
HERE = Path(__file__).resolve().parent
MODULES = ["enrollment/" + NAME, "enrollment/combinedEnrollmentReceipt",
           "enrollment/requireVerifiedCashCheckIntakePayment", "enrollment/operationalPaidProposal",
           "billing/prepaidReconciliationPolicy", "services/staffAuthorization"]
TEST = "tests/recoverGuardianInvitation21.test.cjs"
INPUTS = ["src/" + m + ".ts" for m in MODULES] + ["package.json", "package-lock.json", TEST]
FILES = ["lib/" + m + ".js" for m in MODULES] + ["index.js", "package.json", "package-lock.json"]


def need(ok, message):
    if not ok:
        raise RuntimeError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def build(work):
    def run(*cmd, cwd=work):
        subprocess.run(cmd, cwd=cwd, check=True)
    work.mkdir()
    app = work / "candidate"
    app.mkdir()
    inputs = {}
    for path in INPUTS:
        raw = subprocess.check_output(["git", "show", f"{PIN}:functions/{path}"])
        need(raw == (Path("functions") / path).read_bytes(), "main source drift: " + path)
        inputs[path] = sha(raw)
        (work / path).parent.mkdir(exist_ok=True, parents=True)
        (work / path).write_bytes(raw)
    need(subprocess.check_output(["node", "-v"]).strip() == b"v22.22.0", "Node drift")
    need(subprocess.check_output(["npm", "-v"]).strip() == b"10.9.4", "npm drift")
    opts = ["--ignore-scripts", "--no-audit", "--no-fund"]
    run("npm", "ci", *opts)
    run("node_modules/.bin/tsc", "--target", "ES2020", "--module", "commonjs",
        "--esModuleInterop", "--strict", "--skipLibCheck", "--rootDir", "src",
        "--outDir", "candidate/lib", "src/" + MODULES[0] + ".ts")
    pkg = json.loads((work / "package.json").read_text())
    need(pkg["engines"] == {"node": "22"}, "Runtime drift")
    runtime = dict(name=pkg["name"], private=True, main="index.js", engines=pkg["engines"],
                   scripts={"gcp-build": ""}, dependencies={k: pkg["dependencies"][k]
                   for k in ["firebase-admin", "firebase-functions"]})
    (app / "package.json").write_text(json.dumps(runtime, indent=2) + "\n")
    (app / "index.js").write_text(f'exports.{NAME} = require("./lib/{MODULES[0]}").{NAME};\n')
    lock = "package-lock.json"
    shutil.copyfile(work / lock, app / lock)
    run("npm", "install", "--offline", "--package-lock-only", *opts, cwd=app)
    original = json.loads((work / lock).read_bytes())["packages"]
    for k, v in json.loads((app / lock).read_bytes())["packages"].items():
        if k:
            need(v.get("integrity") and all(v[f] == original[k][f] for f in ("version","integrity","resolved")),
                 "Unpinned dependency")
    need({str(p.relative_to(app)) for p in app.rglob("*") if p.is_file()} == set(FILES), "Extra output")
    archive = work / "guardian.zip"
    hashes = {}
    with zipfile.ZipFile(archive, "w") as z:
        for path in sorted(FILES):
            data = (app / path).read_bytes()
            hashes[path] = sha(data)
            z.writestr(zipfile.ZipInfo(path), data)
    manifest = dict(source=PIN, inputs=inputs, members=hashes, sha256=sha(archive.read_bytes()))
    (work / "manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True)+"\n")
    need(manifest == json.loads((HERE / "manifest.json").read_bytes()), "Candidate drift")
    shutil.move(work / "node_modules", work / "compiler-dependencies")
    run("npm", "ci", "--omit=dev", *opts, cwd=app)
    (app / "tests").mkdir()
    shutil.copyfile(work / TEST, app / TEST)
    run("node", "-e", """
      const assert = require('node:assert/strict'), pkg = require('.');
      assert.deepEqual(Object.keys(pkg), ['recoverGuardianInvitation21']);
      const f = pkg.recoverGuardianInvitation21;
      assert.equal(f.__endpoint.platform,'gcfv2');
      assert.ok(f.__endpoint.callableTrigger);
      require('node:test')('signed out denied',async () => {
        await assert.rejects(f.run({data:{}}), {code:'unauthenticated'});
      });
    """, cwd=app)
    print("Validated archive", manifest["sha256"])


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve())
