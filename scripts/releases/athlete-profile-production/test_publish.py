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
    def test_exact_payload_and_only_one_addition(self):
        plan, payload = publish.local_inputs()
        self.assertEqual(len(payload), 11)
        self.assertEqual({k for k,v in plan["prior"].items() if v is None}, {publish.NEW_FILE})
        self.assertEqual(set(payload), publish.CODE_FILES)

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

    def run_preflight(self, occupied=False):
        env = {
            "AVATAR_MODE": "preflight", "AVATAR_CONFIRM_PROJECT": publish.PROJECT,
            "AVATAR_CONFIRM_SOURCE": SHA, "GITHUB_SHA": SHA,
            "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem", "GITHUB_REF": "refs/heads/main",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/"+publish.WORKFLOW+"@refs/heads/main",
            
        }
        paths = {p:"a"*64 for p in (publish.CODE_FILES if occupied else publish.CODE_FILES-{publish.NEW_FILE})}
        paths.update({f"/fixture-{i}":"b"*64 for i in range(105)})
        with (patch.dict(os.environ, env, clear=True), patch.object(publish, "active", return_value=(RELEASE, VERSION)),
              patch.object(publish,"files",return_value=paths), patch.object(publish,"verify_staged") as staged,
              patch.object(publish,"production_token",return_value="fixture-not-a-real-token"),
              patch.object(publish,"api",return_value={"status":"FINALIZED","config":{},"fileCount":len(paths)}) as api,
              patch.object(publish,"verify_public",return_value=[]) as digests, contextlib.redirect_stdout(io.StringIO())):
            publish.main()
            staged.assert_called_once()
            self.assertTrue(all(c.args[1]=="GET" for c in api.call_args_list))
            self.assertNotIn(publish.NEW_FILE,digests.call_args.args[0])

    def test_preflight_is_read_only_and_skips_new_path_on_public_baseline_check(self):
        self.run_preflight()

    def test_preflight_does_not_overwrite_preexisting_progress_module(self):
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.run_preflight(occupied=True)

    def test_rejects_mismatch_in_the_staged_candidate(self):
        from urllib.parse import urlsplit
        plan, payload = publish.local_inputs()
        marker = b'{"projectId":"sandman-combat-staging","environment":"staging","syntheticDataOnly":true}'
        def get(url):
            origin=urlsplit(url)
            self.assertEqual(origin.netloc,"sandman-combat-staging.web.app")
            path=origin.path
            if path=="/staging-environment.json": return marker
            return payload[path] if path!=publish.NEW_FILE else b"changed"
        with patch.object(publish,"read",side_effect=get):
            with self.assertRaisesRegex(ValueError,"Staging files differ.*development-progress"):
                publish.verify_staged(plan["candidate"])

if __name__ == "__main__":
    unittest.main()
