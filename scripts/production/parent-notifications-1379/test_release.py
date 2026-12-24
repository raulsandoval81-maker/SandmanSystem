"""Offline release contract tests, no cloud credentials or mutation."""
import json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import release as r
import package as p

class ReleaseScope(unittest.TestCase):
    def test_scope(self):
        self.assertEqual(set(r.TARGETS),{"getParentInbox","markParentInboxRead","bulletin","scheduleChangeNotices"})
        self.assertEqual(len(r.PLAN["assets"]),20)
        self.assertFalse(r.PLAN["safeguardingActivation"])
        self.assertEqual(r.PLAN["ruleset"],r.RULESET)
    def test_trigger_scope(self):
        e=r.trigger_spec()
        self.assertEqual(e["triggerRegion"],"nam5")
        self.assertEqual(e["eventType"],"google.cloud.firestore.document.v1.written")
        self.assertEqual(e["retryPolicy"],"RETRY_POLICY_RETRY")
        self.assertEqual(e["eventFilters"],[{"attribute":"database","value":"(default)"},{"attribute":"namespace","value":"(default)"},{"attribute":"document","value":"paraSchedule/{locationId}","operator":"match-path-pattern"}])
        self.assertEqual(e["serviceAccountEmail"],r.ACCOUNT)
    def test_gate_wrong_approval_denied(self):
        with patch.object(r.old,"gh") as gh:
            with self.assertRaises(RuntimeError):
                r.gate(type("Args",(),{"approval":"no","run":"1","head":"0"*40})())
            gh.assert_not_called()
    def test_package_identity_denied(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)
            (path/"package-receipt.json").write_text(json.dumps({"application":"wrong","project":"demo-sandman-communications","deploymentAuthorized":False}))
            with self.assertRaises(RuntimeError): p.verify(path)
    def test_preflight_mode_never_mutates(self):
        args=type("Args",(),{"head":"0"*40,"apply":False})()
        with patch.object(r,"gate"),patch.object(r.old,"token"),patch.object(r,"bootstrap",return_value=(None,None,None,None,None,None)),patch.object(r.old,"api") as api,patch.object(r,"prepare_host") as host,patch.object(r,"create_trigger") as trigger:
            r.main(args)
            api.assert_not_called();host.assert_not_called();trigger.assert_not_called()

if __name__=="__main__": unittest.main()
