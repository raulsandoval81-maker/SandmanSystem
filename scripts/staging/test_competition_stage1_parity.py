"""Offline guard tests. No cloud requests."""
import io,json,os,tempfile,unittest,zipfile
from pathlib import Path
from unittest.mock import patch
import competition_stage1_parity as m
from test_competition_stage1_create_publication import ENV

APPROVED={**ENV,"ACTION":m.ACTION,"CREATE_APPROVAL":m.APPROVAL,"TRANSPORT_APPROVAL":""}

def zip_bytes(entries):
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w") as z:
        for path,raw in entries.items():z.writestr(path,raw)
    return out.getvalue()

class ParityTests(unittest.TestCase):
    def test_guard(self):
        data=m.guard(APPROVED)
        self.assertEqual(set(data["proposedUpdates"]),set(m.TARGETS))
        self.assertEqual(len(data["hostingPaths"]),5)
        for key,value in (("CONFIRM_PROJECT","sandmandashboard"),("ACTION","competition-stage1-create-publication"),("CREATE_APPROVAL",""),("TRANSPORT_APPROVAL","yes"),("GITHUB_RUN_ATTEMPT","2"),("CONFIRM_HEAD","b"*40)):
            with self.subTest(key=key),self.assertRaises(m.p.Blocked):m.guard({**APPROVED,key:value})

    def test_overlay_only_two_modules_and_preserve_archive(self):
        for name in m.TARGETS:
            entry="lib/competitions/"+name+".js";helper="lib/competitions/competitionAcademy.js"
            prior={"package.json":b'{"engines":{"node":"22"},"main":"lib/index.js"}',
                   "package-lock.json":b'{"pinned":true}',"lib/index.js":b"exports.old=1",entry:b"exports.old=1",
                   "lib/competitions/competitionPolicy.js":b"exports.policy=1","lib/unrelated.js":b"exports.noChange=1"}
            spec={"sourceFiles":{entry:m.sha(prior[entry]),"lib/competitions/competitionPolicy.js":m.sha(prior["lib/competitions/competitionPolicy.js"])}}
            with tempfile.TemporaryDirectory() as d:
                for path,raw in [(entry,b"require('./competitionAcademy.js');require('./competitionPolicy.js');"),(helper,b"exports.guard=true")]:
                    f=Path(d)/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
                out=m.m.safe_entries(m.source_overlay(zip_bytes(prior),d,spec,name))
                self.assertEqual(set(out)-set(prior),{helper})
                for path in set(prior)-{entry}:self.assertEqual(out[path],prior[path])
                with self.assertRaises(m.p.Blocked):m.source_overlay(zip_bytes(prior),d,{"sourceFiles":{entry:"0"*64}},name)
                with self.assertRaises(m.p.Blocked):m.source_overlay(zip_bytes(prior),d,spec,m.PRESERVED)
                (Path(d)/helper).write_bytes(b"require('./missing.js')")
                with self.assertRaises(m.p.Blocked):m.source_overlay(zip_bytes(prior),d,spec,name)

    def test_reviewed_precompiled_build_override_preserves_package(self):
        for name in m.TARGETS:
            with self.subTest(name=name),tempfile.TemporaryDirectory() as d:
                entry="lib/competitions/"+name+".js";helper="lib/competitions/competitionAcademy.js"
                pkg={"engines":{"node":"22"},"main":"lib/staging.js","scripts":{"build":"tsc -p .","lint":"eslint ."},"dependencies":{"firebase-admin":"12.0.0"}}
                prior={"package.json":json.dumps(pkg).encode(),"package-lock.json":b'{"pinned":true}',"lib/staging.js":b"exports.old=1",entry:b"exports.old=1","lib/unrelated.js":b"exports.noChange=1"}
                spec={"sourceFiles":{entry:m.sha(prior[entry])}}
                for path,raw in [(entry,b"require('./competitionAcademy.js');"),(helper,b"exports.guard=true")]:
                    f=Path(d)/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
                out=m.m.safe_entries(m.source_overlay(zip_bytes(prior),d,spec,name))
                self.assertEqual(json.loads(out["package.json"]),{**pkg,"scripts":{**pkg["scripts"],"gcp-build":""}})
                self.assertEqual({k for k in set(prior)|set(out) if prior.get(k)!=out.get(k)},{entry,helper,"package.json"})
                for additional in ({"tsconfig.json":b"{}"},{"src/competitions/"+name+".ts":b"export {}"}):
                    with self.assertRaises(m.p.Blocked):m.source_overlay(zip_bytes({**prior,**additional}),d,spec,name)
                for scripts in ({"build":"other"},{"build":"tsc -p .","gcp-build":"tsc"},{"build":"tsc -p .","postinstall":"node rewrite.js"}):
                    with self.assertRaises(m.p.Blocked):m.source_overlay(zip_bytes({**prior,"package.json":json.dumps({**pkg,"scripts":scripts}).encode()}),d,spec,name)

    def test_exact_five_paths(self):
        data=m.guard(APPROVED)
        assets=m.host_assets(m.m.REVIEW.parent,data)
        files={p:"0"*64 for p in assets if p!=m.NEW};files["/unrelated.html"]="1"*64
        out,blobs=m.host_overlay(files,assets,data)
        self.assertEqual(set(out)-set(files),{m.NEW})
        self.assertEqual(out["/unrelated.html"],files["/unrelated.html"])
        self.assertEqual({p for p in out if out[p]!=files.get(p)},set(assets))
        self.assertEqual(len(blobs),5)
        with self.assertRaises(m.p.Blocked):m.host_overlay(files,{**assets,"/extra":b"x"},data)

    def test_reject_production_and_preserved_targets(self):
        with patch.object(m.OP,"open") as op:
            for name in ("setCompetitionPublication",m.PRESERVED,"other"):
                with self.assertRaises(m.p.Blocked):m.source_patch("x",name,{})
            for url,method,version in [
                (m.p.HOST+"sites/sandman-main/versions","POST",None),
                (m.p.HOST+m.guard(APPROVED)["hostingBaseline"]["version"]+"?updateMask=status","PATCH",m.guard(APPROVED)["hostingBaseline"]["version"]),
                ("https://example.invalid/","POST",None),
                (m.p.HOST+m.SITE+"/versions","DELETE",None)]:
                with self.assertRaises(m.p.Blocked):m.hosting_request("x",url,method,{},version)
            op.assert_not_called()

    def test_preflight_failure_never_writes(self):
        with tempfile.TemporaryDirectory() as d,patch.object(m,"OUT",Path(d)/"receipt.json"),patch.object(m,"host_baseline",side_effect=m.p.Blocked("baseline drift")),patch.object(m.legacy,"upload") as upload,patch.object(m,"source_patch") as patcher,patch.object(m,"hosting_request") as hosting:
            with self.assertRaises(m.p.Blocked):m.release({**APPROVED,"STAGING_TOKEN":"mock"},"unused",m.m.REVIEW.parent)
            upload.assert_not_called();patcher.assert_not_called();hosting.assert_not_called()
            self.assertEqual(json.loads(m.OUT.read_text())["phase"],"read-only-preflight")

    def test_publication_recovery_pins_and_staging_guard(self):
        row={"serviceConfig":{"revision":m.PUBLICATION_REV,"environmentVariables":{"GCLOUD_PROJECT":m.PROJECT}}}
        service={"invokerIamDisabled":True}
        with patch.object(m.m,"created_snapshot",return_value=(row,service,m.PUBLICATION_SOURCE)) as snapshot,patch.object(m,"policy_evidence",return_value=("fn","run")):
            self.assertEqual(m.publication("mock"),(m.p.sha_json(row),("fn","run")))
            snapshot.assert_called_once_with("mock",m.PUBLICATION_RUN,m.PUBLICATION_SHA)
            for env in ({},{"GCLOUD_PROJECT":"sandmandashboard"},{"GCLOUD_PROJECT":m.PROJECT,"GOOGLE_CLOUD_PROJECT":"sandmandashboard"}):
                row["serviceConfig"]["environmentVariables"]=env
                with self.assertRaises(m.p.Blocked):m.publication("mock")
            row["serviceConfig"]["environmentVariables"]={"GCLOUD_PROJECT":m.PROJECT}
            row["serviceConfig"]["revision"]="setcompetitionpublication-00001-for"
            with self.assertRaises(m.p.Blocked):m.publication("mock")
    def test_denial_reports_only_safe_status(self):
        with patch.object(m,"call_entry",side_effect=m.p.Blocked("private details HTTP 400")):
            with self.assertRaisesRegex(m.p.Blocked,r"expected HTTP 403; observed 400") as found:
                m.rejects(m.m.ENTRY,"mock",{},403)
            self.assertNotIn("private details",str(found.exception))
            m.rejects(m.m.ENTRY,"mock",{},400)

    def test_source_patch_mask_and_scope(self):
        response=io.BytesIO(b'{"name":"operation"}')
        with patch.object(m.OP,"open",return_value=response) as op:
            self.assertEqual(m.source_patch("mock",m.TARGETS[0],{"bucket":"test"}),"operation")
            req=op.call_args.args[0]
            self.assertTrue(req.full_url.endswith("/functions/"+m.TARGETS[0]+"?updateMask=buildConfig.source"))
            self.assertEqual(req.method,"PATCH")
            self.assertEqual(json.loads(req.data),{"buildConfig":{"source":{"storageSource":{"bucket":"test"}}}})

if __name__=="__main__":unittest.main()
