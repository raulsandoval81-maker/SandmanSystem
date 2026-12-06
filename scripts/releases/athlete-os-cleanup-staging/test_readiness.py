import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import preflight as p
import readiness

FIXTURE={"name":p.CALLABLE,"serviceConfig":{"serviceAccountEmail":f"fixture@{p.PROJECT}.iam.gserviceaccount.com"}}
RECEIPT={"callable":{"source":{"bucket":"fixture-staging","object":"archive.zip","generation":"19"}}}

class Readiness(unittest.TestCase):
    def test_two_permission_failures_are_distinct_and_the_archive_read_still_runs(self):
        failure=HTTPError(None,403,"forbidden",{},None)
        with patch("readiness.cloud.request",return_value=FIXTURE),patch("readiness.cloud.permission_probe",side_effect=[failure,set()]), \
                patch.object(p.hosting,"read",return_value=json.dumps({"generation":"19"})) as read:
            report=readiness.checks(p,"fixture",RECEIPT)
        self.assertEqual(report["Function update and source permissions"]["detail"],"HTTP 403")
        self.assertEqual(report["Existing runtime actAs"]["detail"],"Missing iam.serviceAccounts.actAs")
        self.assertEqual(report["Rollback object metadata read"]["status"],"pass")
        self.assertEqual(set(read.call_args.kwargs),{"token"})
        self.assertFalse(readiness.passed(report))

    def test_rollback_403_names_only_that_check(self):
        failure=HTTPError(None,403,"forbidden",{},None)
        with patch("readiness.cloud.request",return_value=FIXTURE),patch("readiness.cloud.permission_probe",side_effect=lambda _,url,need:need), \
                patch.object(p.hosting,"read",side_effect=failure):
            report=readiness.checks(p,"fixture",RECEIPT)
        self.assertEqual(report["Rollback object metadata read"],{"status":"blocked","detail":"HTTP 403"})
        self.assertEqual(sum(r["status"]=="pass" for r in report.values()),3)

if __name__=="__main__": unittest.main()
