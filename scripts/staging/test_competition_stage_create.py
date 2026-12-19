import importlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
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
            snapshot=lambda *a: (status, {}), enable_transport=lambda *a: status, reject=deny), patch.multiple(
            m.p, fixture_inputs=lambda *a: ({}, "", ""), read_json=json_response, read_function=lambda *a: save):
            with self.assertRaisesRegex(m.p.Blocked, "mock auth failure"):
                m.release(self.env(), "/candidate")
        self.assertEqual(order, ["create", "app-denial"])

if __name__ == "__main__":
    unittest.main()
