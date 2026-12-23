"""Offline release guards and source-overlay checks; no real cloud access."""
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import zipfile
import competition_stage1_create_publication as m
from competition_stage1_create_publication import p

ENV={"GITHUB_REPOSITORY":p.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
     "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":m.WORKFLOW,"CONFIRM_PROJECT":m.PROJECT,
     "RELEASE_ID":m.RELEASE,"ACTION":m.ACTION,"CANDIDATE":m.CANDIDATE,"CREATE_APPROVAL":m.APPROVAL,
     "TRANSPORT_APPROVAL":m.TRANSPORT,"GITHUB_RUN_ID":"123","GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}

class InstallerTests(unittest.TestCase):
    def test_exact_guard(self):
        m.guard(ENV)
    def test_guard_rejects_project_candidate_approval_transport_head_and_repeat(self):
        for key,value in [("CONFIRM_PROJECT","sandmandashboard"),("CANDIDATE","b"*40),
                          ("CREATE_APPROVAL",""),("TRANSPORT_APPROVAL",""),("CONFIRM_HEAD","b"*40),
                          ("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REF","refs/heads/draft"),("ACTION","another")]:
            with self.subTest(key=key),self.assertRaises(p.Blocked):m.guard({**ENV,key:value})
    def test_reviewed_scope_and_missing_resource(self):
        r=m.reviewed()
        self.assertEqual(r["project"],m.PROJECT)
        self.assertEqual(set(r["functionBaseline"]),set(m.UPDATES)|{m.ENTRY})
        self.assertIn("404",r["functionBaseline"][m.ENTRY]["blocked"])
        self.assertEqual(m.RESOURCE,"projects/sandman-combat-staging/locations/us-central1/functions/setCompetitionPublication")
    def make_zip(self,entries):
        out=io.BytesIO()
        with zipfile.ZipFile(out,"w") as z:
            for name,data in entries.items():z.writestr(name,data)
        return out.getvalue()
    def test_zip_rejects_traversal_and_duplicate(self):
        with self.assertRaises(p.Blocked):m.safe_entries(self.make_zip({"../escape":b"x"}))
        out=io.BytesIO()
        with zipfile.ZipFile(out,"w") as z:
            z.writestr("lib/a.js",b"x");z.writestr("./lib/a.js",b"y")
        with self.assertRaises(p.Blocked):m.safe_entries(out.getvalue())
    def test_exact_overlay_preserves_unrelated_bytes(self):
        original={"package.json":b'{"engines":{"node":"22"},"main":"index.cjs","dependencies":{"a":"b"}}',
                  "package-lock.json":b'{"unchanged":true}',"index.cjs":b"exports.old=1",
                  "lib/competitions/setCompetitionPublication.js":b"exports.old=1",
                  "lib/pinned.js":b"exports.pinned=1","lib/other.js":b"exports.other=1"}
        with tempfile.TemporaryDirectory() as d:
            for name,raw in zip(m.OVERLAY,[b"exports.helper=1",b"require('./competitionAcademy.js');require('../pinned.js');"]):
                f=Path(d)/name;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
            expectation={"sourceFiles":{"lib/competitions/setCompetitionPublication.js":m.sha(original["lib/competitions/setCompetitionPublication.js"])}}
            out=m.safe_entries(m.package(self.make_zip(original),d,expectation))
            self.assertEqual(set(out)-set(original),{m.OVERLAY[0],"stage1-publication.cjs"})
            for name in set(original)-{m.OVERLAY[1],"package.json"}:self.assertEqual(out[name],original[name])
            self.assertIn(b"exports.setCompetitionPublication",out["stage1-publication.cjs"])
            with self.assertRaises(p.Blocked):m.package(self.make_zip(original),d,{"sourceFiles":{"lib/other.js":"0"*64}})
            (Path(d)/m.OVERLAY[1]).write_bytes(b"require('../missing.js')")
            with self.assertRaises(p.Blocked):m.package(self.make_zip(original),d,expectation)
    def test_preflight_failure_never_calls_upload(self):
        with tempfile.TemporaryDirectory() as d, patch.object(m,"OUT",Path(d)/"receipt.json"),              patch.object(p,"read_json",side_effect=p.Blocked("test project unavailable")),              patch.object(m.legacy,"upload") as upload:
            with self.assertRaises(p.Blocked):m.release({**ENV,"STAGING_TOKEN":"mock"},"unused")
            upload.assert_not_called()
            state=json.loads((Path(d)/"receipt.json").read_text())
            self.assertEqual(state["status"],"STOP_NO_RETRY")
            self.assertEqual(state["phase"],"read-only-preflight")
    def test_transport_stops_on_revision_drift_before_patch(self):
        with patch.object(m,"created_snapshot",return_value=({"serviceConfig":{"revision":"different"}},{"etag":"mock"},{})),patch.object(m.OP,"open") as op:
            with self.assertRaises(p.Blocked):m.enable_transport("mock","123","0"*64,"expected")
            op.assert_not_called()
    def test_source_archive_requires_project_bucket_before_network(self):
        with patch.object(m.OP,"open") as op:
            with self.assertRaises(p.Blocked):m.archive("mock",{"source":{"bucket":"production-bucket","object":"a","generation":"1"}})
            op.assert_not_called()

    def rollback_fixture(self):
        raw=self.make_zip({"lib/entry.js":b"fixture"})
        src={"bucket":"gcf-v2-sources-"+m.NUMBER+"-us-central1","object":"listCompetitionEvents/function-source.zip","generation":"123"}
        row={"name":m.PARENT+"/functions/listCompetitionEvents","environment":"GEN_2","state":"ACTIVE",
             "buildConfig":{"entryPoint":"listCompetitionEvents","sourceProvenance":{"resolvedStorageSource":src}}}
        return raw, {"source":src,"sourceSha256":m.sha(raw)}, row

    def test_direct_archive_success_does_not_request_signed_url(self):
        raw,expected,row=self.rollback_fixture()
        with patch.object(m,"read_archive_bytes",return_value=raw) as read, patch.object(m.legacy,"signed_source_digest") as signed:
            self.assertEqual(m.archive("mock",expected,row),raw)
            self.assertIn("generation=123",read.call_args.args[0])
            self.assertEqual(read.call_args.args[1],{"Authorization":"Bearer mock"})
            signed.assert_not_called()

    def test_signed_fallback_after_403_keeps_exact_archive_and_no_bearer(self):
        raw,expected,row=self.rollback_fixture()
        deny=HTTPError("https://storage.googleapis.com",403,"denied",{},None)
        signed_url="https://storage.googleapis.com/"+expected["source"]["bucket"]+"/object?signature=mock"
        with patch.object(m,"read_archive_bytes",side_effect=[deny,raw]) as read, patch.object(p,"read_json",return_value={"downloadUrl":signed_url}) as generate, patch.object(p,"read_function",return_value=row):
            self.assertEqual(m.archive("mock",expected,row),raw)
            self.assertEqual(read.call_args.args,(signed_url,{}))
            self.assertIn(row["name"]+":generateDownloadUrl",generate.call_args.args[1])
            self.assertEqual(generate.call_args.args[2],"mock")

    def test_fallback_stops_on_changed_archive_or_function_or_invalid_url(self):
        raw,expected,row=self.rollback_fixture()
        signed_url="https://storage.googleapis.com/"+expected["source"]["bucket"]+"/object?signature=mock"
        for url, returned, live in [(signed_url,self.make_zip({"other":b"x"}),row),
                                   (signed_url,raw,{**row,"state":"DEPLOYING"}),
                                   ("https://example.invalid/object?signature=mock",raw,row)]:
            with self.subTest(url=url,live=live), patch.object(m,"read_archive_bytes",side_effect=[HTTPError("https://storage.googleapis.com",403,"denied",{},None),returned]), patch.object(p,"read_json",return_value={"downloadUrl":url}), patch.object(p,"read_function",return_value=live):
                with self.assertRaises(p.Blocked):m.archive("mock",expected,row)

    def test_no_fallback_on_other_error_or_unverified_source(self):
        raw,expected,row=self.rollback_fixture()
        for code, metadata in [(404,row),(403,None),(403,{**row,"name":m.PARENT+"/functions/other"})]:
            with self.subTest(code=code,metadata=metadata), patch.object(m,"read_archive_bytes",side_effect=HTTPError("https://storage.googleapis.com",code,"denied",{},None)),patch.object(m.legacy,"signed_source_digest") as signed:
                with self.assertRaises(p.Blocked):m.archive("mock",expected,metadata)
                signed.assert_not_called()

if __name__=="__main__":unittest.main()
