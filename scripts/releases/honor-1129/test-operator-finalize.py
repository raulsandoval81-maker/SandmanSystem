"""Test ordering and fail-closed handoff without cloud credentials."""
import importlib
import hashlib
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

m=importlib.import_module("operator-finalize")

class RulesHandoff(unittest.TestCase):
 def scenario(self, bad=None):
  now=datetime.now(timezone.utc); target=m.trans.RULESETS+"/candidate"
  sha=lambda b:hashlib.sha256(b).hexdigest()
  names=m.helper.SCOPED
  functions={n:sha(n.encode()) for n in names}
  live={"rules":m.op.RULE,
        "functions":{n:{"revision":n.lower()+"-00001-abc","sourceSha256":functions[n]} for n in names},
        "hosting":{"release":"sites/sandman-main/releases/123","version":"sites/sandman-main/versions/abc",
                   "publishedAt":(now-timedelta(minutes=59 if bad=="cache" else 61)).isoformat()},
        "schedulerEnabled":False}
  assets={f"public/test{i}.js":sha(b"synthetic") for i in range(22)}
  receipt={**live,"project":m.op.P,"applicationSha":m.op.APP,"stage":"PASS_FUNCTIONS_HOSTING_RULES_PENDING"}
  writes=[]; journal=[]
  def read(url):
   if url==m.op.PTR:return {"rulesetName":live["rules"]}
   return {"source":{"files":[{"name":"firestore.rules","content":"new" if url.endswith(target) else "old"}]}}
  def write(url,body,method):
   writes.append(method)
   if method=="POST": return {"name":target}
   live["rules"]=target
  with tempfile.TemporaryDirectory() as d, patch.object(m.op,"verify",return_value={"status":"PASS_OPERATOR_READ_ONLY","schedulerVersion":None}),patch.object(m.trans,"CANDIDATE_SHA",sha(b"new")),patch.object(m.op,"SHA",sha(b"old")):
   path=Path(d)/"candidate.rules"; path.write_text("new" if bad!="source" else "modified")
   try:
    m.finalize(path,receipt,assets,functions,read,lambda:live.copy(),
               lambda _:b"stale" if bad=="cdn" else b"synthetic",write,lambda x,**_:journal.append(x),now)
   except ValueError:
    if bad is None: raise
   else: self.assertIsNone(bad)
  return writes,journal
 def test_promote_only_after_readback(self):
  w,j=self.scenario()
  self.assertEqual(w,["POST","PATCH"])
  self.assertEqual(j[-1],"PASS_PRODUCTION_HONOR_SPARTAN_SCHEDULE_OFF")
 def test_no_rules_write_on_bad_inputs(self):
  for fault in ("cache","cdn","source"):
   with self.subTest(fault=fault): self.assertEqual(self.scenario(fault),([],[]))

if __name__=="__main__":unittest.main()
