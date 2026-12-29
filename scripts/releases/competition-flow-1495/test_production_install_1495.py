import io,json,sys,unittest,zipfile
from pathlib import Path
import production_install_1495 as i
p=i.p
AUDIT=Path(sys.argv[1]);ACCEPT=Path(sys.argv[2])
if len(sys.argv)>3:p.candidate_root=lambda:Path(sys.argv[3])
class Tests(unittest.TestCase):
    def test_guard(self):
        e={"GITHUB_REPOSITORY":p.REPO,"GITHUB_ACTOR":p.REPO.split("/")[0],"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":i.WORKFLOW,"CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":p.APP,"COMPETITION_PHASE":i.PHASE,"CONFIRM_AUDIT":i.AUDIT_SHA,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
        i.guard(e)
        for k in e:
            with self.assertRaises(ValueError):i.guard({**e,k:"wrong"})
    def test_exact_bundle(self):
        r,m,f=i.bundle(AUDIT,ACCEPT)
        self.assertEqual(tuple(i.ORDER),("xpHttp","incrementXp","listCompetitionEvents","upsertCompetitionEvent"))
        self.assertEqual(len(m["hosting"]),9);self.assertEqual(len(m["functions"]),4)
        self.assertEqual(len(f),25)
        self.assertEqual(r["hostingRollback"]["fileCount"],3224)
    def test_host_preserve(self):
        r,m,f=i.bundle(AUDIT,ACCEPT)
        inv={"/"+k.removeprefix("public/"):"old" for k in m["hosting"] if k!=p.NEW_HOST}
        inv["/unrelated"]="untouched"
        target,blobs=i.hosting_overlay(inv,m["hosting"],f)
        self.assertEqual(target["/unrelated"],"untouched");self.assertEqual(len(target),len(inv)+1)
        self.assertEqual(len(blobs),9)
        with self.assertRaises(ValueError):i.hosting_overlay({**inv,"/"+p.NEW_HOST.removeprefix("public/"):"unexpected"},m["hosting"],f)
    def test_archive_preserve(self):
        for n in p.TARGETS:
            replace,add=i.delta_scope(n)
            original={"package.json":b'{"scripts":{"gcp-build":""}}',"package-lock.json":b"{}","unrelated":b"keep",**{k:b"old" for k in replace}}
            out=io.BytesIO()
            with zipfile.ZipFile(out,"w") as z:
                for k,v in original.items():z.writestr(k,v)
            raw=out.getvalue();e={"archiveSha256":p.sha(raw),"fileCount":len(original),"memberHashesSha256":p.canonical({k:p.sha(v) for k,v in original.items()}),"package":p.package_info(original)}
            delta={k:b"new" for k in replace|add}
            self.assertEqual(p.entries(i.overlay(n,raw,e,delta)),{**original,**delta})
            with self.assertRaises(ValueError):i.overlay(n,raw,e,{**delta,"unrelated":b"bad"})
            with self.assertRaises(ValueError):i.overlay(n,raw+b"bad",e,delta)
    def test_write_gate(self):
        raw=b"exact archive";w=i.Writes(None,{"rewrites":[]},{"/test":"digest"},{"digest":b"gzip"},i.SITE+"/versions/old")
        slot={"bucket":i.UPLOAD_BUCKET,"object":"verified.zip"};url="https://storage.googleapis.com/"+i.UPLOAD_BUCKET+"/verified.zip?signature=fixture"
        function=lambda n:"https://cloudfunctions.googleapis.com/v2/"+i.PARENT+"/functions/"+n+"?updateMask=buildConfig.source"
        body=lambda n:{"name":i.PARENT+"/functions/"+n,"buildConfig":{"source":{"storageSource":slot}}}
        w.begin_source("xpHttp",raw);w.slots[url]=(w.pending,slot)
        self.assertTrue(w.allowed(url,"PUT",None,raw,True))
        self.assertFalse(w.allowed(url,"PUT",None,b"wrong",True))
        self.assertFalse(w.allowed(function("xpHttp"),"PATCH",body("xpHttp"),None,False))
        w.uploaded.add(url)
        self.assertTrue(w.allowed(function("xpHttp"),"PATCH",body("xpHttp"),None,False))
        for n in ("incrementXp","listMyCompetitionEvents","spartanSessionCall"):
            self.assertFalse(w.allowed(function(n),"PATCH",body(n),None,False))
        self.assertFalse(w.allowed(function("xpHttp").replace("buildConfig.source","serviceConfig"),"PATCH",body("xpHttp"),None,False))
        self.assertFalse(w.allowed("https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents:test","POST",{},None,False))
        self.assertFalse(w.allowed("https://firebaserules.googleapis.com/v1/projects/sandmandashboard/releases/cloud.firestore","PATCH",{},None,False))
        self.assertFalse(w.allowed("https://iam.googleapis.com/v1/projects/sandmandashboard:setIamPolicy","POST",{},None,False))
        w.version=i.SITE+"/versions/new"
        self.assertTrue(w.allowed("https://firebasehosting.googleapis.com/v1beta1/"+w.version+":populateFiles","POST",{"files":{"/test":"digest"}},None,False))
        self.assertFalse(w.allowed("https://firebasehosting.googleapis.com/v1beta1/"+w.version+":populateFiles","POST",{"files":{"/stray":"digest"}},None,False))
        self.assertTrue(w.allowed("https://upload-firebasehosting.googleapis.com/upload/"+w.version+"/files/digest","POST",None,b"gzip",False))
        self.assertFalse(w.allowed("https://upload-firebasehosting.googleapis.com/upload/"+w.version+"/files/digest","POST",None,b"bad",False))
        self.assertFalse(w.allowed("https://firebasehosting.googleapis.com/v1beta1/"+i.SITE+"/releases?versionName=sites%2Fsandman-main%2Fversions%2Fother","POST",{},None,False))
    def test_rollback_and_upload_order(self):
        self.assertEqual(set(i.ORDER),set(p.TARGETS))
        with self.assertRaises(ValueError):i.delta_scope("listMyCompetitionEvents")
if __name__=="__main__":
    assert unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)).wasSuccessful()
