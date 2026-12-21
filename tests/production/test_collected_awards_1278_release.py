import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"scripts"/"production"))
import collected_awards_1278_release as release

def context():
    return {"GITHUB_REPOSITORY":release.REPO,"GITHUB_REF":"refs/heads/main",
            "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
            "GITHUB_WORKFLOW_REF":release.REPO+"/"+release.WORKFLOW+"@refs/heads/main",
            "CONFIRM_PROJECT":release.read.PROJECT,"CONFIRM_TARGET":release.TARGET,
            "GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}

class ReleaseTests(unittest.TestCase):
    def test_preflight_ignores_no_gate(self):
        env=context()
        release.guard(env,"preflight")
        for change in ({"GITHUB_RUN_ATTEMPT":"2"},{"GITHUB_REF":"refs/heads/other"},
                       {"CONFIRM_TARGET":"b"*40},{"AWARDS_APPROVAL":release.APPROVAL}):
            with self.assertRaises(RuntimeError):
                release.guard(env|change,"preflight")

    def test_release_needs_reviewed_receipt_and_exact_approval(self):
        env=context()
        for change in ({},{"AWARDS_APPROVAL":release.APPROVAL},{"REVIEWED_RECEIPT":"b"*64},
                       {"AWARDS_APPROVAL":"YES","REVIEWED_RECEIPT":"b"*64}):
            with self.assertRaises(RuntimeError):
                release.guard(env|change,"release")
        release.guard(env|{"AWARDS_APPROVAL":release.APPROVAL,"REVIEWED_RECEIPT":"b"*64},"release")

    def test_hunk_overlay_preserves_unrelated_live_bytes(self):
        before=b"line 1\nline 2\nline 3\nOLD\nline 5\nline 6\nline 7\n"
        after=before.replace(b"OLD",b"NEW")
        live=before.replace(b"line 7",b"live customization")
        self.assertEqual(release.overlay_asset("/profile",before,after,live),live.replace(b"OLD",b"NEW"))
        with self.assertRaises(RuntimeError):
            release.overlay_asset("/profile",before,after,live.replace(b"OLD",b"overlap"))

    def test_scope_adds_only_two_paths_and_keeps_unrelated_inventory(self):
        before={p:"0"*64 for p,value in release.PAGES.items() if value[0] is not None}
        before["/unrelated.js"]="9"*64
        assets={p:p.encode() for p in release.PAGES}
        result, blobs=release.overlay_inventory(before,assets)
        self.assertEqual(len(assets),7)
        self.assertEqual(len(set(result)-set(before)),2)
        self.assertEqual(result["/unrelated.js"],before["/unrelated.js"])
        self.assertEqual(len(blobs),7)
        with self.assertRaises(RuntimeError):
            release.overlay_inventory(before,assets|{"/unrelated.js":b"unreviewed"})

    def test_stale_receipt_stops_before_any_environment_step(self):
        prepare=({"review":"first"},("old","rollback"),{}, {}, {}, b"", {})
        with patch.object(release,"absent") as absent, patch.object(release,"stage_hosting") as stage:
            with self.assertRaisesRegex(RuntimeError,"receipt changed"):
                release.release("fake",prepare,"x"*64)
            absent.assert_not_called()
            stage.assert_not_called()

    def test_precompiled_callable_create_disables_buildpack_npm_scripts(self):
        storage = {"bucket":"test-bucket","object":"awards.zip","generation":"1"}
        with patch.object(release,"absent") as absent, \
             patch.object(release.cloud,"upload",return_value=storage) as upload, \
             patch.object(release,"journal"), \
             patch.object(release,"request",side_effect=RuntimeError("stop before network")) as request:
            with self.assertRaisesRegex(RuntimeError,"stop before network"):
                release.create_callable("fake",b"archive",{})
            self.assertEqual(absent.call_count,2)
            upload.assert_called_once_with("fake",b"archive")
            request.assert_called_once()
            _, method, url, body = request.call_args.args
            self.assertEqual(method,"POST")
            self.assertEqual(url,release.read.CF+release.cloud.PARENT+"/functions?functionId="+release.ENDPOINT)
            self.assertEqual(body["buildConfig"]["environmentVariables"],{"GOOGLE_NODE_RUN_SCRIPTS":""})
            self.assertEqual(body["buildConfig"]["source"],{"storageSource":storage})
            self.assertNotIn("environmentVariables",body["serviceConfig"])

    def test_unrelated_function_transport_route_is_denied_before_network(self):
        with patch.object(release,"build_opener") as opener:
            with self.assertRaises(RuntimeError):
                release.request("fake","POST",release.read.CF+release.cloud.PARENT+"/functions?functionId=another",{})
            opener.assert_not_called()

if __name__=="__main__":
    unittest.main()
