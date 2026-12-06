import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import preflight as p
import readiness

FIXTURE={"name":p.CALLABLE,"serviceConfig":{"serviceAccountEmail":f"fixture@{p.PROJECT}.iam.gserviceaccount.com"},
         "buildConfig":{"serviceAccount":f"projects/{p.PROJECT}/serviceAccounts/build-fixture@{p.PROJECT}.iam.gserviceaccount.com"}}
RECEIPT={"callable":{"source":{"bucket":"fixture-staging","object":"archive.zip","generation":"19"}}}

class Readiness(unittest.TestCase):
    def test_two_permission_failures_are_distinct_and_the_archive_read_still_runs(self):
        failure=HTTPError(None,403,"forbidden",{},None)
        with patch("readiness.cloud.request",return_value=FIXTURE),patch("readiness.cloud.permission_probe",side_effect=[failure,set(),{"iam.serviceAccounts.actAs"}]), \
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
        self.assertEqual(sum(r["status"]=="pass" for r in report.values()),4)

    def test_distinct_build_account_denial_blocks_release(self):
        def probe(_,url,needed):
            return set() if "/serviceAccounts/build-fixture@" in url else needed
        with patch("readiness.cloud.request",return_value=FIXTURE),patch("readiness.cloud.permission_probe",side_effect=probe), \
                patch.object(p.hosting,"read",return_value=json.dumps({"generation":"19"})):
            report=readiness.checks(p,"fixture",RECEIPT)
        self.assertEqual(report["Existing runtime actAs"]["status"],"pass")
        self.assertEqual(report["Existing build actAs"]["detail"],"Missing iam.serviceAccounts.actAs")
        self.assertFalse(readiness.passed(report))

    def test_absent_and_cross_project_build_accounts_fail_closed(self):
        for config in ({}, {"serviceAccount":f"projects/other/serviceAccounts/build-fixture@{p.PROJECT}.iam.gserviceaccount.com"},
                       {"serviceAccount":f"projects/{p.PROJECT}/serviceAccounts/build-fixture@other.iam.gserviceaccount.com"}):
            with self.subTest(config=config), patch("readiness.cloud.request",return_value={**FIXTURE,"buildConfig":config}), \
                    patch("readiness.cloud.permission_probe",side_effect=lambda _,url,needed:needed) as probe, \
                    patch.object(p.hosting,"read",return_value=json.dumps({"generation":"19"})):
                report=readiness.checks(p,"fixture",RECEIPT)
                self.assertEqual(report["Existing build actAs"]["status"],"blocked")
                self.assertEqual(probe.call_count,2)
                self.assertFalse(readiness.passed(report))

if __name__=="__main__": unittest.main()
