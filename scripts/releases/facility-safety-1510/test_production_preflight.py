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
    def test_all_valid_production_gen2_permutations_without_name_exceptions(self):
        import copy
        expected={"syncActivatedAdultContact","consumeSubmittedIntakeToken","recordEnrollmentIntakeInvite",
                  "recordEnrollmentAthleteActivated","scheduleChangeNotices","sendGatekeeperEmailV2",
                  "syncActivatedEnrollmentPlacement","futureUnrelatedTrigger"}
        targets={f"projects/{project}/locations/{region}/functions/{name}" for project in (p.PROJECT,p.NUMBER) for region in ("us-central1","us-east1") for name in expected}
        def row(name):
            return {"name":name,"state":"ACTIVE","eventTrigger":{"eventType":"firestore","eventFilters":[{"attribute":"database","value":"(default)"},{"attribute":"document","value":"intake/{id}","operator":"match-path-pattern"}],"retryPolicy":"DO_NOT_RETRY"},"serviceConfig":{"revision":"r"}}
        def reversed_filters(a):
            b=copy.deepcopy(a);b["eventTrigger"]["eventFilters"].reverse();return b
        # Both project identifier spellings remain exact, and Gen1 remains strict.
        for target in targets:
            a=row(target);b=reversed_filters(a)
            with self.subTest(target=target):
                self.assertNotEqual(p.digest(a),p.digest(b))
                self.assertEqual(p.configuration_digest(a,"v2"),p.configuration_digest(b,"v2"))
                self.assertNotEqual(p.configuration_digest(a,"v1"),p.configuration_digest(b,"v1"))
                for key,value in (("value","different"),("operator","different"),("attribute","different"),("unknown","different")):
                    c=copy.deepcopy(b);c["eventTrigger"]["eventFilters"][0][key]=value
                    self.assertNotEqual(p.configuration_digest(a,"v2"),p.configuration_digest(c,"v2"))
                for change in ("append","remove","retry","revision","duplicate","malformed","operator","gen1"):
                    c=copy.deepcopy(b)
                    f=c["eventTrigger"]["eventFilters"]
                    if change=="append":f.append({"attribute":"region","value":"global"})
                    elif change=="remove":f.pop()
                    elif change=="retry":c["eventTrigger"]["retryPolicy"]="RETRY"
                    elif change=="revision":c["serviceConfig"]["revision"]="changed"
                    elif change=="duplicate":f.append({"attribute":f[0]["attribute"],"value":"other"})
                    elif change=="malformed":f[0]["value"]=False
                    elif change=="operator":f[0]["operator"]="unsupported-op"
                    elif change=="gen1":c["environment"]="GEN_1"
                    self.assertNotEqual(p.configuration_digest(a,"v2"),p.configuration_digest(c,"v2"))
                    if change in ("duplicate","malformed","operator","gen1"):
                        self.assertNotEqual(p.configuration_digest(c,"v2"),p.configuration_digest(reversed_filters(c),"v2"))
        for target in ("projects/sandman-combat-staging/locations/us-central1/functions/recordEnrollmentIntakeInvite",
                       "projects/other/locations/us-central1/functions/unrelated",
                       p.PARENT+"/functions/getCoachSafetyProfile",p.PARENT+"/functions/facilitySafety"):
            a=row(target);self.assertNotEqual(p.configuration_digest(a,"v2"),p.configuration_digest(reversed_filters(a),"v2"))
        class Fake:
            def __init__(self,rows):self.rows=rows
            def list(self,url,key):return self.rows if url.startswith(p.CF2) else []
        original=[row(p.PARENT+"/functions/"+name) for name in sorted(expected)]
        reordered=[reversed_filters(a) for a in original]
        before_fields={};after_fields={}
        before=p.inventory(Fake(original),before_fields);after=p.inventory(Fake(reordered),after_fields)
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"order"
            proof=p.verify_baseline(out,before,after,{"version":"same"},{"version":"same"},{"pointer":"same"},{"pointer":"same"},before_fields,after_fields)
            self.assertEqual({item["function"] for item in proof},{r["name"] for r in original})
            self.assertEqual(len(proof),len(expected))
            for item in proof:
                self.assertNotEqual(item["beforeRawSha256"],item["afterRawSha256"])
                self.assertEqual(item["canonicalConfigurationSha256"],before["v2"][item["function"]]["configurationSha256"])
                self.assertEqual(item["canonicalEventFiltersSha256"],before_fields["v2"][item["function"]]["_unorderedEventFiltersSha256"])
                self.assertEqual(item["canonicalEventFiltersSha256"],after_fields["v2"][item["function"]]["_unorderedEventFiltersSha256"])
            self.assertFalse(out.exists())
            unproven=copy.deepcopy(after_fields)
            del unproven["v2"][original[0]["name"]]["_unorderedEventFiltersSha256"]
            with self.assertRaisesRegex(RuntimeError,"Production baseline changed"):
                p.verify_baseline(Path(tmp)/"unproven",before,after,{},{},{},{},before_fields,unproven)
            # A real change must block even when the other functions only reordered.
            for i in range(len(reordered)):
                for kind in ("value","operator","retry","revision"):
                    changed=copy.deepcopy(reordered)
                    if kind in ("value","operator"):changed[i]["eventTrigger"]["eventFilters"][0][kind]="different"
                    elif kind=="retry":changed[i]["eventTrigger"]["retryPolicy"]="RETRY"
                    else:changed[i]["serviceConfig"]["revision"]="different"
                    changed_fields={};inv=p.inventory(Fake(changed),changed_fields)
                    failed=Path(tmp)/f"failed-{i}-{kind}"
                    with self.assertRaisesRegex(RuntimeError,"Production baseline changed"):
                        p.verify_baseline(failed,before,inv,{},{},{},{},before_fields,changed_fields)
                    self.assertEqual({f.name for f in failed.iterdir()},{"drift.json"})
                    diag=json.loads((failed/"drift.json").read_text())
                    self.assertFalse(diag["deploymentAuthorized"]);self.assertFalse(diag["cloudWrites"])
if __name__=="__main__":unittest.main()
