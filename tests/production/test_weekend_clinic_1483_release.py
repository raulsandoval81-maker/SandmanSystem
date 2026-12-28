import importlib.util,io,json,sys,unittest,zipfile
from pathlib import Path
from unittest.mock import patch
root=Path(__file__).resolve().parents[2]/"scripts/releases/weekend-clinic-1483"
if not root.exists():root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
import prepare as p
def archive(files):
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w") as z:
        for k,v in files.items():z.writestr(k,v)
    return b.getvalue()
class OverlayTests(unittest.TestCase):
    def setUp(self):
        self.n="xpHttp"
        self.old={"lib/modules/xpHttp.js":b"old",p.ENGINE:b"engine","lib/policy/unchanged.js":b"honor","package.json":b"{}"}
        self.raw=archive(self.old)
        self.receipt={"archiveSha256":p.sha(self.raw),"modules":{k:{"live":p.sha(v)} for k,v in self.old.items()}}
        self.receipt["modules"][p.ACCESS]={"live":None}
        self.changes={"lib/modules/xpHttp.js":b"new",p.ENGINE:b"engine-clinic",p.ACCESS:b"clinic"}
    def test_preserves_all_other_archive_members(self):
        out=p.archive_members(p.overlay_archive(self.raw,self.changes,self.receipt,self.n))
        self.assertEqual(out,{**self.old,**self.changes})
    def test_any_extra_module_fails_closed(self):
        with self.assertRaises(RuntimeError):p.overlay_archive(self.raw,{**self.changes,"lib/policy/unchanged.js":b"no"},self.receipt,self.n)
    def test_changed_rollback_archive_refused(self):
        with self.assertRaises(RuntimeError):p.overlay_archive(archive({**self.old,"package.json":b"bad"}),self.changes,self.receipt,self.n)
    def test_missing_dependency_fails(self):
        self.receipt["modules"]["missing.js"]={"live":"wrong"}
        with self.assertRaises(RuntimeError):p.overlay_archive(self.raw,self.changes,self.receipt,self.n)
    def test_existing_clinic_rejected(self):
        raw=archive({**self.old,p.ACCESS:b"already"})
        with self.assertRaises(RuntimeError):p.overlay_archive(raw,self.changes,{"archiveSha256":p.sha(raw),"modules":{}},self.n)
    def test_scope(self):
        self.assertEqual(set(p.TARGETS),{"xpHttp","incrementXp"})
        self.assertEqual(len(p.HOSTING),3)
        self.assertNotEqual(p.ENGINE_NEW,p.STAGE_ENGINE_NEW)
    def test_stage_hosting_bytes(self):
        self.assertEqual(p.sha((root/"stage-practice.html").read_bytes()),p.STAGE_PRACTICE_HASH)
