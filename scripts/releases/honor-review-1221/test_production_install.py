import importlib
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

m = importlib.import_module("production-install")


class HonorProductionInstallerTests(TestCase):
    def test_actual_import_binds_the_correct_hosting_helper(self):
        tools = m.legacy()
        self.assertEqual(tools.p.SITE, "sites/sandman-main")
        self.assertEqual(tools.old_apply.p.PROJECT, m.P)
        self.assertIs(importlib.import_module("preflight"), m.plan)

    def test_confirmation_and_credentials_guard_before_commands(self):
        for project, phase, env in (("sandman-combat-staging", m.INSTALL, {}),
                                    (m.P, "wrong", {}),
                                    (m.P, m.INSTALL, {"CI": "true"}),
                                    (m.P, m.ROLLBACK, {"GOOGLE_APPLICATION_CREDENTIALS": "bad"})):
            with self.subTest(project=project, phase=phase, env=env), \
                 patch.object(m.plan,"cmd",side_effect=AssertionError("unexpected command")), self.assertRaises(ValueError):
                m.check_scope(project, phase, "a" * 40, env)

    def test_transport_only_allows_the_exact_production_source_and_hosting_writes(self):
        mod = m.legacy()
        raw = Mock()
        with patch.object(mod, "Writes", return_value=raw):
            write = m.scoped_writer(mod, object())
            f = mod.p.CF + m.FP["target"]
            payload = {"name":m.FP["target"],"buildConfig":{"source":{"storageSource":{}}}}
            site = mod.p.base.HOSTING + m.SITE
            write(f+"?updateMask=buildConfig.source", "update", method="PATCH", body=payload)
            write(site+"/releases?versionName=sites%2Fsandman-main%2Fversions%2Fverified", "release", body={})
            for url, method, body in (
                    (f.replace("xpHttp","incrementXp")+"?updateMask=buildConfig.source", "PATCH", payload),
                    (f+"?updateMask=serviceConfig", "PATCH", payload),
                    (f+"?updateMask=buildConfig.source", "DELETE", None),
                    (f+"?updateMask=buildConfig.source","PATCH",{**payload,"labels":{}}),
                    (site+"/releases?versionName=sites%2Fother%2Fversions%2Fx","POST",{}),
                    ("https://cloudscheduler.googleapis.com/v1/projects/sandmandashboard/locations/us-central1/jobs/task:resume","POST",{}),
                    ("https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents:commit","POST",{}),
                    ("https://identitytoolkit.googleapis.com/v1/projects/sandmandashboard/accounts:delete","POST",{}),
                    (f+":setIamPolicy","POST",{})):
                with self.subTest(url=url), self.assertRaisesRegex(ValueError, "outside exact"):
                    write(url,"forbidden",method=method,body=body)
            self.assertEqual(raw.call_count, 2)

    def test_hosting_only_overlays_the_two_review_files(self):
        assets = {path: path.encode() for path in m.ASSETS}
        original = {**dict.fromkeys(assets, "old"),"/unrelated":"keep"}
        out, zipped = m.hosting_overlay(original, assets)
        self.assertEqual(out["/unrelated"], "keep")
        self.assertEqual(set(zipped), {out[k] for k in assets})
        with self.assertRaises(ValueError):
            m.hosting_overlay(original, {**assets, "/unrelated": b"no"})

    def test_deploy_never_switches_hosting_if_auth_probe_fails(self):
        row, new = {"row":"old"}, {"row":"new"}
        mod = self.mock_mod(row, new)
        with patch.object(m,"hosting_snapshot"), patch.object(m,"verify_revision",return_value="xphttp-next"), \
             patch.object(m,"signed_out",side_effect=ValueError("signed-out smoke failed")), self.assertRaises(ValueError):
            m.deploy(mod, Mock(), None, row, "runtime", ("old-release","old"), {}, self.inv(), b"new", self.assets(), Mock())
        mod.patch.assert_called_once()
        mod.publish_hosting.assert_not_called()

    def test_deploy_order_and_final_readback(self):
        row, new = {"row":"old"}, {"row":"new"}
        mod = self.mock_mod(row, new)
        calls = []
        mod.patch.side_effect = lambda *_: calls.append("backend") or new
        mod.publish_hosting.side_effect = lambda *_: calls.append("hosting") or "new-release"
        mod.p.base.latest.side_effect = [("old-release","old"), ("old-release","old"), ("new-release","version")]
        with patch.object(m,"hosting_snapshot"), patch.object(m,"verify_revision",return_value="xphttp-next"), \
             patch.object(m,"signed_out",side_effect=lambda *_:calls.append("auth")), patch.object(m,"read_cdn",side_effect=lambda *_:calls.append("cdn")):
            m.deploy(mod, Mock(), None, row, "runtime", ("old-release","old"), {}, self.inv(), b"new", self.assets(), Mock())
        self.assertEqual(calls, ["backend","auth","hosting","cdn","cdn"])

    def test_drift_after_preparing_inactive_version_stops_before_backend(self):
        row, new = {"row":"old"}, {"row":"new"}
        mod = self.mock_mod(row, new)
        mod.p.base.latest.return_value = ("someone-else", "else")
        with patch.object(m, "hosting_snapshot"), self.assertRaisesRegex(ValueError,"before xpHttp"):
            m.deploy(mod, Mock(), None, row, "runtime", ("old-release","old"), {}, self.inv(), b"new", self.assets(), Mock())
        mod.patch.assert_not_called()

    def test_unverified_hosting_switch_disallows_rollback(self):
        scope = dict(project=m.P,candidate=m.PIN["reviewedCandidate"])
        rows = [dict(scope, stage=k) for k in ("START_HONOR_PRODUCTION_INSTALL", "XP_HTTP_SOURCE_VERIFIED",
                "START_HONOR_HOSTING_PUBLISH", "STOP_NO_RETRY_RECONCILE_LIVE")]
        with self.assertRaisesRegex(ValueError, "unverified"):
            m.rollback_state(rows)

    def test_rollback_switches_hosting_before_function(self):
        row, restored = {"row":"installed"}, {"row":"restored"}
        active = ("published", "version")
        original = m.HP["version"]
        mod = self.mock_mod(row, restored)
        mod.p.base.latest.side_effect = [active, active, ("restored",original), ("restored",original)]
        mod.p.function.side_effect = [row, row, restored]
        calls = []
        mod.publish_hosting.side_effect = lambda *_: calls.append("page") or "restored"
        mod.patch.side_effect = lambda *_: calls.append("server") or restored
        installed={"revision":"xphttp-current","candidateVersion":"version","rules":"rules","inventorySha256":"candidate",
                   "metadataSha256":m.plan.sha(m.plan.canonical(row))}
        with patch.object(m,"hosting_snapshot"), patch.object(m,"verify_revision",return_value="older-code"), \
             patch.object(m.plan,"function_pointer",return_value=("source","xphttp-current")), \
             patch.object(m,"sha_archive",return_value=m.FP["rollbackSha256"]), patch.object(m,"signed_out"), \
             patch.object(m,"read_cdn"):
            m.restore(mod,Mock(),None,row,"runtime",b"old",installed,"published",Mock())
        self.assertEqual(calls,["page","server"])

    @staticmethod
    def mock_mod(row, updated):
        api_layer = SimpleNamespace(function=Mock(side_effect=[row, updated, updated]),
                                    base=SimpleNamespace(latest=Mock(return_value=("old-release","old"))))
        return SimpleNamespace(p=api_layer, config_invariants=Mock(return_value="cfg"), rules_live=Mock(return_value="rules"),
                               old_apply=SimpleNamespace(save=Mock(), prepare_hosting=Mock(return_value="version")),
                               patch=Mock(return_value=updated), publish_hosting=Mock(return_value="new-release"))

    @staticmethod
    def inv():
        return dict.fromkeys(m.ASSETS, "old")

    @staticmethod
    def assets():
        return {k: k.encode() for k in m.ASSETS}
