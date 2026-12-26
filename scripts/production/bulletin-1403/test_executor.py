"""No credentials, real HTTP, Firebase writes or dispatches."""

import contextlib, gzip, json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch, Mock
import executor as x
from executor import p
import test_release


class Executor(unittest.TestCase):
    def test_gate(self):
        base = test_release.Release()
        base.setUp()
        for mode in x.CONFIRM:
            env = dict(
                base.env,
                MODE=mode,
                APPROVAL="BULLETIN_1403_" + mode.upper(),
                PREFLIGHT_RUN="1",
                BASELINE="a" * 64,
                WINDOW=x.CONFIRM[mode],
                RUNNER_TEMP="/tmp",
            )
            p.guard(env)
            for field in (
                "WINDOW",
                "APPROVAL",
                "PREFLIGHT_RUN",
                "BASELINE",
                "CONFIRM_HEAD",
            ):
                bad = {**env, field: ""}
                with self.assertRaises(RuntimeError):
                    if field == "WINDOW":
                        x.execute(None, {}, bad)
                    else:
                        p.guard(bad)
            with patch.object(p, "approval"), patch.object(
                p.read, "project_identity"
            ), patch.object(p, "inspect", return_value="b" * 64), patch.object(
                x, "Window"
            ) as ctor:
                session = ctor.return_value
                session.seal.return_value = "b" * 64
                with self.assertRaises(RuntimeError):
                    x.execute(None, {}, env)
                for method in (session.stage, session.open, session.recover):
                    method.assert_not_called()
                session.seal.return_value = env["BASELINE"]
                with patch.object(p, "inspect", return_value=env["BASELINE"]):
                    x.execute(None, {}, env)
                {
                    "release": session.stage,
                    "activate": session.open,
                    "rollback": session.recover,
                }[mode].assert_called_once()

    def test_prior_approval(self):
        fixture = test_release.Release()
        fixture.setUp()
        env = dict(
            fixture.env,
            MODE="activate",
            APPROVAL="BULLETIN_1403_ACTIVATE",
            PREFLIGHT_RUN="1",
            BASELINE="b" * 64,
        )
        prior = dict(
            conclusion="success",
            event="workflow_dispatch",
            head_branch="main",
            path=p.frame.WORKFLOW,
        )
        run = dict(
            head_sha=env["GITHUB_SHA"],
            path=p.FLOW,
            event="workflow_dispatch",
            run_attempt=1,
            actor={"login": env["GITHUB_ACTOR"]},
        )
        approval = [
            dict(
                state="approved",
                user={"login": "getathleteready"},
                environments=[{"name": "production"}],
            )
        ]
        for title in ("preflight", "diagnostic", "release"):
            previous = dict(
                run, conclusion="success", display_title="Bulletin 1403 " + title
            )
            with patch.object(p, "git", return_value=b"f" * 40), patch.object(
                p.frame, "current_main"
            ), patch.object(
                p.frame,
                "github",
                side_effect=[prior, run, approval, previous, approval],
            ):
                if title == "release":
                    p.approval(env)
                else:
                    with self.assertRaises(RuntimeError):
                        p.approval(env)

    def test_package_tampering(self):
        root = os.environ.get("RUNNER_TEMP")
        if root and (Path(root) / "kit").is_dir():
            self.assertEqual(
                set(x.packages(Path(root) / "kit")),
                {"held-bulletin", "bulletin", "getMyAthlete"},
            )
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp)
            (dest / "receipt.json").write_bytes((p.HERE / "receipt.json").read_bytes())
            for name in ("held-bulletin", "bulletin", "getMyAthlete"):
                (dest / (name + ".zip")).write_bytes(b"bad")
            with self.assertRaises(RuntimeError):
                x.packages(dest)

    def test_source_only_and_uncertain_operation(self):
        before = dict(config="same", revision="one")
        after = dict(config="same", revision="two", sha=p.sha(b"kit"))
        with patch.object(
            x.cloud, "upload", return_value={"object": "fixture"}
        ) as upload, patch.object(
            x.cloud, "api", return_value={"name": "operation"}
        ) as api, patch.object(
            x.cloud, "wait_operation"
        ) as wait, patch.object(
            x, "state", side_effect=[before, after, before]
        ):
            with self.assertRaises(RuntimeError):
                x.patch_source(None, "incrementXp", b"kit", before, Mock())
            upload.assert_not_called()
            self.assertEqual(
                x.patch_source(None, "bulletin", b"kit", before, Mock()), after
            )
            self.assertEqual(api.call_args.args[2], "PATCH")
            self.assertTrue(
                api.call_args.args[1].endswith(
                    "/bulletin?updateMask=buildConfig.source"
                )
            )
            self.assertEqual(set(api.call_args.args[3]["buildConfig"]), {"source"})
            wait.side_effect = TimeoutError()
            with self.assertRaises(TimeoutError):
                x.patch_source(None, "bulletin", b"kit", before, Mock())
            self.assertEqual(api.call_count, 2)

    def test_rules_only(self):
        name = x.RULE_ROOT + "/candidate"
        with patch.object(x, "verify_rules"), patch.object(
            x, "rules_pointer", side_effect=["other", p.RULE, name]
        ), patch.object(x.cloud, "api") as api:
            with self.assertRaises(RuntimeError):
                x.install_rules(None, name)
            api.assert_not_called()
            x.install_rules(None, name)
            api.assert_called_once_with(
                None,
                p.api.RULES + x.RULE_RELEASE,
                "PATCH",
                {
                    "release": {"name": x.RULE_RELEASE, "rulesetName": name},
                    "updateMask": "rulesetName",
                },
            )

    def test_transitions(self):
        w = x.Window.__new__(x.Window)
        w.pointer = p.PRIOR
        w.rule = p.RULE
        w.base = {"keep": "x"}
        w.updated = dict(w.base)
        w.t = None
        w.config = {}
        w.views = {"bulletin": dict(timeout=1), "getMyAthlete": dict(timeout=1)}
        events = []
        w.guard = lambda: events.append("guard")
        w.verify = lambda: events.append("verify")
        w.install = lambda name: events.append(name)

        def promote(t, prev, version, expected):
            events.append(version)
            return ("next", version)

        with tempfile.TemporaryDirectory() as tmp, patch.object(
            x, "promote", side_effect=promote
        ), patch.object(
            p.frame, "stage", return_value="candidate"
        ) as stage, patch.object(
            x, "stage_rules", return_value="restricted"
        ), patch.object(
            x, "install_rules", side_effect=lambda *_: events.append("rules")
        ), patch.object(
            x, "verify_rules"
        ), patch.object(
            x.time, "sleep"
        ), patch.object(
            x, "hosting_view"
        ):
            w.root = Path(tmp)
            for i in range(19):
                f = w.root / "public" / str(i)
                f.parent.mkdir(exist_ok=True)
                f.write_bytes(str(i).encode())
                w.updated["/" + str(i)] = p.sha(gzip.compress(f.read_bytes(), mtime=0))
            w.stage()
            self.assertEqual(len(stage.call_args.args[-1]), 19)
            self.assertNotIn("bulletin", events)
            w.open()
            w.recover()
            self.assertEqual(
                [e for e in events if e not in ("verify", "guard")],
                [
                    "rules",
                    "held-bulletin",
                    "getMyAthlete",
                    "candidate",
                    "bulletin",
                    "held-bulletin",
                    p.PRIOR[1],
                ],
            )
            self.assertEqual(w.rule, "restricted")
            self.assertFalse(w.after)
            events.clear()
            w.after = True
            w.recover(True)
            self.assertNotIn("held-bulletin", events)
            self.assertIn(p.PRIOR[1], events)

    def test_post_open_failure_reholds(self):
        w = x.Window.__new__(x.Window)
        w.verify = Mock(side_effect=[None, RuntimeError("drift")])
        w.guard = Mock()
        w.install = Mock()
        with self.assertRaises(RuntimeError):
            w.open()
        self.assertEqual(
            [c.args[0] for c in w.install.call_args_list], ["bulletin", "held-bulletin"]
        )

    def test_refuse_unrelated_drift(self):
        w = x.Window.__new__(x.Window)
        w.t = None
        w.pointer = p.PRIOR
        w.other = []
        w.rule = p.RULE
        with patch.object(p.frame, "current_main"), patch.object(
            p.host, "latest", return_value=p.PRIOR
        ), patch.object(x, "rules_pointer", return_value=p.RULE), patch.object(
            x, "inventory", return_value=[("functions/xpHttp", "new")]
        ):
            with self.assertRaisesRegex(RuntimeError, "unrelated"):
                w.guard()


if __name__ == "__main__":
    unittest.main()
