import unittest
from unittest.mock import patch
import compare_deployers as c


class Comparison(unittest.TestCase):
    def test_stops_unknown_account_before_any_probe(self):
        with patch.object(c.p, "function_state") as read, self.assertRaises(ValueError):
            c.check("fake","other-account")
        read.assert_not_called()

    def test_reports_drift_and_exact_function_update_independently(self):
        with patch.object(c.p, "function_state", return_value={"revision":"different","observedConfigSha256":"different"}), \
             patch.object(c.p.hosting, "active", return_value=c.BASELINE_HOSTING), \
             patch.object(c.readiness, "checks", return_value={"Existing build actAs":{"status":"pass"}}), \
             patch.object(c.readiness.cloud,"permission_probe", return_value=set()) as probe:
            report=c.check("fake","sandman-practice-deployer")
        probe.assert_called_once_with("fake", c.p.FUNCTIONS+c.p.CALLABLE+":testIamPermissions",
                                      {"cloudfunctions.functions.update"})
        self.assertEqual(report["Exact Challenge Block update"],"not granted")
        self.assertEqual(report["Challenge Block revision/configuration"],"drifted")
        self.assertEqual(report["Active staging Hosting"],"unchanged")
