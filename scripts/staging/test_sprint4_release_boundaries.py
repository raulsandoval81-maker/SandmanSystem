import importlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

runner = importlib.import_module("sprint4-staging-release")


class PublisherBoundaryTests(unittest.TestCase):
    def test_creation_uses_publisher_receipt_without_hosting_read(self):
        live = {"activeFunctions": ["baseline"], "hosting": {"version": "old"},
                "firestore": {"ruleset": "old"}}
        with tempfile.TemporaryDirectory() as folder:
            old = Path.cwd()
            try:
                os.chdir(folder)
                with patch.dict(os.environ, {"GITHUB_RUN_ID": "42"}), \
                     patch.object(runner.api, "inventory", return_value={"baseline": {}}), \
                     patch.object(runner.api, "permission_probe", side_effect=lambda _, __, required: required), \
                     patch.object(runner, "baseline", side_effect=AssertionError("wrong identity")), \
                     patch.object(runner.api, "zip_source", side_effect=RuntimeError("stop before create")) as pack:
                    path = Path("sprint4-publisher-verified.json")
                    def save(run):
                        path.write_text(json.dumps({"runId": run, "sourceSha": runner.SHA,
                                                   "hosting": live["hosting"], "firestore": live["firestore"]}))
                    save("41")
                    with self.assertRaisesRegex(RuntimeError, "Missing same-run"):
                        runner.create("opaque", live, Path("package"))
                    pack.assert_not_called()
                    save("42")
                    with self.assertRaisesRegex(RuntimeError, "stop before create"):
                        runner.create("opaque", live, Path("package"))
                    pack.assert_called_once()
            finally:
                os.chdir(old)


if __name__ == "__main__":
    unittest.main()
