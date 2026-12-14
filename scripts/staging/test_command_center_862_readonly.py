"""Offline safety regressions for Command Center #862 GET-only staging preflight."""
import importlib.util
import os
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("command_center_readonly",
                                                Path(__file__).with_name("command-center-862-readonly.py"))
cc = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(cc)


class CommandCenterReadOnlyTests(TestCase):
    def test_requires_exact_staging_workflow_and_project(self):
        expected = {
            "GITHUB_REPOSITORY": cc.REPO,
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_WORKFLOW_REF": cc.WORKFLOW_REF,
            "GITHUB_RUN_ATTEMPT": "1",
            "CONFIRM_PROJECT": cc.PROJECT,
            "COMMAND_CENTER_ACTION": cc.ACTION,
        }
        with patch.dict(os.environ, expected, clear=True):
            cc.guard()
        for field in expected:
            bad = dict(expected)
            bad[field] = "untrusted"
            with self.subTest(field=field), patch.dict(os.environ, bad, clear=True):
                with self.assertRaises(RuntimeError):
                    cc.guard()
        with patch.dict(os.environ, {**expected, "COMMAND_CENTER_APPROVAL": "ANY"}, clear=True):
            with self.assertRaises(RuntimeError):
                cc.guard()

    def test_reviewed_source_has_exact_fifteen_paths(self):
        self.assertEqual(len(cc.CHANGED), 15)
        self.assertEqual(len(set(cc.CHANGED)), 15)
        self.assertEqual(len(cc.HOSTING), 7)
        self.assertEqual(len(cc.FUNCTIONS), 3)
        self.assertEqual(cc.MERGED_SHA, "23b910d9c1a2d7ddf6c829be505725a4d16862b6")
        self.assertFalse((ROOT / ("public" + cc.PRIVATE_INVENTORY_PATH)).exists())
        reviewed = cc.source()
        self.assertEqual(len(reviewed), 15)

    def test_only_approved_index_append_is_accepted(self):
        reviewed = cc.git("show", cc.MERGED_SHA + ":functions/src/index.ts")
        self.assertTrue(cc.index_source_matches(reviewed, reviewed))
        self.assertTrue(cc.index_source_matches(reviewed, reviewed + cc.APPROVED_INDEX_SUFFIX))
        self.assertFalse(cc.index_source_matches(reviewed, reviewed + b"\n// other change\n"))
        self.assertFalse(cc.index_source_matches(reviewed, reviewed.replace(
            b"getCommandCenterSnapshot", b"changedCommandCenterSnapshot")))
        self.assertFalse(cc.index_source_matches(
            reviewed, reviewed + cc.APPROVED_INDEX_SUFFIX + b"\n// extra\n"))

    def test_only_exact_reviewed_edge_case_billing_export_is_accepted(self):
        reviewed = cc.git("show", cc.MERGED_SHA + ":functions/src/index.ts")
        spartan = reviewed + cc.APPROVED_INDEX_SUFFIX
        anchor = cc.APPROVED_EDGE_CASE_INDEX_ANCHOR
        export = cc.APPROVED_EDGE_CASE_INDEX_EXPORT
        self.assertEqual(spartan.count(anchor), 1)
        approved = spartan.replace(anchor, anchor + export, 1)
        self.assertEqual(approved, cc.git("show",
            "954962c6739a08932ae5e5c0ed56ed9842709674:functions/src/index.ts"))
        self.assertTrue(cc.index_source_matches(reviewed, approved))
        for changed in (approved + b"\n// unexpected\n",
                        approved.replace(export, export + export),
                        spartan + export,
                        approved.replace(b"getCommandCenterSnapshot", b"changedCommandCenterSnapshot")):
            self.assertFalse(cc.index_source_matches(reviewed, changed))

    def test_matches_exact_merged_administrative_dk_export_only(self):
        path = ":functions/src/index.ts"
        original = cc.git("show", cc.MERGED_SHA + path)
        prior = cc.git("show", "954962c6739a08932ae5e5c0ed56ed9842709674" + path)
        approved = cc.git("show", "702e894750ba8a5bc7df60878fd784791271a308" + path)
        export = cc.APPROVED_DK_INDEX_EXPORT
        self.assertEqual(approved.count(export), 1)
        self.assertEqual(approved.replace(export, b"", 1), prior)
        self.assertTrue(cc.index_source_matches(original, approved))
        for changed in (approved + b"\n// unexpected\n",
                        approved.replace(export, export + export),
                        prior + export,
                        approved.replace(b"getCommandCenterSnapshot", b"changedCommandCenterSnapshot")):
            self.assertFalse(cc.index_source_matches(original, changed))

    def test_matches_exact_merged_teen_nutrition_export_only(self):
        path = ":functions/src/index.ts"
        original = cc.git("show", cc.MERGED_SHA + path)
        prior = cc.git("show", "702e894750ba8a5bc7df60878fd784791271a308" + path)
        merged = cc.git("show", "138e7fbc17637cb6dfe5776e96b1108167647343" + path)
        addition = (
            b'\nexport { teenNutritionPlanCall } from '
            b'"./modules/athlete/teenNutritionPlanCall";\n'
        )
        self.assertEqual(merged, prior + addition)
        self.assertTrue(cc.index_source_matches(original, prior))
        self.assertTrue(cc.index_source_matches(original, merged))
        for changed in (merged + b" ", merged + addition,
                        merged.replace(b"getCommandCenterSnapshot", b"changedCommandCenterSnapshot")):
            self.assertFalse(cc.index_source_matches(original, changed))

    def test_reviewed_rules_add_only_server_private_collections(self):
        live = (ROOT / "scripts/staging/p0-containment/firestore.rules").read_text()
        reviewed = (ROOT / "firestore.rules").read_text()
        result = cc.rules_candidate(live, reviewed)
        self.assertEqual(set(result), {
            "liveRuleSha256", "reviewedRuleSha256", "inMemoryCandidateSha256"})
        self.assertNotEqual(result["liveRuleSha256"], result["inMemoryCandidateSha256"])

    def test_preexisting_command_center_rules_stop(self):
        reviewed = (ROOT / "firestore.rules").read_text()
        with self.assertRaises(RuntimeError):
            cc.rules_candidate(reviewed, reviewed)

    def test_unrelated_rules_drift_rejected(self):
        reviewed = (ROOT / "firestore.rules").read_text()
        stage = (ROOT / "scripts/staging/p0-containment/firestore.rules").read_text()
        stage = stage.replace("       DEFAULT CLOSED", "       SOMETHING ELSE", 1)
        with self.assertRaises(RuntimeError):
            cc.rules_candidate(stage, reviewed)

    def test_scripts_have_no_cloud_write_methods_or_deploys(self):
        content = Path(cc.__file__).read_text()
        self.assertNotIn("method=\"POST\"", content)
        self.assertNotIn("method=\"PATCH\"", content)
        self.assertNotIn("method=\"PUT\"", content)
        self.assertNotIn("\"functions\", \"deploy\"", content)
        self.assertNotIn("\"firestore:rules\"", content)
        self.assertIn('"deploymentAuthorized": False', content)


if __name__ == "__main__":
    main()
