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
    def test_exact_payload_and_one_addition(self):
        plan, payload = publish.local_inputs()
        self.assertEqual(len(payload), 4)
        self.assertEqual({p for p,h in plan["prior"].items() if h is None}, {"/athletes/arsenal/arsenal-access-retry.js"})
        self.assertEqual(set(plan["prior"]), publish.CODE_FILES)
        self.assertEqual(set(plan["dependencies"]), publish.DEPENDENCIES)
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

    def run_preflight(self, missing=False, collision=False):
        env = {
            "AVATAR_MODE": "preflight", "AVATAR_CONFIRM_PROJECT": publish.PROJECT,
            "AVATAR_CONFIRM_SOURCE": SHA, "GITHUB_SHA": SHA,
            "GITHUB_REPOSITORY": "raulsandoval81-maker/SandmanSystem", "GITHUB_REF": "refs/heads/main",
            "GITHUB_RUN_ATTEMPT": "1",
            "GITHUB_WORKFLOW_REF": "raulsandoval81-maker/SandmanSystem/"+publish.WORKFLOW+"@refs/heads/main",
        }
        paths = {p:"a"*64 for p in (((publish.CODE_FILES - publish.ADDITIONS) | publish.DEPENDENCIES) - ({next(iter(publish.DEPENDENCIES))} if missing else set()))}
        if collision: paths.update({p:"c"*64 for p in publish.ADDITIONS})
        paths.update({f"/fixture-{i}":"b"*64 for i in range(105)})
        marker = b'{"projectId":"sandman-combat-staging","environment":"staging","syntheticDataOnly":true}'
        with (patch.dict(os.environ, env, clear=True), patch.object(publish, "active", return_value=(RELEASE, VERSION)),
              patch.object(publish,"production_token",return_value="fixture"),patch.object(publish,"verify_staged") as staging,
              patch.object(publish,"files",return_value=paths), patch.object(publish,"public",return_value=marker),
              patch.object(publish,"api",return_value={"status":"FINALIZED","config":{},"fileCount":len(paths)}) as api,
              patch.object(publish,"verify_public",return_value=[]) as digests, contextlib.redirect_stdout(io.StringIO())):
            publish.main()
            staging.assert_called_once_with(publish.local_inputs()[0]["candidate"])
            self.assertTrue(all(c.args[1]=="GET" for c in api.call_args_list))
            self.assertEqual(set(digests.call_args.args[0]), (publish.CODE_FILES - publish.ADDITIONS) | publish.DEPENDENCIES)

    def test_preflight_is_read_only_and_checks_dependencies(self):
        self.run_preflight()

    def test_preflight_rejects_a_missing_dependency(self):
        with self.assertRaisesRegex(ValueError, "dependencies missing"):
            self.run_preflight(missing=True)

    def test_preflight_rejects_unexpected_existing_helper(self):
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.run_preflight(collision=True)

if __name__ == "__main__":
    unittest.main()
