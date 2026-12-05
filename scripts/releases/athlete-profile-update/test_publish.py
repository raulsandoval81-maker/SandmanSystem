import contextlib
import io
import os
import unittest
from unittest.mock import patch

import publish

RELEASE = "sites/sandman-combat-staging/releases/test"
VERSION = "sites/sandman-combat-staging/versions/test"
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
            "AVATAR_STAGING_ACCESS_TOKEN": "fixture-not-a-real-token",
        }
        paths = {p:"a"*64 for p in (publish.CODE_FILES if occupied else publish.CODE_FILES-{publish.NEW_FILE})}
        paths.update({f"/fixture-{i}":"b"*64 for i in range(105)})
        marker = b'{"projectId":"sandman-combat-staging","environment":"staging","syntheticDataOnly":true}'
        with (patch.dict(os.environ, env, clear=True), patch.object(publish, "active", return_value=(RELEASE, VERSION)),
              patch.object(publish,"files",return_value=paths), patch.object(publish,"public",return_value=marker),
              patch.object(publish,"api",return_value={"status":"FINALIZED","config":{},"fileCount":len(paths)}) as api,
              patch.object(publish,"verify_public",return_value=[]) as digests, contextlib.redirect_stdout(io.StringIO())):
            publish.main()
            self.assertTrue(all(c.args[1]=="GET" for c in api.call_args_list))
            self.assertNotIn(publish.NEW_FILE,digests.call_args.args[0])

    def test_preflight_is_read_only_and_skips_new_path_on_public_baseline_check(self):
        self.run_preflight()

    def test_preflight_does_not_overwrite_preexisting_progress_module(self):
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.run_preflight(occupied=True)

if __name__ == "__main__":
    unittest.main()
