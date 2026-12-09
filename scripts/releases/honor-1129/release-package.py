"""Create the pinned and narrowly scoped #1129 release payload, without cloud access."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

MODULES = {
    "spartanSessionCall": ("modules/athlete/spartanSessionCall.js", "callableTrigger"),
    "xpHttp": ("modules/xpHttp.js", "httpsTrigger"),
    "incrementXp": ("modules/incrementXp.js", "callableTrigger"),
}
XP_ARCHIVE = "3b9aef27518f9dcd57af45b5ab147305756549dff8f6e0878b1ae358644e2b9c"

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def require(valid, reason):
    if not valid:
        raise RuntimeError(reason)

def digest_tree(root):
    return {p.relative_to(root).as_posix(): sha(p.read_bytes())
            for p in sorted(root.rglob("*")) if p.is_file()}

def source_archive(source, endpoint, path):
    entry, trigger = MODULES[endpoint]
    lib = (source / "lib").resolve()
    files = {}
    def collect(module):
        module = module.resolve()
        require(module.is_relative_to(lib) and module.is_file(), f"Missing compiled import: {module.name}")
        key = f"lib/{module.relative_to(lib)}"
        if key in files:
            return
        raw = files[key] = module.read_bytes()
        for rel in re.findall(r"""require\(["'](\.[^"']+)["']\)""", raw.decode()):
            p = module.parent / rel
            collect(p if p.suffix == ".js" else Path(f"{p}.js"))

    collect(lib / entry)
    package = json.loads((source / "package.json").read_text())
    package["main"] = "index.cjs"
    package["scripts"] = {"gcp-build": ""}
    files["package.json"] = (json.dumps(package, sort_keys=True) + "\n").encode()
    files["package-lock.json"] = (source / "package-lock.json").read_bytes()
    prefix = (b"const admin = require('firebase-admin/app'); if (!admin.getApps().length) admin.initializeApp();\n"
              if endpoint != "incrementXp" else b"")
    files["index.cjs"] = prefix + f"exports.{endpoint} = require('./lib/{entry}').{endpoint};\n".encode()
    with tempfile.TemporaryDirectory(prefix="honor-check-") as tmp:
        base = Path(tmp)
        for name, raw in files.items():
            dst = base / name
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(raw)
        (base / "node_modules").symlink_to((source / "node_modules").resolve(), target_is_directory=True)
        subprocess.run(["node", "-e", """
const assert = require('node:assert/strict');
const [modulePath, name, trigger] = process.argv.slice(1);
const m = require(modulePath);
assert.deepEqual(Object.keys(m), [name]);
assert.ok(m[name].__endpoint[trigger]);
assert.ok(!m[name].__endpoint.eventTrigger);
if (trigger === 'callableTrigger') assert.rejects(
  () => m[name].run({auth: undefined, data: {}}), {code: 'unauthenticated'}
).catch(e => { console.error(e); process.exitCode = 1; });
""", str(base / "index.cjs"), endpoint, trigger], check=True)
    with zipfile.ZipFile(path, "w") as archive:
        for name, raw in sorted(files.items()):
            archive.writestr(zipfile.ZipInfo(name), raw)

def package(application, rules, output, manifest):
    require(not output.exists(), "Package path already exists")
    require(set(manifest["functions"]) == MODULES.keys(), "Unexpected function scope")
    require(len(manifest["hosting"]) == 22, "Unexpected Hosting scope")
    (output / "functions").mkdir(parents=True)
    for name in MODULES:
        source_archive(application / "functions", name, output / "functions" / f"{name}.zip")
    require(sha((output / "functions/incrementXp.zip").read_bytes()) == XP_ARCHIVE, "XP archive differs from tested staging bytes")
    for path, expected in manifest["hosting"].items():
        rel = Path(path)
        require(rel.parts[0] == "public" and ".." not in rel.parts, "Invalid Hosting path")
        raw = (application / rel).read_bytes()
        require(sha(raw) == expected, "Reviewed Hosting bytes differ: " + path)
        dst = output / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(raw)
    for environment in ("production", "staging"):
        for file in ("candidate.firestore.rules", "rollback.firestore.rules", f"{environment}-rules-reconciliation.json"):
            raw = (rules / environment / file).read_bytes()
            dst = output / "rules" / environment / file
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(raw)
    (output / "bundle.json").write_text(json.dumps({"applicationSha": manifest["applicationSha"],
                                                 "files": digest_tree(output)}, sort_keys=True) + "\n")

if __name__ == "__main__":
    app, rules, output = map(Path, sys.argv[1:])
    plan = json.loads(Path(__file__).with_name("candidate.json").read_text())
    require(subprocess.check_output(["git", "-C", str(app), "rev-parse", "HEAD"], text=True).strip()
            == plan["applicationSha"], "Wrong application commit")
    package(app, rules, output, plan)
