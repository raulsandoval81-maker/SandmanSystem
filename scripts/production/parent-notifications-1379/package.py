"""Offline deterministic #1379 packages; no cloud access."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

PLAN = Path(__file__).with_name("baseline.json")
MODULES = {
    "getParentInbox": ("modules/parent/getParentInbox.js", "unauthenticated"),
    "markParentInboxRead": ("modules/parent/markParentInboxRead.js", "unauthenticated"),
    "bulletin": ("modules/parent/bulletin.js", "permission-denied"),
    "scheduleChangeNotices": ("modules/parent/scheduleChangeNotices.js", "event"),
}
ALLOWED = {v[0] for v in MODULES.values()} | {
    "modules/parent/academyDay.js", "modules/parent/attentionSignal.js",
    "modules/parent/inboxAccess.js", "services/guardianRelationship.js",
    "modules/parent/notificationPolicy.js", "modules/parent/scheduleNoticePolicy.js", "schedules/crossTrainingPolicy.js",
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
  if (code === "event") {
    const e = m[endpoint].__endpoint;
    assert.ok(!e.callableTrigger);
    assert.equal(e.eventTrigger.eventType, "google.cloud.firestore.document.v1.written");
    assert.equal(e.eventTrigger.eventFilterPathPatterns.document, "paraSchedule/{locationId}");
    assert.equal(e.eventTrigger.eventFilters.database, "(default)");
    assert.equal(e.eventTrigger.retry, true);
    return;
  }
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

def main(source, output):
    for key in ("GOOGLE_APPLICATION_CREDENTIALS","FIREBASE_CONFIG","FIREBASE_TOKEN"):
        require(not os.environ.get(key), "Cloud credentials forbidden: "+key)
    require(not output.exists(), "Output must not exist")
    plan=json.loads(PLAN.read_text())
    require(plan["safeguardingActivation"] is False and set(plan["existing"])|{plan["trigger"]}==set(MODULES), "Scope mismatch")
    require(len(plan["assets"])==20, "Unexpected Hosting scope")
    head=subprocess.check_output(["git","rev-parse","HEAD"],cwd=source,text=True).strip()
    require(head==plan["application"],"Wrong application checkout")
    output.mkdir(parents=True)
    receipt={"application":head,"project":"demo-sandman-communications","deploymentAuthorized":False,"functions":{},"hosting":{}}
    for name in MODULES:
        receipt["functions"][name]=build(source/"functions",name,output/(name+".zip"))
    for path,row in sorted(plan["assets"].items()):
        require(path.startswith("/") and ".." not in Path(path).parts,"Invalid Hosting path")
        raw=(source/"public"/path[1:]).read_bytes()
        require(git_blob(raw)==row["candidate"], "Reviewed Hosting bytes changed: "+path)
        dest=output/"hosting"/path[1:]
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(raw)
        receipt["hosting"][path]=digest(raw)
    (output/"package-receipt.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")
    verify(output)
    print("PASS_PARENT_1379_PACKAGE",len(receipt["functions"]),len(receipt["hosting"]))

def verify(output):
    plan=json.loads(PLAN.read_text())
    r=json.loads((output/"package-receipt.json").read_text())
    require(r["application"]==plan["application"] and r["project"]=="demo-sandman-communications" and r["deploymentAuthorized"] is False,"Package identity")
    require(set(r["functions"])==set(MODULES) and set(r["hosting"])==set(plan["assets"]),"Package scope")
    expected={"package-receipt.json"}|{n+".zip" for n in MODULES}|{"hosting/"+p[1:] for p in plan["assets"]}
    require({p.relative_to(output).as_posix() for p in output.rglob("*") if p.is_file()}==expected,"Unexpected package files")
    for n, v in r["functions"].items():
        raw=(output/(n+".zip")).read_bytes()
        require(digest(raw)==v["archiveSha256"],"Archive digest")
        with zipfile.ZipFile(output/(n+".zip")) as z:
            names=z.namelist()
            require(len(names)==len(set(names)) and set(names)==set(v["files"]),"Archive inventory")
            require(all(not k.startswith("/") and ".." not in Path(k).parts and digest(z.read(k))==v["files"][k] for k in names),"Archive bytes")
            require(set(names)-{"index.cjs","package.json","package-lock.json"}<={"lib/"+k for k in ALLOWED},"Unexpected module")
            main=z.read("index.cjs").decode()
            require(main.count("exports.")==1 and ("exports."+n+" =") in main,"Unexpected export")
    for p,h in r["hosting"].items():
        raw=(output/"hosting"/p[1:]).read_bytes()
        require(digest(raw)==h and git_blob(raw)==plan["assets"][p]["candidate"],"Hosting bytes")
    return r

if __name__ == "__main__":
    if sys.argv[1]=="--verify": verify(Path(sys.argv[2]).resolve())
    else: main(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
