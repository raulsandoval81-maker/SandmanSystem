"""Create five deterministic source ZIPs from the reviewed communications build.
Offline only. No credentials, deploys, data writes, or additional Function exports.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[3]
PLAN = ROOT / "scripts/production/communications-1374/baseline.json"
MODULES = {
    "getParentInbox": ("modules/parent/getParentInbox.js", "unauthenticated"),
    "markParentInboxRead": ("modules/parent/markParentInboxRead.js", "unauthenticated"),
    "quickMessages": ("modules/parent/quickMessages.js", "unauthenticated"),
    "bulletin": ("modules/parent/bulletin.js", "permission-denied"),
    "safetyReports": ("safeguarding/safetyReports.js", "permission-denied"),
}
ALLOWED = {v[0] for v in MODULES.values()} | {
    "modules/parent/academyDay.js", "modules/parent/attentionSignal.js",
    "modules/parent/inboxAccess.js", "services/guardianRelationship.js",
    "services/staffAuthorization.js",
}

def require(ok, msg):
    if not ok:
        raise RuntimeError(msg)

def digest(b):
    return hashlib.sha256(b).hexdigest()

def git_blob(b):
    return hashlib.sha1(b"blob " + str(len(b)).encode() + b"\0" + b).hexdigest()

def build(source, endpoint, path):
    entry, denial = MODULES[endpoint]
    lib = (source / "lib").resolve()
    files = {}
    def collect(module):
        module = module.resolve()
        require(module.is_relative_to(lib) and module.is_file(), "Missing or outside compiled lib: " + str(module))
        rel = module.relative_to(lib).as_posix()
        require(rel in ALLOWED, "Unreviewed compiled dependency: " + rel)
        key = "lib/" + rel
        if key in files:
            return
        raw = files[key] = module.read_bytes()
        text = raw.decode()
        calls = re.findall(r"""require\(\s*["']([^"']+)["']\s*\)""", text)
        require(len(calls) == len(re.findall(r"\brequire\s*\(", text)), "Nonliteral require: " + rel)
        for imp in calls:
            if imp.startswith("."):
                dest = module.parent / imp
                collect(dest if dest.suffix == ".js" else Path(str(dest) + ".js"))
            else:
                require(imp.startswith(("firebase-admin", "firebase-functions")) or imp.startswith("node:"), "Unreviewed external import: " + imp)
    collect(lib / entry)
    package = json.loads((source / "package.json").read_text())
    require(str(package["engines"]["node"]) == "22", "Wrong runtime")
    package["main"] = "index.cjs"
    package["scripts"] = {"gcp-build": ""}
    files["package.json"] = (json.dumps(package, sort_keys=True) + "\n").encode()
    files["package-lock.json"] = (source / "package-lock.json").read_bytes()
    files["index.cjs"] = (
        "const admin = require('firebase-admin/app'); if (!admin.getApps().length) admin.initializeApp();\n"
        f"exports.{endpoint} = require('./lib/{entry}').{endpoint};\n"
    ).encode()
    with tempfile.TemporaryDirectory(prefix="messages-package-") as tmp:
        out = Path(tmp)
        for name, raw in files.items():
            dest = out / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw)
            if name.endswith((".js", ".cjs")):
                subprocess.run(["node", "--check", str(dest)], check=True)
        (out / "node_modules").symlink_to((source / "node_modules").resolve(), target_is_directory=True)
        subprocess.run(["node", "-e", """
const assert = require('node:assert/strict');
const [file, endpoint, code] = process.argv.slice(1);
(async () => {
  const m = require(file);
  assert.deepEqual(Object.keys(m), [endpoint]);
  assert.ok(m[endpoint].__endpoint.callableTrigger);
  assert.ok(!m[endpoint].__endpoint.eventTrigger);
  await assert.rejects(() => m[endpoint].run({auth: undefined, data: {}}), {code});
  await assert.rejects(() => m[endpoint].run({auth: {uid:'synthetic',token:{firebase:{sign_in_provider:'anonymous'}}},data:{}}), {code});
})().catch(e => {console.error(e);process.exitCode=1;});
""", str(out / "index.cjs"), endpoint, denial], check=True, env={**os.environ, "GCLOUD_PROJECT":"demo-sandman-communications"})
    with zipfile.ZipFile(path, "w") as z:
        for name, raw in sorted(files.items()):
            z.writestr(zipfile.ZipInfo(name), raw)
    return {"archiveSha256":digest(path.read_bytes()), "files":{k:digest(v) for k,v in sorted(files.items())}}

def main(output):
    for key in ("GOOGLE_APPLICATION_CREDENTIALS","FIREBASE_CONFIG","FIREBASE_TOKEN"):
        require(not os.environ.get(key), "Cloud credentials forbidden: "+key)
    require(not output.exists(), "Output must not exist")
    plan=json.loads(PLAN.read_text())
    require(plan["releaseReady"] is False and plan["safeguardingActivation"] is False and set(plan["functions"])==set(MODULES), "Scope mismatch")
    require(len(plan["hosting"]["paths"])==36, "Unexpected Hosting scope")
    output.mkdir(parents=True)
    receipt={"application":plan["reviewedApplication"],"buildCommit":subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip(),"project":"demo-sandman-communications","deploymentAuthorized":False,"functions":{},"hosting":{}}
    for name in MODULES:
        receipt["functions"][name]=build(ROOT/"functions",name,output/(name+".zip"))
    for path,row in sorted(plan["hosting"]["paths"].items()):
        require(path.startswith("/") and ".." not in Path(path).parts,"Invalid Hosting path")
        raw=(ROOT/"public"/path[1:]).read_bytes()
        require(git_blob(raw)==row["sourceGitBlob"], "Reviewed Hosting bytes changed: "+path)
        dest=output/"hosting"/path[1:]
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(raw)
        receipt["hosting"][path]=digest(raw)
    rules=(PLAN.parent/"candidate.firestore.rules").read_bytes()
    require(digest(rules)==plan["rules"]["reconciledSha256"],"Rules hash mismatch")
    (output/"candidate.firestore.rules").write_bytes(rules)
    receipt["rulesSha256"]=digest(rules)
    (output/"package-receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    print("PASS_COMMUNICATIONS_1374_PACKAGE",len(receipt["functions"]),len(receipt["hosting"]))
if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
