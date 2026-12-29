"""Offline safeguards: no credentials or network calls."""
import unittest
from datetime import datetime, timezone
from unittest.mock import Mock
import stage_accept as a

NOW = datetime(2026, 12, 29, 5, tzinfo=timezone.utc)
RUN = "52499999999"

class TestStagePractice(unittest.TestCase):
    def setUp(self):
        self.f = a.Fixture(RUN, NOW, {a.HOST, a.HOME})
        self.u, self.p = self.f.uid, self.f.practice_id

    def test_guard_requires_exact_workflow_actor_project_and_fresh_run(self):
        env = {"GITHUB_REPOSITORY": a.REPO, "GITHUB_ACTOR": "raulsandoval81-maker",
               "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
               "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW_REF": a.WORKFLOW,
               "CONFIRM_PROJECT": a.PROJECT, "CONFIRM_APP": a.APPROVAL, "ACCEPT_PHASE": a.ACTION,
               "GITHUB_RUN_ID": RUN}
        self.assertEqual(a.guard(env), RUN)
        for name in env:
            with self.subTest(name=name), self.assertRaises(RuntimeError):
                a.guard({**env, name: "sandmandashboard"})

    def test_unique_numeric_guest_and_deterministic_practice(self):
        self.assertRegex(self.u, r"^F8_[0-9]+$")
        self.assertEqual(self.p, a.Fixture(RUN, NOW, {a.HOST}).practice_id)
        self.assertNotEqual(self.p, a.Fixture("52499999998", NOW, {a.HOST}).practice_id)
        self.assertEqual(self.f.athlete["locationId"], a.HOME)
        self.assertTrue(self.f.athlete["synthetic"])
        self.assertNotIn("parentUid", self.f.athlete)

    def test_host_only_fixture_uses_direct_synthetic_athlete_assignment(self):
        self.assertNotIn("coachUid", self.f.athlete)
        host_only = a.Fixture(RUN, NOW, {a.HOST})
        self.assertEqual(host_only.athlete["coachUid"], a.COACH)
        self.assertEqual(host_only.coach_mode, "explicit-fixture-coach")
        self.assertEqual(host_only.athlete["locationId"], a.HOME)
        with self.assertRaises(RuntimeError):
            a.Fixture(RUN, NOW, {a.HOME})

    def test_sunday_uses_synthetic_saturday_not_regular_sunday(self):
        sunday = a.Fixture(RUN, datetime(2026,12,27,20,tzinfo=timezone.utc), {a.HOST})
        self.assertEqual(sunday.date, "2026-12-26")

    def row(self, path, data):
        return {"name": a.DB+"/documents/"+path, "updateTime": "2026-12-29T00:00:00Z",
                "fields": {k: a.val(v) for k, v in data.items()}}

    def owned(self):
        f, u, p = self.f, self.u, self.p
        docs = {}
        def add(path, data): docs[path] = self.row(path, data)
        add(f"athletes/{u}", {**f.athlete, "xp":10})
        add(f"athletes/{u}/historyRevisions/wrestling", {"lastPracticeId":p})
        add(f"practiceSessions/{p}", {"practiceId":p,"intendedSessionIdentity":f.identity,"practiceKey":f.practice_key,
                                    "coachUid":a.COACH,"locationId":a.HOST,"discipline":"wrestling","liveSessionId":""})
        add(f"practiceSessions/{p}/athletes/{u}", {"practiceId":p,"athleteId":u})
        add(f"attendance_sessions/{p}", {"practiceId":p,"locationId":a.HOST,"coachUid":a.COACH,"discipline":"wrestling",
                                        "presentIds":[u],"checkedInIds":[u],"present":[{"id":u}],"checkedIn":[{"id":u}],"pendingGuests":[]})
        add(f"athleteCrossTrainingAssignments/{f.assignment_id}", {"athleteId":u,"homeLocationId":a.HOME,"hostLocationId":a.HOST,
                                                                    "rosterId":p,"approvedBy":a.COACH,"disciplineIds":["wrestling"]})
        log = {"uid":u,"coachUid":a.COACH,"kind":"ATTENDANCE","meta":{"attendanceSessionId":p}}
        add("xpLogs/fixture-log",log); add("xp_logs/fixture-log",log)
        add(f"xpAwardReceipts/{f.receipt_id}", {"uid":u,"awardIdentity":"attendance:"+p,"kind":"ATTENDANCE","logId":"fixture-log"})
        add(f"f8PracticeDayState/{f.day_id}", {"uid":u,"dayKey":f.date,"discipline":"wrestling"})
        add(f"xp_monthly/{u}_{f.months[0]}", {"uid":u,"month":f.months[0]})
        for parent in [f"leaderboards/foundry8/months/{f.months[0]}","leaderboards/foundry8/lifetime/summary"]:
            add(parent+"/entries/fixture", {"uid":u,"kind":"ATTENDANCE","sourceLogId":"fixture-log"})
        return docs

    def test_cleanup_exact_scope(self):
        rows = self.owned()
        a.verify_cleanup_rows(self.f, rows)
        fs = Mock(fixture=self.f)
        fs.collect.side_effect = [rows, {}]
        self.assertEqual(a.cleanup(fs), len(rows))
        fs.delete.assert_called_once_with(rows)

    def test_cleanup_foreign_record_and_guardian_fail_before_delete(self):
        rows = self.owned()
        for path in ("staff/some-coach", "parentAthleteLinks/unexpected", "athleteAssessmentPins/unexpected", "xpAwardReceipts/unrelated"):
            with self.subTest(path=path):
                fs = Mock(fixture=self.f)
                fs.collect.return_value = {**rows, path:self.row(path,{"uid":self.u})}
                with self.assertRaises(RuntimeError): a.cleanup(fs)
                fs.delete.assert_not_called()

    def test_cleanup_mixed_real_athlete_fails(self):
        rows = self.owned()
        path = f"attendance_sessions/{self.p}"
        d = a.fields(rows[path]); d["presentIds"].append("existing-athlete")
        rows[path] = self.row(path,d)
        with self.assertRaises(RuntimeError): a.verify_cleanup_rows(self.f, rows)

    def test_cleanup_readback_is_mandatory(self):
        rows=self.owned()
        fs=Mock(fixture=self.f)
        fs.collect.side_effect=[rows,rows]
        with self.assertRaises(RuntimeError): a.cleanup(fs)

    def test_delete_exact_update_time_precondition(self):
        rows=self.owned()
        fs=a.Firestore("not-a-real-token",self.f)
        fs.http=Mock(return_value=(200,{}))
        fs.delete(rows)
        url, payload=fs.http.call_args.args
        self.assertEqual(url,a.DOCS+":commit")
        self.assertEqual(len(payload["writes"]),len(rows))
        for write in payload["writes"]:
            self.assertTrue(write["delete"].startswith(a.DB+"/documents/"))
            self.assertEqual(write["currentDocument"], {"updateTime":"2026-12-29T00:00:00Z"})

    def test_query_scope_and_project_fail_before_network(self):
        fs=a.Firestore("not-a-real-token",self.f)
        with self.assertRaises(RuntimeError): fs.http("https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents:commit")
        with self.assertRaises(RuntimeError): fs.query("", "athletes", "uid")
        with self.assertRaises(RuntimeError): fs.read("athletes/existing-athlete")

    def test_call_scope_and_denial(self):
        transport=Mock()
        transport.call.return_value=(403,{"error":{"status":"PERMISSION_DENIED"}})
        a.endpoint(transport,"incrementXp","fixture-token",{"uid":self.u},(403,"PERMISSION_DENIED"))
        self.assertEqual(transport.call.call_args.args[0],a.CALL+"incrementXp")
        with self.assertRaises(RuntimeError): a.endpoint(transport,"notApproved","token",{})
        transport.call.return_value=(200,{"result":{"ok":True}})
        with self.assertRaises(RuntimeError): a.endpoint(transport,"incrementXp","token",{},(403,"PERMISSION_DENIED"))

    def test_signed_in_exact_flow_requires_one_award_and_retry_zero(self):
        f=self.f
        calls=[]
        transport=Mock()
        def send(url,payload,token,headers):
            self.assertTrue(url.startswith(a.CALL))
            name=url.removeprefix(a.CALL); body=payload["data"]
            calls.append((name,token,body))
            if token=="outsider" or (name=="updatePracticeCheckIn" and body.get("action")=="approve_guest" and not any(n=="upsertAthleteCrossTrainingAssignment" for n,_,_ in calls)):
                return 403,{"error":{"status":"PERMISSION_DENIED"}}
            data={"ok":True}
            if name=="createOrRecoverCanonicalPractice": data.update(practiceId=f.practice_id,idempotent=False)
            if name=="searchPracticeAttendanceAthletes":
                data.update(guestCandidate={"id":f.uid,"homeLocationId":a.HOME,"discipline":a.DISCIPLINE},athletes=[])
            if name=="upsertAthleteCrossTrainingAssignment": data.update(assignmentId=f.assignment_id)
            if name=="updatePracticeCheckIn": data.update(attendance={"checkedInIds":[f.uid]})
            if name=="getPracticeAttendanceReview": data.update(roster=[{"id":f.uid,"homeLocationId":a.HOME}],attendance={"presentIds":[f.uid],"finalized":True})
            if name=="incrementXp":
                count=sum(n=="incrementXp" and t=="coach" for n,t,_ in calls)
                data.update(delta=10 if count==1 else 0,idempotent=count!=1,logId="fixture-log")
                self.assertEqual(body["uid"],f.uid)
                self.assertEqual(body["meta"]["attendanceSessionId"],f.practice_id)
            if name=="completePracticeDailyGrind": data.update(readyForDailyGrind=False)
            if name=="closePracticeSession": data.update(status="closed")
            return 200,{"result":data}
        transport.call.side_effect=send
        fs=Mock(fixture=f)
        fs.read.return_value=self.row("athletes/"+self.u,{**f.athlete,"xp":10})
        fs.collect.return_value=self.owned()
        a.run_test(transport,fs,"coach","outsider")
        positive=[b for n,t,b in calls if n=="incrementXp" and t=="coach"]
        self.assertEqual(len(positive),2);self.assertEqual(positive[0],positive[1])
        self.assertEqual(len([x for x in calls if x[0]=="closePracticeSession"]),1)

if __name__ == "__main__":
    unittest.main()
