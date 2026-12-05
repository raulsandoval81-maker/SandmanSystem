import contextlib, io, os, unittest, urllib.error
from unittest.mock import patch
import publish
class Scope(unittest.TestCase):
    def test_only_two_new_pages(self):
        p, files = publish.local_inputs()
        self.assertEqual(set(files), {"/billing/cancel/index.html", "/billing/success/index.html"})
        self.assertTrue(all(v is None for v in p["prior"].values()))
    def test_overlay_keeps_unrelated_paths(self):
        inventory, _ = publish.overlay({"/other.js":"a"*64}, publish.local_inputs()[1])
        self.assertEqual(inventory["/other.js"],"a"*64)
        self.assertEqual(set(inventory)-{"/other.js"}, publish.CODE_FILES)
    def test_readonly_forbids_writes(self):
        with patch.dict(os.environ, {"AVATAR_MODE":"preflight"}, clear=True):
            with self.assertRaisesRegex(ValueError, "Writes are disabled"):
                publish.read(publish.HOST, "POST")
    def preflight(self, occupied=False):
        sha="a"*40
        env={"AVATAR_MODE":"preflight","AVATAR_CONFIRM_PROJECT":publish.PROJECT,"GITHUB_SHA":sha,"AVATAR_CONFIRM_SOURCE":sha,"GITHUB_REPOSITORY":"raulsandoval81-maker/SandmanSystem","GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"raulsandoval81-maker/SandmanSystem/"+publish.WORKFLOW+"@refs/heads/main"}
        paths={f"/fixture-{i}":"b"*64 for i in range(105)}
        if occupied: paths["/billing/cancel/index.html"]="a"*64
        def fetch(p,v):
            self.assertIn(p, {"/billing/cancel/","/billing/success/"})
            raise urllib.error.HTTPError(p,404,"missing",None,None)
        with (patch.dict(os.environ,env,clear=True),patch.object(publish,"verify_staged"),
              patch.object(publish,"production_token",return_value="fixture"),patch.object(publish,"active",return_value=("release","version")),
              patch.object(publish,"files",return_value=paths),patch.object(publish,"public",side_effect=fetch),
              patch.object(publish,"api",return_value={"status":"FINALIZED","config":{},"fileCount":len(paths)}) as api,
              contextlib.redirect_stdout(io.StringIO())):
            publish.main()
            self.assertTrue(all(c.args[1]=="GET" for c in api.call_args_list))
    def test_live_preflight_reads_only_missing_routes(self):
        self.preflight()
    def test_no_overwrite(self):
        with self.assertRaisesRegex(ValueError,"already exists"): self.preflight(True)
    def test_stage_hash_mismatch_stops(self):
        marker=b'{"projectId":"sandman-combat-staging","environment":"staging","syntheticDataOnly":true}'
        with patch.object(publish, "read", side_effect=[marker, b"wrong"]):
            with self.assertRaisesRegex(ValueError,"Staged candidate differs"):
                publish.verify_staged(publish.local_inputs()[0]["candidate"])

if __name__=="__main__":
    unittest.main()
