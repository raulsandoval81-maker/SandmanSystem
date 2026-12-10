from pathlib import Path
import unittest
import release as r


class Safeguards(unittest.TestCase):
    def test_scope_and_guard(self):
        self.assertEqual(len(r.ASSETS), 13)
        env = dict(GITHUB_REPOSITORY=r.REPO, GITHUB_EVENT_NAME="workflow_dispatch",
                   GITHUB_REF="refs/heads/main", GITHUB_RUN_ATTEMPT="1",
                   GITHUB_WORKFLOW_REF=f"{r.REPO}/{r.WORKFLOW}@refs/heads/main",
                   IQ_ACTION=r.ACTION, IQ_CONFIRM_PROJECT=r.PROJECT, IQ_APPROVAL=r.APPROVAL)
        r.guard(env)
        for key in env:
            with self.assertRaises(ValueError):
                r.guard({**env, key: "wrong"})

    def test_preserves_other_drawer_bytes(self):
        entry = b'["COMBAT_IQ", "/athletes/combat-iq/"]'
        before = b"before\n" + entry + b"\nkeep\n" + entry + b"\nafter"
        after = before.replace(b"COMBAT_IQ", b"Combat_IQ")
        plan = {"priorAssets": {r.DRAWER: r.sha(before)}, "targetDrawer": r.sha(after)}
        self.assertEqual(r.drawer_with_iq(plan, before), after)
        with self.assertRaises(ValueError):
            r.drawer_with_iq(plan, before + b" drift")

    def test_staging_boundary(self):
        marker = dict(environment="staging", projectId=r.PROJECT, syntheticDataOnly=True)
        rt = ('export const runtimeEnvironment = "staging";\n'
              'export const runtimeFirebaseConfig = Object.freeze('
              '{"projectId":"sandman-combat-staging","authDomain":"sandman-combat-staging.firebaseapp.com",'
              '"appId":"1:991554514268:test"});')
        r.check_boundary(marker, rt)
        with self.assertRaises(ValueError):
            r.check_boundary(marker, rt.replace(r.PROJECT, "sandmandashboard"))


if __name__ == "__main__":
    unittest.main()
