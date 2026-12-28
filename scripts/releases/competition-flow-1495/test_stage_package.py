"""Exact audit fixture, source-only overlay, stage rules and scope verification."""
import hashlib,io,json,os,subprocess,sys,tempfile,unittest,zipfile
from pathlib import Path
import build_stage as b
import stage_install as i
ROOT=Path(__file__).resolve().parent
class Checks(unittest.TestCase):
    def fake_archive(self,name):
        entry="lib/modules/"+name+".js"
        files={"package.json":b'{"engines":{"node":"22"}}',"package-lock.json":b'{}',entry:b'old', "lib/services/authoritativeXpService.js":b'old-engine',"other":b'keep'}
        z=io.BytesIO()
        with zipfile.ZipFile(z,"w") as f:
            for p,v in files.items():f.writestr(p,v)
        raw=z.getvalue()
        e={"archiveSha256":b.sha(raw),"fileCount":len(files),"package":{"packageSha256":b.sha(files["package.json"])},"modules":{entry:b.sha(files[entry])}}
        d={entry:b'new',"lib/services/authoritativeXpService.js":b'new-engine',"lib/competitions/competitionParticipationPolicy.js":b'new-policy'}
        return raw,e,d,files
    def test_exact_overlay(self):
        raw,e,d,files=self.fake_archive("xpHttp")
        out,_=i.entries(i.overlay(raw,e,d,"xpHttp"))
        self.assertEqual(out,{**files,**d})
        for delta in ({**d,"other":b'delete'}, {k:v for k,v in d.items() if not k.endswith("Policy.js")}):
            with self.assertRaises(ValueError):i.overlay(raw,e,delta,"xpHttp")
        with self.assertRaises(ValueError):i.overlay(raw+b"x",e,d,"xpHttp")
    def test_missing_dependency(self):
        raw,e,d,_=self.fake_archive("xpHttp")
        d["lib/modules/xpHttp.js"]=b'require("./no-such-module");'
        with self.assertRaises(ValueError):i.overlay(raw,e,d,"xpHttp")
    def test_guard(self):
        env={"GITHUB_REPOSITORY":i.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main",
             "GITHUB_WORKFLOW_REF":i.WORKFLOW,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
             "CONFIRM_PROJECT":i.PROJECT,"CONFIRM_APP":i.APP,"COMPETITION_PHASE":i.ACTION}
        i.guard(env)
        for k in env:
            with self.assertRaises(ValueError):i.guard({**env,k:"wrong"})
        with self.assertRaises(ValueError):i.function_url("spartanSessionCall")
        self.assertIn("sandman-combat-staging",i.function_url("xpHttp"))
    def test_closed_rules(self):
        i.rules_closed(b'match /{document=**} { allow read, write: if false; }')
        for s in (b'match /{document=**} { allow read, write: if true; }',b'match /{document=**} { allow read, write: if false; } match /competitionEventAttendance/{id} { allow read: if true; }',b'match /{anything=**} { allow read: if true; } match /{document=**} { allow read, write: if false; }'):
            with self.assertRaises(ValueError):i.rules_closed(s)
def actual(stage,prod,candidate):
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        payload=root/"payload"
        h=b.build(stage,prod,candidate,payload)
        files,e=b.read_artifact(stage,b.STAGE_SHA)
        i.rules_closed(files["active.firestore.rules"])
        # Verify source-only candidate syntax and stage synthetic checks without cloud.
        for n in b.STAFF:
            for path,raw in files.items():
                if path.startswith(n+"/lib/"):
                    p=root/"test"/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw)
            for p in (payload/"modules"/n/"lib").rglob("*.js"):
                dest=root/"test"/n/"lib"/p.relative_to(payload/"modules"/n/"lib");dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(p.read_bytes())
        subprocess.run(["node",str(ROOT/"test_stage_attendance.cjs"),str(root/"test")],check=True)
        for p in (payload/"modules").rglob("*.js"):subprocess.run(["node","--check",str(p)],check=True)
        for p in (payload/"public").rglob("*.js"):
            (root/"browser.mjs").write_bytes(p.read_bytes());subprocess.run(["node","--check",str(root/"browser.mjs")],check=True)
        for n in b.STAFF:
            raw=(payload/"modules"/n/"lib"/"competitions"/(n+".js")).read_text()
            assert "requireSyntheticStaging)(req)" in raw and "staff.synthetic !== true" in raw
        s=(payload/"modules"/"xpHttp"/"lib"/"services"/"authoritativeXpService.js").read_text()
        assert all("exports."+name in s for name in ("autoAwardStagingSpartan","autoAwardStagingHonor","autoAwardStagingIron"))
        print("PASS_STAGE_EXACT_OVERLAY",len(h),"paths")
if __name__=="__main__":
    b.need(unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Checks)).wasSuccessful(),"Stage safeguards tests failed")
    if len(sys.argv)==4:actual(*(Path(x).resolve() for x in sys.argv[1:]))
