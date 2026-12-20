from unittest import TestCase, main
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
import gzip
import release as r

class ReleaseTest(TestCase):
    def fake(self, *, scenario="", publish=True):
        origin = {**{p:"0"*64 for p in r.PINS}, **{f"/other/{i}":"1"*64 for i in range(3148)}}
        cfg = {"headers":[{"glob":"**","headers":{"Cache-Control":"no-cache"}}]}
        initial = (r.SITE+"/channels/live/releases/original",r.BASE)
        candidate = r.SITE + "/versions/candidate"
        state = {"live":initial,"manifest":{},"requests":[],"uploads":{},"final":False}
        def api(p,t,m="GET",d=None):
            if m != "GET": state["requests"].append((p,m))
            if p == r.BASE: return {"config":cfg,"status":"FINALIZED"}
            if p == r.SITE+"/versions": return {"name":candidate}
            if p.endswith(":populateFiles"):
                state["manifest"].update(d["files"])
                req = [d["files"][p] for p in r.PINS if p in d["files"]]
                if scenario=="foreign": req.append("f"*64)
                return {"uploadRequiredHashes":req,"uploadUrl":"https://upload-firebasehosting.googleapis.com/upload/"+candidate+"/files"}
            if p.endswith("?updateMask=status"): state["final"]=True; return {}
            if p==candidate:
                self.assertTrue(state["final"])
                return {"config":{} if scenario=="config" else cfg,"status":"FINALIZED","fileCount":"3151"}
            if p.startswith(r.SITE+"/channels/live/releases?"):
                self.assertEqual(parse_qs(urlsplit(p).query)["versionName"],[candidate])
                state["live"]=(r.SITE+"/channels/live/releases/new",candidate)
                return {"name":state["live"][0]}
            raise AssertionError(p)
        def manifest(v,t):
            return origin if v==r.BASE else {**state["manifest"], **({"/other/1":"2"*64} if scenario=="manifest" else {})}
        def upload(url,m,body,token):
            self.assertEqual(m,"POST")
            self.assertTrue(url.endswith("/"+r.sha(body)))
            state["uploads"][r.sha(body)] = gzip.decompress(body)
        def matches(key):
            return scenario != "drift" if key=="before" else state["live"][1]==candidate
        with patch.multiple(r, api=api, active=lambda t:state["live"], manifest=manifest, call=upload, matches=matches):
            if scenario:
                with self.assertRaises(RuntimeError): r.run("token",publish)
            else: r.run("token",publish)
        if scenario in {"foreign","config","manifest","drift"} or not publish:
            self.assertEqual(state["live"],initial)
            self.assertFalse(any("/channels/live/releases?" in p for p,m in state["requests"]))
        if scenario=="drift" or not publish: self.assertEqual(state["requests"],[])
        if not scenario and publish:
            self.assertEqual(state["live"][1],candidate)
            self.assertEqual({p for p in origin if origin[p]!=state["manifest"][p]},set(r.PINS))
            for p, raw in r.payload().items(): self.assertEqual(state["uploads"][state["manifest"][p]],raw)
    def test_release(self): self.fake()
    def test_read_only(self): self.fake(publish=False)
    def test_safety(self):
        for scenario in ("drift","foreign","config","manifest"):
            with self.subTest(scenario=scenario): self.fake(scenario=scenario)
if __name__=="__main__": main()
