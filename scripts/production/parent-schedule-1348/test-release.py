from unittest import TestCase,main
from unittest.mock import patch
import gzip
import release as r

class ReleaseTest(TestCase):
 def test_guard(self):
  env={"GITHUB_REPOSITORY":"raulsandoval81-maker/SandmanSystem","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":r.WORKFLOW,"RELEASE_APPROVAL":r.APPROVAL,"RELEASE_ID":"parent-schedule-1348","CONFIRM_PROJECT":r.PROJECT,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
  r.guard(env)
  for k in ("CONFIRM_PROJECT","RELEASE_APPROVAL","CONFIRM_HEAD","GITHUB_RUN_ATTEMPT","GITHUB_REF","RELEASE_ID"):
   with self.assertRaises(RuntimeError):r.guard({**env,k:"wrong"})
  self.assertFalse(r.write_allowed(r.HOST+"sites/sandman-combat-staging/versions","POST",None))
  self.assertFalse(r.write_allowed(r.HOST+r.BASE+"?updateMask=status","PATCH",r.BASE))
 def fake(self,scenario=""):
  origin={**{p:"0"*64 for p in r.PINS if p!=r.NEW},**{f"/other/{i}":"1"*64 for i in range(3184)}}
  cfg={"headers":[{"glob":"**","headers":{"Cache-Control":"no-cache"}}]}
  initial=(r.LIVE_RELEASE,r.BASE);candidate=r.SITE+"/versions/candidate"
  state={"live":initial,"manifest":{},"requests":[],"uploads":{},"final":False}
  def api(p,token,m="GET",d=None,v=None):
   if m!="GET":state["requests"].append((p,m))
   if p==r.SITE+"/versions":return {"name":candidate}
   if p.endswith(":populateFiles"):
    state["manifest"].update(d["files"])
    req=[d["files"][p] for p in r.PINS if p in d["files"]]
    if scenario=="foreign":req.append("f"*64)
    return {"uploadRequiredHashes":req,"uploadUrl":r.UPLOAD+candidate+"/files"}
   if p.endswith("?updateMask=status"):
    state["final"]=True;return {"name":candidate,"status":"FINALIZED","config":{} if scenario=="config" else cfg}
   if p==candidate:
    self.assertTrue(state["final"]);return {"name":candidate,"status":"FINALIZED","config":cfg}
   if p.startswith(r.CHANNEL+"/releases?"):
    state["live"]=(r.CHANNEL+"/releases/new",candidate);return {"name":state["live"][0]}
   raise AssertionError(p)
  def manifest(v,t):
   return {**state["manifest"],**({"/other/1":"2"*64} if scenario=="manifest" else {})}
  def upload(url,m,body,token,v):
   self.assertEqual(m,"POST");self.assertTrue(r.write_allowed(url,m,v))
   self.assertTrue(url.endswith("/"+r.sha(body)))
   state["uploads"][r.sha(body)]=gzip.decompress(body)
  def matches(key):
   return scenario!="drift" if key==0 else state["live"][1]==candidate
  def baseline(token):return origin,cfg
  with patch.multiple(r,api=api,baseline=baseline,active=lambda t:state["live"],manifest=manifest,call=upload,matches=matches,save=lambda **fields:None):
   if scenario:
    with self.assertRaises(RuntimeError):r.run("token")
   else:r.run("token")
  if scenario:
   self.assertEqual(state["live"],initial)
   self.assertFalse(any("/channels/live/releases?" in p for p,m in state["requests"]))
   if scenario=="drift":self.assertEqual(state["requests"],[])
  else:
   self.assertEqual(state["live"][1],candidate)
   self.assertEqual({p for p in state["manifest"] if state["manifest"][p]!=origin.get(p)},set(r.PINS))
   self.assertEqual(len(state["manifest"]),3189)
   for p,raw in r.payload().items():self.assertEqual(state["uploads"][state["manifest"][p]],raw)
 def test_safety(self):
  for scenario in ("drift","foreign","config","manifest"):
   with self.subTest(scenario=scenario):self.fake(scenario)
 def test_release(self):self.fake()
if __name__=="__main__":main()
