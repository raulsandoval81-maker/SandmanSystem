import copy
import importlib
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts/staging"))
gate = importlib.import_module("command-center-v1-production-release-gate")


class EventFilterProofTests(unittest.TestCase):
    def setUp(self):
        self.row = {
            "name": "projects/sandmandashboard/locations/us-central1/functions/consumeSubmittedIntakeToken",
            "eventTrigger": {"eventFilters": [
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

    def test_other_function_cannot_use_diagnostic_proof(self):
        name = self.row["name"].rsplit("/", 1)[0] + "/other"
        self.row["name"] = self.baseline["name"] = name
        self.assertFalse(gate.proves_event_filter_reordering(self.row, gate.preflight.fingerprint(self.baseline)))

    def test_duplicate_filter_attributes_are_rejected(self):
        self.row["eventTrigger"]["eventFilters"][1]["attribute"] = "database"
        self.baseline = copy.deepcopy(self.row)
        self.baseline["eventTrigger"]["eventFilters"].reverse()
        self.assertFalse(gate.proves_event_filter_reordering(self.row, gate.preflight.fingerprint(self.baseline)))
