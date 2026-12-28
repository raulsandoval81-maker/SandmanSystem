"""Read-only, protected staging provenance for the merged Competition candidate.
No Firestore document, authentication, deployment, IAM, or rules write operations.
"""
import hashlib, importlib, io, json, os, re, sys, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

REPO="raulsandoval81-maker/SandmanSystem"
PROJECT="sandman-combat-staging"
NUMBER="991554514268"
APP="52e6126a77614abc540fd6edf46e520498b09732"
ACTION="competition-flow-1495-readonly"
WORKFLOW=REPO+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
PARENT=f"projects/{PROJECT}/locations/us-central1"
CF="https://cloudfunctions.googleapis.com/v2/"
RUN="https://run.googleapis.com/v2/"
RULES="https://firebaserules.googleapis.com/v1/"
ORIGIN=f"https://{PROJECT}.web.app"
TARGETS=("listCompetitionEvents","upsertCompetitionEvent","xpHttp","incrementXp")
PRESERVE=("listMyCompetitionEvents","setCompetitionPublication")
SHARED={"lib/services/staffAuthorization.js","lib/services/athleteAuthorization.js",
        "lib/schedules/crossTrainingPolicy.js","lib/services/authoritativeXpService.js",
        "lib/services/weekendClinicAccess.js","lib/services/honorReviewReconciliationPolicy.js",
        "lib/services/honorSessionIdentity.js","lib/policy/f8ProgressionPolicy.js",
        "lib/policy/lifetimeCombatDisciplinePolicy.js","lib/policy/xpDomainPolicy.js"}
ENTRY={"lib/modules/xpHttp.js","lib/modules/incrementXp.js"}
COMP=re.compile(r"lib/competitions/[A-Za-z0-9_-]+\.js$")
HOSTING=("coaches/competition/index.html","coaches/competition-schedule/index.html","coaches/competition-schedule/competition-schedule.js",
         "coaches/execution/arena-flow/index.html","coaches/execution/arena-flow/arena-flow.logic.js",
         "coaches/tools/coaches-event-log.html","coaches/arena-xp/index.html","coaches/athletes/athlete.html",
         "coaches/competition/linkedCompetition.js")
DEPENDENCIES=("assets/js/competition-staff-scope.js","assets/js/authoritative-xp-client.js",
              "assets/js/coach-guard.js","assets/js/coach-endpoints.js",
              "coaches/athletes/athlete-tracking.js","coaches/arena-xp/weekend-arena.js",
              "coaches/arena-xp/duel-arena.js","coaches/execution/arena-flow/arena-flow.theme.js")
MAX=2_000_000
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*_):return None
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def stable(value):return sha(json.dumps(value,sort_keys=True).encode())
def guard(env):
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker",
              "GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch",
              "GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1",
              "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"AUDIT_ACTION":ACTION}
    need(all(env.get(k)==v for k,v in expected.items()),"Wrong protected staging read-only context")
def metadata(name,row):
    need(name in (*TARGETS,*PRESERVE),"Unexpected callable")
    b,s=row["buildConfig"],row["serviceConfig"]
    path=PARENT+"/functions/"+name
    source=b["sourceProvenance"]["resolvedStorageSource"]
    need(row.get("name") in (path,path.replace(PROJECT,NUMBER,1)) and row.get("state")=="ACTIVE" and
         row.get("environment")=="GEN_2" and b.get("entryPoint")==name and b.get("runtime")=="nodejs22" and
         not row.get("eventTrigger"),"Unexpected staged Function shape: "+name)
    need(source.get("bucket")==f"gcf-v2-sources-{NUMBER}-us-central1" and source.get("object")==name+"/function-source.zip" and
         re.fullmatch(r"[1-9][0-9]{0,19}",str(source.get("generation",""))) and
         re.fullmatch(name.lower()+r"-[a-z0-9-]+",s.get("revision","")),
         "Wrong staging source locator: "+name)
    need(s.get("service") in (PARENT+"/services/"+name.lower(),PARENT.replace(PROJECT,NUMBER,1)+"/services/"+name.lower()),"Wrong staging service")
    return {"revision":s["revision"],"source":source,"metadataSha256":stable(row),"service":s["service"],"entryPoint":b["entryPoint"]}
