import json,subprocess,unittest,re
from pathlib import Path
from unittest.mock import Mock,patch
import release as r

ENV={"GITHUB_REPOSITORY":r.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":r.WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":r.PROJECT,"CONFIRM_APP":r.APP,"FACILITY_PHASE":r.ACTION,"GITHUB_RUN_ID":"52550000000"}
RUN=ENV["GITHUB_RUN_ID"];MANAGER="staging-manager"
def owned():
    return {"name":r.DB+"/facility_safety/"+r.SY,"updateTime":"2026-12-29T00:00:00Z","fields":{"locationId":{"stringValue":r.SY},"revision":{"integerValue":"1"},"reviewedBy":{"stringValue":MANAGER},"reviewedAt":{"timestampValue":"2026-12-29T00:00:00Z"},"details":{"mapValue":{"fields":{k:{"stringValue":v} for k,v in r.fixture_details(RUN).items()}}}}}
class ReleaseTests(unittest.TestCase):
    def test_guard_exact_context(self):
        self.assertEqual(r.guard(ENV),RUN)
        for key,value in (("CONFIRM_PROJECT","sandmandashboard"),("CONFIRM_APP","a"*40),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REF","refs/heads/other"),("FACILITY_PHASE","deploy"),("GITHUB_ACTOR","outsider"),("GITHUB_RUN_ID","../fixture")):
            with self.subTest(key=key),self.assertRaises(RuntimeError):r.guard({**ENV,key:value})
    def test_only_approved_stage_overlay(self):
        c=r.pinned(r.COACH);m=r.pinned(r.MANAGER)
        out=r.overlay(c,m);self.assertEqual(set(out),{r.COACH,r.MANAGER})
        for key,value in out.items():self.assertEqual(r.sha(value),r.HOSTING[key])
        before=(r.HERE/"baseline/logistics.html").read_text();after=out[r.MANAGER].decode()
        stripped=re.sub(r'    <section class="notice-panel facility-editor".*?</section>\n','',after,flags=re.S)
        stripped=stripped.replace('  <link rel="stylesheet" href="/assets/css/facility-safety.css?v=1">\n','').replace('<script type="module" src="/assets/js/facility-safety.js?v=1"></script>\n','')
        self.assertEqual(stripped,before)
        self.assertIn("Call 911",out[r.COACH].decode());self.assertIn("Coach should account for all athletes after exiting.",out[r.COACH].decode())
        self.assertEqual(set(r.HOSTING),{r.COACH,r.MANAGER,r.JS,r.CSS})
    def test_existing_workflow_jobs_preserved_byte_for_byte(self):
        base=subprocess.check_output(["git","show",r.BASE+":.github/workflows/staging-xp-http-bootstrap.yml"],cwd=r.ROOT).decode()
        new=(Path(__file__).resolve().parents[3]/".github/workflows/staging-xp-http-bootstrap.yml").read_text()
        prefix=base.replace("          - emergency-safety-1506-recover\n","          - emergency-safety-1506-recover\n          - facility-safety-1510-stage\n",1)
        # The later independently protected Recognition job adds exactly
        # one dispatch option. Strip only that option from this historical
        # prefix comparison; the Recognition test also verifies the entire
        # previous workflow byte-for-byte, including this Facility job.
        option = "          - recognition-1516-stage\n"
        if option in new:
            self.assertEqual(new.count(option), 1)
            new = new.replace(option, "", 1)
        # Emergency 1525 adds only these inputs; its own exact-delta
        # test independently compares the complete previous workflow.
        emergency_options = "          - emergency-1525-inspect\n          - emergency-1525-publish\n"
        emergency_digest = "      emergency_1525_reviewed:\n        description: Emergency 1525 inspected staging baseline digest (publication only)\n        required: false\n        type: string\n\n"
        for exact in (emergency_options, emergency_digest):
            self.assertEqual(new.count(exact), 1)
            new = new.replace(exact, "", 1)
        # #1588 independently compares the full preceding workflow byte-for-byte.
        youth_option = "          - youth-preview-1587-inspect\n"
        if youth_option in new:
            self.assertEqual(new.count(youth_option), 1)
            new = new.replace(youth_option, "", 1)
        targeted_option = "          - youth-preview-1587-stage\n"
        if targeted_option in new:
            self.assertEqual(new.count(targeted_option), 1)
            new = new.replace(targeted_option, "", 1)
        self.assertTrue(new.startswith(prefix))
        self.assertTrue(new[len(prefix):].strip().startswith("facility-safety-1510-stage:"))
        self.assertEqual(new.count("\n  facility-safety-1510-stage:"),1)
        self.assertNotIn("sandmandashboard",new[len(prefix):])
    def test_management_identity_comes_from_protected_fixture_manifest(self):
        cfg={"roles":{"management":{"uid":"staging-management-existing","email":"management@example.invalid"},
                      "coach":{"uid":"staging-coach-wrestling","email":"coach@example.invalid"},
                      "athlete":{"uid":"staging-athlete","email":"athlete@example.invalid"}}}
        self.assertEqual(r.fixture_roles(cfg,"fixture-password-only")["management"]["uid"],"staging-management-existing")
        for entry in [{"uid":"real-manager","email":"management@example.invalid"},{"uid":"staging-management-existing","email":"person@real.com"},{"uid":"staging-coach-wrestling","email":"management@example.invalid"},{"uid":"staging-management-existing","email":"coach@example.invalid"},{}]:
            with self.subTest(entry=entry),self.assertRaises(RuntimeError):
                r.fixture_roles({"roles":{**cfg["roles"],"management":entry}},"fixture-password-only")
        with self.assertRaisesRegex(RuntimeError,"password unavailable"):r.fixture_roles(cfg,"")
    def test_exact_synthetic_cleanup_ownership(self):
        self.assertEqual(r.verify_owned(owned(),RUN,MANAGER),"2026-12-29T00:00:00Z")
        for name,value in (("revision",{"integerValue":"2"}),("reviewedBy",{"stringValue":"someone"}),("locationId",{"stringValue":r.LP}),("details",{"mapValue":{"fields":{"address":{"stringValue":"real"}}}})):
            bad=owned();bad["fields"][name]=value
            with self.subTest(name=name),self.assertRaises(RuntimeError):r.verify_owned(bad,RUN,MANAGER)
    def test_preexisting_records_stop_before_any_callable_or_browser(self):
        t=Mock();t.call.return_value=(200,owned());browser=Mock();log=Mock()
        with self.assertRaisesRegex(RuntimeError,"Existing facility"):r.run_accept(t,"publisher",RUN,{"management":{"uid":MANAGER}},{"coach":{r.SY}},{},browser,log)
        browser.assert_not_called();self.assertEqual(t.call.call_count,1)
    def test_successful_browser_write_and_conditional_cleanup(self):
        holder={}
        t=Mock()
        def request(url,data=None,token=None,headers=None):
            if url==r.DOCS+"/facility_safety/"+r.SY:return (200,holder["row"]) if "row" in holder else (404,{})
            if url==r.DOCS+"/facility_safety/"+r.LP:return 404,{}
            if url==r.DOCS+":commit":
                self.assertEqual(data,{"writes":[{"delete":r.DB+"/facility_safety/"+r.SY,"currentDocument":{"updateTime":"2026-12-29T00:00:00Z"}}]})
                holder.pop("row");return 200,{}
            self.assertEqual(url,r.CALL)
            req=data["data"]
            if token is None:return 401,{}
            if token in ("outsider","athlete") or req.get("locationId")==r.LP:return 403,{}
            if req["action"]=="save":return (409 if token=="management" else 403),{}
            exists="row" in holder
            return 200,{"result":{"locationId":r.SY,"revision":int(exists),"reviewedAt":123 if exists else None,"details":r.fixture_details(RUN) if exists else {k:"" for k in r.fixture_details(RUN)},"canEdit":token=="management"}}
        t.call.side_effect=request
        browser=Mock(side_effect=lambda:holder.update(row=owned()))
        log=Mock()
        r.run_accept(t,"publisher",RUN,{"management":{"uid":MANAGER}},{"coach":{r.SY}},{x:x for x in ["coach","management","outsider","athlete"]},browser,log)
        self.assertFalse(holder);browser.assert_called_once()
        log.assert_any_call("synthetic-cleanup-verified",temporaryFacilityRecords=1)
    def test_baseline_missing_asset_cannot_be_silently_replaced(self):
        with patch.object(r,"public",side_effect=lambda p:(200,json.dumps({"projectId":r.PROJECT,"syntheticDataOnly":True}).encode()) if p=="/staging-environment.json" else (200,b"unexpected")):
            with self.assertRaises(RuntimeError):r.verify_public({"/assets/js/facility-safety.js":None})
if __name__=="__main__":unittest.main()
