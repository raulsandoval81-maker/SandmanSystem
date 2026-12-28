"""Read-only genealogy check for the deployed Competition Functions. No database access."""
import hashlib, io, json, os, re, subprocess, sys, zipfile
from pathlib import Path

REPO = "raulsandoval81-maker/SandmanSystem"
PROJECT = "sandmandashboard"
NUMBER = "889326401061"
PARENT = f"projects/{PROJECT}/locations/us-central1"
WORKFLOW = ".github/workflows/competition-source-readonly.yml"
APPROVAL = "AUDIT_COMPETITION_SOURCE_READ_ONLY"
FUNCTIONS = ("listCompetitionEvents", "upsertCompetitionEvent", "listMyCompetitionEvents", "setCompetitionPublication")
MODULE = re.compile(r"lib/competitions/[A-Za-z0-9_-]+\.js$")
SHARED = {"lib/services/staffAuthorization.js", "lib/schedules/crossTrainingPolicy.js", "lib/services/athleteAuthorization.js"}
CAP = 2_000_000

def require(ok, msg):
    if not ok: raise RuntimeError(msg)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def guard(env):
    expected = {"GITHUB_ACTOR": REPO.split("/")[0], "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
                "GITHUB_WORKFLOW_REF": REPO + "/" + WORKFLOW + "@refs/heads/main",
                "CONFIRM_PROJECT": PROJECT, "AUDIT_APPROVAL": APPROVAL}
    require(all(env.get(k) == v for k, v in expected.items()) and
            re.fullmatch(r"[a-f0-9]{40}", env.get("GITHUB_SHA", "")) and
            env.get("GITHUB_SHA") == env.get("CONFIRM_HEAD"), "Exact protected read-only approval required")

def metadata(name, row):
    require(name in FUNCTIONS, "Unexpected callable")
    path = PARENT + "/functions/" + name
    build, service = row["buildConfig"], row["serviceConfig"]
    source = build["sourceProvenance"]["resolvedStorageSource"]
    require(row.get("name") in (path, path.replace(PROJECT, NUMBER, 1)) and row.get("state") == "ACTIVE"
            and row.get("environment") == "GEN_2" and build.get("entryPoint") == name
            and build.get("runtime") == "nodejs22", "Wrong callable: " + name)
    require(source.get("bucket") == f"gcf-v2-sources-{NUMBER}-us-central1"
            and source.get("object") == name + "/function-source.zip"
            and re.fullmatch(r"[0-9]{1,20}", str(source.get("generation", "")))
            and re.fullmatch(name.lower() + r"-[a-z0-9-]+", service.get("revision", "")), "Unexpected source provenance: " + name)
    return {"revision": service["revision"], "bucket": source["bucket"], "object": source["object"],
            "generation": str(source["generation"]), "runtime": build["runtime"]}

def extract(name, raw):
    require(name in FUNCTIONS and 0 < len(raw) <= 100_000_000, "Invalid source archive")
    output = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        infos = archive.infolist()
        require(len(infos) <= 100_000 and len({i.filename for i in infos}) == len(infos), "Unsafe source inventory")
        for i in infos:
            p = i.filename
            if not (MODULE.fullmatch(p) or p in SHARED): continue
            require(0 < i.file_size <= CAP and not i.is_dir(), "Invalid module size")
            output[p] = archive.read(i)
    require(f"lib/competitions/{name}.js" in output, "Required deployed entry not found")
    return output

def audit(out):
    guard(os.environ)
    import leaderboard_1092_readiness as read
    import adult_quest_1325_production_preflight as previous
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    require(token, "Protected Google identity unavailable")
    read.project_identity(token)
    out.mkdir(parents=True, exist_ok=False)
    result = {"project": PROJECT, "readOnly": True, "functions": {}, "hosting": {}}
    for name in FUNCTIONS:
        path = PARENT + "/functions/" + name
        pin = metadata(name, previous.get(read.CF + path, token))
        raw = previous.read_archive(token, path, pin["bucket"], pin["object"], pin["generation"])
        modules = extract(name, raw)
        require(metadata(name, previous.get(read.CF + path, token)) == pin, "Live source changed during audit")
        for p, value in modules.items():
            dest = out / name / p
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(value)
        result["functions"][name] = {**pin, "archiveSHA256": sha(raw), "modules": {p:sha(v) for p,v in sorted(modules.items())}}
        print(json.dumps({"function":name, "revision":pin["revision"], "modules":len(modules), "archiveSHA256":sha(raw)}), flush=True)
    for path in ("/coaches/competition-schedule/", "/coaches/competition-schedule/competition-schedule.js",
                 "/coaches/execution/arena-flow/", "/coaches/execution/arena-flow/arena-flow.logic.js",
                 "/coaches/tools/coaches-event-log.html", "/coaches/arena-xp/weekend-arena.js",
                 "/coaches/athletes/athlete-tracking.js"):
        hashes = {}
        for origin in previous.ORIGINS:
            raw = previous.public_bytes(origin,path)
            require(raw is not None and len(raw) <= CAP, "Public asset absent or too large: " + path)
            hashes[origin] = sha(raw)
        require(len(set(hashes.values())) == 1, "Production origins differ: " + path)
        result["hosting"][path] = hashes
    result["status"] = "PASS_COMPETITION_SOURCE_READ_ONLY"
    (out / "receipt.json").write_text(json.dumps(result, indent=2, sort_keys=True))
    print(result["status"], flush=True)

def selftest():
    import unittest
    class Tests(unittest.TestCase):
        def test_guard(self):
            env = {"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main",
                   "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
                   "GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@refs/heads/main",
                   "CONFIRM_PROJECT":PROJECT,"AUDIT_APPROVAL":APPROVAL,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
            guard(env)
            for k in env:
                with self.subTest(k=k), self.assertRaises(RuntimeError): guard({**env,k:"wrong"})
        def test_metadata(self):
            name=FUNCTIONS[0]; row={"name":PARENT+"/functions/"+name,"state":"ACTIVE","environment":"GEN_2",
                "buildConfig":{"entryPoint":name,"runtime":"nodejs22","sourceProvenance":{"resolvedStorageSource":{
                "bucket":f"gcf-v2-sources-{NUMBER}-us-central1","object":name+"/function-source.zip","generation":"1"}}},
                "serviceConfig":{"revision":name.lower()+"-00001-abc"}}
            self.assertEqual(metadata(name,row)["generation"],"1")
            with self.assertRaises(RuntimeError): metadata("unrelated",row)
            row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]["bucket"]="wrong"
            with self.assertRaises(RuntimeError): metadata(name,row)
        def test_module_allowlist(self):
            b=io.BytesIO()
            with zipfile.ZipFile(b,"w") as z:
                z.writestr("lib/competitions/listCompetitionEvents.js",b"fixture")
                z.writestr("lib/competitions/competitionAudience.js",b"policy")
                z.writestr(".env",b"synthetic-secret")
                z.writestr("../private",b"bad")
            self.assertEqual(set(extract(FUNCTIONS[0],b.getvalue())),{"lib/competitions/listCompetitionEvents.js","lib/competitions/competitionAudience.js"})
            with self.assertRaises(RuntimeError): extract(FUNCTIONS[1],b.getvalue())
    require(unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)).wasSuccessful(),"Offline audit check failed")

if __name__ == "__main__":
    if sys.argv[1:] == ["selftest"]: selftest()
    elif len(sys.argv) == 3 and sys.argv[1] == "audit": audit(Path(sys.argv[2]))
    else: raise SystemExit("Unknown operation")
