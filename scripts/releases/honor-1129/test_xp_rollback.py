import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "capture_xp_rollback", Path(__file__).with_name("capture-xp-rollback.py")
)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def metadata(name, generation="42"):
    return {
        "name": f"projects/{audit.PROJECT}/locations/{audit.REGION}/functions/{name}",
        "environment": "GEN_2",
        "state": "ACTIVE",
        "buildConfig": {
            "entryPoint": name,
            "runtime": "nodejs22",
            "sourceProvenance": {"resolvedStorageSource": {
                "bucket": "fixture-source", "object": "functions/source.zip", "generation": generation,
            }},
        },
        "serviceConfig": {"revision": "fixture-00001", "serviceAccountEmail": "fixture@example.invalid"},
    }


class RollbackTests(unittest.TestCase):
    def test_verifies_only_pinned_target_generation(self):
        with patch.object(audit, "gcloud_json", side_effect=lambda *args: metadata(args[2])), \
             patch.object(audit.subprocess, "check_output", return_value=b"PK\x03\x04fixture") as read:
            result = audit.collect()
        self.assertEqual(list(result["functions"]), ["xpHttp", "incrementXp"])
        self.assertEqual(read.call_count, 2)
        for call in read.call_args_list:
            self.assertEqual(call.args[0], [
                "gcloud", "storage", "cat", "gs://fixture-source/functions/source.zip#42",
                "--project", "sandmandashboard",
            ])

    def test_fails_on_unpinned_source(self):
        with self.assertRaisesRegex(ValueError, "Invalid immutable source pointer"):
            audit.source_pointer("incrementXp", metadata("incrementXp", "0"))

    def test_fails_on_wrong_function(self):
        with self.assertRaisesRegex(ValueError, "Unexpected live Function"):
            audit.source_pointer("xpHttp", metadata("incrementXp"))

    def test_fails_on_live_revision_drift(self):
        initial = metadata("xpHttp")
        changed = metadata("xpHttp")
        changed["serviceConfig"]["revision"] = "fixture-00002"
        with patch.object(audit, "gcloud_json", side_effect=[initial, changed]), \
             patch.object(audit.subprocess, "check_output", return_value=b"PK\x03\x04fixture"):
            with self.assertRaisesRegex(ValueError, "Live Function changed"):
                audit.collect()
