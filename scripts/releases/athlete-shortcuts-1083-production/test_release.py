import copy
import json
import unittest
from pathlib import Path

import release as m


class FakeHosting:
    old = m.SITE + "/versions/old"
    new = m.SITE + "/versions/new"
    old_release = m.SITE + "/releases/old"
    new_release = m.SITE + "/releases/new"

    def __init__(self, unknown=False, drift=False, corrupt_candidate=False):
        self.calls = []
        self.files = {p: m.digest(p.encode()) for p in m.REPLACE | m.PROTECTED.keys() | {"/unrelated"}}
        self.config = {"redirects": [{"glob": "/a", "location": "/b", "statusCode": 301}]}
        self.target = {}
        self.active = (self.old_release, self.old)
        self.unknown = unknown
        self.drift = drift
        self.corrupt_candidate = corrupt_candidate
        self.payload = {p: p.encode() for p in m.REPLACE | m.ADD}
        self.expected_blobs = m.overlay(self.files, self.payload)[1]
        self.plan = dict(release=self.old_release, version=self.old,
                         fileCount=len(self.files), inventorySha256=m.canonical(self.files),
                         configSha256=m.canonical(self.config),
                         priorRawSha256={p: m.digest(p.encode()) for p in m.REPLACE})

    def get(self, relative):
        if relative.startswith(m.SITE + "/releases?"):
            r, v = self.active
            return {"releases": [{"name": r, "version": {"name": v}, "type": "DEPLOY"}]}
        if relative == self.old:
            return {"name": relative, "status": "FINALIZED", "fileCount": str(len(self.files)), "config": self.config}
        table = self.files if relative.startswith(self.old + "/files?") else self.target
        files = [{"path": p, "hash": h} for p, h in table.items()]
        return {"files": files}

    def post(self, relative, body):
        self.calls.append(relative)
        if relative == m.SITE + "/versions":
            if body["config"] != self.config:
                raise AssertionError("routing changed")
            return {"name": self.new}
        if relative == self.new + ":populateFiles":
            self.target.update(body["files"])
            return {"uploadRequiredHashes": ["0" * 64] if self.unknown else list(self.expected_blobs),
                    "uploadUrl": m.UPLOAD + self.new + "/files"}
        if relative.startswith(m.SITE + "/releases?"):
            self.active = (self.new_release, self.new)
            return {"name": self.new_release}
        raise AssertionError(relative)

    def finalize(self, version):
        if self.drift:
            self.active = (m.SITE + "/releases/racer", self.old)
        if self.corrupt_candidate:
            self.target.pop("/unrelated")
        return {"name": version, "status": "FINALIZED", "config": self.config}

    def upload(self, version, hashed, raw):
        self.calls.append("upload")
        if self.expected_blobs[hashed] != raw:
            raise AssertionError("unexpected bytes")


