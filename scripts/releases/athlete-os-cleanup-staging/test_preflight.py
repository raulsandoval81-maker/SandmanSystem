import json
import unittest
from unittest.mock import patch
from preflight import CALLABLE, PROJECT, REPO, WORKFLOW, function_state, guard, hosting, inspect, package

HEAD="a"*40
ENV={"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main","GITHUB_WORKFLOW_REF":WORKFLOW,
     "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":PROJECT,
     "ATHLETE_OS_ACTION":"athlete-os-cleanup-readonly","ATHLETE_OS_RELEASE_ID":"athlete-os-cleanup-1039",
     "ATHLETE_OS_SOURCE":HEAD,"GITHUB_SHA":HEAD,"AVATAR_MODE":"preflight"}

class Preflight(unittest.TestCase):
    def test_scope_and_guard(self):
        self.assertEqual(len(package()["candidate"]),19)
        guard(ENV,HEAD)
        for bad in ({"CONFIRM_PROJECT":"sandmandashboard"},{"GITHUB_REF":"refs/heads/feature"},
                    {"ATHLETE_OS_SOURCE":"b"*40},{"AVATAR_MODE":"deploy"},{"GITHUB_RUN_ATTEMPT":"2"}):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                guard(ENV | bad,HEAD)

    def test_callable_read_uses_fixed_staging_resource(self):
        fx={"name":CALLABLE,"environment":"GEN_2","state":"ACTIVE","buildConfig":{"entryPoint":"challengeBlockCall",
            "sourceProvenance":{"resolvedStorageSource":{"bucket":"sandbox-bucket","object":"archive.zip","generation":"1"}}},
            "serviceConfig":{"revision":"challengeblockcall-001","serviceAccountEmail":f"fixture@{PROJECT}.iam.gserviceaccount.com"}}
        with patch.object(hosting,"read",return_value=json.dumps(fx).encode()) as read:
            state=function_state("scoped")
        args,kwargs=read.call_args
        self.assertIn(CALLABLE,args[0])
        self.assertEqual(set(kwargs),{"token"})
        self.assertEqual(state["source"]["generation"],"1")

    def test_baseline_read_only_and_drift(self):
        data=package()
        live={p:"b"*64 for p in data["candidate"] if p not in data["additions"]}
        live.update({f"/fixture-{n}":"c"*64 for n in range(110)})
        marker={"projectId":PROJECT,"environment":"staging","syntheticDataOnly":True}
        good=(f"sites/{PROJECT}/releases/x",f"sites/{PROJECT}/versions/y")
        row={"status":"FINALIZED","fileCount":str(len(live)),"config":{}}
        with patch.object(hosting,"active",return_value=good) as active, patch.object(hosting,"api",return_value=row) as api, \
             patch.object(hosting,"files",return_value=live), patch.object(hosting,"public",return_value=json.dumps(marker)), \
             patch("preflight.function_state",return_value={"revision":"r1"}):
            self.assertTrue(inspect("t",data,HEAD)["readOnly"])
            self.assertTrue(all(c.args[1]=="GET" for c in api.call_args_list))
            row["fileCount"]=str(len(live)+1)
            with self.assertRaisesRegex(ValueError,"expected .* read"):
                inspect("t",data,HEAD)
            for invalid in (True, None, " 123 ", "123.0"):
                row["fileCount"]=invalid
                with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError,"not an integer"):
                    inspect("t",data,HEAD)
            row["fileCount"]=len(live)
            self.assertTrue(inspect("t",data,HEAD)["readOnly"])

            active.side_effect=[good,(good[0],good[1]+"changed")]
            with self.assertRaisesRegex(ValueError,"changed"):
                inspect("t",data,HEAD)

if __name__=="__main__": unittest.main()
