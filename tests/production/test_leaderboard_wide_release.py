import gzip
import importlib
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"scripts"/"production"))
m=importlib.import_module("leaderboard_wide_release")

class Guard(unittest.TestCase):
    def env(self):
        head="a"*40
        return {"GITHUB_REPOSITORY":m.REPO,"GITHUB_REF":"refs/heads/main",
            "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
            "GITHUB_WORKFLOW_REF":m.REPO+"/.github/workflows/leaderboard-wide-protected.yml@refs/heads/main",
            "CONFIRM_PROJECT":m.read.PROJECT,"GITHUB_SHA":head,"CONFIRM_HEAD":head,"CONFIRM_TARGET":m.TARGET}

    def test_dispatch_two_distinct_modes(self):
        e=self.env()
        m.guard(e,"preflight")
        with self.assertRaises(RuntimeError):
            m.guard(e,"release")
        e |= {"WIDE_APPROVAL":m.APPROVAL,"REVIEWED_RECEIPT":"b"*64}
        m.guard(e,"release")
        for field,value in [("GITHUB_EVENT_NAME","pull_request"),("GITHUB_RUN_ATTEMPT","2"),
                ("GITHUB_REF","refs/heads/feature"),("CONFIRM_TARGET","c"*40),("CONFIRM_HEAD","d"*40)]:
            with self.assertRaises(RuntimeError):
                m.guard(e | {field:value},"release")
        with self.assertRaises(RuntimeError):
            m.guard(e,"preflight")

    def test_hosting_preserves_every_unrelated_file(self):
        base={p:"before" for p in m.PAGES}|{"/unrelated":"keep"}
        assets={p:p.encode() for p in m.PAGES}
        post,blobs=m.overlay(base,assets)
        self.assertEqual(post["/unrelated"],"keep")
        self.assertEqual(set(post),set(base))
        for p in m.PAGES:
            self.assertEqual(gzip.decompress(blobs[post[p]]),assets[p])
        with self.assertRaises(RuntimeError):
            m.overlay(base,assets | {"/unrelated":b"no"})

    def test_parent_js_overlay_is_narrow_and_rejects_drift(self):
        src=b'    renderAthlete(athlete);\nlet spartanRenderRequest = 0;\n'
        dst=b'    renderAthlete(athlete);\n    void renderSandmanWideConsent(athleteUid);\nlet consentRenderRequest = 0;\nlet spartanRenderRequest = 0;\n'
        self.assertEqual(m.parent_overlay(m.PARENT_JS,b'// live only\n'+src,src,dst),b'// live only\n'+dst)
        with self.assertRaises(RuntimeError):
            m.parent_overlay(m.PARENT_JS,src+src,src,dst)
        with self.assertRaises(RuntimeError):
            m.parent_overlay(m.PARENT_JS,src,src,dst+b'// unreviewed other change')

    def test_existing_feature_flag_must_be_off(self):
        m.dark({"serviceConfig":{}})
        m.dark({"serviceConfig":{"environmentVariables":{m.FLAG:"false"}}})
        with self.assertRaises(RuntimeError):
            m.dark({"serviceConfig":{"environmentVariables":{m.FLAG:"true"}}})

    def test_receipt_mismatch_cannot_reach_cloud_writes(self):
        result=({"evidence":"other"},None,None,None,None,None,None,None)
        with patch.object(m,"checked_permissions") as perms,patch.object(m,"stage_hosting") as stage:
            with self.assertRaisesRegex(RuntimeError,"no writes"):
                m.release("unused",result,"f"*64)
            perms.assert_not_called()
            stage.assert_not_called()

    def test_read_only_mode_does_not_call_release(self):
        with patch.dict(os.environ,self.env(),clear=True),patch.object(m,"package_inputs"),patch.object(m,"preflight") as pre,patch.object(m,"release") as deploy,patch.object(m.subprocess,"check_output",return_value="fake"):
            m.main(["preflight","fake"])
            pre.assert_called_once()
            deploy.assert_not_called()

if __name__=="__main__":
    unittest.main()
