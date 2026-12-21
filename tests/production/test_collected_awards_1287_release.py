import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"scripts"/"production"))
import collected_awards_1287_release as release

def env():
    return {"GITHUB_REPOSITORY":release.awards.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
            "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":release.awards.REPO+"/"+release.WORKFLOW+"@refs/heads/main",
            "CONFIRM_PROJECT":release.read.PROJECT,"CONFIRM_TARGET":release.TARGET,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}

class ProtectedStripeRelease(unittest.TestCase):
    def test_manual_protected_first_attempt_and_exact_target(self):
        release.guard(env(),"preflight")
        for override in ({"GITHUB_EVENT_NAME":"push"},{"GITHUB_RUN_ATTEMPT":"2"},{"CONFIRM_HEAD":"c"*40},
                         {"CONFIRM_TARGET":release.BASE},{"AWARDS_APPROVAL":release.APPROVAL}):
            with self.assertRaises(RuntimeError):
                release.guard(env()|override,"preflight")
        with self.assertRaises(RuntimeError):
            release.guard(env(),"release")
        release.guard(env()|{"AWARDS_APPROVAL":release.APPROVAL,"REVIEWED_RECEIPT":"b"*64},"release")

    def test_hosting_scope_strictly_four_and_no_other_asset_changes(self):
        before={k:b"before" for k in release.PAGES}
        inv={k:"hash" for k in release.PAGES}|{"/unchanged":"keep"}
        release.exact_assets(inv,before,before)
        with self.assertRaises(RuntimeError):
            release.exact_assets(inv,before|{next(iter(before)):b"bad"},before)
        after={k:b"after" for k in release.PAGES}
        target,_=release.overlay_inventory(inv,after)
        self.assertEqual(target["/unchanged"],"keep")
        self.assertEqual({k for k in inv if inv[k]!=target[k]},set(release.PAGES))
        with self.assertRaises(RuntimeError):
            release.overlay_inventory(inv,after|{"/unchanged":b"bad"})

    def test_no_staging_for_mismatched_receipt(self):
        prep=({"release":"verified-belt-stripes"},None,None,None,None,None,None,None,None)
        with patch.object(release,"stage_hosting") as stage, patch.object(release.cloud,"upload") as upload:
            with self.assertRaises(RuntimeError):
                release.release("fake",prep,"wrong")
            stage.assert_not_called()
            upload.assert_not_called()

    def test_exact_existing_function_source_only_and_no_update_when_drifted(self):
        url=urlsplit(release.FUNCTION_UPDATE)
        self.assertTrue(url.path.endswith("/functions/collectedAthleteAwards"))
        self.assertEqual(parse_qs(url.query),{"updateMask":["buildConfig.source"]})
        old={"source":"old"}
        with patch.object(release.hosting,"latest",return_value=("changed","version")), patch.object(release.cloud,"upload") as upload:
            with self.assertRaises(RuntimeError):
                release.update_source("fake",b"archive",old,{},("before","version"),{})
            upload.assert_not_called()

    def test_wrong_updated_service_never_publishes(self):
        prior=("release","version")
        old={"source":{"generation":"111"},"serviceUid":"original"}
        new={"source":{"generation":"222"},"serviceUid":"other"}
        receipt={"release":"verified-belt-stripes","before":{}}
        prep=(receipt,prior,{}, {},old,{},b"archive",{}, {})
        with patch.object(release,"target_state",side_effect=[old,new]), patch.object(release.hosting,"latest",return_value=prior), \
             patch.object(release,"stage_hosting",return_value="candidate"), patch.object(release,"update_source",return_value=new["source"]), \
             patch.object(release.awards,"publish_hosting") as publish:
            with self.assertRaises(RuntimeError):
                release.release("fake",prep,release.read.digest(receipt))
            publish.assert_not_called()

if __name__=="__main__":
    unittest.main()
