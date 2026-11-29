"""Offline, negative-first Command Center production preflight diagnostics."""
import importlib.util
import pathlib
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

FILE = pathlib.Path(__file__).resolve().parents[2] / "scripts/staging/command-center-v1-production-preflight.py"
spec = importlib.util.spec_from_file_location("cc_production_preflight_diagnostic", FILE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ProductionStaffReadDiagnosticTests(unittest.TestCase):
    def test_firestore_staff_403_names_candidate_permissions_without_secrets(self):
        url = module.FIRESTORE + "staff?pageSize=100&mask.fieldPaths=role"
        result = module.classify_read_error(url, 403)
        self.assertIn("FIRESTORE_STAFF_READ_FORBIDDEN", result)
        self.assertIn("datastore.entities.list", result)
        self.assertIn("datastore.entities.get", result)
        self.assertIn("STOP_NO_RETRY", result)
        self.assertNotIn("role", result)

    def test_unrelated_firestore_403_does_not_claim_staff_failure(self):
        self.assertNotIn("FIRESTORE_STAFF_READ_FORBIDDEN", module.classify_read_error(module.FIRESTORE + "athletes", 403))

    def test_readonly_get_fails_closed_without_exposing_token_or_query(self):
        url = module.FIRESTORE + "staff?pageSize=100&mask.fieldPaths=role"
        err = HTTPError(url, 403, "Permission denied", {}, None)
        with patch.object(module.urllib.request, "urlopen", side_effect=err):
            with self.assertRaisesRegex(RuntimeError, "FIRESTORE_STAFF_READ_FORBIDDEN") as ctx:
                module.get(url, "synthetic-test-token")
        self.assertNotIn("synthetic-test-token", str(ctx.exception))
        self.assertNotIn("pageSize", str(ctx.exception))

    def test_other_api_preserves_generic_rejection(self):
        msg = module.classify_read_error("https://firebasehosting.googleapis.com/v1beta1/sites/sandman-main", 403)
        self.assertEqual(msg, "Read-only API rejected firebasehosting.googleapis.com (HTTP 403)")


if __name__ == "__main__":
    unittest.main()
