import importlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
import zipfile

m = importlib.import_module("competition-stage-create")

class CreateTests(unittest.TestCase):
    def env(self):
        return {
            "GITHUB_REPOSITORY": m.p.REPO, "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": m.p.REPO + "/.github/workflows/staging-exact-sha-release.yml@refs/heads/main",
            "GITHUB_RUN_ID": "987", "CONFIRM_PROJECT": m.PROJECT, "RELEASE_ID": m.RELEASE,
            "ACTION": m.ACTION, "CANDIDATE": m.p.CANDIDATE, "CREATE_APPROVAL": m.APPROVAL,
            "TRANSPORT_APPROVAL": m.TRANSPORT, "STAGING_TOKEN": "mock-staging",
        }

    def test_guard_rejects_every_wrong_boundary(self):
        valid = self.env()
        m.guard(valid)
        for key in valid.keys() - {"STAGING_TOKEN"}:
            with self.subTest(key=key):
                with patch.object(m.p, "read_json") as cloud:
                    with self.assertRaises(m.p.Blocked):
                        m.release({**valid, key: ""}, "/candidate")
                    cloud.assert_not_called()

    def test_global_inventory_and_run_service_conflicts(self):
        for rows in (
            [[], [{"name": f"projects/{m.PROJECT}/locations/us-east1/functions/{m.READER}"}], []],
            [[], [], [{"name": m.run_service(m.p.PUBLISH)}]],
        ):
            with self.subTest(rows=rows), patch.object(m.p, "inventory", side_effect=rows):
                with self.assertRaises(m.p.Blocked):
                    m.verify_absent("mock", m.TARGETS)

    def test_missing_permissions_is_fatal(self):
        with patch.object(m.p, "read_json", return_value={"permissions": ["cloudfunctions.functions.create"]}):
            with self.assertRaisesRegex(m.p.Blocked, "Missing staging"):
                m.require_permissions("mock", "runtime", "builder")

    def test_package_includes_only_entry_dependency_graph(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "lib/competitions").mkdir(parents=True)
            (root / "lib/services").mkdir()
            (root / "lib/competitions" / (m.READER+".js")).write_text('require("../services/helper");')
            (root / "lib/competitions" / (m.p.PUBLISH+".js")).write_text('exports.unrelated = 1;')
            (root / "lib/services/helper.js").write_text('exports.sample = 1;')
            (root / "package.json").write_text(json.dumps({"engines": {"node": "22"}, "scripts": {"build": "tsc"}}))
            (root / "package-lock.json").write_text("{}")
            with zipfile.ZipFile(io.BytesIO(m.package(root, m.READER))) as z:
                self.assertEqual(set(z.namelist()), {"package.json", "package-lock.json", "index.cjs",
                    "lib/competitions/listMyCompetitionEvents.js", "lib/services/helper.js"})
                self.assertEqual(json.loads(z.read("package.json"))["scripts"], {"gcp-build": ""})
            with self.assertRaises(m.p.Blocked):
                m.package(root, m.p.SAVE)

    def test_google_verified_staging_upload_destination_only(self):
        bucket = f"gcf-v2-uploads-{m.NUMBER}.us-central1.cloudfunctions.appspot.com"
        base_url = "https://storage.googleapis.com/upload-only?mock-signature=fixture"
        for url, name, ok in (
            (base_url, bucket, True),
            (base_url, bucket.replace(m.NUMBER, "123456789012"), False),
            (base_url, bucket.replace("us-central1", "us-east1"), False),
            (base_url, bucket + ".example.invalid", False),
            (base_url.replace("storage.googleapis.com", "storage.example.invalid"), bucket, False),
            (base_url.replace("https:", "http:"), bucket, False),
        ):
            with self.subTest(name=name, url=url):
                with patch.object(m.p, "read_json", return_value={
                    "uploadUrl": url, "storageSource": {"bucket": name, "object": "fixture.zip"},
                }), patch.object(m, "build_opener") as opener:
                    if ok:
                        opener.return_value.open.return_value.__enter__.return_value.status = 200
                        self.assertEqual(m.upload("mock", b"zip"), {"bucket": bucket, "object": "fixture.zip"})
                        request = opener.return_value.open.call_args.args[0]
                        self.assertEqual(request.get_method(), "PUT")
                        self.assertNotIn("Authorization", request.headers)
                    else:
                        with self.assertRaisesRegex(m.p.Blocked, "Unexpected signed staging source destination"):
                            m.upload("mock", b"zip")
                        opener.assert_not_called()

    def test_transport_will_not_patch_if_revision_or_etag_drifted(self):
        with patch.object(m, "snapshot", return_value=(
            {"serviceConfig": {"service": m.run_service(m.READER), "revision":"r2"}},
            {"name": m.run_service(m.READER), "etag":"e"},
        )), patch.object(m, "build_opener") as open_url:
            with self.assertRaisesRegex(m.p.Blocked, "changed before transport"):
                m.enable_transport("mock", m.READER, "987", "r1")
            open_url.assert_not_called()

    def test_receipt_and_order_stop_before_publish_if_reader_fails(self):
        save = {"state": "ACTIVE"}
        source = {"bucket":"mock-source","object":"fixture.zip"}
        status = {"serviceConfig":{"revision":"reader-00001","service":m.run_service(m.READER)},
                  "buildConfig":{"source":{"storageSource":source}}}
        order = []
        def json_response(label, url, token=None, body=None):
            if "/__/firebase/init.json" in url:
                return {"projectId": m.PROJECT, "authDomain": m.PROJECT+".firebaseapp.com", "apiKey":"mock"}
            if "/staging-environment.json" in url:
                return {"projectId":m.PROJECT,"syntheticDataOnly":True}
            self.assertEqual(url.split("functionId=")[-1],m.READER)
            order.append("create")
            return {"name":"fixture-operation"}
        def deny(*args):
            order.append("app-denial")
            raise m.p.Blocked("mock auth failure")
        with patch.multiple(m, record=lambda state: None, package=lambda *a: b"zip",
            verify_absent=lambda *a: None, staging_accounts=lambda *a: ("runtime","builder"),
            require_permissions=lambda *a: None, upload=lambda *a: source, wait_create=lambda *a: None,
            snapshot=lambda *a: (status, {}), verify_source_archive=lambda *a: source, enable_transport=lambda *a: status, reject=deny), patch.multiple(
            m.p, fixture_inputs=lambda *a: ({}, "", ""), read_json=json_response, read_function=lambda *a: save):
            with self.assertRaisesRegex(m.p.Blocked, "mock auth failure"):
                m.release(self.env(), "/candidate")
        self.assertEqual(order, ["create", "app-denial"])

    def test_archive_checks_pinned_generation_and_hash(self):
        from hashlib import sha256
        source = {"bucket": f"gcf-v2-sources-{m.NUMBER}-us-central1",
                  "object": "fixture/archive.zip", "generation": "123"}
        for src, data, expect in (
            (source, b"zip", True),
            (source, b"not zip", False),
            ({**source, "generation": "0"}, b"zip", False),
            ({**source, "bucket": source["bucket"].replace("central1", "east1")}, b"zip", False),
        ):
            row = {"buildConfig": {"sourceProvenance": {"resolvedStorageSource": src}}}
            with self.subTest(src=src, data=data), patch.object(m, "build_opener") as opener:
                response = opener.return_value.open.return_value.__enter__.return_value
                response.status = 200
                response.read.side_effect = [data, b""]
                if expect:
                    self.assertEqual(m.verify_source_archive("test", row, sha256(b"zip").hexdigest()), source)
                    self.assertTrue(opener.return_value.open.call_args.args[0].full_url.endswith("generation=123"))
                else:
                    with self.assertRaises(m.p.Blocked):
                        m.verify_source_archive("test", row, sha256(b"zip").hexdigest())
                    if src != source:
                        opener.assert_not_called()

    def test_signed_source_fallback_requires_exact_bytes_and_unchanged_staging_function(self):
        from hashlib import sha256
        bucket = f"gcf-v2-sources-{m.NUMBER}-us-central1"
        source = {"bucket": bucket, "object": "fixture/archive.zip", "generation": "123"}
        row = {"name": m.resource(m.READER), "state": "ACTIVE", "environment": "GEN_2",
               "serviceConfig": {"revision": m.READER_REVISION},
               "buildConfig": {"entryPoint": m.READER, "sourceProvenance": {"resolvedStorageSource": source}}}
        signed = f"https://storage.googleapis.com/{bucket}/fixture/archive.zip?signature=private"
        for url, data, after, code, failure in (
            (signed, b"zip", row, 403, None),
            (signed, b"substitution", row, 403, "hash mismatch"),
            (signed, b"zip", {**row, "serviceConfig": {"revision": "changed"}}, 403, "changed during"),
            (signed.replace(m.NUMBER, "1234"), b"zip", row, 403, "Unexpected signed"),
            (signed.replace("us-central1", "us-east1"), b"zip", row, 403, "Unexpected signed"),
            (signed.replace("storage.googleapis.com", "unexpected.invalid"), b"zip", row, 403, "Unexpected signed"),
            (signed, b"zip", row, 404, "HTTP 404"),
        ):
            with self.subTest(code=code, failure=failure), patch.object(m, "build_opener") as opener, \
                 patch.object(m.p, "read_json", return_value={"downloadUrl": url}) as sign, \
                 patch.object(m.p, "read_function", return_value=after):
                response = opener.return_value.open.return_value.__enter__.return_value
                response.status = 200
                response.read.side_effect = [data, b""]
                opener.return_value.open.side_effect = [HTTPError("fixture", code, "", {}, None),
                                                        opener.return_value.open.return_value]
                invoke = lambda: m.verify_source_archive("test", row, sha256(b"zip").hexdigest())
                if failure:
                    with self.assertRaisesRegex(m.p.Blocked, failure):
                        invoke()
                else:
                    self.assertEqual(invoke(), source)
                if code == 403:
                    sign.assert_called_once_with("Generate signed staging source URL after direct HTTP 403",
                                                 f"https://cloudfunctions.googleapis.com/v2alpha/{row['name']}:generateDownloadUrl",
                                                 "test", {})
                else:
                    sign.assert_not_called()
                if opener.return_value.open.call_count == 2:
                    self.assertIsNone(opener.return_value.open.call_args.args[0].get_header("Authorization"))
                else:
                    self.assertEqual(opener.return_value.open.call_count, 1)

    def test_reader_refuses_drift_or_wrong_source_before_transport(self):
        for rev, hash_failure in (("wrong", False), (m.READER_REVISION, True)):
            with patch.object(m, "snapshot", return_value=({"serviceConfig": {"revision": rev}}, {})), \
                 patch.object(m, "verify_source_archive", side_effect=m.p.Blocked("hash mismatch") if hash_failure else None), \
                 patch.object(m, "enable_transport") as transport:
                with self.assertRaises(m.p.Blocked):
                    m.resume_reader("mock", {}, (), {})
                transport.assert_not_called()

    def test_resume_never_creates_reader_and_stops_on_guardian_failure(self):
        for guardian_pass in (False, True):
            calls = []
            status = {"serviceConfig": {"revision": "mock-publish"}}
            def request(label, url, token=None, body=None):
                if "init.json" in url:
                    return {"projectId": m.PROJECT, "authDomain": m.PROJECT+".firebaseapp.com", "apiKey": "mock"}
                if "staging-environment.json" in url:
                    return {"projectId": m.PROJECT, "syntheticDataOnly": True}
                self.assertTrue(url.endswith("functionId=" + m.p.PUBLISH))
                calls.append("create publish")
                return {"name": "operation"}
            def reader(*args):
                calls.append("guardian")
                if not guardian_pass:
                    raise m.p.Blocked("guardian blocked")
            fixture = ({"parent": {}, "management": {}}, "", "")
            state = []
            with patch.multiple(m, resume_reader=reader, record=lambda r: state.append(r.copy()),
                    package=lambda source, entry: b"zip", verify_absent=lambda token, targets: self.assertEqual(targets, (m.p.PUBLISH,)),
                    staging_accounts=lambda *a: ("runtime", "builder"), require_permissions=lambda *a: None,
                    upload=lambda *a: {}, wait_create=lambda *a: None, snapshot=lambda *a: (status, {}),
                    verify_source_archive=lambda *a: {}, enable_transport=lambda *a: status, reject=lambda *a: None), \
                 patch.multiple(m.p, fixture_inputs=lambda *a: fixture, sign_in=lambda *a: "mock",
                    read_json=request, read_function=lambda *a: {"state":"ACTIVE"}):
                env = {**self.env(), "CREATE_APPROVAL": m.RESUME_APPROVAL}
                if guardian_pass:
                    m.release(env, "/candidate")
                    self.assertEqual(calls, ["guardian", "create publish"])
                    self.assertEqual([i["entry"] for i in state[-1]["created"]], [m.p.PUBLISH])
                else:
                    with self.assertRaisesRegex(m.p.Blocked, "guardian blocked"):
                        m.release(env, "/candidate")
                    self.assertEqual(calls, ["guardian"])

if __name__ == "__main__":
    unittest.main()