def extract(name,raw):
    need(name in (*TARGETS,*PRESERVE) and 0<len(raw)<=100_000_000,"Unexpected archive")
    selected={}; inventory={}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for i in z.infolist():
            if i.is_dir():continue
            p=i.filename.removeprefix("./")
            need(not p.startswith("/") and not {"",".",".."}.intersection(p.split("/")) and p not in inventory and i.file_size<=100_000_000,"Unsafe archive inventory")
            inventory[p]={"size":i.file_size,"crc32":i.CRC}
            if COMP.fullmatch(p) or p in SHARED or p in ENTRY:
                need(0<i.file_size<=MAX,"Unexpected source module size")
                selected[p]=z.read(i)
        entry=("lib/competitions/" if name not in ("xpHttp","incrementXp") else "lib/modules/")+name+".js"
        need(entry in selected,"Required callable module missing")
        package=json.loads(z.read("package.json"))
        scripts=package.get("scripts",{})
        info={"packageSha256":sha(z.read("package.json")),"node":package.get("engines",{}).get("node"),"main":package.get("main"),
              "emptyGcpBuild":scripts.get("gcp-build")=="","hasSourceTree":any(p.startswith("src/") for p in inventory),
              "hasLockfile":"package-lock.json" in inventory}
        need(info["node"]=="22" and info["hasLockfile"],"Unreviewed package/lock")
    return selected,info,stable(inventory),len(inventory)
def fetch(url,token=None,missing=False):
    # Callers build URLs from exact static stage resource names only. Never follow redirects.
    from urllib.parse import urlsplit
    d=urlsplit(url)
    need(d.scheme=="https" and d.netloc in {"cloudfunctions.googleapis.com","run.googleapis.com",
         "firebaserules.googleapis.com",f"{PROJECT}.web.app"} and not d.fragment,"Read target outside audit")
    headers={"Cache-Control":"no-cache","Accept-Encoding":"identity"}
    if token:
        need(d.netloc!=f"{PROJECT}.web.app","Never send cloud credentials to Hosting")
        headers["Authorization"]="Bearer "+token
    try:
        with build_opener(NoRedirect()).open(Request(url,headers=headers,method="GET"),timeout=35) as r:
            body=r.read(MAX+1);need(len(body)<=MAX,"Read response too large")
            return body
    except HTTPError as e:
        if e.code==404 and missing:return None
        raise RuntimeError("Read-only request failed: "+d.netloc+str(e.code)) from None
def audit(out):
    guard(os.environ)
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"honor-1129"))
    install=importlib.import_module("release-staging-install")
    pre,ready=install.pre,install.ready
    principal=ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    publisher=os.environ.get("COMPETITION_STAGE_PUBLISHER_TOKEN")
    need(publisher,"Missing protected staging publisher token")
    marker=json.loads(fetch(ORIGIN+"/staging-environment.json"))
    cfg=json.loads(fetch(ORIGIN+"/__/firebase/init.json"))
    need(marker.get("projectId")==cfg.get("projectId")==PROJECT and marker.get("syntheticDataOnly") is True and cfg.get("authDomain")==PROJECT+".firebaseapp.com","Wrong staging target or marker")
    before=pre.current_hosting(publisher)
    out.mkdir(parents=True,exist_ok=False)
    result={"project":PROJECT,"application":APP,"readOnly":True,"productionTouched":False,
            "hostingRollback":before,"functions":{},"hosting":{}}
    for name in (*TARGETS,*PRESERVE):
        url=CF+PARENT+"/functions/"+name
        data=fetch(url,principal,missing=True)
        if data is None:
            result["functions"][name]={"status":"MISSING"}
            print(name,"MISSING",flush=True);continue
        row=json.loads(data)
        evidence=metadata(name,row)
        service=json.loads(fetch(RUN+evidence["service"],publisher))
        traffic=service.get("trafficStatuses",[])
        need(len(traffic)==1 and traffic[0].get("percent")==100 and traffic[0].get("revision","").split("/")[-1]==evidence["revision"],"Staging traffic mismatch: "+name)
        raw=install.capture_archive_at((principal,publisher),url,evidence["source"])
        selected,package,inventory,count=extract(name,raw)
        need(metadata(name,json.loads(fetch(url,principal)))==evidence,"Function baseline changed during inspection: "+name)
        for p,blob in selected.items():
            target=out/name/p;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(blob)
        result["functions"][name]={**evidence,"archiveSha256":sha(raw),"archiveInventorySha256":inventory,"fileCount":count,
            "package":package,"modules":{p:sha(v) for p,v in sorted(selected.items())},
            "transport":{"ingress":service.get("ingress"),"invokerIamDisabled":service.get("invokerIamDisabled",False)}}
        print(name,evidence["revision"],len(selected),flush=True)
    for path in (*HOSTING,*DEPENDENCIES):
        data=fetch(ORIGIN+"/"+path+"?competition1495-audit="+before["version"].split("/")[-1],missing=True)
        if data is None:
            result["hosting"][path]={"status":404}
        else:
            target=out/"public"/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
            result["hosting"][path]={"status":200,"sha256":sha(data)}
    ruleurl=RULES+f"projects/{PROJECT}/releases/cloud.firestore"
    rule=json.loads(fetch(ruleurl,publisher))["rulesetName"]
    need(re.fullmatch(rf"projects/{PROJECT}/rulesets/[A-Za-z0-9_.-]+",rule),"Unexpected staging ruleset")
    files=json.loads(fetch(RULES+rule,publisher))["source"]["files"]
    need(len(files)==1 and isinstance(files[0].get("content"),str),"Unreviewed multi-file ruleset")
    blob=files[0]["content"].encode()
    (out/"active.firestore.rules").write_bytes(blob)
    result["rules"]={"ruleset":rule,"sha256":sha(blob)}
    need(json.loads(fetch(ruleurl,publisher))["rulesetName"]==rule and pre.current_hosting(publisher)==before,"Staging rollback pointer changed")
    result["status"]="PASS_COMPETITION_STAGING_READONLY"
    (out/"receipt.json").write_text(json.dumps(result,indent=2,sort_keys=True)+"\n")
    print(result["status"],flush=True)
