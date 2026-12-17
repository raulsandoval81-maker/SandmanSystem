import importlib
import json
from pathlib import Path
import signal
from tempfile import TemporaryDirectory
from time import monotonic, sleep
from unittest import TestCase
from unittest.mock import Mock, patch

m = importlib.import_module("production-install")
production_tests = importlib.import_module("test_production_install")


class HonorProductionResumeTests(TestCase):
    def entries(self):
        shared = {"candidate":m.PIN["reviewedCandidate"], "project":m.P}
        return [
            dict(shared,stage="START_HONOR_PRODUCTION_INSTALL",approvalMerge=m.ORIGINAL_APPROVAL,
                 previousHosting=m.HP["version"],previousRevision=m.FP["revision"]),
            dict(shared,stage="hosting-candidate-created",version=m.PREPARED_HOSTING),
            dict(shared,stage="hosting-candidate-verified",version=m.PREPARED_HOSTING),
        ]

    def with_journal(self, entries, processes=b" 1 /usr/bin/bash\n"):
        with TemporaryDirectory() as d:
            journal=Path(d)/"prior"
            journal.write_text("\n".join(json.dumps(e) for e in entries))
            with patch.object(m.plan,"cmd",return_value=processes):
                return m.previous_stop(journal)

    def test_exact_prior_stop_required(self):
        self.assertEqual(self.with_journal(self.entries()),m.PREPARED_HOSTING)
        for rows in (self.entries()[:-1], self.entries()+[{"stage":"START_XP_HTTP_SOURCE_UPDATE"}],
                     [*self.entries()[:-1], {**self.entries()[-1],"version":"bad"}]):
            with self.subTest(rows=rows), self.assertRaisesRegex(ValueError,"exact pre-update stop"):
                self.with_journal(rows)

    def test_live_installer_blocks_resume(self):
        with self.assertRaisesRegex(ValueError,"still running"):
            self.with_journal(self.entries(),
                b" 14393 python3 -B scripts/releases/honor-review-1221/production-install.py sandmandashboard HONOR_1221_PRODUCTION_INSTALL_ONLY something\n")

    def test_elapsed_deadline_interrupts_and_names_the_check(self):
        log=Mock()
        start=monotonic()
        with self.assertRaisesRegex(ValueError,"Timed out.*candidate inventory"):
            m.bounded_check("candidate inventory",lambda: sleep(5),seconds=0.03,log=log)
        self.assertLess(monotonic()-start,1)
        self.assertEqual(signal.getitimer(signal.ITIMER_REAL),(0.0,0.0))
        log.assert_called_once_with("START_READ_CHECK",check="candidate inventory",maxSeconds=0.03)
        self.assertEqual(m.bounded_check("next check",lambda:42,log=Mock()),42)

    def test_resume_reuses_candidate_and_logs_every_guard_before_first_write(self):
        row,updated={"row":"old"},{"row":"new"}
        mod=production_tests.HonorProductionInstallerTests.mock_mod(row,updated)
        mod.p.base.latest.side_effect=[("old-release","old"),("old-release","old"),("new-release",m.PREPARED_HOSTING)]
        timeline=Mock()
        def recorded_patch(*_):
            timeline("write")
            return updated
        mod.patch.side_effect=recorded_patch
        mod.publish_hosting.return_value="new-release"
        with patch.object(m,"hosting_snapshot",return_value=None) as snapshot, \
             patch.object(m,"verify_revision",return_value="xphttp-next"), patch.object(m,"signed_out"), patch.object(m,"read_cdn"):
            m.deploy(mod,Mock(),None,row,"runtime",("old-release","old"),{},production_tests.HonorProductionInstallerTests.inv(),b"new",production_tests.HonorProductionInstallerTests.assets(),
                     timeline,prepared=m.PREPARED_HOSTING)
        mod.old_apply.prepare_hosting.assert_not_called()
        self.assertEqual(snapshot.call_args.args[2],m.PREPARED_HOSTING)
        names=[c.args[0] for c in timeline.call_args_list]
        start=names.index("START_XP_HTTP_SOURCE_UPDATE")
        self.assertEqual(names[start+1],"write")
        labels=[c.kwargs["check"] for c in timeline.call_args_list[:start] if c.args == ("PASS_READ_CHECK",)]
        self.assertEqual(labels,["read active Firestore Rules pointer","verify finalized Honor candidate config and complete inventory",
                                 "read active Hosting release before function update","read active xpHttp before function update",
                                 "recheck active Rules before function update"])

    def test_resume_timeout_and_drift_never_call_either_write(self):
        row,updated={"row":"old"},{"row":"new"}
        for failure in (TimeoutError(),ValueError("candidate hash drift")):
            mod=production_tests.HonorProductionInstallerTests.mock_mod(row,updated)
            with patch.object(m,"hosting_snapshot",side_effect=failure), self.assertRaises(ValueError):
                m.deploy(mod,Mock(),None,row,"runtime",("old-release","old"),{},production_tests.HonorProductionInstallerTests.inv(),b"new",production_tests.HonorProductionInstallerTests.assets(),
                         Mock(),prepared=m.PREPARED_HOSTING)
            mod.patch.assert_not_called()
            mod.publish_hosting.assert_not_called()
            mod.old_apply.prepare_hosting.assert_not_called()
