import sys
import unittest
from pathlib import Path
from unittest.mock import patch
import protected as r

raw = Path(sys.argv.pop(1)).read_bytes()


class Guards(unittest.TestCase):
    def test_guard(self):
        env = dict(GITHUB_REPOSITORY=r.api.REPO, GITHUB_ACTOR="raulsandoval81-maker",
                   GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_REF="refs/heads/main",
                   GITHUB_WORKFLOW_REF=r.api.REPO+"/"+r.WORKFLOW+"@refs/heads/main",
                   GITHUB_RUN_ATTEMPT="1", PROJECT="sandmandashboard", CONFIRM_HEAD="a"*40,
                   GITHUB_SHA="a"*40, PHASE="create", CONFIRM="CREATE_PRIVATE_GUARDIAN21",
                   BASELINE_RUN="123", BASELINE="b"*64)
        self.assertEqual(r.guard(env),"create")
        for key in env:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                r.guard({**env,key:"wrong"})

    def test_archive(self):
        r.verify(raw)
        with self.assertRaises(RuntimeError):
            r.verify(raw+b"extra")

    def test_existing_target_stops(self):
        with patch.object(r.api,"json_request",return_value={}), self.assertRaises(RuntimeError):
            r.absent("dummy",r.api.CF+r.TARGET)

    def test_no_create_on_drift(self):
        with patch.object(r,"current"), patch.object(r.api,"upload_source"), patch.object(
                r,"snapshot",return_value={"new":True}), patch.object(r.api,"mutate") as write:
            with self.assertRaises(RuntimeError):
                r.create("dummy",raw,{})
            write.assert_not_called()

    def test_only_create(self):
        url = r.api.CF+r.api.PARENT+"/functions?functionId="+r.NAME
        for method,target in [("PATCH",url),("DELETE",url),("POST",url+"Extra"),
                              ("POST",r.api.RUN+r.SERVICE+":setIamPolicy"),("POST",r.api.HOST)]:
            self.assertFalse(r.api.write_route("private-create",r.NAME,target,method))
        self.assertTrue(r.api.write_route("private-create",r.NAME,url,"POST"))

    def test_postconditions(self):
        row = r.config({})
        row.update(state="ACTIVE")
        row["serviceConfig"].update(revision="r1", service=r.SERVICE)
        service = dict(name=r.SERVICE,latestReadyRevision="r1")
        r.validate(row,service)
        with self.assertRaises(RuntimeError):
            r.validate(row,{**service,"invokerIamDisabled":True})
        row["buildConfig"]["runtime"]="nodejs20"
        with self.assertRaises(RuntimeError):
            r.validate(row,service)

    def test_wrong_baseline_receipt(self):
        run = dict(path=r.WORKFLOW,event="workflow_dispatch",run_attempt=1,head_sha="a"*40,
                   head_branch="main",actor=dict(login="raulsandoval81-maker"),conclusion="success")
        with patch.object(r,"github",side_effect=[run,{"artifacts":[]}]), self.assertRaises(RuntimeError):
            r.proof(dict(BASELINE_RUN="123",GITHUB_SHA="a"*40,BASELINE="b"*64))


    def test_single_create_and_readback(self):
        storage = {"bucket":r.api.BUCKET,"object":"fixture.zip"}
        row = r.config(storage)
        row.update(state="ACTIVE")
        row["serviceConfig"].update(revision="r1", service=r.SERVICE)
        service = dict(name=r.SERVICE, latestReadyRevision="r1")
        op = r.api.PARENT+"/operations/example"
        responses = [{"done":True,"response":row},row,service,{"bindings":[]}]
        with patch.object(r,"current"), patch.object(r.api,"upload_source",return_value=storage), \
                patch.object(r,"snapshot",return_value={}), patch.object(r.api,"mutate",return_value={"name":op}) as write, \
                patch.object(r.api,"json_request",side_effect=responses), \
                patch.object(r.api,"source_readback",return_value="1") as readback:
            self.assertEqual(r.create("dummy",raw,{})["revision"], "r1")
            write.assert_called_once_with("dummy","private-create",r.NAME,
                r.api.CF+r.api.PARENT+"/functions?functionId="+r.NAME,"POST",r.config(storage))
            readback.assert_called_once_with("dummy",r.NAME,row,raw)


unittest.main()
