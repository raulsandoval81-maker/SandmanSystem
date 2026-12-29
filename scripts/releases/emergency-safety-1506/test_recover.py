import json,unittest
from pathlib import Path
import recover as q
import release as r

class RecoveryChecks(unittest.TestCase):
    def env(self):return dict(GITHUB_REPOSITORY=r.REPO,GITHUB_ACTOR="raulsandoval81-maker",GITHUB_REF="refs/heads/main",GITHUB_EVENT_NAME="workflow_dispatch",GITHUB_WORKFLOW_REF=r.WORKFLOW,GITHUB_RUN_ATTEMPT="1",CONFIRM_PROJECT=r.PROJECT,CONFIRM_APP=r.APP,SAFETY_PHASE=q.ACTION,GITHUB_RUN_ID="123456789")
    def rows(self):
        def row(event,**fields):return dict(event=event,project=r.PROJECT,application=r.APP,**fields)
        return [row("read-only-preflight-passed",rollbackHosting={"version":q.OLD_VERSION,"configSha256":"C","inventorySha256":"I","fileCount":10},previousRules=q.OLD_RULES),
                row("prepared-hosting",rollbackVersion=q.OLD_VERSION),row("creating-single-function"),row("operation"),
                row("new-callable-verified",revision=q.REVISION),row("synthetic-callable-passed"),row("synthetic-cleanup-verified",temporaryRecords=4),
                row("hosting-rollback-verified",retainedNewCallable=r.NAME),row("STOP_NO_RETRY",productionTouched=False)]
    def test_recovery_guard(self):
        self.assertEqual(q.guard(self.env()),"123456789")
        for k in self.env():
            with self.subTest(k=k),self.assertRaises(RuntimeError):q.guard({**self.env(),k:"bad"})
    def test_receipt_must_prove_cleanup_and_rollback(self):
        self.assertEqual(q.receipt_rows(self.rows())["version"],q.OLD_VERSION)
        with self.assertRaises(RuntimeError):q.receipt(b"wrong")
        for i in [4,6,7,8]:
            rows=self.rows(); rows.pop(i)
            with self.assertRaises(RuntimeError):q.receipt_rows(rows)
    def test_live_rollback_checks(self):
        old=q.receipt_rows(self.rows());q.verify_rollback({**old,"release":"new rollback release"},old)
        for k in old:
            with self.subTest(k=k),self.assertRaises(RuntimeError):q.verify_rollback({**old,k:"drift"},old)
    def test_existing_callable_and_transport(self):
        row={"name":r.TARGET,"environment":"GEN_2","state":"ACTIVE","buildConfig":{"entryPoint":r.NAME,"runtime":"nodejs22","serviceAccount":f"projects/{r.PROJECT}/serviceAccounts/{r.BUILDER}","sourceProvenance":{"resolvedStorageSource":{"bucket":"test","object":"test","generation":"1"}}},"serviceConfig":{"revision":q.REVISION,"serviceAccountEmail":r.RUNTIME,"service":r.PARENT+"/services/getcoachsafetyprofile"}}
        service={"latestReadyRevision":"service/revisions/"+q.REVISION,"invokerIamDisabled":True,"ingress":"INGRESS_TRAFFIC_ALL"}
        self.assertEqual(q.verify_callable(row,service)["generation"],"1")
        with self.assertRaises(RuntimeError):q.verify_callable(row,{**service,"invokerIamDisabled":False})
        with self.assertRaises(RuntimeError):q.verify_callable({**row,"serviceConfig":{**row["serviceConfig"],"revision":"other"}},service)
if __name__=="__main__":unittest.main()