def selftest():
    import unittest
    class Tests(unittest.TestCase):
        def test_scope(self):
            env={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main",
                 "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1",
                 "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"AUDIT_ACTION":ACTION}
            guard(env)
            for key in env:
                with self.subTest(key=key),self.assertRaises(RuntimeError):guard({**env,key:"wrong"})
        def test_target(self):
            n="xpHttp";r={"name":PARENT+"/functions/"+n,"state":"ACTIVE","environment":"GEN_2",
                "buildConfig":{"entryPoint":n,"runtime":"nodejs22","sourceProvenance":{"resolvedStorageSource":{"bucket":f"gcf-v2-sources-{NUMBER}-us-central1","object":n+"/function-source.zip","generation":"123"}}},
                "serviceConfig":{"revision":"xphttp-00001-abc","service":PARENT+"/services/xphttp"}}
            self.assertEqual(metadata(n,r)["revision"],"xphttp-00001-abc")
            with self.assertRaises(RuntimeError):metadata("unknown",r)
            r["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]["bucket"]="gcf-v2-sources-889326401061-us-central1"
            with self.assertRaises(RuntimeError):metadata(n,r)
        def test_extract(self):
            b=io.BytesIO()
            with zipfile.ZipFile(b,"w") as z:
                z.writestr("package.json",json.dumps({"engines":{"node":"22"},"main":"index.cjs","scripts":{"gcp-build":""}}))
                z.writestr("package-lock.json","{}");z.writestr("lib/modules/xpHttp.js","fixture")
                z.writestr("lib/services/staffAuthorization.js","helper");z.writestr(".env","synthetic")
            modules,info,_,count=extract("xpHttp",b.getvalue())
            self.assertEqual(set(modules),{"lib/modules/xpHttp.js","lib/services/staffAuthorization.js"});self.assertEqual(count,5)
            self.assertTrue(info["emptyGcpBuild"])
        def test_read_scope(self):
            with self.assertRaises(RuntimeError):fetch("https://sandmancombat.com/")
            with self.assertRaises(RuntimeError):fetch(ORIGIN+"/staging-environment.json","synthetic-token")
    need(unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)).wasSuccessful(),"Audit offline checks failed")
if __name__=="__main__":
    if sys.argv[1:]==["selftest"]:selftest()
    elif len(sys.argv)==3 and sys.argv[1]=="audit":audit(Path(sys.argv[2]))
    else:raise SystemExit("Unknown read-only action")
