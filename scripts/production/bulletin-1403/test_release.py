import unittest
from unittest.mock import patch
import protected as p
import scope


class Release(unittest.TestCase):
    def setUp(self):
        self.env = dict(
            GITHUB_REPOSITORY=p.frame.REPO,
            GITHUB_REF="refs/heads/main",
            GITHUB_RUN_ATTEMPT="1",
            GITHUB_WORKFLOW_REF=p.frame.REPO + "/" + p.FLOW + "@refs/heads/main",
            GITHUB_EVENT_NAME="workflow_dispatch",
            GITHUB_ACTOR="raulsandoval81-maker",
            GITHUB_TRIGGERING_ACTOR="raulsandoval81-maker",
            CONFIRM_PROJECT=p.PROJECT,
            GITHUB_SHA="f" * 40,
            CONFIRM_HEAD="f" * 40,
            MODE="preflight",
            APPROVAL="BULLETIN_1403_PREFLIGHT",
            BASELINE="",
            PREFLIGHT_RUN="",
            GITHUB_RUN_ID="2",
        )

    def test_guard(self):
        p.guard(self.env)
        for k in set(self.env) - {"GITHUB_RUN_ID"}:
            with self.subTest(k=k), self.assertRaises(RuntimeError):
                p.guard({**self.env, k: "wrong"})
        release = dict(
            self.env,
            MODE="release",
            APPROVAL="BULLETIN_1403_RELEASE",
            PREFLIGHT_RUN="1",
            BASELINE="b" * 64,
        )
        p.guard(release)
        for k in ("PREFLIGHT_RUN", "BASELINE"):
            with self.assertRaises(RuntimeError):
                p.guard({**release, k: ""})

    def test_independent_review(self):
        prior = dict(
            conclusion="success",
            event="workflow_dispatch",
            head_branch="main",
            path=p.frame.WORKFLOW,
        )
        current = dict(
            head_sha="f" * 40,
            path=p.FLOW,
            event="workflow_dispatch",
            run_attempt=1,
            actor={"login": "raulsandoval81-maker"},
        )
        for login in ("raulsandoval81-maker", "getathleteready"):
            approvals = [
                dict(
                    state="approved",
                    user={"login": login},
                    environments=[{"name": "production"}],
                )
            ]
            with patch.object(p, "git", return_value=b"f" * 40), patch.object(
                p.frame, "current_main"
            ), patch.object(p.frame, "github", side_effect=[prior, current, approvals]):
                if login == "getathleteready":
                    p.approval(self.env)
                else:
                    with self.assertRaises(RuntimeError):
                        p.approval(self.env)

    def test_exact_overlay(self):
        plan = p.checked()
        base = {
            k[6:]: "a" * 64
            for k, (old, new) in plan["changes"].items()
            if k.startswith("public/") and old
        }
        base.update({p.frame.CEREMONY: "b" * 64, "/unknown.js": "c" * 64})
        final = p.overlay(base, plan)
        self.assertEqual(len(final) - len(base), 2)
        self.assertEqual(final["/unknown.js"], base["/unknown.js"])
        self.assertNotIn(scope.DELETE, final)
        self.assertIn(scope.DELETE, base)
        for bad in (
            {**base, p.frame.PLANNER: "new"},
            {**base, "/communications/shared/bulletin.css": "drift"},
            {k: v for k, v in base.items() if k != scope.DELETE},
        ):
            with self.assertRaises(RuntimeError):
                p.overlay(bad, plan)

    def test_rules(self):
        old = (
            scope.HERE.parent / "communications-1374/candidate.firestore.rules"
        ).read_bytes()
        new = scope.rules(old)
        self.assertEqual(scope.sha(new), scope.NEW)
        self.assertIn(
            b'allow read: if isActiveCoachOrAdmin() && staffRole() == "admin";', new
        )
        with self.assertRaises(RuntimeError):
            scope.rules(old + b" ")

    def test_fail_closed(self):
        for mask in range(7):
            with self.assertRaises(RuntimeError):
                p.cutover(mask & 1, mask & 2, mask & 4, self.fail)
        events = []
        p.cutover(True, True, True, lambda step: events.append(step) is None)
        self.assertLess(events.index("restrict-rules"), events.index("bulletin"))
        self.assertLess(events.index("drain-old-reader"), events.index("hosting"))
        for fail in events:
            log = []
            with self.assertRaises(RuntimeError):
                p.cutover(
                    True, True, True, lambda s: log.append(s) is None and s != fail
                )
            self.assertEqual(log, events[: events.index(fail) + 1])


if __name__ == "__main__":
    unittest.main()
