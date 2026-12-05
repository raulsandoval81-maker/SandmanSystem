import contextlib
import io
import os
import unittest
from unittest.mock import patch

import publish

RELEASE = "sites/sandman-main/releases/test"
VERSION = "sites/sandman-main/versions/test"
SHA = "a" * 40

class ReleaseTests(unittest.TestCase):
    def test_exact_payload_and_only_two_new_helpers(self):
        plan, payload = publish.local_inputs()
        self.assertEqual(len(payload), 20)
        self.assertEqual({k for k,v in plan["prior"].items() if v is None}, publish.ADDITIONS)
        self.assertEqual(set(payload), publish.CODE_FILES)
        self.assertNotIn("/assets/js/athlete-dashboard-data.js", payload)
        self.assertFalse(any("early-bird" in path for path in payload))

    def test_overlay_preserves_unrelated_files(self):
        _, payload = publish.local_inputs()
        original = {"/unrelated.js": "a" * 64}
        inventory, blobs = publish.overlay(original, payload)
        self.assertEqual(inventory["/unrelated.js"], original["/unrelated.js"])
        self.assertEqual(set(inventory)-set(original), publish.CODE_FILES)
        self.assertEqual(set(blobs), {inventory[p] for p in publish.CODE_FILES})

    def test_preflight_write_guard(self):
        with patch.dict(os.environ, {"AVATAR_MODE":"preflight"}, clear=True):
            with self.assertRaisesRegex(ValueError, "Writes are disabled"):
                publish.read("https://sandman-combat-staging.web.app/", method="POST")

    def run_preflight(self, missing=False):
        env = {
            "AVATAR_MODE": "preflight", "AVATAR_CONFIRM_PROJECT": publish.PROJECT,
            "AVATAR_CONFIRM_SOURCE": SHA, "GITHUB_SHA": SHA,
            "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem", "GITHUB_REF": "refs/heads/main",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/"+publish.WORKFLOW+"@refs/heads/main",
            
        }
        paths = {p:"a"*64 for p in (publish.CODE_FILES - publish.ADDITIONS - ({"/athletes/profile/profile.js"} if missing else set()))}
        paths.update(publish.INHERITED)
        paths.update({f"/fixture-{i}":"b"*64 for i in range(105)})
        with (patch.dict(os.environ, env, clear=True), patch.object(publish, "active", return_value=(RELEASE, VERSION)),
              patch.object(publish,"files",return_value=paths), patch.object(publish,"check_shared_dashboard_dependency"), patch.object(publish,"verify_staged") as staged,
              patch.object(publish,"production_token",return_value="fixture-not-a-real-token"), patch.object(publish,"verify_profile_backend"),
              patch.object(publish,"api",return_value={"status":"FINALIZED","config":{},"fileCount":len(paths)}) as api,
              patch.object(publish,"verify_public",return_value=[]) as digests, contextlib.redirect_stdout(io.StringIO())):
            publish.main()
            staged.assert_called_once()
            self.assertTrue(all(c.args[1]=="GET" for c in api.call_args_list))
            self.assertFalse(publish.ADDITIONS.intersection(digests.call_args.args[0]))
            self.assertTrue(publish.INHERITED.keys() <= digests.call_args.args[0].keys())

    def test_preflight_is_read_only_and_checks_all_baselines(self):
        self.run_preflight()

    def test_preflight_rejects_missing_route_asset(self):
        with self.assertRaisesRegex(ValueError, "files missing"):
            self.run_preflight(missing=True)

    def test_rejects_mismatch_in_the_staged_candidate(self):
        from urllib.parse import urlsplit
        plan, payload = publish.local_inputs()
        marker = b'{"projectId":"sandman-combat-staging","environment":"staging","syntheticDataOnly":true}'
        def get(url):
            origin=urlsplit(url)
            self.assertEqual(origin.netloc,"sandman-combat-staging.web.app")
            path=origin.path
            if path=="/staging-environment.json": return marker
            return payload[path] if path!='/athletes/profile/development-progress.js' else b"changed"
        with patch.object(publish,"read",side_effect=get):
            with self.assertRaisesRegex(ValueError,"Staging files differ.*development-progress"):
                publish.verify_staged(plan["candidate"])

    def test_live_callable_requires_exact_revision_and_resolved_generation(self):
        row={"name":publish.FUNCTION_RESOURCE,"state":"ACTIVE","serviceConfig":{"revision":publish.PROFILE_REVISION},
             "buildConfig":{"entryPoint":"getAthleteProfileFeed","runtime":"nodejs22",
                "sourceProvenance":{"resolvedStorageSource":{"bucket":"fixture-bucket","object":"function.zip","generation":"123"}}}}
        self.assertEqual(publish.function_source_pointer(row),("fixture-bucket","function.zip","123"))
        row["serviceConfig"]["revision"]="wrong"
        with self.assertRaisesRegex(ValueError,"revision drifted"): publish.function_source_pointer(row)

    def test_source_lookup_verifies_archived_bytes_and_fixed_signing_endpoint(self):
        import json
        pointer=("fixture-bucket","function.zip","123")
        with (patch.object(publish,"function_source_pointer",return_value=pointer),
              patch.object(publish,"read",side_effect=[b"{}",json.dumps({"downloadUrl":"fixture"}).encode()]) as fetch,
              patch.object(publish,"download_source",return_value=b"zip"),
              patch.object(publish,"source_inventory") as inventory):
            self.assertEqual(publish.verify_profile_backend("fixture"),pointer)
            inventory.assert_called_once_with(b"zip")
            self.assertEqual(fetch.call_args_list[1].args,(publish.SOURCE_URL_REQUEST,"POST",b"{}","fixture"))

    def test_source_lookup_rejects_wrong_destination(self):
        with self.assertRaisesRegex(ValueError,"does not match"):
            publish.download_source("https://example.test/fixture-bucket/function.zip",("fixture-bucket","function.zip","123"))

    def test_wrong_archive_inventory_is_rejected(self):
        import io,zipfile
        raw=io.BytesIO()
        with zipfile.ZipFile(raw,"w") as archive: archive.writestr("unexpected.js","no")
        with self.assertRaisesRegex(ValueError,"inventory differs"): publish.source_inventory(raw.getvalue())

if __name__ == "__main__":
    unittest.main()
