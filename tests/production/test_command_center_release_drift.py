import copy
import importlib
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts/staging"))
gate = importlib.import_module("command-center-v1-production-release-gate")


class EventFilterProofTests(unittest.TestCase):
    def setUp(self):
        self.row = {
            "name": "projects/sandmandashboard/locations/us-central1/functions/consumeSubmittedIntakeToken",
            "eventTrigger": {"eventType": "google.cloud.firestore.document.v1.created", "eventFilters": [
                {"attribute": "database", "value": "(default)"},
                {"attribute": "document", "value": "intakes/{intakeId}", "operator": "match-path-pattern"},
            ]},
            "serviceConfig": {"timeoutSeconds": 60, "environmentVariables": {"PRIVATE": "redaction-test"}},
        }
        self.baseline = copy.deepcopy(self.row)
        self.baseline["eventTrigger"]["eventFilters"].reverse()

    def test_only_permutation_matches_full_baseline(self):
        expected = gate.preflight.fingerprint(self.baseline)
        self.assertTrue(gate.proves_event_filter_reordering(self.row, expected))
        diff = gate.function_inventory_difference({self.row["name"]: expected}, [self.row])
        self.assertTrue(diff["changed"][0]["matchesBaselineAfterEventFilterReordering"])
        self.assertNotIn("redaction-test", str(diff))
        self.assertNotIn("intakes", str(diff))

    def test_modified_filter_fails(self):
        expected = gate.preflight.fingerprint(self.baseline)
        self.row["eventTrigger"]["eventFilters"][1]["value"] = "other/{id}"
        self.assertFalse(gate.proves_event_filter_reordering(self.row, expected))

    def test_modified_runtime_configuration_fails(self):
        expected = gate.preflight.fingerprint(self.baseline)
        self.row["serviceConfig"]["timeoutSeconds"] = 90
        self.assertFalse(gate.proves_event_filter_reordering(self.row, expected))

    def test_any_firestore_trigger_can_prove_ordering(self):
        name = self.row["name"].rsplit("/", 1)[0] + "/other"
        self.row["name"] = self.baseline["name"] = name
        self.assertTrue(gate.proves_event_filter_reordering(self.row, gate.preflight.fingerprint(self.baseline)))

    def test_duplicate_filter_attributes_are_rejected(self):
        self.row["eventTrigger"]["eventFilters"][1]["attribute"] = "database"
        self.baseline = copy.deepcopy(self.row)
        self.baseline["eventTrigger"]["eventFilters"].reverse()
        self.assertFalse(gate.proves_event_filter_reordering(self.row, gate.preflight.fingerprint(self.baseline)))

    def test_only_fully_proven_inventory_can_continue(self):
        expected = {self.row["name"]: gate.preflight.fingerprint(self.baseline)}
        rows = [self.row]
        for index in range(128):
            row = {"name": f"projects/sandmandashboard/locations/us-central1/functions/preserved{index}"}
            rows.append(row)
            expected[row["name"]] = gate.preflight.fingerprint(row)
        receipt = {"functions": {"fingerprints": expected}}
        with patch.object(gate.preflight, "pages", return_value=rows):
            report = {}
            gate.verify_live("offline", receipt, report, inventory_only=True)
            self.assertEqual(report["functionInventory"]["unresolvedFingerprintDrift"], [])
            rows[0]["serviceConfig"]["timeoutSeconds"] = 90
            with self.assertRaisesRegex(RuntimeError, "Function inventory drift"):
                gate.verify_live("offline", receipt, {}, inventory_only=True)
            rows.pop()
            with self.assertRaisesRegex(RuntimeError, "Function inventory drift"):
                gate.verify_live("offline", receipt, {}, inventory_only=True)

    def test_activated_enrollment_requires_updated_event_and_full_digest(self):
        name = self.row["name"].rsplit("/", 1)[0] + "/recordEnrollmentAthleteActivated"
        self.row["name"] = name
        self.row["eventTrigger"]["eventType"] = "google.cloud.firestore.document.v1.updated"
        baseline = copy.deepcopy(self.row)
        baseline["eventTrigger"]["eventFilters"].reverse()
        expected = gate.preflight.fingerprint(baseline)
        self.assertTrue(gate.proves_event_filter_reordering(self.row, expected))
        self.row["eventTrigger"]["eventType"] = "google.cloud.firestore.document.v1.created"
        self.assertFalse(gate.proves_event_filter_reordering(self.row, expected))

    def test_non_firestore_events_cannot_use_ordering_proof(self):
        self.row["eventTrigger"]["eventType"] = "google.cloud.pubsub.topic.v1.messagePublished"
        baseline = copy.deepcopy(self.row)
        baseline["eventTrigger"]["eventFilters"].reverse()
        self.assertFalse(gate.proves_event_filter_reordering(self.row, gate.preflight.fingerprint(baseline)))
