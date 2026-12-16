import unittest
from unittest.mock import patch

import preflight as p


class ProductionHostingProfileTests(unittest.TestCase):
    live = b"production baseline"
    html = "public/coaches/lanes/honor/index.html"
    prefix = b"await requireCoach();\n"
    suffix = b'if (act === "close-existing") closeRecordedHonorReview();\n'
    reviewed = prefix + p.PILOT_CARD + p.PILOT_FILTER + suffix
    expected = prefix + p.PRODUCTION_FILTER + suffix

    def profile(self, live=None, candidate=None, expected=None, pinned=None):
        live = self.live if live is None else live
        candidate = self.reviewed if candidate is None else candidate
        expected = self.expected if expected is None else expected
        pinned = self.reviewed if pinned is None else pinned
        old = {p.HONOR_REVIEW: b"staging baseline", self.html: b"<old>"}
        new = {p.HONOR_REVIEW: candidate, self.html: b"<new>"}
        with patch.object(p, "cmd", return_value=live) as git, \
             patch.object(p, "PRODUCTION_REVIEW_BLOB", p.git_blob(self.live)), \
             patch.object(p, "PRODUCTION_REVIEW_BASE_SHA256", p.sha(self.live)), \
             patch.object(p, "PRODUCTION_REVIEW_PACKAGE_SHA256", p.sha(expected)), \
             patch.dict(p.PLAN["candidateBlobs"], {p.HONOR_REVIEW: p.git_blob(pinned)}):
            result = p.hosting_profile("production", old, new)
            git.assert_called_once_with("git", "show", p.PRODUCTION_REVIEW_BASE + ":" + p.HONOR_REVIEW)
            return result

    def test_production_uses_pinned_live_base_and_omits_only_pilot_display(self):
        old, new = self.profile()
        self.assertEqual(old, {p.HONOR_REVIEW: self.live, self.html: b"<old>"})
        self.assertEqual(new, {p.HONOR_REVIEW: self.expected, self.html: b"<new>"})
        self.assertNotIn(b"awardMode", new[p.HONOR_REVIEW])

    def test_staging_preserves_both_original_maps_and_does_not_read_production(self):
        old, new = {p.HONOR_REVIEW: b"staging baseline"}, {p.HONOR_REVIEW: self.reviewed}
        with patch.object(p, "cmd", side_effect=AssertionError("must not read production")):
            actual_old, actual_new = p.hosting_profile("staging", old, new)
        self.assertIs(actual_old, old)
        self.assertIs(actual_new, new)

    def test_changed_production_base_and_candidate_rejected(self):
        with self.assertRaisesRegex(ValueError, "pinned production Honor review base"):
            self.profile(live=self.live + b" ")
        with self.assertRaisesRegex(ValueError, "staged Honor review candidate"):
            self.profile(candidate=self.reviewed + b" ")

    def test_missing_or_duplicate_pilot_hunks_rejected_even_if_candidate_pinned(self):
        for changed in (self.reviewed.replace(p.PILOT_FILTER, b""), self.reviewed + p.PILOT_CARD):
            with self.subTest(changed=changed), self.assertRaisesRegex(ValueError, "exact two"):
                self.profile(candidate=changed, pinned=changed)

    def test_mismatched_final_package_digest_rejected(self):
        with self.assertRaisesRegex(ValueError, "production Honor package bytes"):
            self.profile(expected=self.expected + b" ")
