import unittest
from unittest.mock import patch
from pathlib import Path
import stage_accept as s
class Tests(unittest.TestCase):
    def setUp(self):
        self.fixture,self.records=s.fixtures("123456789","staging-coach-wrestling","2026-12-28")
    def test_fixtures(self):
        self.assertEqual(len(self.records),9)
        self.assertTrue(all(d["synthetic"]==s.val(True) for d in self.records.values()))
        self.assertEqual(sum(p.startswith("athletes/") for p in self.records),6)
        self.assertEqual(sum(p.startswith("athleteCrossTrainingAssignments/") for p in self.records),2)
        self.assertTrue(all(k.startswith("F4_COMP1495_123456789_") for k in self.fixture["ids"].values()))
        with self.assertRaises(RuntimeError):s.fixtures("1","staging-coach-wrestling")
    def test_exact_cleanup(self):
        # An unexpected modification must stop all deletion rather than delete another record.
        def get(token,p):
            if p not in self.records:return 404,{}
            return 200,{"fields":{},"updateTime":"fixture"}
        with patch.object(s,"get",side_effect=get),patch.object(s,"http") as h:
            with self.assertRaises(RuntimeError):s.cleanup("synthetic",self.records,self.fixture)
            h.assert_not_called()
    def test_empty_array_rest_round_trip(self):
        event=self.records["events/"+self.fixture["eventId"]]
        actual={**event,"teamIds":{"arrayValue":{}}}
        self.assertTrue(s.same_fixture_fields(actual,event))
        self.assertTrue(s.same_fixture_fields(event,event))
        for bad in ({"arrayValue":{"values":[s.val("other")]}},{"mapValue":{}},{"arrayValue":{"values":None}},None):
            self.assertFalse(s.same_fixture_fields({**event,"teamIds":bad},event))
        self.assertFalse(s.same_fixture_fields({k:v for k,v in event.items() if k!="teamIds"},event))
        self.assertFalse(s.same_fixture_fields({**actual,"unexpected":s.val(True)},event))
        self.assertFalse(s.same_fixture_fields({**actual,"synthetic":s.val(False)},event))
        self.assertFalse(s.same_fixture_fields({**actual,"seasonYear":{"stringValue":"2026"}},event))
    def test_recover_exact_failed_run(self):
        f,records=s.fixtures(s.FAILED_RUN,"staging-coach-wrestling",s.FAILED_DATE)
        current={p:{"fields":d,"updateTime":"fixture-"+str(i)} for i,(p,d) in enumerate(records.items())}
        current["events/"+f["eventId"]]["fields"]={**records["events/"+f["eventId"]],"teamIds":{"arrayValue":{}}}
        def get(token,p):
            return (200,current[p]) if p in current else (404,{})
        def commit(token,url,data):
            self.assertEqual(url,s.DOCS+":commit")
            self.assertEqual(len(data["writes"]),9)
            for w in data["writes"]:
                p=w["delete"].split("/documents/",1)[1]
                self.assertEqual(w["currentDocument"],{"updateTime":current[p]["updateTime"]})
                del current[p]
            return 200,{}
        with patch.object(s,"get",side_effect=get),patch.object(s,"http",side_effect=commit):
            s.clean_failed_run("synthetic")
        self.assertEqual(current,{})
    def test_recovery_refuses_private_attendance(self):
        f,records=s.fixtures(s.FAILED_RUN,"staging-coach-wrestling",s.FAILED_DATE)
        def get(token,p):
            return (200,{"fields":records[p],"updateTime":"fixture"}) if p in records else (200,{"fields":{},"updateTime":"fixture"})
        with patch.object(s,"get",side_effect=get),patch.object(s,"http") as h:
            with self.assertRaises(RuntimeError):s.clean_failed_run("synthetic")
            h.assert_not_called()
    def test_outsider_denial_from_verified_scope(self):
        def staff(**fields):
            return {"fields":{k:s.val(v) for k,v in {"synthetic":True,"role":"coach","status":"active",**fields}.items()}}
        self.assertEqual(s.outsider_expected_denial(200,staff(locationId="lompoc")),(403,"PERMISSION_DENIED"))
        self.assertEqual(s.outsider_expected_denial(200,staff(locationIds=["lompoc"],locationId="lompoc")),(403,"PERMISSION_DENIED"))
        for case in (staff(locationId="outsider"),staff(),staff(locationIds=["lompoc","elk-grove"])):
            self.assertEqual(s.outsider_expected_denial(200,case),(400,"FAILED_PRECONDITION"))
        for case in (staff(locationId=s.HOST),staff(locations=[s.HOST,"lompoc"]),
                     staff(synthetic=False),staff(role="admin"),staff(status="inactive"),staff(locationId=12)):
            with self.assertRaises(RuntimeError):s.outsider_expected_denial(200,case)
        with self.assertRaises(RuntimeError):s.outsider_expected_denial(404,{})
    def test_rejection_must_be_exact_not_success_or_arbitrary_error(self):
        for expected in ((403,"PERMISSION_DENIED"),(400,"FAILED_PRECONDITION")):
            self.assertTrue(s.denial_matches((expected[0],{"error":{"status":expected[1]}}),expected))
            for response in ((200,{"result":{"ok":True}}),(401,{"error":{"status":"UNAUTHENTICATED"}}),
                             (400,{"error":{"status":"INVALID_ARGUMENT"}}),(500,{"error":{"status":"INTERNAL"}}),
                             (expected[0],{"error":{"status":"OTHER"}}),(expected[0],{"error":{"status":expected[1]},"result":{}})):
                self.assertFalse(s.denial_matches(response,expected))
    def test_private_wrong_owner(self):
        f=self.fixture
        d={"synthetic":True,"eventId":f["eventId"],"academyId":f["host"],"boundEvent":{"eventId":f["eventId"],"name":f["eventName"],"locationIds":[s.HOST]},"revision":1,
          "athleteIds":[f["ids"]["local"]],"rows":[{"athleteId":f["ids"]["local"]}]}
        pack=lambda x:{"fields":{k:s.val(v) for k,v in x.items()}}
        s.private_row(pack(d),f)
        with self.assertRaises(RuntimeError):s.private_row(pack({**d,"rows":[{"athleteId":"UNRELATED"}],"athleteIds":["UNRELATED"]}),f)
        with self.assertRaises(RuntimeError):s.private_row(pack({**d,"synthetic":False}),f)
    def test_receipt(self):
        self.assertEqual(s.receipt(Path(__import__("sys").argv[1]))["stage"],"PASS_COMPETITION_STAGING_INSTALL_ONLY")
    def test_guard(self):
        env={"GITHUB_REPOSITORY":s.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":s.WORKFLOW,"CONFIRM_PROJECT":s.PROJECT,"CONFIRM_APP":s.APP,"COMPETITION_PHASE":s.ACTION,"GITHUB_RUN_ID":"123456789"}
        self.assertEqual(s.guard(env),"123456789")
        for k in env:
            with self.assertRaises(RuntimeError):s.guard({**env,k:"wrong"})
if __name__=="__main__":
    s.need(unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)).wasSuccessful(),"Acceptance guard tests failed")
