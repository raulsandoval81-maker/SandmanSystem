import unittest
from unittest.mock import Mock, patch

from release import APPROVAL, SHA, deploy, guard, p, receipt, stable_config
from pathlib import Path
from tempfile import TemporaryDirectory

HEAD="e"*40
ENV={"GITHUB_REPOSITORY":p.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_WORKFLOW_REF":p.WORKFLOW,
     "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":p.PROJECT,
     "ATHLETE_OS_ACTION":"athlete-os-cleanup-publish","ATHLETE_OS_RELEASE_ID":"athlete-os-cleanup-1039",
     "ATHLETE_OS_RELEASE_APPROVAL":APPROVAL,"ATHLETE_OS_SOURCE":HEAD,"GITHUB_SHA":HEAD,"AVATAR_MODE":"deploy"}

class Release(unittest.TestCase):
    def test_exact_staging_dispatch_only(self):
        guard(ENV,HEAD)
        for change in ({"CONFIRM_PROJECT":"sandmandashboard"},{"GITHUB_RUN_ATTEMPT":"2"},
                       {"ATHLETE_OS_RELEASE_APPROVAL":""},{"ATHLETE_OS_ACTION":"athlete-os-cleanup-readonly"},
                       {"GITHUB_REF":"refs/heads/topic"},{"GITHUB_SHA":SHA}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                guard(ENV|change,HEAD)

    def test_tampered_receipt_rejects_before_parse(self):
        with TemporaryDirectory() as tmp:
            f=Path(tmp)/"receipt.json"
            f.write_text("{}")
            with self.assertRaisesRegex(ValueError,"checksum"):
                receipt(f,{})
            
    def test_baseline_drift_makes_no_release_calls(self):
        with patch("release.p.inspect",return_value={"drift":True}), patch("release.cloud.request") as request:
            with self.assertRaisesRegex(ValueError,"differs"):
                deploy("fixture",Path.cwd(),{},{"drift":False},b"archive",function_token="practice")
            request.assert_not_called()

    def test_missing_permissions_stop_before_upload(self):
        state={"callable":{"revision":"prior"},"hosting":{"release":"old-r","rollbackVersion":"old-v"}}
        row={"serviceConfig":{"serviceAccountEmail":"fixture@"+p.PROJECT+".iam.gserviceaccount.com"}}
        with patch("release.p.inspect",return_value=state), patch("release.p.function_state",return_value=state["callable"]), \
                patch("release.cloud.request",return_value=row) as request, patch("release.readiness.checks",return_value={
                    "Function update and source permissions":{"status":"blocked","detail":"Missing update"}}),patch("release.cloud.permission_probe",return_value={"firebasehosting.sites.update"}),patch("release.save"):
            with self.assertRaisesRegex(ValueError,"Missing update"):
                deploy("fixture",Path.cwd(),{},state,b"archive",function_token="practice")
            self.assertEqual(request.call_args.args,("practice",p.FUNCTIONS+p.CALLABLE))

    def test_missing_or_same_credentials_stop_before_cloud_access(self):
        for function_token in ("","hosting","has space"):
            with self.subTest(function_token=function_token), patch("release.p.inspect") as inspect:
                with self.assertRaisesRegex(ValueError,"distinct staging credentials"):
                    deploy("hosting",Path.cwd(),{}, {},b"archive",function_token=function_token)
                inspect.assert_not_called()

    def test_function_upload_uses_practice_and_hosting_reads_use_staging(self):
        state={"callable":{"revision":"prior"},"hosting":{"release":"old-r","rollbackVersion":"old-v"}}
        with patch("release.p.inspect",return_value=state) as inspect, \
                patch("release.p.function_state",return_value=state["callable"]) as function_read, \
                patch("release.h.active",return_value=("old-r","old-v")) as hosting_read, \
                patch("release.cloud.request",side_effect=[{},RuntimeError("stop at upload")]) as request, \
                patch("release.readiness.checks",return_value={"archive":{"status":"pass"}}) as readiness, patch("release.cloud.permission_probe",return_value={"firebasehosting.sites.update"}),patch("release.save"):
            with self.assertRaisesRegex(RuntimeError,"stop at upload"):
                deploy("hosting",Path.cwd(),{},state,b"archive",function_token="practice")
            self.assertEqual(inspect.call_args.args[0],"hosting")
            self.assertEqual(function_read.call_args.args,("practice",))
            self.assertEqual(hosting_read.call_args.args,("hosting",))
            self.assertEqual(readiness.call_args.args[1],"practice")
            self.assertEqual(request.call_args.args[0],"practice")
            self.assertTrue(request.call_args.args[1].endswith("functions:generateUploadUrl"))

    def test_missing_hosting_update_stops_before_function_upload(self):
        state={"callable":{"revision":"prior"},"hosting":{"release":"old-r","rollbackVersion":"old-v"}}
        with patch("release.p.inspect",return_value=state), \
                patch("release.p.function_state",return_value=state["callable"]), \
                patch("release.cloud.request",return_value={}) as request, \
                patch("release.readiness.checks",return_value={}), \
                patch("release.cloud.permission_probe",return_value=set()) as probe, patch("release.save"):
            with self.assertRaisesRegex(ValueError,"Missing firebasehosting.sites.update"):
                deploy("hosting",Path.cwd(),{},state,b"archive",function_token="practice")
            self.assertEqual(probe.call_args.args[0],"hosting")
            self.assertEqual(request.call_count,1)

    def test_source_only_config_comparison(self):
        row={"buildConfig":{"runtime":"nodejs22","entryPoint":"challengeBlockCall","source":{}},"serviceConfig":{"revision":"r1","timeoutSeconds":60}}
        self.assertEqual(stable_config(row),stable_config({**row,"serviceConfig":{**row["serviceConfig"],"revision":"r2"}}))
        self.assertNotEqual(stable_config(row),stable_config({**row,"serviceConfig":{"revision":"r2","timeoutSeconds":61}}))

if __name__=="__main__": unittest.main()
