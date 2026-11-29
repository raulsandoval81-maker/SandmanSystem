import importlib
import io
import unittest
from unittest.mock import patch
import zipfile

runner = importlib.import_module("sprint3-group-skill-release")


def packaged(override=None, extra=None):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        for name in (*runner.FILES, "package.json", "package-lock.json", "index.cjs"):
            archive.writestr(name, b"changed" if name == override else name.encode())
        if extra:
            archive.writestr(extra, b"extra")
    return stream.getvalue()


class SourceProvenanceTests(unittest.TestCase):
    def test_completed_operation_timestamp_can_precede_live_readback(self):
        operation = "2026-11-29T22:32:12.158735166Z"
        live = "2026-11-29T22:32:57.217859761Z"
        baseline = "2026-10-11T05:22:01.133067016Z"
        self.assertTrue(runner.publication_times_match(operation, live, baseline))
        self.assertFalse(runner.publication_times_match(live, operation, baseline))
        self.assertFalse(runner.publication_times_match(operation, live, live))
        self.assertFalse(runner.publication_times_match(None, live, baseline))

    def test_signed_source_rejects_unrelated_object_or_generation(self):
        source = {"bucket": "expected-bucket", "object": "function/source.zip", "generation": "42"}
        with patch.object(runner, "build_opener") as opener:
            for url in (
                "https://storage.googleapis.com/other-bucket/function/source.zip",
                "https://storage.googleapis.com/expected-bucket/function/source.zip?generation=43",
                "https://storage.googleapis.com.example.com/expected-bucket/function/source.zip",
            ):
                with self.assertRaisesRegex(RuntimeError, "Signed source URL"):
                    runner.download_resolved_source(url, source)
            opener.assert_not_called()

    def test_compiled_module_difference_is_detected(self):
        expected = runner.archive_manifest(packaged())
        self.assertNotEqual(expected, runner.archive_manifest(packaged(override=runner.FILES[0])))

    def test_unreviewed_paths_are_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "file inventory"):
            runner.archive_manifest(packaged(extra=".env"))

    def test_untrusted_run_operation_is_rejected_before_cloud_access(self):
        with patch.object(runner.release, "request") as request:
            with self.assertRaisesRegex(RuntimeError, "Unexpected operation"):
                runner.verify_operation("opaque", "projects/production/locations/us-central1/operations/bad", {}, None)
            request.assert_not_called()


if __name__ == "__main__":
    unittest.main()
