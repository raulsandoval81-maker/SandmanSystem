import copy,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import complete as c

class StableSnapshot(unittest.TestCase):
    def setUp(self):
        self.s=({"name":"function","environment":"GEN_2","state":"ACTIVE","buildConfig":{"runtime":"nodejs22","sourceProvenance":{"resolvedStorageSource":{"generation":"1"}}},"serviceConfig":{"revision":"rev1"},"eventTrigger":{"trigger":c.TRIGGER}},{"uid":"x","latestReadyRevision":"rev1","template":{"containers":[{"image":"digest"}]},"trafficStatuses":[{"revision":"rev1","percent":100}],"conditions":[{"time":"1"}]},{"etag":"a","bindings":[]},{"etag":"b","bindings":[{"role":"roles/run.invoker","members":["serviceAccount:a"]}]})
        self.r=type("R",(),{"old":type("Old",(),{"stable":staticmethod(lambda s:{"service":{k:v for k,v in s[0]["serviceConfig"].items() if k!="revision"},"runtime":s[0]["buildConfig"]["runtime"],"uid":s[1]["uid"]})})})()
    def test_volatile_run_status_ignored(self):
        x=copy.deepcopy(self.s);x[1]["conditions"]=[{"time":"2"}];x[1]["updateTime"]="later";x[3]["etag"]="later"
        self.assertEqual(c.signature(self.r,self.s),c.signature(self.r,x))
    def test_eventarc_filter_reordering_is_not_drift(self):
        filters=[{"attribute":"database","value":"(default)"},{"attribute":"namespace","value":"(default)"},{"attribute":"document","value":"paraSchedule/{locationId}","operator":"match-path-pattern"}]
        x=copy.deepcopy(self.s);x[0]["eventTrigger"]["eventFilters"]=filters
        y=copy.deepcopy(x);y[0]["eventTrigger"]["eventFilters"]=list(reversed(filters))
        self.assertEqual(c.signature(self.r,x),c.signature(self.r,y))
        z=copy.deepcopy(y);z[0]["eventTrigger"]["eventFilters"][0]["value"]="other/{id}"
        self.assertNotEqual(c.signature(self.r,x),c.signature(self.r,z))
        z=copy.deepcopy(y);z[0]["eventTrigger"]["eventFilters"].append(filters[0])
        self.assertNotEqual(c.signature(self.r,x),c.signature(self.r,z))
    def test_revision_source_and_iam_detected(self):
        for key in ("revision","source","iam","event","image"):
            x=copy.deepcopy(self.s)
            if key=="revision":x[0]["serviceConfig"]["revision"]="rev2"
            if key=="source":x[0]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]["generation"]="2"
            if key=="iam":x[3]["bindings"][0]["members"]=["allUsers"]
            if key=="event":x[0]["eventTrigger"]["trigger"]="different"
            if key=="image":x[1]["template"]["containers"][0]["image"]="different"
            self.assertNotEqual(c.signature(self.r,self.s),c.signature(self.r,x),key)
    def test_unapproved_gate_stops(self):
        with patch.object(c,"gh") as gh:
            with self.assertRaises(RuntimeError):c.gate(type("Args",(),{"approval":"wrong","run":"1","head":"0"*40})(),None,None,None)
            gh.assert_not_called()
    def test_partial_journal(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            head={"stage":"RECOVERY_STARTED","run":c.RECOVERY[0],"head":c.RECOVERY[1],"trigger":c.TRIGGER,"stagedHosting":c.STAGED}
            (p/"recovery-stopped-before-write.jsonl").write_text(json.dumps(head)+"\n")
            rows=[head]
            for n,(rev,source,op) in c.INSTALLED.items():
                rows += [{"stage":"FUNCTION_PATCH_REQUEST","function":n,"archiveSha":source},{"stage":"FUNCTION_OPERATION","function":n,"operation":op},{"stage":"FUNCTION_VERIFIED","function":n,"revision":rev}]
            j=p/"recovery-journal.jsonl"
            j.write_text("\n".join(json.dumps(x) for x in rows))
            c.journal_ok(p)
            j.write_text(j.read_text()+"\n"+json.dumps({"stage":"HOSTING_CUTOVER_REQUEST"}))
            with self.assertRaises(RuntimeError):c.journal_ok(p)

if __name__=="__main__":unittest.main()
