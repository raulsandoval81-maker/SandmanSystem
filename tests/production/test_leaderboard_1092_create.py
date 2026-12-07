import sys, unittest
from pathlib import Path
from unittest.mock import patch
here=Path(__file__).resolve()
folder=here.parent
if not (folder/"leaderboard_1092_create.py").exists():
    folder=here.parents[2]/"scripts/production"
sys.path.insert(0,str(folder))
import leaderboard_1092_create as lb


class Scope(unittest.TestCase):
    def test_only_one_create_route(self):
        for url in (lb.read.HOST+"sites/sandman-main/releases",lb.RUN+lb.SERVICE+":setIamPolicy",
                    lb.CF+lb.PARENT+"/functions?functionId=other",lb.CF+lb.FN+"?updateMask=serviceConfig"):
            with self.assertRaisesRegex(RuntimeError,"write route"):
                lb.request("unused",url,{})

    def test_signed_url_wrong_scope_refused(self):
        src={"bucket":lb.BUCKET,"object":"a/source.zip"}
        url="https://storage.googleapis.com/"+lb.BUCKET+"/"+src["object"]
        lb.source_url(url,src,{lb.BUCKET})
        for bad in (url.replace("storage.googleapis.com","other.invalid"),url.replace("source.zip","other.zip"),url+"#fragment"):
            with self.assertRaisesRegex(RuntimeError,"signed source"):
                lb.source_url(bad,src,{lb.BUCKET})

    def test_preflight_failure_prevents_upload(self):
        with patch.object(lb,"preflight",side_effect=RuntimeError("blocked")),patch.object(lb,"upload") as upload:
            with self.assertRaisesRegex(RuntimeError,"blocked"):
                lb.deploy("unused",b"")
            upload.assert_not_called()

    def test_guard(self):
        repo="raulsandoval81-maker/SandmanSystem"
        env={"GITHUB_REPOSITORY":repo,"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
            "GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{repo}/.github/workflows/leaderboard-production-function.yml@refs/heads/main",
            "CONFIRM_PROJECT":lb.P,"LB_APPROVAL":lb.APPROVAL,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
        lb.guard(env)
        for k,v in (("GITHUB_RUN_ATTEMPT","2"),("CONFIRM_PROJECT","sandman-combat-staging"),("CONFIRM_HEAD","b"*40),("LB_APPROVAL","")):
            with self.assertRaisesRegex(RuntimeError,"production deployment approval"):
                lb.guard({**env,k:v})

    def test_exact_production_runtime(self):
        data=(folder/"leaderboard_production_runtime.cjs").read_bytes()
        self.assertEqual(lb.sha(data),lb.HASHES["entry.cjs"])
        self.assertIn(b"sandmandashboard",data)
        self.assertNotIn(b"sandman-combat-staging",data)


if __name__=="__main__":
    unittest.main()
