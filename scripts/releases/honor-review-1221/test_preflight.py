import io
import json
import unittest
import zipfile

import preflight as p

OLD = b'const unchanged = "pre-fix";\n'
NEW = b'const reviewed = require("../services/honorReviewReconciliationPolicy");\n'
POLICY = b'exports.match = function() {};\n'
IDENTITY = b'exports.honorSessionIdentity = function() {};\n'
ENGINE = b"""exports.awardReceiptKey = awardReceiptKey;
function awardReceiptKey(uid, identity) {
    return stateKey([uid, identity]);
}
function stateKey(parts) {
    return parts.join("|");
}
"""
BASE = {
    "index.cjs": p.ENTRY, "package.json": b'{"main":"index.cjs"}', "package-lock.json": b"{}",
    p.XP_JS: OLD, p.ENGINE_JS: ENGINE, "lib/unchanged.js": b"only from live",
}


def overlay(files):
    return p.overlay_function(p.archive_zip(files), OLD, NEW, POLICY, IDENTITY, ENGINE)


class HonorPreflightTests(unittest.TestCase):
    def test_verified_single_export_overlay_preserves_other_live_bytes(self):
        payload, changed = overlay(BASE)
        files = p.read_zip(payload)
        self.assertEqual(set(changed), {p.XP_JS, p.POLICY_JS, p.IDENTITY_JS})
        self.assertEqual(files[p.XP_JS], NEW)
        self.assertEqual(files[p.POLICY_JS], POLICY)
        self.assertEqual(files[p.IDENTITY_JS], IDENTITY)
        self.assertEqual({k: files[k] for k in BASE if k != p.XP_JS}, {k: v for k, v in BASE.items() if k != p.XP_JS})

    def test_live_drift_or_unknown_entry_stops(self):
        for change in (
            {p.XP_JS: b"not reviewed"}, {"index.cjs": p.ENTRY + b"exports.other=true;"},
            {p.POLICY_JS: b"prior"}, {p.IDENTITY_JS: b"unexpected"},
            {p.ENGINE_JS: ENGINE.replace(b'join("|")', b'join(":")')},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                overlay({**BASE, **change})

    def test_unsafe_paths_rejected(self):
        for name in ("../outside", "/abs", "lib/../drift"):
            out = io.BytesIO()
            with zipfile.ZipFile(out, "w") as z:
                z.writestr(name, b"bad")
            with self.assertRaises(ValueError):
                p.read_zip(out.getvalue())

    def test_project_and_generation_lock(self):
        project = "sandmandashboard"
        row = {"name": f"projects/{project}/locations/us-central1/functions/xpHttp",
               "environment": "GEN_2", "state": "ACTIVE",
               "buildConfig": {"entryPoint": "xpHttp", "runtime": "nodejs22",
                               "sourceProvenance": {"resolvedStorageSource": {
                                   "bucket": "gcf-v2-sources-123-us-central1", "object": "xpHttp.zip", "generation": "11"}}},
               "serviceConfig": {"revision": "xphttp-00001-a"}}
        self.assertEqual(p.function_pointer(row, project)[0], "gs://gcf-v2-sources-123-us-central1/xpHttp.zip#11")
        for override in ({"name": row["name"].replace(project, "other")}, {"state": "FAILED"}):
            with self.assertRaises(ValueError):
                p.function_pointer({**row, **override}, project)

    def test_hosting_versions_are_pinned_and_unchanged(self):
        site = "sandman-main"
        release, version = f"sites/{site}/releases/42", f"sites/{site}/versions/abc"
        known = {"public" + k: ("live " + k).encode() for k in p.HOSTING}
        cdn = {route: known["public" + k] for k, route in p.HOSTING.items()}
        rel_row = {"releases": [{"type": "DEPLOY", "name": release, "version": {"name": version}}]}
        rows = {f"sites/{site}/releases?pageSize=1": rel_row,
                version: {"name": version, "status": "FINALIZED", "fileCount": 2, "config": {}},
                version + "/files?pageSize=1000": {"files": [{"path": k, "hash": "a" * 64} for k in p.HOSTING]}}
        self.assertEqual(p.capture_hosting(rows.__getitem__, site, cdn.__getitem__, known)["version"], version)
        with self.assertRaisesRegex(ValueError, "page bytes"):
            p.capture_hosting(rows.__getitem__, site, lambda _path: b"drift", known)
        def changing_get(path):
            result = rows[path]
            if "releases?" in path:
                rows[path] = {"releases": [{**rel_row["releases"][0], "name": release + "3"}]}
            return result
        with self.assertRaisesRegex(ValueError, "changed while"):
            p.capture_hosting(changing_get, site, cdn.__getitem__, known)

    def test_live_preflight_refuses_wrong_project_before_reads(self):
        with self.assertRaisesRegex(ValueError, "exact project"):
            p.prepare("production", "sandman-combat-staging", p.Path("/tmp/unused"))


if __name__ == "__main__":
    unittest.main()
