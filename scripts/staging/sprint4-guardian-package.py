"""Qualify the narrowly scoped callable package for the approved staging rules receipt."""
import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import zipfile

api = importlib.import_module("command-center-862-release")
SOURCE = "ddeedd01ff3c59ce8a117f534c67d2c38b3d3737"
RECEIPT_SHA = "285657c826c7a7deeb2c621352b9d1c18a9297aaabdd0eaddf24172c7fca635a"
TARGETS = {
    "getMyAthlete": "modules/parent/getMyAthlete",
    "getAthleteProfileFeed": "modules/athlete/getAthleteProfileFeed",
    "getAthleteSkillsSummary": "modules/athlete/getAthleteSkillsSummary",
    "spartanSessionCall": "modules/athlete/spartanSessionCall",
    "linkParentToAthlete": "modules/parent/linkParentToAthlete",
    "consumeAccessInvitation": "access/consumeAccessInvitation",
}
RECEIPT = {
    "status": "PASS_READ_ONLY",
    "project": "sandman-combat-staging",
    "sourceSha": SOURCE,
    "ruleset": "projects/sandman-combat-staging/rulesets/61ef62e7-3562-43db-92d3-61091be05713",
    "baselineSha256": "2713d263b489fe73645a6d0e824dd7db54edf14453d4eded543c1a185e56c041",
    "candidateSha256": "3eff260992afbe90d5973b50dba51eb51b8ed25370df67c4917fc3844b7df36f",
    "auditRun": 46368825493,
}


def prepare(root, receipt_path, output):
    raw = receipt_path.read_bytes()
    api.require(api.sha(raw) == RECEIPT_SHA, "Preflight receipt digest differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        api.require(archive.namelist() == ["sprint4-guardian-preflight.json"], "Unexpected receipt files")
        api.require(json.loads(archive.read(archive.namelist()[0])) == RECEIPT, "Unexpected preflight contract")
    api.require(subprocess.check_output(["git", "-C", root, "rev-parse", "HEAD"], text=True).strip() == SOURCE,
                "Source SHA differs from the approved preflight")
    functions = (root / "functions").resolve()
    lib = functions / "lib"
    wanted = set()

    def visit(path):
        path = path.resolve()
        api.require(path.is_relative_to(lib) and path.suffix == ".js", "Unapproved compiled dependency")
        if path in wanted:
            return
        wanted.add(path)
        for dependency in re.findall(r"""require\(["'](\.[^"']+)["']\)""", path.read_text()):
            visit(path.parent / (dependency if dependency.endswith(".js") else dependency + ".js"))

    for path in TARGETS.values():
        visit(lib / (path + ".js"))
    output.mkdir()
    (output / "package.json").write_text(json.dumps(api.compiled_manifest(json.loads((functions / "package.json").read_text()))))
    (output / "package-lock.json").write_bytes((functions / "package-lock.json").read_bytes())
    (output / "index.cjs").write_text(
        "const admin=require('firebase-admin/app'); if(!admin.getApps().length) admin.initializeApp();\n" +
        "".join(f"exports.{name}=require('./lib/{path}.js').{name};\n" for name, path in TARGETS.items()))
    for path in wanted:
        target = output / path.relative_to(functions)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(path.read_bytes())
    subprocess.run(["node", "-e", "const a=require('node:assert/strict'), x=require(process.argv[1]);"
                    "a.deepEqual(Object.keys(x),JSON.parse(process.argv[2]));"
                    "for(const f of Object.values(x))a.ok(f.__endpoint?.callableTrigger);",
                    str((output / "index.cjs").resolve()), json.dumps(list(TARGETS))], check=True,
                   env={**os.environ, "NODE_PATH": str(functions / "node_modules")})
    files = {str(path.relative_to(output)): hashlib.sha256(path.read_bytes()).hexdigest()
             for path in sorted(output.rglob("*")) if path.is_file()}
    return {"status": "PACKAGE_VERIFIED", "sourceSha": SOURCE, "preflightRun": 46444509334,
            "preflightArtifact": 15390817669, "rulesSha256": RECEIPT["candidateSha256"],
            "callables": list(TARGETS), "files": files}


if __name__ == "__main__":
    result = prepare(*(Path(arg) for arg in sys.argv[1:]))
    Path("sprint4-guardian-package.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({key: value for key, value in result.items() if key != "files"}))
