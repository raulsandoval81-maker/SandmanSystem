"""Offline one-event safety and visibility regression tests."""
import io,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import competition_stage1_acceptance as a
from test_competition_stage1_create_publication import ENV

APPROVED={**ENV,"ACTION":a.ACTION,"CREATE_APPROVAL":a.APPROVAL,"TRANSPORT_APPROVAL":""}
ID,NAME=a.identity("123")
C="staging-coach"
M="staging-manager"
CREDS={"coach":"c","management":"m","parent":"p"}

def atom(v):
    if isinstance(v,bool):return {"booleanValue":v}
    if isinstance(v,list):return {"arrayValue":{"values":[atom(x) for x in v]}}
    if isinstance(v,int):return {"integerValue":str(v)}
    return {"stringValue":v}

def doc(status="draft",**overrides):
    fields={"eventId":ID,"name":NAME,"synthetic":True,"locationIds":[a.p.ACADEMY],"eventType":"competition",
            "visibility":"internal","startDate":a.DATE,"seasonYear":a.YEAR,"disciplineId":"wrestling",
            "programScopes":["wrestling"],"competitionFormat":"dual-meet","createdBy":C,"updatedBy":M,"publicationStatus":status}
    fields.update(overrides)
    return {"name":"projects/"+a.p.PROJECT+"/databases/(default)/documents/events/"+ID,"updateTime":"2026-12-23T00:00:00Z","fields":{k:atom(v) for k,v in fields.items()}}

class AcceptanceTests(unittest.TestCase):
    def test_exact_guard(self):
        a.guard(APPROVED)
        for k,v in (("CONFIRM_PROJECT","sandmandashboard"),("ACTION",a.parity.ACTION),("CREATE_APPROVAL",""),("TRANSPORT_APPROVAL","yes"),("GITHUB_RUN_ATTEMPT","2"),("CONFIRM_HEAD","b"*40)):
            with self.subTest(k=k),self.assertRaises(a.p.Blocked):a.guard({**APPROVED,k:v})
    def test_event_identity_matches_js_canonical_hash(self):
        self.assertEqual(ID,"academy-"+a.parity.sha(b'["santa-ynez-valley",2099,"2099-01-01-staging-qa-do-not-attend-123"]'))
        self.assertNotEqual(ID,a.identity("124")[0])
        with self.assertRaises(a.p.Blocked):a.identity("../not-a-run")
    def test_conditional_delete_only_owned_event(self):
        class Response(io.BytesIO):
            status=200
        with patch.object(a.parity.OP,"open",return_value=Response(b"{}")) as op:
            for bad in (doc(synthetic=False),doc(createdBy="other"),doc(locationIds=["lompoc"]),doc(name="Something real"),doc(updatedBy="other"),doc(eventId="other")):
                with self.assertRaises(a.p.Blocked):a.delete_owned("t",bad,ID,NAME,C,M)
            op.assert_not_called()
            a.delete_owned("t",doc(),ID,NAME,C,M)
            req=op.call_args.args[0]
            self.assertEqual(req.method,"DELETE")
            self.assertEqual(req.full_url,a.event_url(ID)+"?currentDocument.updateTime=2026-12-23T00%3A00%3A00Z")
    def test_preexisting_event_never_touched(self):
        with patch.object(a,"get_event",return_value=doc()),patch.object(a.parity,"call_entry") as call,patch.object(a,"delete_owned") as delete:
            with self.assertRaises(a.p.Blocked):a.cycle("t",{},CREDS,"athlete",C,M,ID,NAME)
            call.assert_not_called();delete.assert_not_called()
    def test_positive_cycle_and_verified_cleanup(self):
        with tempfile.TemporaryDirectory() as d,patch.object(a,"OUT",Path(d)/"receipt.json"),patch.object(a,"get_event",side_effect=[None,doc(),doc("published"),doc(),doc(),None]),patch.object(a,"views") as views,patch.object(a,"delete_owned") as delete,patch.object(a,"publication") as pub,patch.object(a.parity,"call_entry",return_value={"ok":True,"eventId":ID,"publicationStatus":"draft"}) as call:
            result=a.cycle("t",{},CREDS,"athlete",C,M,ID,NAME)
            self.assertEqual(set(result),{"draft","published","unpublished","cleanup"})
            self.assertEqual([item.args[-1] for item in views.call_args_list],[None,"draft","published","draft",None])
            self.assertEqual([(item.args[1],item.args[-1]) for item in pub.call_args_list],[("management","published"),("coach","draft")])
            self.assertTrue(call.call_args.args[2]["createOnly"])
            delete.assert_called_once()
    def test_publish_failure_cleans_owned_event_without_retry(self):
        with tempfile.TemporaryDirectory() as d,patch.object(a,"OUT",Path(d)/"receipt.json"),patch.object(a,"get_event",side_effect=[None,doc(),doc("published"),None]),patch.object(a,"views"),patch.object(a,"delete_owned") as delete,patch.object(a,"publication",side_effect=a.p.Blocked("uncertain publish")) as pub,patch.object(a.parity,"call_entry",return_value={"ok":True,"eventId":ID,"publicationStatus":"draft"}):
            with self.assertRaises(a.p.Blocked):a.cycle("t",{},CREDS,"athlete",C,M,ID,NAME)
            pub.assert_called_once();delete.assert_called_once()
            self.assertEqual(json.loads(a.OUT.read_text())["phase"],"cleanup-verified")
    def test_definite_create_denial_never_deletes(self):
        with tempfile.TemporaryDirectory() as d,patch.object(a,"OUT",Path(d)/"receipt.json"),patch.object(a,"get_event",side_effect=[None,doc()]),patch.object(a,"views"),patch.object(a,"delete_owned") as delete,patch.object(a.parity,"call_entry",side_effect=a.p.Blocked("Create HTTP 409")),patch.object(a.time,"sleep") as sleep:
            with self.assertRaises(a.p.Blocked):a.cycle("t",{},CREDS,"athlete",C,M,ID,NAME)
            delete.assert_not_called();sleep.assert_not_called()
    def test_permission_failure_never_creates(self):
        with tempfile.TemporaryDirectory() as d,patch.object(a,"OUT",Path(d)/"receipt.json"),patch.object(a,"baseline",return_value={}),patch.object(a.parity,"fixtures",return_value=(CREDS,"athlete")),patch.object(a.parity,"signed_checks"),patch.object(a.p,"fixture_inputs",return_value=({"coach":{"uid":C},"management":{"uid":M}},"athlete","mock")),patch.object(a.p,"read_json",return_value={"permissions":["datastore.entities.get"]}),patch.object(a,"cycle") as cycle:
            with self.assertRaises(a.p.Blocked):a.run({**APPROVED,"STAGING_TOKEN":"fake"})
            cycle.assert_not_called()

if __name__=="__main__":unittest.main()
