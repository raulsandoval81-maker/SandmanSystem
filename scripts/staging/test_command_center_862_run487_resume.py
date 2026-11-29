"""Offline recovery tests: only the pinned failed target may be repaired."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
from unittest import TestCase
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("cc_resume", Path(__file__).with_name("command-center-run487-resume.py"))
r = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(r)


class ResumeTests(TestCase):
    def baseline(self):
        return {"staging": {"functionInventory": {
            f"{r.PARENT}/functions/original{i}": {"state": "ACTIVE", "revision": "old", "updateTime": "old"}
            for i in range(55)}}}

    def fixture(self):
        base = self.baseline()
        before = {**base["staging"]["functionInventory"], r.FAILED: r.FAILED_FINGERPRINT}
        rec = {"status": "READ_ONLY_EVIDENCE_CAPTURED_RECOVERY_NOT_AUTHORIZED",
               "project": r.cc.PROJECT, "failedRun": 46216995570,
               "deploymentAuthorized": False, "productionAuthorized": False,
               "live": {"original55Preserved": True, "rulesPreserved": True, "hostingPreserved": True,
                        "unexpectedFunctions": [], "functionCount": 56, "functionInventory": before},
               "operation": {"done": True, "errorCode": 3, "errorMessage": "TS5057", "target": r.FAILED}}
        return base, before, rec

    def test_pinned_partial_state_is_required(self):
        base, before, rec = self.fixture()
        with patch.object(r.cc, "approved_evidence", return_value=base), \
             patch.object(r.incident, "read_pinned", return_value=rec), \
             patch.dict(os.environ, {"COMMAND_CENTER_RECOVERY_JSON": "synthetic"}):
            self.assertEqual(r.approved(), (base, before))
            rec["live"]["functionInventory"] = dict(base["staging"]["functionInventory"])
            with self.assertRaises(RuntimeError):
                r.approved()

    def test_live_drift_stops_before_mutation(self):
        base, before, _ = self.fixture()
        changed = dict(before)
        changed.pop(r.FAILED)
        with patch.object(r.cc, "inventory", return_value=changed), \
             patch.object(r.cc, "verify_overlay_baseline") as overlay:
            with self.assertRaises(RuntimeError):
                r.verify_state("mock", base, before)
            overlay.assert_not_called()

    def test_exact_separate_recovery_approval_required(self):
        env = {"GITHUB_REPOSITORY": r.cc.REPO, "GITHUB_REF": "refs/heads/main",
               "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": r.cc.WORKFLOW,
               "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": r.cc.PROJECT,
               "COMMAND_CENTER_ACTION": r.ACTION, "COMMAND_CENTER_RECOVERY_APPROVAL": r.APPROVAL,
               "COMMAND_CENTER_TRANSPORT_APPROVAL": r.cc.TRANSPORT_APPROVAL}
        with patch.dict(os.environ, env, clear=True):
            r.guard(True)
            os.environ["COMMAND_CENTER_RECOVERY_APPROVAL"] = r.cc.APPROVAL
            with self.assertRaises(RuntimeError):
                r.guard(True)

    def test_recover_repairs_only_failed_target_and_creates_two(self):
        base, before, _ = self.fixture()
        operations = []
        def request(t, url, method="GET", body=None):
            operations.append((url, method, body))
            return {"name": r.PARENT + "/operations/synthetic"}
        def active(t, target):
            return {"state": "ACTIVE", "revision": "new", "updateTime": "new"}
        saved = []
        with tempfile.TemporaryDirectory() as d:
            source = Path(d)
            for name in ("package.json", "package-lock.json", "index.cjs", "lib/admin/commandCenter.js",
                         "lib/admin/commandCenterPolicy.js", "lib/services/staffAuthorization.js"):
                p = source / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(json.dumps({"scripts": {"gcp-build": ""}, "main": "index.cjs"}) if name == "package.json" else "synthetic")
            with patch.object(r, "guard"), patch.object(r, "approved", return_value=(base, before)), \
                 patch.object(r.cc, "token", return_value="mock"), patch.object(r, "verify_state"), \
                 patch.object(r, "failed_resource"), patch.object(r, "check_create_permissions"), \
                 patch.object(r.cc, "request", side_effect=request), patch.object(r.cc, "upload_gen2_source", return_value={"bucket": "mock", "object": "mock"}), \
                 patch.object(r, "wait"), patch.object(r, "active_target", side_effect=active), \
                 patch.object(r.cc, "save", side_effect=lambda x: saved.append(json.loads(json.dumps(x)))):
                r.recover(source)
        mutations = [(url, method, body) for url, method, body in operations if "generateUploadUrl" not in url]
        self.assertEqual([x[1] for x in mutations], ["PATCH", "POST", "POST"])
        service = r.function_body(r.cc.FUNCTIONS[0], {})["serviceConfig"]
        self.assertEqual(mutations[0][0], r.API + r.FAILED + "?updateMask=" +
                         ",".join(["buildConfig.source", *["serviceConfig." + key for key in service]]))
        self.assertEqual(set(mutations[0][2]), {"name", "buildConfig", "serviceConfig"})
        self.assertEqual(mutations[0][2]["serviceConfig"], service)
        self.assertEqual(mutations[0][2]["serviceConfig"]["serviceAccountEmail"], r.cc.RUNTIME)
        self.assertEqual(saved[-1]["status"], r.PASS)
        self.assertEqual(saved[-1]["repaired"], [r.cc.FUNCTIONS[0]])
        self.assertEqual(saved[-1]["created"], list(r.cc.FUNCTIONS[1:]))
        self.assertEqual(len(saved[-1]["after"]), 58)


    def test_recovery_job_sets_evidence_paths_after_runner_starts(self):
        workflow = Path(__file__).resolve().parents[2] / ".github/workflows/staging-exact-sha-release.yml"
        job = workflow.read_text().split("\n  command-center-487-resume:\n", 1)[1].split("\n  command-center-487-recovery-readonly:\n", 1)[0]
        job_header = job.split("\n    steps:\n", 1)[0]
        self.assertNotIn("runner.", job_header)
        self.assertNotIn("COMMAND_CENTER_PREFLIGHT_JSON:", job_header)
        self.assertNotIn("COMMAND_CENTER_RECOVERY_JSON:", job_header)
        evidence_step = job.split("- name: Retrieve both immutable recovery baselines", 1)[1].split("- name: Validate recovery regressions", 1)[0]
        self.assertEqual(evidence_step.count('>> "$GITHUB_ENV"'), 2)
        for variable, filename in (
            ("COMMAND_CENTER_PREFLIGHT_JSON", "base/command-center-862-readonly-evidence.json"),
            ("COMMAND_CENTER_RECOVERY_JSON", "recovery/command-center-run487-recovery-evidence.json"),
        ):
            path = "$RUNNER_TEMP/cc487-resume/" + filename
            self.assertIn('test -s "' + path + '"', evidence_step)
            self.assertIn("printf '" + variable + "=%s\\n' \"" + path + "\" >> \"$GITHUB_ENV\"", evidence_step)
            self.assertLess(evidence_step.index("unzip -q"), evidence_step.index("printf '" + variable))


    def test_failed_config_comparison_keeps_every_original_guard(self):
        resource = r.function_body(r.cc.FUNCTIONS[0], {"bucket": "mock", "object": "mock"})
        resource.update(state="FAILED", updateTime=r.FAILED_FINGERPRINT["updateTime"])
        self.assertTrue(all(row["matches"] for row in r.failed_config_comparison(resource).values()))
        cases = [
            ("name", "name", "other"),
            ("state", "state", "ACTIVE"),
            ("updateTime", "updateTime", "different"),
            ("environment", "environment", "GEN_1"),
            ("hasEventTrigger", "eventTrigger", {"eventType": "unexpected"}),
        ]
        for field, key, value in cases:
            with self.subTest(field=field):
                changed = {**resource, key: value}
                self.assertFalse(r.failed_config_comparison(changed)[field]["matches"])
        for section, key in (("buildConfig", "entryPoint"), ("buildConfig", "runtime"),
                             ("buildConfig", "serviceAccount"), ("serviceConfig", "serviceAccountEmail"),
                             ("labels", "sandman-source-sha"), ("labels", "sandman-command-center")):
            with self.subTest(section=section, key=key):
                changed = {**resource, section: {**resource[section]}}
                changed[section].pop(key)
                row = r.failed_config_comparison(changed)[section + "." + key]
                self.assertIsNone(row["actual"])
                self.assertFalse(row["matches"])

    def test_config_evidence_written_before_guard_stops_and_excludes_secrets(self):
        resource = r.function_body(r.cc.FUNCTIONS[0], {"bucket": "mock", "object": "mock"})
        resource.update(state="FAILED", updateTime=r.FAILED_FINGERPRINT["updateTime"])
        resource["buildConfig"]["serviceAccount"] = "projects/991554514268/serviceAccounts/" + r.cc.BUILDER
        resource["serviceConfig"]["environmentVariables"] = {"PRIVATE": "never-capture-this"}
        resource["serviceConfig"]["secretEnvironmentVariables"] = [{"secret": "never-capture-this"}]
        with tempfile.TemporaryDirectory() as d:
            receipt = Path(d) / "diagnostic.json"
            with patch.object(r, "CONFIG_EVIDENCE", receipt), patch.object(r.cc, "request", return_value=resource):
                with self.assertRaisesRegex(RuntimeError, "buildConfig.serviceAccount"):
                    r.failed_resource("mock")
            raw = receipt.read_text()
            evidence = json.loads(raw)
            self.assertEqual(evidence["mismatchedFields"], ["buildConfig.serviceAccount"])
            self.assertEqual(evidence["fields"]["buildConfig.serviceAccount"]["actual"], resource["buildConfig"]["serviceAccount"])
            self.assertFalse(evidence["deploymentAuthorized"])
            self.assertNotIn("never-capture-this", raw)


    def test_actual_run496_receipt_is_digest_pinned_and_matches_only_failed_resource(self):
        resource = r.function_body(r.cc.FUNCTIONS[0], {"bucket": "mock", "object": "mock"})
        resource.update(state="FAILED", updateTime=r.FAILED_FINGERPRINT["updateTime"])
        resource.pop("serviceConfig")
        self.assertEqual(r.failed_config_comparison(resource), r.pinned_failed_config())
        with tempfile.TemporaryDirectory() as d:
            with patch.object(r, "CONFIG_EVIDENCE", Path(d) / "diagnostic.json"):
                with patch.object(r.cc, "request", return_value=resource):
                    self.assertEqual(r.failed_resource("mock"), resource)
                for service in ({"serviceAccountEmail": "unapproved@invalid"},
                                {"serviceAccountEmail": r.cc.RUNTIME},
                                {"revision": "already-provisioned"},
                                {"maxInstanceCount": 999}):
                    changed = {**resource, "serviceConfig": service}
                    with self.subTest(service=service), patch.object(r.cc, "request", return_value=changed):
                        with self.assertRaises(RuntimeError):
                            r.failed_resource("mock")
                changed = {**resource, "state": "ACTIVE"}
                with patch.object(r.cc, "request", return_value=changed), self.assertRaises(RuntimeError):
                    r.failed_resource("mock")

    def test_active_target_requires_original_runtime_and_all_service_settings(self):
        target = r.FAILED
        resource = r.function_body(r.cc.FUNCTIONS[0], {})
        resource.update(state="ACTIVE", updateTime="new")
        resource["serviceConfig"]["revision"] = "new"
        with patch.object(r.cc, "request", return_value=resource):
            self.assertEqual(r.active_target("mock", target)["state"], "ACTIVE")
        for field in ("serviceAccountEmail", "availableMemory", "maxInstanceCount", "ingressSettings"):
            with self.subTest(field=field):
                changed = {**resource, "serviceConfig": {**resource["serviceConfig"]}}
                changed["serviceConfig"].pop(field)
                with patch.object(r.cc, "request", return_value=changed), self.assertRaises(RuntimeError):
                    r.active_target("mock", target)
