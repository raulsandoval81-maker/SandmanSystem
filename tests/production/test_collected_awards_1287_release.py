import io
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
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

    def test_all_four_assets_use_both_origins_and_legacy_or_other_paths_are_rejected(self):
        opener=MagicMock()
        opener.open.return_value.__enter__.side_effect=lambda: io.BytesIO(b"same")
        with patch.object(release,"build_opener",return_value=opener):
            for path in release.PAGES:
                self.assertEqual(release.served(path),b"same")
            seen=[entry.args[0].full_url for entry in opener.open.call_args_list]
            self.assertEqual(len(seen),8)
            self.assertEqual({u.split("?")[0] for u in seen},
                             {origin+path for origin in release.awards.ORIGINS for path in release.PAGES})
            for path in ("/athletes/profile/adult-profile.html","/unrelated"):
                with self.assertRaises(RuntimeError):
                    release.served(path)
            self.assertEqual(opener.open.call_count,8)

    def test_disagreeing_origins_fail(self):
        opener=MagicMock()
        opener.open.return_value.__enter__.side_effect=[io.BytesIO(b"one"),io.BytesIO(b"two")]
        with patch.object(release,"build_opener",return_value=opener):
            with self.assertRaisesRegex(RuntimeError,"Production origins disagree"):
                release.served(next(iter(release.PAGES)))

    def test_publish_checks_all_four_assets_with_this_release_reader(self):
        before=("old-release","old-version")
        assets={p:p.encode() for p in release.PAGES}
        with patch.object(release.hosting,"latest",return_value=before), patch.object(release.hosting,"post_host"), \
             patch.object(release.hosting,"live_identity",return_value=("new-release","new-version")), \
             patch.object(release.hosting,"reconcile"), patch.object(release,"served",side_effect=assets.get) as served, \
             patch.object(release.awards,"served",side_effect=AssertionError("legacy reader must not be used")):
            self.assertEqual(release.publish_hosting("fake",before,assets,"new-version"),
                             ("new-release","new-version"))
            self.assertEqual({c.args[0] for c in served.call_args_list},set(release.PAGES))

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
             patch.object(release,"publish_hosting") as publish:
            with self.assertRaises(RuntimeError):
                release.release("fake",prep,release.read.digest(receipt))
            publish.assert_not_called()

if __name__=="__main__":
    unittest.main()
