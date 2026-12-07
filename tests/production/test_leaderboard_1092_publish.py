import sys, unittest
from pathlib import Path
from unittest.mock import patch

here=Path(__file__).resolve()
folder=here.parent
if not (folder/"leaderboard_1092_publish.py").exists():
    folder=here.parents[2]/"scripts/production"
sys.path.insert(0,str(folder))
import leaderboard_1092_publish as lb

class HostingScope(unittest.TestCase):
    def test_documented_release_name_variants_match(self):
        v="sites/sandman-main/versions/exact"
        self.assertEqual(lb.live_identity({"name":"sites/sandman-main/releases/123","version":{"name":v}}),
                         lb.live_identity({"name":"sites/sandman-main/channels/live/releases/123","version":{"name":v}}))
        with self.assertRaisesRegex(RuntimeError,"release record"):
            lb.live_identity({"name":"sites/sandman-main/channels/preview/releases/123","version":{"name":v}})

    def test_no_other_site_channel_or_function_writes(self):
        for path in ("sites/another/versions","sites/sandman-main/channels/preview/releases?versionName=x",
                     "sites/sandman-main/releases?versionName=x","sites/sandman-main/versions/v?updateMask=config",
                     "projects/sandmandashboard/locations/us-central1/functions/getAthleteLeaderboard"):
            with self.assertRaisesRegex(RuntimeError,"write route"):
                lb.post_host("unused",path,{})

    def test_exact_live_channel_write_route(self):
        version="sites/sandman-main/versions/exact"
        with patch.object(lb,"build_opener") as opener:
            opener.return_value.open.return_value.__enter__.return_value.read.return_value=b'{}'
            lb.post_host("test",lb.CHANNEL+"/releases?"+lb.urlencode({"versionName":version}),{})
            req=opener.return_value.open.call_args.args[0]
            self.assertEqual(req.get_method(),"POST")
            self.assertIn("/channels/live/releases?",req.full_url)

    def test_overlay_preserves_every_other_file(self):
        assets={p:p.encode() for p in lb.read.OVERLAY}
        base={p:"a"*64 for p in assets}
        base["/untouched.js"]="b"*64
        with patch.dict(lb.read.OVERLAY,{p:lb.sha(data) for p,data in assets.items()},clear=True):
            target,blobs=lb.make_overlay(base,assets)
            self.assertEqual(target["/untouched.js"],base["/untouched.js"])
            self.assertEqual(set(target),set(base))
            self.assertEqual(len(blobs),3)
            with self.assertRaisesRegex(RuntimeError,"three reviewed"):
                lb.make_overlay(base,{**assets,"/untouched.js":b"extra"})

    def test_delayed_readback_no_write_and_no_ignored_third_release(self):
        old,new,other=("1","old"),("2","new"),("3","other")
        with patch.object(lb,"latest",side_effect=[old,new]),patch.object(lb.time,"sleep") as sleep:
            lb.reconcile("no",old,"2","new")
            sleep.assert_called_once()
        with patch.object(lb,"latest",return_value=other):
            with self.assertRaisesRegex(RuntimeError,"third release"):
                lb.reconcile("no",old,"2","new")

    def test_deploy_guard(self):
        repo="raulsandoval81-maker/SandmanSystem"
        env={"GITHUB_REPOSITORY":repo,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
             "GITHUB_EVENT_NAME":"workflow_dispatch","CONFIRM_PROJECT":lb.read.PROJECT,"LB_APPROVAL":lb.APPROVAL,
             "GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/leaderboard-production-hosting.yml@refs/heads/main",
             "GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
        lb.guard(env)
        for key,value in (("GITHUB_RUN_ATTEMPT","2"),("CONFIRM_HEAD","b"*40),("LB_APPROVAL","")):
            with self.assertRaisesRegex(RuntimeError,"production Hosting approval"):
                lb.guard({**env,key:value})

if __name__=="__main__":
    unittest.main()
