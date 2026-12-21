import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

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

    def test_recovery_requires_its_own_approval_and_receipt(self):
        env=context()
        release.guard(env,"recovery-preflight")
        for approval in (None,release.APPROVAL):
            with self.assertRaisesRegex(RuntimeError,"approval and reviewed receipt"):
                release.guard(env|{"AWARDS_APPROVAL":approval,"REVIEWED_RECEIPT":"b"*64},"recovery-release")
        release.guard(env|{"AWARDS_APPROVAL":release.RECOVERY_APPROVAL,"REVIEWED_RECEIPT":"b"*64},
                      "recovery-release")

    def test_failed_target_is_bound_to_original_operation_and_service_absence(self):
        op={"name":release.FAILED_CREATE,"done":True,"metadata":{"target":release.FN,"verb":"create"},
            "error":{"code":3,"message":"Build "+release.FAILED_BUILD+" failed: TS5057"}}
        row={"name":release.FN,"state":"FAILED","environment":"GEN_2","labels":{"sandman-release":"awards-1278"},
             "buildConfig":{"runtime":"nodejs22","entryPoint":release.ENDPOINT,"serviceAccount":release.cloud.BUILDER,
                            "build":f"projects/{release.read.NUMBER}/locations/{release.read.REGION}/builds/{release.FAILED_BUILD}"},
             "serviceConfig":{"serviceAccountEmail":release.cloud.ACCOUNT},
             "stateMessages":[{"type":"CloudRunServiceNotFound","severity":"ERROR"}]}
        missing=HTTPError("https://example.invalid",404,"not found",None,
                          io.BytesIO(b'{"error":{"status":"NOT_FOUND"}}'))
        with patch.object(release,"request",side_effect=[op,row,missing]):
            self.assertEqual(release.failed_target("fake")["functionSnapshotSha256"],release.read.digest(row))
        for evidence in ([op|{"metadata":{"target":"another","verb":"create"}},row,missing],
                         [op,row|{"state":"ACTIVE"},missing],[op,row,{}]):
            with self.subTest(evidence=evidence), patch.object(release,"request",side_effect=evidence):
                with self.assertRaises(RuntimeError):
                    release.failed_target("fake")

    def test_missing_runtime_account_requires_the_exact_failed_build_and_no_service(self):
        op={"name":release.FAILED_CREATE,"done":True,"metadata":{"target":release.FN,"verb":"create"},
            "error":{"code":3,"message":"Build "+release.FAILED_BUILD+" failed: TS5057"}}
        row={"name":release.FN,"state":"FAILED","environment":"GEN_2","labels":{"sandman-release":"awards-1278"},
             "buildConfig":{"runtime":"nodejs22","entryPoint":release.ENDPOINT,"serviceAccount":release.cloud.BUILDER,
                            "build":f"projects/{release.read.NUMBER}/locations/{release.read.REGION}/builds/{release.FAILED_BUILD}"},
             "stateMessages":[{"type":"CloudRunServiceNotFound","severity":"ERROR"}]}
        missing=HTTPError("https://example.invalid",404,"not found",None,
                          io.BytesIO(b'{"error":{"status":"NOT_FOUND"}}'))
        with patch.object(release,"request",side_effect=[op,row,missing]) as request:
            self.assertEqual(release.failed_target("fake")["functionSnapshotSha256"],release.read.digest(row))
            self.assertEqual(request.call_count,3)
        for unexpected in (row|{"serviceConfig":{"serviceAccountEmail":"wrong@example.invalid"}},
                           row|{"buildConfig":row["buildConfig"]|{"build":""}},
                           row|{"buildConfig":row["buildConfig"]|{"build":"projects/wrong/locations/us-central1/builds/"+release.FAILED_BUILD}}):
            with patch.object(release,"request",side_effect=[op,unexpected]) as request:
                with self.assertRaisesRegex(RuntimeError,"runtime account differs or lacks exact build evidence"):
                    release.failed_target("fake")
                self.assertEqual(request.call_count,2)
        with patch.object(release,"request",side_effect=[op,row,{}]):
            with self.assertRaisesRegex(RuntimeError,"Cloud Run service exists"):
                release.failed_target("fake")

    def test_recovery_rechecks_target_and_patches_only_build_settings_and_pinned_runtime_account(self):
        failed={"functionSnapshotSha256":"a"*64}
        storage={"bucket":"fixture","object":"awards.zip","generation":"1"}
        with patch.object(release,"failed_target",side_effect=[failed,failed]) as target, \
             patch.object(release.cloud,"upload",return_value=storage), \
             patch.object(release,"journal"), \
             patch.object(release,"request",return_value={"name":"fixture-op"}) as request, \
             patch.object(release,"finish_callable",return_value="verified") as finish:
            self.assertEqual(release.repair_callable("fake",b"archive",{},failed),"verified")
            self.assertEqual(target.call_count,2)
            request.assert_called_once_with("fake","PATCH",release.RECOVERY_URL,
                {"name":release.FN,"buildConfig":{"source":{"storageSource":storage},
                                                 "environmentVariables":release.BUILD_ENV},
                 "serviceConfig":{"serviceAccountEmail":release.cloud.ACCOUNT}})
            self.assertTrue(release.RECOVERY_URL.endswith(
                "updateMask=buildConfig.source%2CbuildConfig.environmentVariables%2CserviceConfig.serviceAccountEmail"))
            finish.assert_called_once_with("fake","fixture-op",{})
        with patch.object(release,"failed_target",side_effect=[failed,{}]), \
             patch.object(release.cloud,"upload",return_value=storage), \
             patch.object(release,"request") as request:
            with self.assertRaisesRegex(RuntimeError,"changed before recovery update"):
                release.repair_callable("fake",b"archive",{},failed)
            request.assert_not_called()

    def test_recovery_cannot_use_create_receipt_or_stage_after_failed_target_drift(self):
        normal={"target":release.TARGET,"existingFunction":None}
        expected={"target":release.TARGET,"existingFunction":{"state":"FAILED"},
                  "operation":"failed-function-recovery"}
        with patch.object(release,"failed_target",return_value={}) as target, \
             patch.object(release,"stage_hosting") as stage:
            with self.assertRaisesRegex(RuntimeError,"different operation"):
                release.release("fake",(normal,None,None,None,None,None,None),
                                release.read.digest(normal),recovery=True)
            target.assert_not_called()
            with self.assertRaisesRegex(RuntimeError,"changed before Hosting staging"):
                release.release("fake",(expected,None,None,None,None,None,None),
                                release.read.digest(expected),recovery=True)
            stage.assert_not_called()

    def test_unrelated_patch_routes_are_denied_before_network(self):
        with patch.object(release,"build_opener") as opener:
            for url in (release.read.CF+release.FN, release.RECOVERY_URL.replace(release.ENDPOINT,"otherFunction"),
                        release.RECOVERY_URL.replace("buildConfig.source","serviceConfig")):
                with self.assertRaisesRegex(RuntimeError,"Unexpected awards API route"):
                    release.request("fake","PATCH",url,{})
            opener.assert_not_called()

    def test_hosting_resume_has_separate_approval(self):
        env=context()
        release.guard(env,"resume-preflight")
        for approval in (release.APPROVAL,release.RECOVERY_APPROVAL):
            with self.assertRaisesRegex(RuntimeError,"approval and reviewed receipt"):
                release.guard(env|{"AWARDS_APPROVAL":approval,"REVIEWED_RECEIPT":"c"*64},"resume-hosting")
        release.guard(env|{"AWARDS_APPROVAL":release.RESUME_APPROVAL,"REVIEWED_RECEIPT":"c"*64},
                      "resume-hosting")

    def test_resume_target_verifies_successful_operation_source_and_ready_service(self):
        source={"bucket":"fixture","object":"awards.zip","generation":"123"}
        op={"done":True,"name":release.REPAIRED_UPDATE,"response":{"name":release.FN,
            "buildConfig":{"sourceProvenance":{"resolvedStorageSource":source}}}}
        service={"name":release.SERVICE,"uid":"fixture","ingress":"INGRESS_TRAFFIC_ALL",
                 "terminalCondition":{"state":"CONDITION_SUCCEEDED"},"latestReadyRevision":"rev-1",
                 "latestCreatedRevision":"rev-1"}
        with patch.object(release,"request",side_effect=[op,service]) as request, \
             patch.object(release,"verify_callable",return_value=source):
            self.assertFalse(release.resume_target("fake",{})["transportReady"])
            self.assertEqual([c.args[1] for c in request.call_args_list],["GET","GET"])
        with patch.object(release,"request",side_effect=[op]) as request, \
             patch.object(release,"verify_callable",return_value=source|{"generation":"124"}):
            with self.assertRaisesRegex(RuntimeError,"differs from the reviewed repair"):
                release.resume_target("fake",{})
            request.assert_called_once()
        with patch.object(release,"request",side_effect=[op,service|{"latestCreatedRevision":"rev-2"}]), \
             patch.object(release,"verify_callable",return_value=source):
            with self.assertRaisesRegex(RuntimeError,"not fully ready"):
                release.resume_target("fake",{})

    def test_preflight_waits_for_operator_without_publishing_or_creating_a_receipt(self):
        target={"transportReady":False}
        with patch.object(release.read,"project_identity"), \
             patch.object(release.read,"request",side_effect=lambda token,url,need:{"permissions":need}), \
             patch.object(release,"resume_target",return_value=target), \
             patch.object(release,"hosting_baseline",return_value=(("r","v"),{},{},{},{})), \
             patch.object(release,"signed_out") as signed_out, patch.object(release,"journal") as journal, \
             patch.object(release,"stage_hosting") as stage:
            inputs=({},{},b"archive",{})
            self.assertIsNone(release.resume_preflight("fake",inputs,"a"*40))
            self.assertEqual(journal.call_args.args,("RESUME_ACCESS_PENDING_1278",))
            with self.assertRaisesRegex(RuntimeError,"access setup is still pending"):
                release.resume_preflight("fake",inputs,"a"*40,publish=True)
            signed_out.assert_not_called()
            stage.assert_not_called()

    def test_resume_cannot_reuse_create_or_recovery_receipt_and_never_recreates(self):
        target={"transportReady":True}
        receipt={"operation":"hosting-only-resume","existingFunction":target}
        prior=("old","rollback")
        args=(receipt,prior,{},{},{},b"archive",{})
        with patch.object(release,"resume_target",side_effect=[target,{}]) as check, \
             patch.object(release,"stage_hosting",return_value="candidate") as stage, \
             patch.object(release,"publish_hosting") as publish, \
             patch.object(release,"signed_out"), patch.object(release,"create_callable") as create, \
             patch.object(release,"repair_callable") as repair:
            with self.assertRaisesRegex(RuntimeError,"Exact Hosting resume receipt"):
                release.resume_hosting("fake",args,"x"*64)
            check.assert_not_called()
            stage.assert_not_called()
            with self.assertRaisesRegex(RuntimeError,"access changed before publication"):
                release.resume_hosting("fake",args,release.read.digest(receipt))
            stage.assert_called_once()
            publish.assert_not_called()
            create.assert_not_called()
            repair.assert_not_called()

    def test_resume_success_publishes_only_hosting_after_callable_checks(self):
        target={"transportReady":True}
        receipt={"operation":"hosting-only-resume","existingFunction":target}
        prior=("old","rollback")
        published=("new","candidate")
        with patch.object(release,"resume_target",return_value=target) as check, \
             patch.object(release,"stage_hosting",return_value="candidate"), \
             patch.object(release,"publish_hosting",return_value=published) as publish, \
             patch.object(release.hosting,"latest",return_value=published), \
             patch.object(release,"signed_out") as signed_out, patch.object(release,"journal") as journal, \
             patch.object(release,"create_callable") as create, patch.object(release,"repair_callable") as repair:
            release.resume_hosting("fake",(receipt,prior,{},{},{},b"archive",{}),release.read.digest(receipt))
            self.assertEqual(check.call_count,3)
            self.assertEqual(signed_out.call_count,3)
            publish.assert_called_once_with("fake",prior,{},"candidate")
            self.assertEqual(journal.call_args.args,("PASS_LIVE_AWARDS_1278",))
            create.assert_not_called()
            repair.assert_not_called()

    def test_unrelated_function_transport_route_is_denied_before_network(self):
        with patch.object(release,"build_opener") as opener:
            with self.assertRaises(RuntimeError):
                release.request("fake","POST",release.read.CF+release.cloud.PARENT+"/functions?functionId=another",{})
            opener.assert_not_called()

if __name__=="__main__":
    unittest.main()
