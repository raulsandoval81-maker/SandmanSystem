import unittest
from unittest.mock import patch
import release as r


class Safeguards(unittest.TestCase):
    def test_drawer_only_shows_the_link_in_full_experience_for_eligible_age(self):
        before = b"// keep unrelated code\n" + r.ITEMS + b"\n" + r.ACTIVE + b"\n"
        with patch.object(r, "PINNED_DRAWER", r.sha(before)):
            after = r.patch_drawer(before)
            self.assertIn(b'if (experience === "full" && iqAge !== null && iqAge >= 20 && iqAge <= 99)', after)
            self.assertIn(b'// keep unrelated code', after)
            self.assertEqual(after.count(b'["COMBAT_IQ", "/athletes/combat-iq/"]'), 1)
            with self.assertRaises(ValueError):
                r.patch_drawer(before + b"unreviewed")

    def test_academy_patch_removes_only_pilot_age_gate(self):
        before = b"// unrelated\n    if(!experience){ return; }\n" + r.ITEMS + b"\n" + r.ACTIVE + b"\n"
        with patch.object(r, "PINNED_DRAWER", r.sha(before)):
            pilot = r.patch_drawer(before)
        with patch.object(r, "PILOT_DRAWER", r.sha(pilot)):
            after = r.patch_academy_drawer(pilot)
            self.assertIn(b'if(!experience){ return; }', after)
            self.assertIn(r.ITEMS, after)
            self.assertIn(b'// unrelated', after)
            self.assertNotIn(b'iqAge', after)
            self.assertNotIn(r.JS_IMPORT, after)
            self.assertEqual(after.count(b'["COMBAT_IQ", "/athletes/combat-iq/"]'), 1)
            with self.assertRaises(ValueError):
                r.patch_academy_drawer(pilot + b'changed')

    def test_write_scope_is_production_hosting_only(self):
        good = "https://firebasehosting.googleapis.com/v1beta1/sites/sandman-main/"
        self.assertTrue(r.allowed_write(good + "releases?versionName=sites%2Fsandman-main%2Fversions%2F123"))
        self.assertTrue(r.allowed_write(good + "versions/123:populateFiles"))
        for url in (good + "domain", good.replace("sandman-main", "sandman-combat-staging") + "releases",
                    "https://firestore.googleapis.com/v1/projects/sandmandashboard/databases",
                    "https://cloudfunctions.googleapis.com/v2/projects/sandmandashboard/locations/us-central1/functions"):
            self.assertFalse(r.allowed_write(url))

    def test_only_exact_protected_main_first_attempt(self):
        env=dict(GITHUB_REPOSITORY=r.REPO,GITHUB_EVENT_NAME="workflow_dispatch",GITHUB_REF="refs/heads/main",
                 GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=f"{r.REPO}/{r.WORKFLOW}@refs/heads/main",
                 IQ_CONFIRM_PROJECT=r.PROJECT,IQ_CONFIRM_APPLICATION=r.APP,IQ_APPROVAL=r.ACTION)
        r.guard(env)
        for key in env:
            with self.assertRaises(ValueError):
                r.guard({**env,key:"wrong"})


if __name__ == "__main__":
    unittest.main()
