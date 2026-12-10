"""Exercise the actual installer coordinator with simulated cloud I/O."""
import importlib
import json
import os
import tempfile
from datetime import datetime,timezone
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

m=importlib.import_module("release-split-functions-hosting")
p=m.p

class Release(unittest.TestCase):
 def run_scenario(self, fault=None, recovery=False):
  old={n:{"serviceConfig":{"revision":f"{n}-old"},"buildConfig":{"sourceProvenance":{"resolvedStorageSource":n}}}
       for n in m.PACKAGE_SHA}
  baseline_content={n:n.encode() for n in old}
  new={n:n.upper().encode() for n in old}
  if recovery:
   for n in old:
    if n!='incrementXp': new[n]=baseline_content[n]
  expected={n:p.sha(v) for n,v in new.items()}
  rules="old-rules"
  prior={"release":"old-release","version":"old-version"}
  sealed={"hosting":prior,"rules":{"pointer":rules,"sha256":p.RULE_SHA},"project":p.PROJECT,
          "status":"PASS_GITHUB_SPLIT_PREFLIGHT_OPERATOR_CHECKS_PENDING","readOnly":True,
          "productionTouched":False,"applicationSha":p.APP,
          "functions":{n:{"source":n,"configurationSha256":p.canonical(row),
                          "sourceSha256":p.sha(baseline_content[n]),"transport":{"ingress":"all"}} for n,row in old.items()}}
  operator={"status":"PASS_OPERATOR_READ_ONLY","project":p.PROJECT,"applicationSha":p.APP,
            "schedulerEnabled":False,"checkedAt":datetime.now(timezone.utc).isoformat(),"rollbackRuleset":rules,"rollbackRulesSha256":p.RULE_SHA}
  env={"GITHUB_REPOSITORY":p.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_RUN_ATTEMPT":"1",
       "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":p.REPO+"/.github/workflows/honor-1129-split-apply.yml@refs/heads/main",
       "CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":p.APP,"CONFIRM_PHASE":m.RECOVERY_PHASE if recovery else m.PHASE}
  live=dict(old); hosting=[(prior["release"],prior["version"])]; actions=[]; events=[]
  archives=dict(baseline_content)
  def patch_source(api, write, name, before, payload, save):
   assert live[name]==before
   restore=payload==baseline_content[name]
   tag=f"{name}-"+("restore" if restore else "candidate")
   actions.append(tag)
   row={"serviceConfig":{"revision":tag},"buildConfig":{"sourceProvenance":{"resolvedStorageSource":tag}}}
   live[name]=row
   archives[tag]=payload
   if fault=="uncertain" and not restore: raise TimeoutError("lost operation response")
   return row
  def publish(api,write,previous,version):
   assert hosting[0][0]==previous
   actions.append(version)
   hosting[0]=(version+"-release",version)
   return hosting[0][0]
  def verify(*_):
   if fault=="hosting-check": raise ValueError("Hosting CDN bytes did not match")
  class API:
   def get(self,*_): return {"config":{},"releaseTime":datetime.now(timezone.utc).isoformat()}
  with tempfile.TemporaryDirectory() as td, ExitStack() as stack:
   root=Path(td)
   for n,data in new.items(): (root/f"{n}.zip").write_bytes(data)
   stack.enter_context(patch.dict(os.environ,env,clear=True))
   for obj,name,kw in [
    (m,"PACKAGE_SHA",{"new":expected}), (m,"verify_bundle",{"return_value":({},{"rollbackRuleset":rules})}),
    (p,"auth",{"return_value":API()}),(p,"capture",{"side_effect":lambda _,__,out,**___:out.update(sealed)}),
    (p,"function",{"side_effect":lambda _,n:live[n]}),(p,"get_archive",{"side_effect":lambda _,__,src:archives[src]}),
    (p.base,"latest",{"side_effect":lambda _:hosting[0]}),(p.base,"inventory",{"return_value":{}}),
    (m,"run_invariants",{"return_value":"unchanged"}),(m,"config_invariants",{"return_value":"unchanged"}),
    (m.old_apply,"safe_overlay",{"return_value":({}, {})}),(m.old_apply,"prepare_hosting",{"return_value":"new-version"}),
    (m,"rules_live",{"return_value":rules}),(m,"patch",{"side_effect":patch_source}),
    (m,"require_xp_serving",{}),(m,"publish_hosting",{"side_effect":publish}),(m,"signed_out",{}),(m,"verify_hosting",{"side_effect":verify})]:
    stack.enter_context(patch.object(obj,name,**kw))
   if fault=="wrong-operator": operator["schedulerEnabled"]=True
   try: m.install_functions_and_hosting(root,{},sealed,operator,lambda x,**_:events.append(x),recovery=recovery)
   except (ValueError,TimeoutError):
    if not fault: raise
   else: self.assertIsNone(fault)
  return actions,events,hosting[0]

 def test_real_journal_preserves_stage_and_resource_name(self):
  with tempfile.TemporaryDirectory() as td:
   path=Path(td)/"journal.jsonl"
   m.make_journal(path)("verified-function", name="incrementXp")
   row=json.loads(path.read_bytes())
   self.assertEqual((row["stage"],row["name"]),("verified-function","incrementXp"))
 def test_verified_release_stops_before_rules(self):
  a,e,h=self.run_scenario()
  self.assertEqual(a,[n+"-candidate" for n in m.PACKAGE_SHA]+["new-version"])
  self.assertEqual(e[-1],"PASS_FUNCTIONS_HOSTING_RULES_PENDING")
 def test_failed_cdn_check_restores_in_reverse_order(self):
  a,e,h=self.run_scenario("hosting-check")
  self.assertEqual(a[4:],["old-version",*[n+"-restore" for n in reversed(tuple(m.PACKAGE_SHA))]])
  self.assertEqual(h[1],"old-version")
  self.assertEqual(e[-1],"STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK")
 def test_uncertain_result_does_not_retry_or_rollback(self):
  a,e,h=self.run_scenario("uncertain")
  self.assertEqual(len(a),1)
  self.assertEqual(e[-1],"STOP_NO_RETRY_RECONCILE_LIVE")
 def test_wrong_operator_fails_before_any_write(self):
  a,_,_=self.run_scenario("wrong-operator")
  self.assertEqual(a,[])

 def test_resume_writes_xp_and_hosting_only(self):
  self.assertEqual(self.run_scenario(recovery=True)[0],["incrementXp-candidate","new-version"])
 def test_resume_rollback_never_touches_already_live_functions(self):
  a,e,h=self.run_scenario("hosting-check",recovery=True)
  self.assertEqual(a,["incrementXp-candidate","new-version","old-version","incrementXp-restore"])
  self.assertEqual(e[-1],"STOP_NO_RETRY_AFTER_VERIFIED_ROLLBACK")
  self.assertEqual(h[1],"old-version")
 def test_resume_uncertain_result_does_not_publish_hosting(self):
  a,e,h=self.run_scenario("uncertain",recovery=True)
  self.assertEqual(a,["incrementXp-candidate"])
  self.assertEqual(h[1],"old-version")
  self.assertEqual(e[-1],"STOP_NO_RETRY_RECONCILE_LIVE")

if __name__=="__main__": unittest.main()
