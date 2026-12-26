import io, zipfile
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
        base.update(dict.fromkeys((*scope.PRESERVED, *scope.EXTRA), "e" * 64))
        final = p.overlay(base, plan)
        for key in (*scope.PRESERVED, *scope.EXTRA):
            self.assertEqual(final[key], base[key])
            with self.assertRaises(RuntimeError):
                p.overlay({k: v for k, v in base.items() if k != key}, plan)
        self.assertEqual(len(final) - len(base), 3)
        self.assertEqual(final["/unknown.js"], base["/unknown.js"])
        self.assertEqual(final[scope.DELETE], base[scope.DELETE])
        self.assertIn(scope.DELETE, base)
        for bad in (
            {**base, p.frame.PLANNER: "new"},
            {**base, "/communications/shared/bulletin.css": "drift"},
            {k: v for k, v in base.items() if k != scope.DELETE},
        ):
            with self.assertRaises(RuntimeError):
                p.overlay(bad, plan)

    def test_dependency_pins(self):
        plan = p.checked()
        self.assertEqual(len(scope.PRESERVED), 2)
        for after in (False, True):
            expected = scope.origin_hashes(plan, after)
            self.assertEqual(len(expected), 74)
            self.assertEqual(expected[scope.DELETE], plan["changes"]["public" + scope.DELETE][0])
            for key, value in scope.EXTRA.items():
                self.assertEqual(expected[key], value)
            for path, value in plan["dependencies"].items():
                self.assertEqual(expected[path], scope.PRESERVED.get(path, value))
                if path in scope.PRESERVED:
                    self.assertNotEqual(expected[path], value)
                    changes = {**plan["changes"], "public" + path: [value, value]}
                    with self.assertRaises(RuntimeError):
                        scope.origin_hashes({**plan, "changes": changes}, after)
        with patch.object(scope, "asset", return_value=b"drift"), patch("builtins.print"):
            with self.assertRaisesRegex(RuntimeError, "origin drift"):
                scope.public(plan)

    def test_policy_archives(self):
        self.assertEqual(set(p.TARGETS), {"bulletin", "getMyAthlete"})
        self.assertTrue(p.TARGETS.keys().isdisjoint(p.POLICY_ENTRY))
        root = scope.ROOT / "functions"
        files = ["package.json", "lib/index.js"] + [
            "lib/" + k + ".js" for k in p.POLICY_HASHES
        ]
        source = {path: (root / path).read_bytes() for path in files}

        def archive(changed=None, missing=None):
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as z:
                for key, data in source.items():
                    if key != missing:
                        z.writestr(key, b"wrong" if key == changed else data)
            return buf.getvalue()

        good = archive()
        for name, entry in p.POLICY_ENTRY.items():
            p.verify_policy(name, good)
            with self.assertRaises(RuntimeError):
                p.verify_policy(name, archive("lib/" + entry + ".js"))
            with self.assertRaises(RuntimeError):
                p.verify_policy(name, archive(missing="lib/policy/f8StrengthHonorAccessPolicy.js"))
            with self.assertRaises(RuntimeError):
                p.snapshot(None, name)
        for key in ("lib/index.js", "lib/services/authoritativeXpService.js",
                    "lib/services/spartanSessions.js", "lib/services/honorSubmission.js",
                    "lib/policy/f8StrengthHonorAccessPolicy.js"):
            with self.assertRaises(RuntimeError):
                p.verify_policy("spartanSessionCall", archive(key))
        with patch.object(p, "active_archive", side_effect=PermissionError):
            with self.assertRaises(PermissionError):
                p.policy_evidence(None)

    def test_policy_revision(self):
        name = "spartanSessionCall"
        path = p.api.PARENT + "/functions/" + name
        service = p.api.PARENT + "/services/" + name.lower()
        f = dict(name=path, state="ACTIVE", environment="GEN_2",
                 buildConfig=dict(runtime="nodejs22", entryPoint=name),
                 serviceConfig=dict(service=service, revision="current"))
        for ready, percent in (("old", 100), ("current", 90)):
            run = dict(latestReadyRevision=ready,
                       trafficStatuses=[dict(revision="current", percent=percent)])
            with patch.object(p.api, "j", side_effect=[f, run]), self.assertRaisesRegex(
                RuntimeError, "traffic split"
            ):
                p.active_archive(None, name)
        with self.assertRaises(RuntimeError):
            p.active_archive(None, "unrelated")

    def test_witnesses(self):
        pins = scope.LIVE["witnesses"]
        self.assertEqual(set(pins), set(p.POLICY_ENTRY))
        self.assertEqual(len(pins), 6)
        self.assertEqual(len(scope.EXTRA), 4)
        for name, pin in pins.items():
            self.assertIn("policy/f8StrengthHonorAccessPolicy", pin["modules"])
            self.assertNotEqual(pin["modules"]["policy/f8StrengthHonorAccessPolicy"],
                                p.POLICY_HASHES["policy/f8StrengthHonorAccessPolicy"])
            with self.assertRaises(RuntimeError):
                p.verify_witness(name, pin["revision"], pin["generation"], b"wrong")
        name = "incrementXp"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("lib/mock.js", b"example")
        raw = buf.getvalue()
        fixture = dict(revision="one", generation="123", archive=p.sha(raw),
                       modules={"mock":p.sha(b"example")})
        with patch.dict(pins, {name:fixture}):
            p.verify_witness(name, "one", "123", raw)
            for args in (("two","123",raw),("one","124",raw),("one","123",raw+b"x")):
                with self.assertRaises(RuntimeError):
                    p.verify_witness(name, *args)
            fixture["modules"]["mock"] = "f"*64
            with self.assertRaises(RuntimeError):
                p.verify_witness(name,"one","123",raw)

    def test_recovery(self):
        events = []
        p.rollback_under_hold(lambda phase: events.append(phase) is None)
        self.assertNotIn("bulletin",events)
        self.assertLess(events.index("drain-publisher"),events.index("restore-verified-hosting"))
        for i, failure in enumerate(events):
            log=[]
            with self.assertRaises(RuntimeError):
                p.rollback_under_hold(lambda phase: log.append(phase) is None and phase != failure)
            self.assertEqual(log, events[:i+1])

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
        self.assertLess(events.index("restrict-rules"), events.index("held-bulletin"))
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
