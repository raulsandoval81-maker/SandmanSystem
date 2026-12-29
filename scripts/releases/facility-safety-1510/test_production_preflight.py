import copy,json,unittest,tempfile
from pathlib import Path
import production_preflight as p
class Checks(unittest.TestCase):
    def test_context_exact(self):
        env=dict(GITHUB_REPOSITORY=p.REPO,GITHUB_ACTOR=p.REPO.split("/")[0],GITHUB_REF="refs/heads/main",GITHUB_EVENT_NAME="workflow_dispatch",GITHUB_WORKFLOW_REF=p.WORKFLOW,GITHUB_RUN_ATTEMPT="1",CONFIRM_PROJECT=p.PROJECT,CONFIRM_APP=p.APP,FACILITY_PHASE=p.PHASE,GITHUB_SHA="1"*40,CONFIRM_HEAD="1"*40)
        p.guard(env)
        for key in env:
            with self.subTest(key=key),self.assertRaises(RuntimeError):p.guard({**env,key:"incorrect"})
    def test_readonly_calls_and_only_exact_targets(self):
        for url in [p.CF1+p.TARGET,p.CF2+p.TARGET,p.RUN+p.SERVICE,p.CF2+p.WITNESS,p.HOST+"sites/sandman-main/channels/live/releases"]:
            self.assertTrue(p.allowed(url),url)
        self.assertTrue(p.allowed(p.CRM+"projects/"+p.PROJECT+":testIamPermissions",{"cloudfunctions.functions.create"}))
        self.assertTrue(p.allowed(p.account(p.NUMBER+"-compute@developer.gserviceaccount.com")+":testIamPermissions",{"iam.serviceAccounts.actAs"}))
        for url in [p.CF2+p.TARGET+":generateUploadUrl",p.CF2+p.PARENT+"/functions?functionId=facilitySafety",p.HOST+"sites/sandman-main/versions",p.RULES+"projects/sandmandashboard/rulesets",p.RUN+p.SERVICE+":setIamPolicy",p.CF2+p.PARENT+"/functions/getCoachSafetyProfile","https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents/facility_safety/santa-ynez-valley",p.CF2+"projects/sandman-combat-staging/locations/-/functions"]:
            self.assertFalse(p.allowed(url),url);self.assertFalse(p.allowed(url,{"cloudfunctions.functions.create"}),url)
    def test_stage_receipt_exact_sequence_and_cleanup(self):
        def row(event,**extra):return dict(event=event,project=p.r.PROJECT,application=p.APP,**extra)
        rows=[row("actual-staging-rules-proof-passed",rulesSha256="ac2dc2ad20d61011ede1fdefc00f52837867495a0b1c32338c219b13be774c74"),row("read-only-preflight-passed",packageSha256="42071273d5528a20d9e2a2706f21692f87243fa2a1704e8c59a33a649a852171",rollbackHosting={"version":"old"}),row("prepared-hosting",version=p.STAGE_VERSION),row("creating-single-callable"),row("operation"),row("new-callable-verified",revision=p.STAGE_REV),row("signed-in-browser-passed"),row("synthetic-management-coach-passed"),row("synthetic-cleanup-verified",temporaryFacilityRecords=1),row("PASS_STAGING_ONLY",hosting=p.STAGE_VERSION,rollbackVersion="old",productionTouched=False)]
        self.assertEqual(p.acceptance_rows(rows)["hosting"],p.STAGE_VERSION)
        with self.assertRaises(RuntimeError):p.acceptance(b"fake")
        for i in range(len(rows)):
            with self.assertRaises(RuntimeError):p.acceptance_rows(rows[:i]+rows[i+1:])
        for index,key,value in [(5,"revision","different"),(8,"temporaryFacilityRecords",0),(9,"productionTouched",True),(0,"rulesSha256","fake")]:
            bad=copy.deepcopy(rows);bad[index][key]=value
            with self.assertRaises(RuntimeError):p.acceptance_rows(bad)
    def test_new_assets_must_be_absent_and_both_origins_match(self):
        from unittest.mock import patch
        baselines={"/coaches/safety/facility.html":p.sha(b"old"),"/assets/js/facility-safety.js":None}
        calls=[]
        def fetch(origin,path):
            calls.append((origin,path));return (200,b"old") if path.endswith(".html") else (404,b"")
        with patch.object(p,"BASELINES",baselines):
            p.verify_public(fetch)
            self.assertEqual(set(calls),{(origin,path) for origin in p.ORIGINS for path in baselines})
            with self.assertRaises(RuntimeError):p.verify_public(lambda origin,path:(200,b"old"))
            with self.assertRaises(RuntimeError):p.verify_public(lambda origin,path:fetch(origin,path) if origin==p.ORIGINS[0] else (200,b"changed"))
    def test_exact_reviewed_four_asset_scope(self):
        self.assertEqual(set(p.HOSTING),{p.r.COACH,p.r.MANAGER,p.r.JS,p.r.CSS})
        self.assertNotEqual(p.HOSTING[p.r.COACH],p.r.HOSTING[p.r.COACH])
        self.assertNotEqual(p.HOSTING[p.r.MANAGER],p.r.HOSTING[p.r.MANAGER])
        self.assertEqual(p.HOSTING[p.r.JS],p.r.HOSTING[p.r.JS])
    def test_unrelated_function_order_only_proof_and_real_change_denial(self):
        target=p.PARENT+"/functions/syncActivatedAdultContact"
        row={"name":target,"state":"ACTIVE","eventTrigger":{"eventFilters":[{"attribute":"database","value":"default"},{"attribute":"document","value":"intakes/{id}"}]},"serviceConfig":{"revision":"r"}}
        other=copy.deepcopy(row);other["eventTrigger"]["eventFilters"].reverse()
        self.assertEqual(p.configuration_digest(row,"v2"),p.configuration_digest(other,"v2"))
        changed=copy.deepcopy(other);changed["eventTrigger"]["eventFilters"][0]["value"]="changed"
        self.assertNotEqual(p.configuration_digest(row,"v2"),p.configuration_digest(changed,"v2"))
        class Fake:
            def __init__(self,data):self.data=data
            def list(self,url,key):return [self.data] if url.startswith(p.CF2) else []
        a={};b={};before=p.inventory(Fake(row),a);after=p.inventory(Fake(other),b)
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"result"
            proof=p.verify_baseline(out,before,after,{},{},{},{},a,b)
            self.assertEqual(proof[0]["difference"],"exact-eventFilters-permutation-only")
            with self.assertRaises(RuntimeError):p.verify_baseline(out,before,p.inventory(Fake(changed)),{},{},{},{},a,{})
            self.assertFalse(json.loads((out/"drift.json").read_text())["deploymentAuthorized"])
        class Existing:
            def list(self,url,key):return [{"name":p.TARGET}]
        with self.assertRaises(RuntimeError):p.inventory(Existing())
if __name__=="__main__":unittest.main()
