import contextlib
import io
import json
import os
import unittest
from urllib.error import HTTPError
from datetime import datetime, timezone, timedelta
from unittest.mock import patch

import diagnostic as d
import protected as p
import scope
import test_release


class Diagnostic(unittest.TestCase):
    def test_scoped_read_evidence_does_not_clear_project_denials(self):
        log = io.StringIO()
        report = dict(readScope="projects/sandmandashboard/databases/(default)",
                      counts={"athletes.total":1}, stop=False)
        with contextlib.redirect_stdout(log), patch.object(p.read,"request",return_value={}), patch.object(p,"audit_report",return_value=report):
            d.permissions("token")
            d.facility()
            before = [json.loads(line) for line in log.getvalue().splitlines()]
            for permission in p.PERMISSIONS:
                self.assertTrue(any(x["check"]==permission and x["status"]=="BLOCK" for x in before))
            self.assertTrue(any(x["status"]=="PASS" and x.get("grantsReleaseAuthority") is False for x in before))
            report["readScope"]="projects/sandmandashboard/databases/other"
            with self.assertRaises(RuntimeError):
                d.facility()

    def test_exact_database_iam_verdict(self):
        permission = "datastore.entities.list"
        def answer(request, timeout):
            self.assertEqual(request.full_url,"https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot")
            query = json.loads(request.data)["accessTuple"]
            self.assertEqual(query["principal"],p.host.PRODUCTION_PRINCIPAL)
            self.assertEqual(query["permission"],permission)
            self.assertEqual(query["fullResourceName"],p.IAM_PROJECT_RESOURCE)
            self.assertEqual(query["conditionContext"]["resource"],{
                "name":"projects/sandmandashboard/databases/(default)"})
            self.assertEqual(request.get_header("X-goog-user-project"),p.PROJECT)
            query.update(changes)
            return io.BytesIO(json.dumps(dict(overallAccessState=state,accessTuple=query)).encode())

        with patch.object(p,"build_opener") as opener:
            opener.return_value.open.side_effect=answer
            for state,changes,expected in [
                ("CAN_ACCESS",{},True),("UNKNOWN_INFO",{},False),("CANNOT_ACCESS",{},False),
                ("CAN_ACCESS",{"principal":"other"},False),
                ("CAN_ACCESS",{"permission":"datastore.entities.get"},False),
                ("CAN_ACCESS",{"fullResourceName":"other"},False),
                ("CAN_ACCESS",{"fullResourceName":"//firestore.googleapis.com/projects/889326401061/databases/other"},False),
                ("CAN_ACCESS",{"conditionContext":{"resource":{"name":"projects/sandmandashboard/databases/other"}}},False),
                ("CAN_ACCESS",{"conditionContext":{}},False),
                ("CAN_ACCESS",{"conditionContext":{"resource":{"name":p.DATABASE},"request":{"receiveTime":"2020-01-01T00:00:00Z"}}},False)]:
                self.assertEqual(p.database_iam("token",permission),expected)

    def test_rules_iam_requires_exact_permission_and_time(self):
        permission = "firebaserules.releases.update"
        def answer(request, timeout):
            query = json.loads(request.data)["accessTuple"]
            self.assertEqual(query["fullResourceName"],p.IAM_PROJECT_RESOURCE)
            self.assertEqual(query["permission"],permission)
            self.assertNotIn("resource",query["conditionContext"])
            return io.BytesIO(json.dumps({"overallAccessState":state,"accessTuple":query}).encode())
        with patch.object(p,"build_opener") as opener:
            opener.return_value.open.side_effect=answer
            for state in ("CAN_ACCESS","CANNOT_ACCESS","UNKNOWN_CONDITIONAL"):
                self.assertEqual(p.rules_iam("token",permission),state=="CAN_ACCESS")
        with self.assertRaises(RuntimeError):
            p.rules_iam("token","datastore.entities.get")

    def test_iam_http_error_stays_blocked_and_redacted(self):
        error = {"error":{"status":"INVALID_ARGUMENT","message":"secret raw text",
                          "details":[{"reason":"INVALID_RESOURCE_NAME","metadata":{"secret":"private"}},
                                     {"reason":"private unknown value"}]}}
        log = io.StringIO()
        def fail():
            raise HTTPError("https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot",
                            400,"secret",{},io.BytesIO(json.dumps(error).encode()))
        with contextlib.redirect_stdout(log):
            d.check("default database IAM datastore.entities.get", fail)
        row = json.loads(log.getvalue())
        self.assertEqual(row["status"],"BLOCK")
        self.assertEqual(row["http"],400)
        self.assertEqual(row["googleStatus"],"INVALID_ARGUMENT")
        self.assertEqual(row["googleReasons"],["INVALID_RESOURCE_NAME"])
        self.assertNotIn("secret",log.getvalue())
        self.assertNotIn("private",log.getvalue())

    def test_exact_owner_bindings(self):
        now = datetime(2026,12,26,19,30,tzinfo=timezone.utc)
        for rid, (perms,prefix) in d.OWNER_ROLES.items():
            with self.subTest(rid=rid):
                name = "projects/sandmandashboard/roles/" + rid
                role = {"name":name,"includedPermissions":list(perms),"stage":"ALPHA"}
                binding = {"role":name,"members":["serviceAccount:"+p.host.PRODUCTION_PRINCIPAL],
                           "condition":{"expression":prefix+'request.time < timestamp("2026-12-26T21:15:00Z")'}}
                policy = {"version":3,"bindings":[binding]}
                self.assertEqual(d.match_binding(policy,role,rid,now),"2026-12-26T21:15:00+00:00")
                for invalid in [
                    {"version":1,"bindings":[binding]},
                    {"version":3,"bindings":[]},
                    {"version":3,"bindings":[binding,binding]},
                    {"version":3,"bindings":[{**binding,"condition":{"expression":"true"}}]},
                    {"version":3,"bindings":[{**binding,"members":["user:other@example.com"]}]},
                ]:
                    with self.assertRaises(RuntimeError):
                        d.match_binding(invalid,role,rid,now)
                with self.assertRaises(RuntimeError):
                    d.match_binding(policy,{**role,"includedPermissions":[*perms,"datastore.entities.create"]},rid,now)
                with self.assertRaises(RuntimeError):
                    d.match_binding(policy,role,rid,now+timedelta(hours=2))
                with self.assertRaises(RuntimeError):
                    d.match_binding(policy,role,rid,now-timedelta(hours=1))

    def test_troubleshooter_inferred_scope_is_evidence_only(self):
        for database,permission,full_name in [
            (False,"firebaserules.rulesets.create","//cloudresourcemanager.googleapis.com/projects/sandmandashboard"),
            (True,"datastore.entities.list",p.IAM_PROJECT_RESOURCE),
        ]:
            for verdict in ("CAN_ACCESS","CANNOT_ACCESS","UNKNOWN_INFO"):
                log = io.StringIO()
                def answer(token,url,body):
                    self.assertEqual(url,"https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot")
                    q=body["accessTuple"]
                    self.assertEqual(q["fullResourceName"],full_name)
                    self.assertEqual(q["principal"],p.host.PRODUCTION_PRINCIPAL)
                    self.assertEqual(q["permission"],permission)
                    if database:
                        self.assertEqual(q["conditionContext"]["resource"], {"name":p.DATABASE})
                    return {"overallAccessState":verdict,"accessTuple":q}
                with patch.object(d,"google_iam_read",side_effect=answer),contextlib.redirect_stdout(log):
                    d.troubleshoot_evidence("token",permission,database)
                row=json.loads(log.getvalue())
                self.assertEqual(row["status"],"PASS" if verdict=="CAN_ACCESS" else "BLOCK")
                self.assertFalse(row["grantsReleaseAuthority"])

    def test_every_permission_required(self):
        project=set(p.PERMISSIONS)-p.DATABASE_READS
        with patch.object(p,"database_iam",return_value=True) as check:
            p.verify_permissions("token",project)
            self.assertEqual({call.args[1] for call in check.call_args_list},p.DATABASE_READS)
            for name in project-p.RULES_WRITES:
                with self.assertRaises(RuntimeError):
                    p.verify_permissions("token",set(p.PERMISSIONS)-{name})
        for name in p.RULES_WRITES:
            with patch.object(p,"rules_iam",return_value=True) as check:
                p.verify_permissions("token",set(p.PERMISSIONS)-{name})
                check.assert_called_once_with("token",name)
            with patch.object(p,"rules_iam",return_value=False),self.assertRaises(RuntimeError):
                p.verify_permissions("token",set(p.PERMISSIONS)-{name})
        for denied in p.DATABASE_READS:
            with patch.object(p,"database_iam",side_effect=lambda token,name:name!=denied),self.assertRaises(RuntimeError):
                p.verify_permissions("token",project)
        with patch.object(p,"database_iam",side_effect=TimeoutError),self.assertRaises(TimeoutError):
            p.verify_permissions("token",project)
        with patch.object(p,"audit_report",return_value={"readScope":"other","stop":False}),self.assertRaises(RuntimeError):
            p.audit()

    def test_mode_isolation(self):
        original = test_release.Release()
        original.setUp()
        env = dict(original.env, MODE="diagnostic", APPROVAL="BULLETIN_1403_DIAGNOSTIC")
        p.guard(env)
        for change in [
            dict(APPROVAL="BULLETIN_1403_PREFLIGHT"),
            dict(BASELINE="a" * 64),
            dict(PREFLIGHT_RUN="1"),
            dict(GITHUB_RUN_ATTEMPT="2"),
        ]:
            with self.assertRaises(RuntimeError):
                p.guard({**env, **change})
        with patch.dict(os.environ, env), patch.object(p, "approval"), patch.object(
            p.sys, "argv", ["protected.py", "inspect"]
        ), patch.object(p, "inspect") as inspect:
            with self.assertRaises(RuntimeError):
                p.main()
            inspect.assert_not_called()
        with patch.dict(os.environ, env), patch.object(
            p, "approval", side_effect=RuntimeError
        ), patch.object(p, "access_token") as token:
            with self.assertRaises(RuntimeError):
                d.main()
            token.assert_not_called()

    def test_caller_paths(self):
        plan = p.checked()
        files = {
            "/older/foo.js": "x",
            "/older/other.htm": "y",
            scope.DELETE: "z",
            "/assets/js/athlete-nav.js": "a",
            "/image.png": "b",
        }

        def fetch(origin, path):
            if origin == scope.ORIGINS[1]:
                raise PermissionError("secret")
            if path.endswith("htm"):
                return b"nothing"
            return b'import "../athletes/bulletin/archive.js?v=1"; fetch("/communications/shared/bulletin.css")'

        log = io.StringIO()
        with contextlib.redirect_stdout(log), patch.object(
            scope, "asset", side_effect=fetch
        ):
            d.callers(files, plan)
        rows = [json.loads(line) for line in log.getvalue().splitlines()]
        self.assertEqual(rows[0]["count"], 2)
        self.assertEqual(
            {r["path"] for r in rows[1:]}, {"/older/foo.js", "/older/other.htm"}
        )
        self.assertTrue(all(r["status"] == "BLOCK" for r in rows))
        self.assertIn(scope.DELETE, log.getvalue())
        self.assertIn("/communications/shared/bulletin.css", log.getvalue())
        self.assertIn("no literal found", log.getvalue())
        self.assertIn("unknown", log.getvalue())
        self.assertNotIn("secret", log.getvalue())

    def test_combined_failures(self):
        log = io.StringIO()
        with contextlib.ExitStack() as ctx:
            ctx.enter_context(contextlib.redirect_stdout(log))
            for obj, name in (
                (d, "inventory"),
                (d, "rules"),
                (p.frame, "verify_ceremony"),
                (scope, "public"),
                (p.host, "latest"),
                (p.frame, "current_main"),
            ):
                ctx.enter_context(
                    patch.object(obj, name, side_effect=RuntimeError("secret"))
                )
            functions = ctx.enter_context(
                patch.object(d, "function", side_effect=ValueError("secret"))
            )
            ctx.enter_context(
                patch.object(
                    p.read, "request", return_value={"permissions": p.PERMISSIONS[1:]}
                )
            )
            ctx.enter_context(
                patch.object(
                    p,
                    "audit_report",
                    return_value={
                        "readScope":"projects/sandmandashboard/databases/(default)",
                        "stop": True,
                        "counts": {"unscoped.active": 2},
                        "version": "secret",
                    },
                )
            )
            ctx.enter_context(patch.object(p,"database_iam",return_value=False))
            ctx.enter_context(patch.object(d,"conditional_permission_evidence"))
            d.collect("secret", {})
        self.assertEqual(functions.call_count, len(p.TARGETS) + len(p.POLICY_ENTRY))
        output = log.getvalue()
        for part in (
            "posting hold",
            "cached clients",
            "Hosting baseline",
            "Rules",
            "Functions inventory",
            "unscoped.active",
            "current main",
            *p.PERMISSIONS,
            *p.TARGETS,
            *p.POLICY_ENTRY,
        ):
            self.assertIn(part, output)
        self.assertNotIn("secret", output)
        self.assertEqual(json.loads(output.splitlines()[-1])["status"], "BLOCK")

    def test_missing_archive_keeps_iam_checks(self):
        log = io.StringIO()
        f = {
            "buildConfig": {
                "serviceAccount": "projects/x/serviceAccounts/b@x.gserviceaccount.com"
            },
            "serviceConfig": {"serviceAccountEmail": "r@x.gserviceaccount.com"},
        }
        with contextlib.redirect_stdout(log), patch.object(
            p.api, "j", return_value=f
        ), patch.object(
            p, "active_archive", side_effect=RuntimeError("traffic split")
        ), patch.object(
            p.read,
            "request",
            side_effect=[{}, {"permissions": ["iam.serviceAccounts.actAs"]}],
        ):
            d.function("token", "bulletin")
        statuses = {
            r["check"]: r["status"]
            for r in map(json.loads, log.getvalue().splitlines())
        }
        self.assertEqual(statuses["bulletin runtime actAs"], "BLOCK")
        self.assertEqual(statuses["bulletin build actAs"], "PASS")
        self.assertEqual(statuses["bulletin rollback"], "UNKNOWN")
        self.assertNotIn("gserviceaccount", log.getvalue())

    def test_rules_drift_still_reads_live_source(self):
        log = io.StringIO()
        with contextlib.redirect_stdout(log), patch.object(
            p.api,
            "j",
            side_effect=[
                {"rulesetName": "projects/sandmandashboard/rulesets/different"},
                {
                    "source": {
                        "files": [{"name": "firestore.rules", "content": "secret"}]
                    }
                },
            ],
        ):
            d.attempt("rules", lambda: d.rules("token"))
        self.assertIn("Rules pointer", log.getvalue())
        self.assertIn("Rules rollback", log.getvalue())
        self.assertIn("unrecognized live rules", log.getvalue())
        self.assertNotIn("secret", log.getvalue())


if __name__ == "__main__":
    unittest.main()
