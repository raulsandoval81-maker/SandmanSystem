import io,json,os,unittest,zipfile
from pathlib import Path
from unittest.mock import patch
import production_release as r
class ReleaseTests(unittest.TestCase):
    def test_receipt(self):
        record,inv,h,m=r.bundle(Path(os.environ["RECOGNITION_AUDIT"]),Path(os.environ["RECOGNITION_STAGE"]))
        self.assertEqual(len(m["hosting"]),4);self.assertEqual(record["function"]["revision"],r.OLD_REV)
    def test_guard(self):
        e={"GITHUB_REPOSITORY":r.p.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":r.WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":r.p.PROJECT,"CONFIRM_APP":r.p.APP,"RECOGNITION_PHASE":r.PHASE,"CONFIRM_AUDIT":r.AUDIT_SHA,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
        r.guard(e)
        for k in e:
            with self.assertRaises(RuntimeError):r.guard({**e,k:"wrong"})
    def test_overlay_preserves_every_other_member(self):
        files={r.p.MODULE:b"original",r.SRC:b"old-ts","lib/shared.js":b"live-shared","package.json":b"{}", "package-lock.json":b"live-lock","other.txt":b"keep"}
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w") as z:
            for k,v in files.items():z.writestr(k,v)
        m={"compiled":{r.p.MODULE:r.sha(b"new"),"lib/shared.js":r.sha(b"staging-shared")},"source":{r.SOURCE_REPO:r.sha(b"new-ts")}}
        info={"dependencyDrift":["lib/shared.js"],"packageSha256":r.sha(b"{}"),"lockfileSha256":r.sha(b"live-lock")}
        with patch.object(r.p,"OLD_MODULE_SHA",r.sha(b"original")),patch.object(r,"OLD_TS_SHA",r.sha(b"old-ts")):
            updated,changes=r.archive_delta(buf.getvalue(),b"new",b"new-ts",m,info,fixture=True)
            self.assertEqual(changes,sorted([r.p.MODULE,r.SRC]))
            self.assertEqual(r.p.entries(updated),{**files,r.p.MODULE:b"new",r.SRC:b"new-ts"})
            with self.assertRaises(RuntimeError):r.archive_delta(buf.getvalue(),b"bad",b"new-ts",m,info,fixture=True)
    def test_build_modes(self):
        self.assertFalse(r.build_mode({"scripts":{"gcp-build":""}},{}))
        self.assertTrue(r.build_mode({"scripts":{"build":"tsc -p ."}},{"tsconfig.json":b"",r.SRC:b""}))
        with self.assertRaises(RuntimeError):r.build_mode({"scripts":{"build":"node unknown.js"}},{"tsconfig.json":b"",r.SRC:b""})
        with self.assertRaises(RuntimeError):r.build_mode({"scripts":{"build":"tsc -p ."}},{})
    def test_write_allowlist(self):
        w=r.Writes(None,{},{"a":"hash"},{"hash":b"blob"},"sites/sandman-main/versions/old")
        w.begin(b"payload")
        self.assertTrue(w.allowed(r.p.CF+r.p.PARENT+"/functions:generateUploadUrl","POST",{"environment":"GEN_2"},None,False))
        for url in [r.p.CF+r.p.PARENT+"/functions?functionId=other",r.p.CF+r.p.PARENT+"/functions/other?"+r.UPDATE,r.p.RUN+":setIamPolicy","https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents:commit"]:
            self.assertFalse(w.allowed(url,"POST",{},None,False))
        self.assertFalse(w.allowed(r.p.CF+r.p.TARGET+"?"+r.UPDATE,"PATCH",{},None,False))
        w.version="sites/sandman-main/versions/new"
        self.assertFalse(w.allowed(r.HOST+w.version+":populateFiles","POST",{"files":{"not-approved":"hash"}},None,False))
        self.assertFalse(w.allowed(r.HOST+r.CHANNEL+"/releases?versionName=sites%2Fsandman-main%2Fversions%2Fother","POST",{},None,False))
if __name__=="__main__":unittest.main()
