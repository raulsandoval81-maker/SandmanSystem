import argparse
import importlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "production"))
release = importlib.import_module("execute-command-center-v1-production")


class ExecutionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        folder = Path(tmp.name)
        self.args = argparse.Namespace(baseline=folder / "baseline.zip", package=folder / "package.zip",
                                       evidence=folder / "evidence.jsonl", deploy=None)
        self.args.baseline.write_bytes(b"baseline")
        self.args.package.write_bytes(b"package")
        self.before = {f"existing-{i}": "before" for i in range(129)}
        self.baseline = {"functions": {"fingerprints": self.before},
                         "firestore": {"rollbackRuleset": "previous-rules"},
                         "hosting": {"rollbackVersion": "previous-version"}}
        self.mock("gate.load_contract", return_value=self.baseline)
        self.mock("gate.verify_rollback")
        self.mock("payload", return_value=("rules", {}, b"compiled"))
        self.mock("operator_token", return_value="opaque-test-token")
        self.identities = self.mock("verify_identities")
        self.inventory = self.mock("inventory", return_value=self.before)
        self.mock("pf.founder_count", return_value=1)
        self.approval = self.mock("approval")
        self.create = self.mock("create")
        self.publish = self.mock("publish")

    def mock(self, name, **kwargs):
        module, _, attribute = name.rpartition(".")
        target = getattr(release, module) if module else release
        patcher = patch.object(target, attribute, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def test_preflight_does_not_write(self):
        release.execute(self.args)
        self.approval.assert_not_called()
        self.create.assert_not_called()
        self.publish.assert_not_called()
        self.assertIn("operator-preflight-passed", self.args.evidence.read_text())

    def test_approval_failure_does_not_use_operator_credentials(self):
        self.args.deploy = "123"
        self.approval.side_effect = RuntimeError("approval failed")
        with self.assertRaisesRegex(RuntimeError, "approval failed"):
            release.execute(self.args)
        self.identities.assert_not_called()
        self.create.assert_not_called()

    def test_missing_identity_access_blocks_all_mutations(self):
        self.args.deploy = "123"
        self.identities.side_effect = RuntimeError("access denied")
        with self.assertRaisesRegex(RuntimeError, "access denied"):
            release.execute(self.args)
        self.create.assert_not_called()
        self.publish.assert_not_called()

    def test_create_failure_preserves_evidence_and_stops(self):
        self.args.deploy = "123"
        self.create.side_effect = RuntimeError("create failed")
        with self.assertRaisesRegex(RuntimeError, "create failed"):
            release.execute(self.args)
        self.assertEqual(self.create.call_count, 1)
        self.assertIn("create-only:" + release.pf.FUNCTIONS[0], self.args.evidence.read_text())
        self.publish.assert_not_called()

    def test_existing_function_change_blocks_publish(self):
        self.args.deploy = "123"
        self.inventory.side_effect = [self.before, {**self.before, "existing-1": "changed",
                                                    **dict.fromkeys(release.TARGETS, "new")}]
        with self.assertRaisesRegex(RuntimeError, "existing Function changed"):
            release.execute(self.args)
        self.publish.assert_not_called()

    def test_three_creations_before_publish_and_acceptance_still_pending(self):
        self.args.deploy = "123"
        after = {**self.before, **dict.fromkeys(release.TARGETS, "new")}
        self.inventory.side_effect = [self.before, after, after]
        release.execute(self.args)
        self.assertEqual([c.args[1] for c in self.create.call_args_list], list(release.pf.FUNCTIONS))
        self.publish.assert_called_once()
        self.assertIn("DEPLOYED_PENDING_AUTHENTICATED_ACCEPTANCE", self.args.evidence.read_text())


class ProtectedApprovalTests(unittest.TestCase):
    def test_skipped_job_cannot_authorize_writes(self):
        workflow = {"path": release.APPROVAL_WORKFLOW, "event": "workflow_dispatch",
                    "run_attempt": 1, "head_branch": "main", "status": "completed", "conclusion": "success",
                    "repository": {"full_name": release.REPO}, "head_sha": "reviewed"}
        import json
        calls = [json.dumps(workflow), "reviewed", "", json.dumps({
            "total_count": 1, "jobs": [{"name": "approve", "conclusion": "skipped"}]})]
        with patch.object(release, "command", side_effect=calls):
            with self.assertRaisesRegex(RuntimeError, "approval job did not succeed"):
                release.approval("123", b"package")


class DirectIamVerificationTests(unittest.TestCase):
    def test_conditional_binding_does_not_establish_access(self):
        policy = {"bindings": [
            {"role": "roles/editor", "members": ["serviceAccount:" + release.ACCOUNT],
             "condition": {"expression": "false"}},
        ]}
        self.assertFalse(release.has_unconditional_binding(
            policy, "roles/editor", "serviceAccount:" + release.ACCOUNT))

    def test_deny_policy_stops_before_accepting_allow_grants(self):
        responses = [{"projectNumber": release.pf.NUMBER, "projectId": release.PROJECT},
                     [{"id": release.PROJECT, "type": "project"}],
                     [{"name": "existing-deny"}]]
        with patch.object(release, "cloud_json", side_effect=responses) as cloud:
            with self.assertRaisesRegex(RuntimeError, "deny policy requires review"):
                release.verify_runtime_build_policies()
        self.assertEqual(cloud.call_count, 3)

    def test_unexpected_ancestor_stops_policy_verification(self):
        responses = [{"projectNumber": release.pf.NUMBER, "projectId": release.PROJECT},
                     [{"id": release.PROJECT, "type": "project"}, {"id": "123", "type": "organization"}]]
        with patch.object(release, "cloud_json", side_effect=responses):
            with self.assertRaisesRegex(RuntimeError, "Unexpected project ancestry"):
                release.verify_runtime_build_policies()


class PreparedPublicationTests(unittest.TestCase):
    def test_actual_sprint4_ruleset_and_valid_hosting_version_are_accepted(self):
        ruleset = "projects/sandmandashboard/rulesets/ec1d8209-4d35-4650-b0cb-e6f304d04216"
        self.assertEqual(release.validate_publication_name(ruleset, "ruleset"), ruleset)
        self.assertEqual(release.validate_publication_name(release.PREPARED_VERSION, "version"),
                         release.PREPARED_VERSION)
        for invalid in (ruleset.replace("sandmandashboard", "sandman-combat-staging"),
                        ruleset + "/files", ruleset + "?ignored=true", ruleset + chr(92)):
            with self.subTest(name=invalid), self.assertRaisesRegex(RuntimeError, "Unexpected ruleset name"):
                release.validate_publication_name(invalid, "ruleset")

    def test_prepared_ruleset_is_verified_without_a_ruleset_create(self):
        name = "projects/sandmandashboard/rulesets/ec1d8209-4d35-4650-b0cb-e6f304d04216"
        baseline = {"hosting": {"rollbackVersion": release.PREPARED_VERSION}}
        responses = [{"config": {}}, {"source": {"files": [{"name": "firestore.rules", "content": "different"}]}}]
        with patch.object(release, "api", side_effect=responses) as api, patch.object(release.pf, "pages", return_value=[]):
            with self.assertRaisesRegex(RuntimeError, "Prepared ruleset bytes differ"):
                release.publish("token", baseline, "approved", {}, lambda **_: None, lambda: None,
                                prepared_ruleset=name)
        self.assertEqual([call.args[1] for call in api.call_args_list],
                         [release.pf.HOST + release.PREPARED_VERSION, release.pf.RULES + name])
        self.assertTrue(all(len(call.args) == 2 for call in api.call_args_list))

    def test_version_scoped_files_url_is_accepted(self):
        version = release.PREPARED_VERSION
        url = "https://upload-firebasehosting.googleapis.com/upload/" + version + "/files"
        self.assertEqual(release.checked_uploads(version,
                         {"uploadUrl": url, "uploadRequiredHashes": ["approved"]},
                         {"approved": b"bytes"}), [(url + "/approved", b"bytes")])

    def test_unapproved_hash_and_wrong_version_fail_independently(self):
        version = release.PREPARED_VERSION
        url = "https://upload-firebasehosting.googleapis.com/upload/" + version + "/files"
        with self.assertRaisesRegex(RuntimeError, "hash outside"):
            release.checked_uploads(version, {"uploadUrl": url, "uploadRequiredHashes": ["wrong"]}, {})
        with self.assertRaisesRegex(RuntimeError, "unexpected upload URL"):
            release.checked_uploads(version, {"uploadUrl": url.replace(version, "sites/other/versions/wrong"),
                                               "uploadRequiredHashes": ["approved"]}, {"approved": b"bytes"})

    def test_resume_cannot_reuse_original_protected_run(self):
        args = argparse.Namespace(
            baseline=MockPath(b"baseline"), package=MockPath(b"package"),
            deploy=str(release.PARTIAL_APPROVAL_RUN), resume_publication=True)
        with patch.object(release.gate, "load_contract"), patch.object(release, "payload", return_value=(None, None, None)):
            with self.assertRaisesRegex(RuntimeError, "fresh protected approval"):
                release.execute(args)


class MockPath:
    def __init__(self, data):
        self.data = data

    def read_bytes(self):
        return self.data
