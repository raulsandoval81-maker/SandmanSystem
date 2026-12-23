"""Offline tests: never authenticate, write data or invoke a callable."""
import json,unittest
from pathlib import Path
from private_rules import validate_private_deny
from patch_stage2 import ROOT,PINS,sha

class RuleChecks(unittest.TestCase):
    def source(self,body):
        return "rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { "+body+" } }"
    def test_main_policy(self):
        self.assertTrue(validate_private_deny((ROOT.parents[2]/"firestore.rules").read_text()))
    def test_known_literal_paths_and_deny(self):
        self.assertTrue(validate_private_deny(self.source("match /athletes/{id} { allow read: if true; } match /{doc=**} { allow read, write: if false; }")))
    def test_private_path_is_denied_by_gate(self):
        for addition in ("match /competitionEventAudience/{id} {allow read: if true;}", "match /{collection}/{id} {allow read: if true;}", "match /{path=**}/competitionEventAudience/{id} {allow read: if true;}", "match /databases/{database}/documents/competitionEventAudience/{id} {allow read: if true;}"):
            with self.subTest(addition=addition),self.assertRaises(RuntimeError):
                validate_private_deny(self.source(addition+" match /{doc=**} {allow read, write: if false;}"))
    def test_broad_allow_cannot_be_hidden_by_comment(self):
        with self.assertRaises(RuntimeError):
            validate_private_deny(self.source("match /{doc=**} {/* allow read, write: if false; */ allow read: if true;}"))
    def test_empty_or_unknown_rules_fail_closed(self):
        for s in ("",self.source("match /{doc=**} {allow read, write: if false; allow read: if true;}"),self.source("match /athletes/{id} {allow read: if true;}")):
            with self.assertRaises(RuntimeError):validate_private_deny(s)
    def test_release_pins(self):
        p=json.loads((ROOT/"production-pins.json").read_text())
        self.assertEqual(p["candidate"],"2cbd9e21d1fd0fd34abdaefb5808c91e30e81aaa")
        self.assertEqual(p["version"],"sites/sandman-main/versions/72edca2c32d0ffd4")
        self.assertEqual({n:v["archiveSHA"] for n,v in p["functions"].items() if n!="setCompetitionPublication"},PINS["stage1Archives"])
        self.assertEqual({n:v["revision"] for n,v in p["functions"].items()},PINS["stage1Versions"])
        self.assertEqual({"/coaches/competition-schedule/competition-schedule.js","/assets/js/competition-events.js"},set(p["hosting"]))
        for n in ("competitionAudience","competitionAudienceService"):
            self.assertEqual(sha((ROOT/(n+".js")).read_bytes()),PINS["candidateModules"][n])
if __name__=="__main__":unittest.main(verbosity=2)
