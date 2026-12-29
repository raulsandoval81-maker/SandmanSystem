import io,json,sys,unittest,zipfile
from pathlib import Path
import production_readonly as p
ACCEPT=Path(sys.argv[1]);CANDIDATE=Path(sys.argv[2])
class Tests(unittest.TestCase):
    def test_guard(self):
        env={"GITHUB_REPOSITORY":p.REPO,"GITHUB_ACTOR":p.REPO.split("/")[0],"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":p.WORKFLOW,"CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":p.APP,"COMPETITION_PHASE":p.PHASE,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
        p.guard(env)
        for k in env:
            with self.assertRaises(ValueError):p.guard({**env,k:"wrong"})
    def test_receipt(self):
        self.assertTrue(p.acceptance(ACCEPT)["cleanupVerified"])
    def test_exact_retry(self):
        old=(CANDIDATE/"competitionParticipationPolicy.js").read_bytes()
        new=p.retry_policy(old)
        self.assertEqual(p.sha(new),"09ce452c1a422bde06a83d453748b1cf166ca48af1fda1b5aed16a30b7e9d372")
        self.assertEqual(new.replace(b"request.meta.eventId=id;request.meta.competitionLinked=true;",b"request.meta.competitionLinked=true;"),old)
        for corrupt in (old+b"\n",new,b"bad"):
            with self.assertRaises(ValueError):p.retry_policy(corrupt)
    def test_closed_rules(self):
        good=b"match /{document=**} { allow read, write: if false; }"
        p.rules_closed(good)
        for bad in (good+b" match /competitionEventAttendance/{id} { allow read: if true; }",good+b" match /{any=**} { allow read: if true; }",good.replace(b"false",b"true")):
            with self.assertRaises(ValueError):p.rules_closed(bad)
    def test_archive_scope(self):
        def pack(name):
            b=io.BytesIO()
            with zipfile.ZipFile(b,"w") as z:z.writestr(name,b"test")
            return b.getvalue()
        self.assertEqual(p.entries(pack("lib/entry.js")),{"lib/entry.js":b"test"})
        for name in ("../x","/absolute","lib/../x"):
            with self.assertRaises(ValueError):p.entries(pack(name))
    def test_compiled_package(self):
        good={"package.json":b'{"scripts":{"gcp-build":""}}',"package-lock.json":b"{}"}
        self.assertTrue(p.package_info(good)["compiledOnly"])
        for bad in ({**good,"src/example.ts":b"x"},{**good,"package.json":b'{"scripts":{"gcp-build":"npm run build"}}'}):
            with self.assertRaises(ValueError):p.package_info(bad)
if __name__=="__main__":
    assert unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)).wasSuccessful()