class TestRelease(unittest.TestCase):
    def run_release(self, host):
        m.release(host, host.plan, host.payload, lambda *_: None, lambda *_, **__: None)

    def test_verified_receipt_scope(self):
        plan = {**json.loads((Path(__file__).parent / "receipt.json").read_text()),
                **json.loads((Path(__file__).parent / "candidate.json").read_text())}
        m.shape(plan)
        self.assertEqual(len(plan["paths"]), 9)
        m.package(m.ROOT, plan)
        wrong = copy.deepcopy(plan)
        wrong["rawSha256"][next(iter(m.REPLACE))] = "0" * 64
        with self.assertRaisesRegex(ValueError, "File differs from signed-in staging"):
            m.package(m.ROOT, wrong)
        self.assertFalse(set(plan["paths"]) & m.PROTECTED.keys())
        modified = copy.deepcopy(plan)
        modified["paths"]["/unexpected"] = "a" * 40
        with self.assertRaisesRegex(ValueError, "nine-file allowlist"):
            m.shape(modified)

    def test_only_overlay_changes(self):
        h = FakeHosting()
        self.run_release(h)
        self.assertEqual(h.active, (h.new_release, h.new))
        self.assertEqual({p for p, v in h.target.items() if h.files.get(p) != v}, m.REPLACE | m.ADD)
        self.assertEqual(len(h.target), len(h.files))

    def test_wrong_baseline_stops_before_any_write(self):
        h = FakeHosting()
        h.plan["configSha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "drifted"):
            self.run_release(h)
        self.assertEqual(h.calls, [])

    def test_unreviewed_upload_stops_before_upload_or_publish(self):
        h = FakeHosting(unknown=True)
        with self.assertRaisesRegex(ValueError, "unreviewed blob"):
            self.run_release(h)
        self.assertNotIn("upload", h.calls)
        self.assertFalse(any("/releases?" in p for p in h.calls))

    def test_candidate_corruption_never_publishes(self):
        h = FakeHosting(corrupt_candidate=True)
        with self.assertRaisesRegex(ValueError, "Inactive Hosting candidate"):
            self.run_release(h)
        self.assertEqual(h.active, (h.old_release, h.old))

    def test_concurrent_release_is_not_overwritten(self):
        h = FakeHosting(drift=True)
        with self.assertRaisesRegex(ValueError, "drifted"):
            self.run_release(h)
        self.assertFalse(any("/releases?" in p for p in h.calls))

    def test_dispatch_only_exact_main_and_first_attempt(self):
        head = "a" * 40
        env = dict(GITHUB_REPOSITORY=m.REPO, GITHUB_REF="refs/heads/main",
                   GITHUB_WORKFLOW_REF=f"{m.REPO}/{m.WORKFLOW}@refs/heads/main",
                   GITHUB_EVENT_NAME="workflow_dispatch", GITHUB_RUN_ATTEMPT="1",
                   GITHUB_SHA=head, CONFIRM_HEAD=head, CONFIRM_PROJECT="sandmandashboard", CONFIRM_APPROVAL=m.APPROVAL)
        m.guard(env, head)
        for key, wrong in (("GITHUB_RUN_ATTEMPT", "2"), ("GITHUB_EVENT_NAME", "pull_request"), ("CONFIRM_HEAD", "b" * 40)):
            with self.assertRaises(ValueError):
                m.guard(dict(env, **{key: wrong}), head)


    def test_after_publish_retries_only_reads(self):
        h = FakeHosting()
        h.active = (h.new_release, h.new)
        seen = []
        def check(*_):
            seen.append("read")
            if len(seen) == 1:
                raise ValueError("Public Hosting hash verification failed for: /cached")
        m.verify_public_after_publish(h.get, h.new_release, h.new, {}, check, lambda *_, **__: None, sleep=lambda _:None)
        self.assertEqual(seen, ["read", "read"])
        self.assertEqual(h.calls, [])

    def test_after_publish_readback_stops_on_release_drift(self):
        h = FakeHosting()
        h.active = (h.new_release, h.new)
        def check(*_):
            h.active = (h.old_release, h.old)
            raise ValueError("Public Hosting hash verification failed for: /cached")
        with self.assertRaisesRegex(ValueError, "Live release changed"):
            m.verify_public_after_publish(h.get, h.new_release, h.new, {}, check, lambda *_, **__: None, sleep=lambda _:None)
        self.assertEqual(h.calls, [])

    def test_prior_public_mismatch_stops_before_any_write(self):
        h = FakeHosting()
        def check(*_):
            raise ValueError("Public Hosting hash verification failed for: /old")
        with self.assertRaisesRegex(ValueError, "Public Hosting hash"):
            m.release(h, h.plan, h.payload, check, lambda *_, **__: None)
        self.assertEqual(h.calls, [])

    def test_drift_after_cdn_preflight_stops_before_any_write(self):
        h = FakeHosting()
        def check(*_):
            h.active = (m.SITE + "/releases/racer", h.old)
        with self.assertRaisesRegex(ValueError, "no candidate written"):
            m.release(h, h.plan, h.payload, check, lambda *_, **__: None)
        self.assertEqual(h.calls, [])
