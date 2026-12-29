import json,unittest
import production_preflight as p
class Checks(unittest.TestCase):
    def test_context(self):
        env=dict(GITHUB_REPOSITORY=p.REPO,GITHUB_ACTOR=p.REPO.split("/")[0],GITHUB_REF="refs/heads/main",GITHUB_EVENT_NAME="workflow_dispatch",GITHUB_WORKFLOW_REF=p.WORKFLOW,GITHUB_RUN_ATTEMPT="1",CONFIRM_PROJECT=p.PROJECT,CONFIRM_APP=p.APP,SAFETY_PHASE=p.PHASE,GITHUB_SHA="1"*40,CONFIRM_HEAD="1"*40)
        p.guard(env)
        for k in env:
            with self.subTest(key=k),self.assertRaises(RuntimeError):p.guard({**env,k:"incorrect"})
    def test_readonly_targets(self):
        self.assertTrue(p.allowed(p.CF2+p.TARGET));self.assertTrue(p.allowed(p.RUN+p.SERVICE))
        self.assertTrue(p.allowed(p.CRM+"projects/"+p.PROJECT+":testIamPermissions",{"cloudfunctions.functions.create"}))
        self.assertTrue(p.allowed(p.account(p.NUMBER+"-compute@developer.gserviceaccount.com")+":testIamPermissions",{"iam.serviceAccounts.actAs"}))
        for url in (p.CF2+p.TARGET+":generateUploadUrl",p.CF2+p.PARENT+"/functions?functionId=getCoachSafetyProfile",
                    p.HOST+"sites/sandman-main/versions",p.RULES+f"projects/{p.PROJECT}/rulesets",p.RUN+p.SERVICE+":setIamPolicy",
                    "https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents/athletes",
                    p.CF2+"projects/sandman-combat-staging/locations/-/functions"):
            self.assertFalse(p.allowed(url),url);self.assertFalse(p.allowed(url,{"cloudfunctions.functions.create"}),url)
    def test_acceptance(self):
        def row(e,**extra):return dict(event=e,project=p.r.PROJECT,application=p.r.APP,hostingSha256=p.q.HOSTHASH,**extra)
        rows=[row("recovery-preflight-verified",sourceRevision=p.STAGE_REV),row("prepared-hosting"),row("synthetic-callable-passed"),row("signed-in-browser-passed"),row("synthetic-cleanup-verified",temporaryRecords=4),row("PASS_STAGING_RECOVERY",sourceRevision=p.STAGE_REV,hosting=p.STAGE_VERSION,productionTouched=False)]
        self.assertEqual(p.acceptance_rows(rows)["event"],"PASS_STAGING_RECOVERY")
        with self.assertRaises(RuntimeError):p.acceptance(b"fake archive")
        for i in range(len(rows)):
            with self.assertRaises(RuntimeError):p.acceptance_rows(rows[:i]+rows[i+1:])
    def test_inventory_scope(self):
        class Fake:
            def list(self,url,key):
                return [{"name":p.PARENT+"/functions/getAthleteProfileFeed","state":"ACTIVE","serviceConfig":{"revision":"abc","environmentVariables":{"secret":"not recorded"}}}] if url.startswith(p.CF2) else []
        x=p.inventory(Fake());self.assertEqual(len(x["v2"]),1);self.assertNotIn("secret",json.dumps(x))
        class Bad:
            def list(self,url,key):return [{"name":p.TARGET}]
        with self.assertRaises(RuntimeError):p.inventory(Bad())
if __name__=="__main__":unittest.main()
