"""Offline release-tool tests: synthetic API mocks, no Google credentials/network."""
import copy, json, sys, unittest
from pathlib import Path
from unittest.mock import patch
import owner_release as o

class Tests(unittest.TestCase):
    def test_existing_targets_fixed(self):
        self.assertEqual(set(o.TARGETS),set(o.pf.PLAN["functions"]))
        self.assertEqual(o.EXISTING,{k for k,v in o.pf.PLAN["functions"].items() if v["existing"]})
        self.assertFalse(o.pf.PLAN["safeguardingActivation"])
    def test_host_overlay_exact(self):
        source=o.HERE.parents[2]/"public"
        assets={p:(source/p[1:]).read_bytes() for p in o.OLD["paths"]}
        base={p:"a"*64 for p,v in o.OLD["paths"].items() if v["priorGitBlob"] is not None}
        base["/untouched.html"]="b"*64
        out,blobs=o.host_overlay(base,assets)
        self.assertEqual(len(out),len(base)+8)
        self.assertEqual(out["/untouched.html"],"b"*64)
        self.assertEqual(set(blobs),{out[p] for p in assets})
        with self.assertRaises(RuntimeError):o.host_overlay(base,{**assets,"/unreviewed":b"no"})
        altered=dict(assets);altered[next(iter(altered))]=b"drift"
        with self.assertRaises(RuntimeError):o.host_overlay(base,altered)
    def test_publisher_contract(self):
        r={"status":"STOP_PUBLISHER_PERMISSIONS","deploymentAuthorized":False,"safeguardingActivation":False,"missingPermissions":sorted(o.MISSING),"ownerChecksRequired":["parentInboxIndexReady","safeguardingDisabled"],"project":o.PROJECT,"hostingVersion":o.OLD["version"],"ruleset":o.OLD_RULE,"artifactId":o.PACKAGE_ID,"artifactDigest":o.PACKAGE_DIGEST,"packageReceiptSha256":"digest","functions":{n:{"absent":n in o.NEW} for n in o.TARGETS}}
        o.verify_publisher(r,"digest")
        for key,bad in [("safeguardingActivation",True),("deploymentAuthorized",True),("project","other"),("missingPermissions",[]),("artifactId",0),("packageReceiptSha256","changed")]:
            with self.assertRaises(RuntimeError):o.verify_publisher({**r,key:bad},"digest")
    def test_fail_closed(self):
        with patch.object(o.pf,"j",return_value=[{"document":{"fields":{"enabled":{"booleanValue":True}}}}]):
            with self.assertRaises(RuntimeError):o.safe_disabled("test")
        with patch.object(o,"pointers",return_value=("changed",o.OLD["version"],o.OLD_RULE)):
            with self.assertRaises(RuntimeError):o.unchanged("test")
        with patch.object(o,"snapshot",return_value={}),patch.object(o,"unchanged"),patch.object(o,"safe_disabled"),patch.object(o,"upload") as upload:
            with self.assertRaises(RuntimeError):o.install("test","getParentInbox",b"x",{"old":"configuration"})
            upload.assert_not_called()
    def test_invalid_approval_stops_before_cloud(self):
        with patch.object(o,"verify_approval") as verify,patch.object(o,"token") as token:
            with self.assertRaises(RuntimeError):o.main(type("Args",(),{"approval":"wrong"})())
            verify.assert_not_called();token.assert_not_called()

if __name__=="__main__":unittest.main()
