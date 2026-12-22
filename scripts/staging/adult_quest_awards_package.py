"""Offline-only packaging of the reviewed missing Adult awards callable."""
import hashlib, json, os, shutil, subprocess, sys, zipfile
from pathlib import Path

TARGET = "11dd8bf0e47171060744b9db1ffdf7fd91f09578"
MODULES = (
    "lib/modules/athlete/collectedAthleteAwards.js",
    "lib/services/athleteProfileReadAuthorization.js",
    "lib/services/guardianRelationship.js",
    "lib/services/staffAuthorization.js",
)
ENTRY = """const app=require('firebase-admin/app');
if (!app.getApps().length) app.initializeApp();
exports.collectedAthleteAwards=require('./lib/modules/athlete/collectedAthleteAwards.js').collectedAthleteAwards;
"""

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def build(root, out):
    root, out = root.resolve(),out.resolve()
    require(subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()==TARGET,
            "Wrong reviewed adult candidate")
    fn=root/"functions"
    payload=out/"package"
    require(not out.exists(),"New package directory required")
    payload.mkdir(parents=True)
    for p in (*MODULES,"package-lock.json"):
        source=fn/p
        require(source.is_file() and not source.is_symlink() and source.resolve().is_relative_to(fn.resolve()),
                "Missing or unsafe package member: "+p)
        dest=payload/p
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source,dest)
    meta=json.loads((fn/"package.json").read_text())
    meta["main"]="index.cjs"
    meta.pop("scripts",None)
    (payload/"package.json").write_text(json.dumps(meta,indent=2,sort_keys=True)+"\n")
    (payload/"index.cjs").write_text(ENTRY)
    members={p.relative_to(payload).as_posix():p for p in payload.rglob("*") if p.is_file()}
    require(set(members)==set(MODULES)|{"package.json","package-lock.json","index.cjs"},
            "Unexpected package contents")
    env={**os.environ,"NODE_PATH":str(fn/"node_modules")}
    for k in ("GOOGLE_APPLICATION_CREDENTIALS","CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE"):
        env.pop(k,None)
    subprocess.run(["node","-e",
        "const a=require('node:assert/strict'); const x=require(process.argv[1]);"
        "a.deepEqual(Object.keys(x),['collectedAthleteAwards']); a.ok(x.collectedAthleteAwards.__endpoint?.callableTrigger);",
        str(payload/"index.cjs")],env=env,check=True)
    archive=out/"collectedAthleteAwards.zip"
    with zipfile.ZipFile(archive,"w") as z:
        for p,f in sorted(members.items()):
            z.writestr(zipfile.ZipInfo(p,(2026,12,22,0,0,0)),f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED)
    receipt={"project":"sandman-combat-staging","target":TARGET,
             "function":"collectedAthleteAwards","runtime":"nodejs22",
             "archiveSha256":sha(archive.read_bytes()),"members":{p:sha(f.read_bytes()) for p,f in sorted(members.items())},
             "buildEnvironment":{"GOOGLE_NODE_RUN_SCRIPTS":""},
             "installAuthorized":False,"preconditions":["Function and Cloud Run service both absent",
               "Review selected staging build/runtime identities and existing actAs/create/source permissions",
               "Capture exact project and callable inventory; protected create-only approval required",
               "Verify signed-in scoped Coach/Adult reads and denied viewers; no record writes"]}
    (out/"package-receipt.json").write_text(json.dumps(receipt,indent=2,sort_keys=True)+"\n")
    print("PASS_ISOLATED_ADULT_AWARDS_PACKAGE",receipt["archiveSha256"])

if __name__=="__main__":
    require(len(sys.argv)==3,"Supply reviewed checkout and new output directory")
    build(Path(sys.argv[1]),Path(sys.argv[2]))
