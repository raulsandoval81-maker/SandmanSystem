import tempfile,unittest,json
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
import release

class DiagnosticTests(unittest.TestCase):
    def test_http_error_identifies_only_check_and_code(self):
        def fail():
            raise HTTPError("https://private.invalid/?secret=abc",403,"private message",{},None)
        with tempfile.TemporaryDirectory() as d,patch.object(release,"OUT",Path(d)/"receipt.json"),patch.object(release,"JOURNAL",{"events":[],"status":"STOP_NO_RETRY"}):
            with self.assertRaisesRegex(RuntimeError,"publication archive: HTTP 403"):
                release.checked("publication archive",fail)
            result=json.loads(release.OUT.read_text())
            self.assertEqual(result["events"][-1],{"stage":"READ_ONLY_HTTP_ERROR","check":"publication archive","httpStatus":403})
            self.assertNotIn("secret",json.dumps(result))
            self.assertNotIn("private message",json.dumps(result))
    def test_success_check_returns_original_result(self):
        with tempfile.TemporaryDirectory() as d,patch.object(release,"OUT",Path(d)/"receipt.json"),patch.object(release,"JOURNAL",{"events":[]}):
            self.assertEqual(release.checked("test",lambda x:x,123),123)

    def test_documented_production_permission_set(self):
        exact={"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeGet","cloudfunctions.functions.sourceCodeSet","cloudfunctions.operations.get","run.services.get","firebasehosting.sites.get","firebasehosting.sites.update"}
        account="889326401061-compute@developer.gserviceaccount.com"
        states={n:({"serviceConfig":{"serviceAccountEmail":account},"buildConfig":{"serviceAccount":"projects/sandmandashboard/serviceAccounts/"+account}},) for n in release.TARGETS}
        with tempfile.TemporaryDirectory() as d,patch.object(release,"OUT",Path(d)/"receipt.json"),patch.object(release,"JOURNAL",{"events":[]}),patch.object(release.read,"project_identity"),patch.object(release.read,"request",side_effect=[{"permissions":list(exact)},{"permissions":["iam.serviceAccounts.actAs"]}]) as req:
            release.scope_permissions("mock",states)
            self.assertEqual(set(req.call_args_list[0].args[2]),exact)
            self.assertEqual(req.call_args_list[1].args[2],("iam.serviceAccounts.actAs",))
        with tempfile.TemporaryDirectory() as d,patch.object(release,"OUT",Path(d)/"receipt.json"),patch.object(release,"JOURNAL",{"events":[]}),patch.object(release.read,"project_identity"),patch.object(release.read,"request",return_value={"permissions":list(exact-{"firebasehosting.sites.update"})}) as req:
            with self.assertRaisesRegex(RuntimeError,"permissions insufficient"):release.scope_permissions("mock",states)
            self.assertEqual(req.call_count,1)

if __name__=="__main__":unittest.main()
