import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import zipfile

source, output = map(Path, sys.argv[1:])
lib = (source / "lib").resolve()
files = {}
def collect(module):
    module = module.resolve()
    if not module.is_relative_to(lib) or not module.is_file():
        raise ValueError(f"Unresolved local dependency: {module}")
    key = f"lib/{module.relative_to(lib)}"
    if key in files:
        return
    raw = files[key] = module.read_bytes()
    for dep in re.findall(r"""require\(["'](\.[^"']+)["']\)""", raw.decode()):
        path = module.parent / dep
        collect(path if path.suffix == ".js" else Path(f"{path}.js"))

collect(lib / "modules/incrementXp.js")
package = json.loads((source / "package.json").read_text())
package["main"] = "index.cjs"
package["scripts"] = {"gcp-build": ""}
files["package.json"] = (json.dumps(package, sort_keys=True) + "\n").encode()
files["package-lock.json"] = (source / "package-lock.json").read_bytes()
files["index.cjs"] = b"exports.incrementXp = require('./lib/modules/incrementXp.js').incrementXp;\n"
# Exercise the actual compiled callable with no Firebase credentials.
subprocess.run(["node", "-e", """
const assert = require('node:assert/strict');
const {incrementXp} = require(process.argv[1]);
assert.ok(incrementXp.__endpoint.callableTrigger);
assert.ok(!incrementXp.__endpoint.eventTrigger);
assert.rejects(() => incrementXp.run({auth: undefined, data: {}}),
  {code: 'unauthenticated', message: 'Coach authentication required'})
  .catch(e => { console.error(e); process.exitCode = 1; });
""", str(lib / "modules/incrementXp.js")], check=True)
output.mkdir(parents=True, exist_ok=True)
manifest = {name: hashlib.sha256(raw).hexdigest() for name, raw in sorted(files.items())}
(output / "manifest.json").write_text(json.dumps(manifest, sort_keys=True) + "\n")
with zipfile.ZipFile(output / "incrementXp.zip", "w") as archive:
    for name, raw in sorted(files.items()):
        archive.writestr(zipfile.ZipInfo(name), raw)
