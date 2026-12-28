import importlib.util, io, unittest, zipfile
from pathlib import Path
from unittest.mock import patch
path=Path(__file__).resolve().parents[2]/"scripts/staging/weekend-clinic-1483-preflight.py"
if not path.exists(): path=Path(__file__).with_name("preflight.py")
spec=importlib.util.spec_from_file_location("clinic_preflight",path)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class ClinicPreflight(unittest.TestCase):
    def test_only_reviewed_delta(self):
        p="lib/modules/xpHttp.js"
        self.assertEqual(m.compare({p:"a"},{p:"b"},{p:"a"})[p]["status"],"approved_delta")
        self.assertEqual(m.compare({p:"a"},{p:"b"},{p:"c"})[p]["status"],"reconcile")
    def test_dependency_drift_is_never_approved(self):
        p="lib/services/staffAuthorization.js"
        self.assertEqual(m.compare({p:"a"},{p:"b"},{p:"a"})[p]["status"],"reconcile")
        self.assertEqual(m.compare({p:"a"},{p:"a"},{p:"c"})[p]["status"],"reconcile")
    def test_new_clinic_module(self):
        p="lib/services/weekendClinicAccess.js"
        self.assertEqual(m.compare({},{p:"b"},{})[p]["status"],"approved_delta")
    def test_archive_shape(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:z.writestr("lib/modules/xpHttp.js","x")
        self.assertEqual(m.archive_hashes(b.getvalue()),{"lib/modules/xpHttp.js":m.sha(b"x")})
    def test_archive_traversal_rejected(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:z.writestr("../bad","x")
        with self.assertRaises(RuntimeError):m.archive_hashes(b.getvalue())
    def test_fail_closed(self):
        with patch.dict("os.environ",{},clear=True):
            with self.assertRaises(RuntimeError):m.guard("sandman-combat-staging")
        with self.assertRaises(RuntimeError):m.guard("unrelated-project")
    def test_trusted_staging_workflow_only(self):
        env={"GITHUB_REPOSITORY":m.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
             "GITHUB_WORKFLOW_REF":m.REPO+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main",
             "GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":"sandman-combat-staging","CONFIRM_APP":m.APP}
        with patch.dict("os.environ",env,clear=True): m.guard("sandman-combat-staging")
        env["GITHUB_WORKFLOW_REF"]=m.REPO+"/"+m.WORKFLOW+"@refs/heads/main"
        with patch.dict("os.environ",env,clear=True):
            with self.assertRaises(RuntimeError):m.guard("sandman-combat-staging")
    def test_scope(self):
        self.assertEqual(set(m.TARGETS),{"xpHttp","incrementXp"})
        self.assertEqual(len(m.HOSTING),4)
        self.assertEqual(len(m.CHANGED),4)
