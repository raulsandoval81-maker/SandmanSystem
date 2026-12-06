import unittest
from unittest.mock import Mock
import preflight as p


class ProductionPreflight(unittest.TestCase):
    def setUp(self):
        self.release = p.SITE + "/releases/42"
        self.version = p.SITE + "/versions/old"
        self.existing = "/athletes/hub/full-hub.html"
        self.new = "/assets/js/athlete-cleanup-copy.js"
        self.files = [{"path": f"/old/{i}", "hash": "d" * 64} for i in range(101)]
        self.files += [{"path": self.existing, "hash": "f" * 64}]
        self.plan = {"candidate": {self.existing: "a" * 64, self.new: "b" * 64}, "additions": [self.new]}
        self.metadata = {"name": p.FUNCTION, "environment": "GEN_2", "state": "ACTIVE",
                         "buildConfig": {"entryPoint": "challengeBlockCall", "sourceProvenance": {
                             "resolvedStorageSource": {"bucket": p.SOURCE_BUCKET, "object": p.SOURCE_OBJECT, "generation": "482"}}},
                         "serviceConfig": {"revision": "challengeblockcall-example",
                                           "service": f"projects/{p.PROJECT}/locations/us-central1/services/challengeblockcall"}}
        self.archive = {"bytes": 100, "sha256": "e" * 64}
        self.release_read = 0
        self.drift = False

    def get(self, u, _, media=False):
        if u == p.HOSTING + p.SITE + "/releases?pageSize=1":
            self.release_read += 1
            r = self.release + ("1" if self.drift and self.release_read == 2 else "")
            return {"releases": [{"name": r, "version": {"name": self.version}}]}
        if u == p.HOSTING + self.version:
            return {"name": self.version, "fileCount": str(len(self.files)), "status": "FINALIZED", "config": {}}
        if u == p.HOSTING + self.version + "/files?pageSize=1000":
            return {"files": self.files[:70], "nextPageToken": "two"}
        if u == p.HOSTING + self.version + "/files?pageSize=1000&pageToken=two":
            return {"files": self.files[70:]}
        if u == p.FUNCTIONS + p.FUNCTION:
            return self.metadata
        if u == p.STORAGE + "b/" + p.SOURCE_BUCKET + "/o/challengeBlockCall%2Ffunction-source.zip?alt=media&generation=482":
            self.assertTrue(media)
            return self.archive
        raise AssertionError(u)

    def test_pins_existing_release_and_downloaded_archive(self):
        r = p.inspect(self.get, self.plan)
        self.assertTrue(r["readOnly"])
        self.assertEqual(r["hosting"]["rollbackVersion"], self.version)
        self.assertIsNone(r["hosting"]["priorHashes"][self.new])
        self.assertEqual(r["callable"]["archive"], self.archive)

    def test_rejects_staging_or_substituted_archive(self):
        self.metadata["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]["bucket"] = "gcf-v2-sources-991554514268-us-central1"
        with self.assertRaisesRegex(ValueError, "outside the reviewed scope"):
            p.inspect(self.get, self.plan)

    def test_rejects_missing_required_existing_file(self):
        self.files.pop()
        with self.assertRaisesRegex(ValueError, "required existing"):
            p.inspect(self.get, self.plan)

    def test_rejects_production_drift(self):
        self.drift = True
        with self.assertRaisesRegex(ValueError, "changed during preflight"):
            p.inspect(self.get, self.plan)

    def test_rejects_redirect_and_forbids_follow(self):
        session = Mock()
        request = session.get.return_value.__enter__ = Mock()
        session.get.return_value.__exit__ = Mock(return_value=False)
        request.return_value.status_code = 302
        with self.assertRaisesRegex(ValueError, "HTTP 302"):
            p.Reads(session, "test").get(p.FUNCTIONS + p.FUNCTION, "metadata")
        self.assertFalse(session.get.call_args.kwargs["allow_redirects"])

    def test_wrong_workflow_does_not_get_auth(self):
        with self.assertRaisesRegex(ValueError, "Wrong protected production"):
            p.guard({"GITHUB_REF": "refs/heads/main"}, p.STAGED)
