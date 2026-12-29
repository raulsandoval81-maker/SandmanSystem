import importlib.util, json, sys, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("release",Path(__file__).with_name("release.py"))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)

class Checks(unittest.TestCase):
    def env(self):
        return dict(GITHUB_REPOSITORY=r.REPO,GITHUB_ACTOR="raulsandoval81-maker",GITHUB_REF="refs/heads/main",GITHUB_EVENT_NAME="workflow_dispatch",
                    GITHUB_WORKFLOW_REF=r.WORKFLOW,GITHUB_RUN_ATTEMPT="1",CONFIRM_PROJECT=r.PROJECT,CONFIRM_APP=r.APP,
                    SAFETY_PHASE=r.ACTION,GITHUB_RUN_ID="123456789")
    def test_guard(self):
        self.assertEqual(r.guard(self.env()),"123456789")
        for k in self.env():
            with self.subTest(k=k),self.assertRaises(RuntimeError):
                r.guard({**self.env(),k:"wrong"})
    def test_fixture_scope(self):
        ids,rows=r.fixture("123456789",{"santa-ynez-valley","lompoc"},{"different"},"staging-coach-wrestling")
        self.assertEqual(len(rows),4);self.assertEqual(len(ids),2)
        for k,v in rows.items():self.assertTrue(v["synthetic"]);self.assertEqual(v["acceptanceRun"],"123456789")
        self.assertTrue(all(v.get("approvedUid") in ids.values() for k,v in rows.items() if k.startswith("intakes/")))
        self.assertNotIn("coachUid",rows["athletes/"+ids["visitor"]])
    def test_host_only_scope(self):
        ids,rows=r.fixture("123456789",{"santa-ynez-valley"},set(),"staging-coach-wrestling")
        self.assertEqual(rows["athletes/"+ids["visitor"]]["coachUid"],"staging-coach-wrestling")
        with self.assertRaises(RuntimeError):r.fixture("123456789",{"santa-ynez-valley"},{"lompoc"},"staging-coach-wrestling")
    def test_cleanup_boundaries(self):
        ids,rows=r.fixture("123456789",{"santa-ynez-valley"},set(),"staging-coach-wrestling")
        for path,obj in rows.items():
            row={**r.exact_doc(path,obj),"updateTime":"now"}
            r.verify_record(row,path,obj)
            with self.assertRaises(RuntimeError):r.verify_record({**row,"name":"unrelated"},path,obj)
            with self.assertRaises(RuntimeError):r.verify_record({**row,"fields":{**row["fields"],"acceptanceRun":r.encode("other")}},path,obj)
        self.assertEqual(r.decode({"arrayValue":{}}),[])
    def test_browser_policy_test_declares_one_target(self):
        self.assertEqual(set(r.COMPILED),{"lib/modules/getCoachSafetyProfile.js","lib/services/staffAuthorization.js"})
        self.assertEqual(r.HOSTFILE,"public/coaches/safety/safety.js")
        self.assertEqual(len(r.SOURCE),5)
    def test_signed_in_synthetic_cleanup(self):
        ids,rows=r.fixture("123456789",{"santa-ynez-valley"},set(),"staging-coach-wrestling")
        class Transport:
            db={}
            def call(self,url,body=None,token=None,headers=None):
                if url==r.CALL:
                    uid=body["data"]["athleteId"]; key=next(k for k,v in ids.items() if v==uid)
                    if token=="coach":return 200,{"result":{"athleteId":uid,"emergency":{"name":"Synthetic Emergency "+key,"phone":"5550101234"},"emergencySource":"enrollment","medical":"Synthetic medical note "+key,"medicalSource":"enrollment","enrollmentStatus":"matched"}}
                    return (401 if token is None else 403),{}
                assert token=="publisher"
                if url==r.DOCS+":commit":
                    for w in body["writes"]:
                        if "update" in w:
                            assert w["currentDocument"]=={"exists":False};doc=w["update"];assert doc["name"] not in self.db
                            self.db[doc["name"]]={**doc,"updateTime":"now"}
                        else:
                            assert w["currentDocument"]=={"updateTime":"now"};del self.db[w["delete"]]
                    return 200,{}
                key=url.removeprefix("https://firestore.googleapis.com/v1/")
                return (200,self.db[key]) if key in self.db else (404,{})
        t=Transport();events=[]
        r.run_accept(t,"publisher",ids,rows,(None,("coach","athlete","outsider")),lambda:events.append("browser"),lambda e,**kw:events.append(e))
        self.assertEqual(t.db,{});self.assertEqual(events,["synthetic-callable-passed","browser","synthetic-cleanup-verified"])
        def fail():raise RuntimeError("browser failed")
        with self.assertRaises(RuntimeError):r.run_accept(t,"publisher",ids,rows,(None,("coach","athlete","outsider")),fail,lambda *a,**k:None)
        self.assertEqual(t.db,{})
if __name__=="__main__":unittest.main()
