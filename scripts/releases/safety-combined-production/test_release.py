import copy,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import release as r
DATA=Path(os.environ["SAFETY_EVIDENCE_DIR"]) if "SAFETY_EVIDENCE_DIR" in os.environ else None

class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if DATA:cls.original,cls.rollback,cls.assets,cls.sources=r.qualify(DATA)
    def test_actual_pinned_receipts(self):
        self.assertIsNotNone(DATA,"Exact archived receipts are required")
        self.assertEqual({k:len(v) for k,v in self.original.items()},{"v1":11,"v2":143})
        self.assertEqual(set(self.assets),set(r.ASSETS))
        self.assertEqual([r.sha(self.sources[k]) for k in r.NAMES],list(r.SOURCE_DIGESTS))
        self.assertEqual(r.digest(self.original),r.INV_HASH)
    def test_modified_artifact_blocks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            for fn in (*r.AUDIT_FILES,*r.STAGE_FILES): (root/fn).write_bytes((DATA/fn).read_bytes())
            (root/r.AUDIT_FILES[0]).write_bytes((root/r.AUDIT_FILES[0]).read_bytes()+b"x")
            with self.assertRaisesRegex(RuntimeError,"digest mismatch"):r.qualify(root)
    def test_exact_separate_approvals(self):
        for mode in r.APPROVAL:
            env={"GITHUB_REPOSITORY":r.REPO,"GITHUB_ACTOR":r.REPO.split("/")[0],"GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{r.REPO}/{r.WORKFLOW}@refs/heads/main","CONFIRM_PROJECT":r.P,"SAFETY_RELEASE_PHASE":mode,"SAFETY_RELEASE_APPROVAL":r.APPROVAL[mode],"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
            r.guard(mode,env)
            for key in env:
                with self.subTest(mode=mode,key=key),self.assertRaises(RuntimeError):r.guard(mode,{**env,key:"wrong"})
    def test_mutation_routes_fail_closed(self):
        for name in r.NAMES:
            create=r.CF+r.PARENT+"/functions?"+r.urlencode({"functionId":name})
            self.assertTrue(r.write_route("private-create",name,create,"POST"))
            self.assertFalse(r.write_route("publish-hosting",name,create,"POST"))
            for url in (r.RUN+r.service(name)+":setIamPolicy",r.CF+r.function(name),r.HOST+"sites/sandman-main/versions","https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents/athletes","https://cloudresourcemanager.googleapis.com/v1/projects/sandmandashboard:setIamPolicy"):
                for verb in ("POST","PATCH","DELETE","PUT"):
                    self.assertFalse(r.write_route("private-create",name,url,verb))
                    self.assertFalse(r.write_route("publish-hosting",None,url,verb) if url!=r.HOST+"sites/sandman-main/versions" else False)
        self.assertFalse(r.write_route("private-create","other",r.CF+r.PARENT+"/functions?functionId=other","POST"))
        self.assertFalse(r.write_route("private-create",r.NAMES[0],r.CF+r.PARENT+"/functions?functionId=other","POST"))
        self.assertFalse(r.write_route("publish-hosting",None,r.HOST+"sites/other/versions","POST"))
        self.assertTrue(r.write_route("publish-hosting",None,r.HOST+"sites/sandman-main/versions","POST"))
        self.assertTrue(r.write_route("publish-hosting",None,r.HOST+r.CHANNEL+"/releases?versionName=sites%2Fsandman-main%2Fversions%2Fabc","POST"))
        self.assertFalse(r.write_route("publish-hosting",None,r.HOST+r.CHANNEL+"/releases?versionName=sites%2Fother%2Fversions%2Fabc","POST"))
    def test_only_five_assets_and_preserve_other_files(self):
        target,blobs=r.overlay(self.rollback,self.assets)
        self.assertEqual(len(target),3227)
        self.assertEqual(set(target)-set(self.rollback["files"]),r.NEW)
        self.assertEqual({k for k in self.rollback["files"] if target[k]!=self.rollback["files"][k]},set(r.ASSETS)-r.NEW)
        for p,h in r.ASSETS.items():self.assertEqual(r.sha(r.gzip.decompress(blobs[target[p]])),h)
        with self.assertRaises(RuntimeError):r.overlay(self.rollback,{**self.assets,"/forbidden":b"bad"})
        bad={**self.assets,"/coaches/safety/safety.js":b"bad"}
        with self.assertRaises(RuntimeError):r.overlay(self.rollback,bad)
    def test_rules_proofs_required(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            e={"status":"PASS_LOCAL_RULES","rulesSha256":r.RULE["sha256"],"checks":22,"productionTouched":False}
            f={"status":"PASS_LOCAL_RULES","rulesSha256":r.RULE["sha256"],"checks":9,"directClientDenials":10,"productionTouched":False}
            (root/"emergency-rules-proof.json").write_text(json.dumps(e));(root/"facility-rules-proof.json").write_text(json.dumps(f));r.rules_proofs(root)
            (root/"facility-rules-proof.json").write_text(json.dumps({**f,"productionTouched":True}))
            with self.assertRaises(RuntimeError):r.rules_proofs(root)
    def test_publish_requires_private_create_receipt(self):
        receipt={"status":"PASS_PRIVATE_FUNCTIONS_ONLY","project":r.P,"head":"a"*40,"run":"123","baseline":r.BASE,"rules":r.RULE,"inventorySha256":r.INV_HASH,"sources":dict(zip(r.NAMES,r.SOURCE_DIGESTS)),"functions":{n:{"revision":"revision","sourceGeneration":"123","inventory":{}} for n in r.NAMES},"hostingPublished":False,"iamChanged":False,"firestoreWrites":False}
        r.check_private_receipt(receipt,"a"*40,"123")
        for key in receipt:
            with self.subTest(key=key),self.assertRaises(RuntimeError):r.check_private_receipt({**receipt,key:"invalid"},"a"*40,"123")
    def test_owner_transport_and_app_auth_gate(self):
        class Fake:
            def __init__(self,public):self.public=public
            def request(self,url):return {"name":r.service(r.NAMES[0]),"latestReadyRevision":"revision","ingress":"INGRESS_TRAFFIC_ALL","invokerIamDisabled":self.public}
        row={"serviceConfig":{"revision":"revision"}}
        r.transport_state(Fake(False),r.NAMES[0],row,False);r.transport_state(Fake(True),r.NAMES[0],row,True)
        with self.assertRaises(RuntimeError):r.transport_state(Fake(False),r.NAMES[0],row,True)
        with self.assertRaises(RuntimeError):r.transport_state(Fake(True),r.NAMES[0],row,False)
    def test_source_url_binds_exact_object(self):
        src={"bucket":r.BUCKET,"object":"x/abc.zip"}
        url="https://storage.googleapis.com/"+r.BUCKET+"/x/abc.zip?signature=fixture"
        r.signed_source_url(url,src,{r.BUCKET})
        for bad in ("http:"+url[6:],url.replace("abc.zip","other.zip"),url.replace("storage.googleapis.com","other.invalid")):
            with self.assertRaises(RuntimeError):r.signed_source_url(bad,src,{r.BUCKET})
    def test_missing_owner_step_blocks_before_hosting_write(self):
        with patch.object(r,"assert_permissions"),patch.object(r,"owner_ready",side_effect=RuntimeError("Owner pending")),patch.object(r,"mutate") as write:
            with self.assertRaisesRegex(RuntimeError,"Owner pending"):r.hosting_publish("fixture",(),self.original,self.rollback,self.assets,self.sources,{},Path("/unused"))
            write.assert_not_called()

    def test_private_creation_never_calls_hosting_or_iam(self):
        class Reader:
            def absent(self,url):return True
        inv={r.function(n):{"configurationSha256":"fixture","revision":"rev","updateTime":"t","state":"ACTIVE"} for n in r.NAMES}
        def state(readers,original,rollback,created=()):return {r.function(n):inv[r.function(n)] for n in created}
        def create(token,mode,name,url,method,body):
            self.assertEqual(mode,"private-create")
            self.assertTrue(r.write_route(mode,name,url,method))
            self.assertEqual(body["name"],r.function(name))
            self.assertNotIn("iam",json.dumps(body).lower().replace("iam.gserviceaccount.com",""))
            return {"name":r.PARENT+"/operations/op"}
        responses=iter([{"done":True,"response":{"name":r.function(n)}} for n in r.NAMES])
        with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"GITHUB_SHA":"a"*40,"GITHUB_RUN_ID":"123"}),patch.object(r,"assert_permissions"),patch.object(r,"read_state",side_effect=state),patch.object(r,"upload_source",return_value={"bucket":"fixture","object":"fixture"}),patch.object(r,"mutate",side_effect=create) as write,patch.object(r,"json_request",side_effect=lambda *a,**k:next(responses)),patch.object(r,"validated_function",return_value={"serviceConfig":{"revision":"rev"}}),patch.object(r,"transport_state") as transport,patch.object(r,"source_readback",return_value="123"),patch.object(r,"signed_out") as denied:
            r.private_create("fixture",(Reader(),Reader()),self.original,self.rollback,self.sources,Path(tmp))
            self.assertEqual(write.call_count,2)
            self.assertTrue(all(c.args[-1] is False for c in transport.call_args_list))
            self.assertTrue(all(c.args[-1] is False for c in denied.call_args_list))
            proof=r.read_json(Path(tmp)/"private-receipt.json")
            r.check_private_receipt(proof,"a"*40,"123")
    def test_private_create_refuses_existing_target_before_upload(self):
        class Existing:
            def absent(self,url):raise RuntimeError("Target already exists")
        with patch.object(r,"assert_permissions"),patch.object(r,"read_state"),patch.object(r,"upload_source") as upload:
            with self.assertRaisesRegex(RuntimeError,"already exists"):
                r.private_create("fixture",(Existing(),Existing()),self.original,self.rollback,self.sources,Path("/unused"))
            upload.assert_not_called()
if __name__=="__main__":unittest.main()
