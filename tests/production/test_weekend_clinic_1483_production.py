"""Offline fail-closed checks of the isolated production installer."""
import hashlib, json, os, sys, tempfile, unittest, zipfile
from pathlib import Path
from unittest.mock import MagicMock, patch
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"scripts/releases/weekend-clinic-1483"))
import production_install as m

class ProductionTests(unittest.TestCase):
    def setUp(self):
        self.api=MagicMock()
        self.api.headers={}
        response=self.api.session.request.return_value.__enter__.return_value
        response.status_code=200
        response.content=b'{}'
        response.json.return_value={}
        self.w=m.Writes(self.api)
        self.cf="https://cloudfunctions.googleapis.com/v2/"+m.pre.PARENT+"/functions/"
        self.site="https://firebasehosting.googleapis.com/v1beta1/"+m.pre.SITE
    def reject(self,url,**kw):
        with self.assertRaises(RuntimeError):
            self.w(url,"mock",**kw)
        self.api.session.request.assert_not_called()
    def test_no_firestore_iam_rules_or_scheduler(self):
        for path in ("https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents/athletes/test",
                     "https://iam.googleapis.com/v1/projects/sandmandashboard/serviceAccounts/test:setIamPolicy",
                     "https://firebaserules.googleapis.com/v1/projects/sandmandashboard/releases/cloud.firestore",
                     "https://cloudscheduler.googleapis.com/v1/projects/sandmandashboard/locations/us-central1/jobs/test"):
            self.reject(path,body={})
    def test_no_other_function(self):
        self.reject(self.cf+"spartanSessionCall?updateMask=buildConfig.source",method="PATCH",body={})
    def test_no_function_config_mutation(self):
        n=m.pre.PARENT+"/functions/xpHttp"
        self.reject(self.cf+"xpHttp?updateMask=serviceConfig",method="PATCH",body={"name":n,"serviceConfig":{}})
        self.reject(self.cf+"xpHttp?updateMask=buildConfig.source",method="PATCH",body={"name":n,"buildConfig":{"source":{"storageSource":{}}},"serviceConfig":{}})
    def test_accepts_only_two_source_patches(self):
        for name in m.p.TARGETS:
            self.w(self.cf+name+"?updateMask=buildConfig.source","mock",method="PATCH",
                  body={"name":m.pre.PARENT+"/functions/"+name,"buildConfig":{"source":{"storageSource":{}}}})
        self.assertEqual(self.api.session.request.call_count,2)
    def test_no_unrelated_hosting(self):
        self.reject("https://firebasehosting.googleapis.com/v1beta1/sites/other/versions",body={"config":{}})
        self.reject(self.site+"/versions/test?updateMask=config",method="PATCH",body={"config":{}})
        self.reject(self.site+"/releases?versionName=sites%2Fother%2Fversions%2Ftest",body={})
    def test_hosting_authorized_version(self):
        self.w(self.site+"/releases?versionName=sites%2Fsandman-main%2Fversions%2Ftest","mock",body={})
        self.assertEqual(self.api.session.request.call_count,1)
    def test_no_arbitrary_storage(self):
        self.reject("https://storage.googleapis.com/other-bucket/test",method="PUT",signed=True,data=b"test")
    def test_production_context_required(self):
        with patch.dict(os.environ,{},clear=True),self.assertRaises(RuntimeError):m.guard()
    def test_staging_receipt_required(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"receipt.zip"
            f.write_bytes(b"bad")
            with self.assertRaises(RuntimeError):m.stage_acceptance(f)
    def test_receipt_requires_all_positive_and_negative_checks(self):
        receipt={"status":"PASS_STAGING_CLINIC_ACCEPTANCE","project":"sandman-combat-staging","application":m.p.APP,
                 "installedRun":52351627731,"syntheticRecords":5,"cleanupVerified":True,"realAwards":0,
                 "productionTouched":False,"approvedVisitor":True,"unauthorizedAndArchivedExcluded":True,
                 "unrelatedCoachDenied":True,"browser":True}
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"receipt.zip"
            def write(row):
                with zipfile.ZipFile(f,"w") as z:z.writestr("clinic-stage-acceptance.json",json.dumps(row))
                return hashlib.sha256(f.read_bytes()).hexdigest()
            with patch.object(m,"ACCEPTANCE_SHA",write(receipt)):m.stage_acceptance(f)
            for key,bad in (("browser",False),("cleanupVerified",False),("realAwards",1),("productionTouched",True),
                            ("unrelatedCoachDenied",False),("unauthorizedAndArchivedExcluded",False)):
                with patch.object(m,"ACCEPTANCE_SHA",write({**receipt,key:bad})),self.assertRaises(RuntimeError):
                    m.stage_acceptance(f)
    def test_stale_live_metadata_blocks(self):
        row={"serviceConfig":{"revision":"old"},"buildConfig":{"sourceProvenance":{"resolvedStorageSource":{}}}}
        with self.assertRaises(RuntimeError):m.check_row(row,"xpHttp",{"revision":"old","source":{},"metadataSha256":"bad"})
    def test_wrong_traffic_denied(self):
        self.api.get.return_value={"terminalCondition":{"state":"CONDITION_SUCCEEDED"},"trafficStatuses":[{"percent":100,"revision":"old"}]}
        with self.assertRaises(RuntimeError):m.serving(self.api,"xpHttp",{"serviceConfig":{"revision":"new"}})
if __name__=="__main__":unittest.main()
