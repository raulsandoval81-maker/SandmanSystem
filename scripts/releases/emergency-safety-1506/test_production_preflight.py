import json,unittest,tempfile
from pathlib import Path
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
    def test_component_drift_reports_every_changed_function_and_field(self):
        class Fake:
            def __init__(self,new=False):self.new=new
            def list(self,url,key):
                if url.startswith(p.CF1):
                    return [{"name":p.PARENT+"/functions/"+("added" if self.new else "removed"),"status":"ACTIVE"}]
                return [{"name":p.PARENT+"/functions/one","state":"ACTIVE","serviceConfig":{"revision":"same","environmentVariables":{"TOKEN":"secret after" if self.new else "secret before"}}},
                        {"name":p.PARENT+"/functions/two","state":"ACTIVE","serviceConfig":{"revision":"next" if self.new else "old"}},
                        {"name":p.PARENT+"/functions/unchanged","state":"ACTIVE"}]
        old_fields={};new_fields={}
        before=p.inventory(Fake(),old_fields);after=p.inventory(Fake(True),new_fields)
        report=p.drift_report(before,after,{"version":"A","inventorySha256":"old"},{"version":"B","inventorySha256":"new"},{"pointer":"a"},{"pointer":"b"},old_fields,new_fields)
        self.assertEqual(report["functions"]["v1"]["added"],[p.PARENT+"/functions/added"])
        self.assertEqual(report["functions"]["v1"]["removed"],[p.PARENT+"/functions/removed"])
        changed=report["functions"]["v2"]["changed"]
        self.assertEqual(set(changed),{p.PARENT+"/functions/one",p.PARENT+"/functions/two"})
        self.assertIn("serviceConfig.environmentVariables",changed[p.PARENT+"/functions/one"]["configurationFields"])
        self.assertIn("revision",changed[p.PARENT+"/functions/two"]["summaryFields"])
        self.assertEqual(report["hostingFields"],["inventorySha256","version"])
        self.assertEqual(report["rulesFields"],["pointer"])
        self.assertNotIn("TOKEN",json.dumps(report));self.assertNotIn("secret",json.dumps(report))
    def test_strict_gate_never_produces_receipt_for_drift(self):
        current={"v1":{},"v2":{"function":{"configurationSha256":"first","state":"ACTIVE"}}}
        next_inv={"v1":{},"v2":{"function":{"configurationSha256":"second","state":"ACTIVE"}}}
        with tempfile.TemporaryDirectory() as tmp:
            for i,after,host_after,rule_after in [(1,next_inv,{"version":"same"},{"pointer":"same"}),(2,current,{"version":"different"},{"pointer":"same"}),(3,current,{"version":"same"},{"pointer":"different"})]:
                out=Path(tmp)/str(i)
                with self.assertRaisesRegex(RuntimeError,"Production baseline changed"):
                    p.verify_baseline(out,current,after,{"version":"same"},host_after,{"pointer":"same"},rule_after,{}, {})
                self.assertEqual({x.name for x in out.iterdir()},{"drift.json"})
                diag=json.loads((out/"drift.json").read_text())
                self.assertEqual(diag["status"],"BLOCKED_PRODUCTION_BASELINE_DRIFT")
                self.assertFalse(diag["deploymentAuthorized"]);self.assertFalse(diag["cloudWrites"])
            ok=Path(tmp)/"ok"
            p.verify_baseline(ok,current,current,{"version":"same"},{"version":"same"},{"pointer":"same"},{"pointer":"same"},{},{})
            self.assertFalse(ok.exists())
    def test_no_fingerprint_data_on_success_receipt_schema(self):
        class Fake:
            def list(self,url,key):return [{"name":p.PARENT+"/functions/example","state":"ACTIVE","serviceConfig": {"revision":"r","environmentVariables":{"private":"secret"}}}] if url.startswith(p.CF2) else []
        fields={}
        before=p.inventory(Fake());after=p.inventory(Fake(),fields)
        self.assertEqual(before,after)
        row=after["v2"][p.PARENT+"/functions/example"]
        self.assertEqual(set(row),{"configurationSha256","revision","updateTime","state"})
        self.assertNotIn("secret",json.dumps(fields));self.assertNotIn("private",json.dumps(fields))
    def test_only_exact_filter_permutation_is_equivalent(self):
        import copy
        target=p.PARENT+"/functions/syncActivatedAdultContact"
        a={"name":target,"state":"ACTIVE","eventTrigger":{"eventType":"firestore","eventFilters":[{"attribute":"database","value":"default"},{"attribute":"document","value":"intakes/{id}","operator":"match-path-pattern"}],"retryPolicy":"DO_NOT_RETRY"},"serviceConfig":{"revision":"r"}}
        b=copy.deepcopy(a);b["eventTrigger"]["eventFilters"].reverse()
        self.assertNotEqual(p.digest(a),p.digest(b))
        self.assertEqual(p.configuration_digest(a,"v2"),p.configuration_digest(b,"v2"))
        self.assertNotEqual(p.configuration_digest(a,"v1"),p.configuration_digest(b,"v1"))
        c=copy.deepcopy(b);c["name"]="projects/sandman-combat-staging/locations/us-central1/functions/unrelated"
        d=copy.deepcopy(c);d["eventTrigger"]["eventFilters"].reverse()
        self.assertNotEqual(p.configuration_digest(c,"v2"),p.configuration_digest(d,"v2"))
        for key,value in (("value","other"),("operator","other"),("attribute","other"),("unknown","other")):
            changed=copy.deepcopy(b);changed["eventTrigger"]["eventFilters"][0][key]=value
            self.assertNotEqual(p.configuration_digest(a,"v2"),p.configuration_digest(changed,"v2"))
        changed=copy.deepcopy(a);changed["eventTrigger"]["retryPolicy"]="RETRY"
        self.assertNotEqual(p.configuration_digest(a,"v2"),p.configuration_digest(changed,"v2"))
        dup=copy.deepcopy(a);dup["eventTrigger"]["eventFilters"]=[{"attribute":"database","value":"default"},{"attribute":"database","value":"other"}]
        rev=copy.deepcopy(dup);rev["eventTrigger"]["eventFilters"].reverse()
        self.assertNotEqual(p.configuration_digest(dup,"v2"),p.configuration_digest(rev,"v2"))
        extra=copy.deepcopy(a);extra["eventTrigger"]["eventFilters"].append({"attribute":"region","value":"global"})
        self.assertNotEqual(p.configuration_digest(a,"v2"),p.configuration_digest(extra,"v2"))
        class Fake:
            def __init__(self,row):self.row=row
            def list(self,url,key):return [self.row] if url.startswith(p.CF2) else []
        old_fields={};new_fields={};before=p.inventory(Fake(a),old_fields);after=p.inventory(Fake(b),new_fields)
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"order-proof"
            proof=p.verify_baseline(out,before,after,{"version":"same"},{"version":"same"},{"pointer":"same"},{"pointer":"same"},old_fields,new_fields)
            self.assertEqual(len(proof),1);self.assertEqual(proof[0]["function"],target)
            self.assertEqual(proof[0]["difference"],"exact-eventFilters-permutation-only")
            self.assertNotEqual(proof[0]["beforeRawSha256"],proof[0]["afterRawSha256"])
            self.assertFalse(out.exists())
            after_fields={};changed_inv=p.inventory(Fake(changed),after_fields)
            with self.assertRaises(RuntimeError):p.verify_baseline(out,before,changed_inv,{}, {}, {}, {},old_fields,after_fields)
            self.assertEqual(json.loads((out/"drift.json").read_text())["status"],"BLOCKED_PRODUCTION_BASELINE_DRIFT")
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
