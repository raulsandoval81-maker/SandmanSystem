import pathlib
import unittest


class AdministrativeDKWorkflowScope(unittest.TestCase):
    def test_pr_regressions_are_distinct_from_historical_package(self):
        text = pathlib.Path(".github/workflows/management-xp-administrative-dk-release.yml").read_text()
        focused, release = text.split("\n  release:", 1)
        self.assertIn("node --test tests/functions/management-xp-classification.test.mjs tests/functions/decay-production-relaunch.test.mjs", focused)
        self.assertIn("python3 -m unittest discover -s tests/production", focused)
        for name in ("Retrieve the pinned partial staging package", "Verify historical sealed DK recovery package"):
            self.assertIn(name + "\n        if: github.event_name == 'workflow_dispatch' && inputs.phase == 'ci'", focused)
        self.assertIn('assert not dk.git("diff", dk.REVIEWED, "HEAD", "--", *dk.SOURCE); dk.prepare_package("staging"', focused)
        self.assertIn("if: github.event_name == 'workflow_dispatch' &&", release)
        self.assertIn("github.ref == 'refs/heads/main' && github.run_attempt == 1", release)
        self.assertIn("test \"$CONFIRM_SHA\" = \"$GITHUB_SHA\"", release)
        self.assertIn("name: Validate the exact release candidate before cloud authentication", release)


if __name__ == "__main__":
    unittest.main()
