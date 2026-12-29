"""Protected production source verification and 1495 candidate preparation.
Read-only API operations; no database records, cloud writes, or deployment.
"""
import hashlib, importlib, io, json, os, re, sys, zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import quote

HERE=Path(__file__).resolve().parent
REPO="raulsandoval81-maker/SandmanSystem"; PROJECT="sandmandashboard"; NUMBER="889326401061"
APP="52e6126a77614abc540fd6edf46e520498b09732"
WORKFLOW=REPO+"/.github/workflows/competition-flow-1495-production-readonly.yml@refs/heads/main"
PHASE="READ_ONLY_COMPETITION_1495"
ACCEPT_SHA="215429d710b193210ffe5b8cb3df75a2b488688f10b6643f1aba414853fd598d"
TARGETS=("listCompetitionEvents","upsertCompetitionEvent","xpHttp","incrementXp")
PRESERVED=("listMyCompetitionEvents","setCompetitionPublication")
PINS={
 "listCompetitionEvents":("listcompetitionevents-00019-kul","4a48e243a9740f05b52b953d9d830534039d5b74ce7614ad8fe5544f385ac339"),
 "upsertCompetitionEvent":("upsertcompetitionevent-00020-nec","1bc60c733a2f0df3b1a9db30c262f3f8161449de93dd9016eca3b49d993445e4"),
 "xpHttp":("xphttp-00158-sog","713824328d7ed1e1c41e28aa89312fd9057b96b901efa72c3b286461e5ec8b19"),
 "incrementXp":("incrementxp-00152-den","a58def0f780f2f13ae36af2098dc6557351c7f4397a1440e8835cb6032d27150"),
 "listMyCompetitionEvents":("listmycompetitionevents-00018-nup","7a2abbb04cc033bb89315b7e61db261ea2f80728ea57e5a4e06b9a966e3fe556"),
 "setCompetitionPublication":("setcompetitionpublication-00017-zep","165dff3f1b37a7dd6d7b2acd27352e11408e4f768b231c135857e4eb94b1bdb8")}
POLICY="lib/competitions/competitionParticipationPolicy.js"
OLD_POLICY="517c9ff1d83337e3e8221414c4e3aafd5e05e97c21302d4ae1165abc825142aa"
NEW_HOST="public/coaches/competition/linkedCompetition.js"
ORIGINS=("https://sandmancombat.com","https://sandman-main.web.app")
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(x):return hashlib.sha256(x).hexdigest()
def canonical(obj):return sha(json.dumps(obj,sort_keys=True,separators=(",",":")).encode())
def guard(e):
    wanted={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REF":"refs/heads/main",
       "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":WORKFLOW,
       "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"COMPETITION_PHASE":PHASE}
    need(all(e.get(k)==v for k,v in wanted.items()) and re.fullmatch("[a-f0-9]{40}",e.get("GITHUB_SHA",""))
         and e.get("CONFIRM_HEAD")==e["GITHUB_SHA"],"Wrong protected production read-only context")
def acceptance(path):
    raw=path.read_bytes();need(sha(raw)==ACCEPT_SHA,"Wrong signed-in acceptance artifact")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(z.namelist()==["competition-stage-acceptance.json"],"Wrong acceptance receipt")
        r=json.loads(z.read(z.namelist()[0]))
    need(r["status"]=="PASS_COMPETITION_STAGING_ACCEPTANCE" and r["project"]=="sandman-combat-staging" and r["application"]==APP
         and r["installedRun"]==52404822281 and r["priorFixtureRun"]=="52406962809" and r["syntheticFixtureDocuments"]==9
         and r["xpRequests"]==0 and r["productionTouched"] is False
         and all(r[k] is True for k in ("actualResultsPersisted","authorizedVisitor","browserSixStep","cleanupVerified","priorFixtureCleanupVerified","deniedAndArchivedExcluded","unauthorizedCoachAndAthleteDenied")),
         "Signed-in staging acceptance is incomplete")
    return r
def retry_policy(raw):
    need(sha(raw)==OLD_POLICY,"Unreviewed baseline competition policy")
    old=b"request.meta.competitionLinked=true;"
    need(raw.count(old)==1,"Unreviewed retry anchor")
    return raw.replace(old,b"request.meta.eventId=id;request.meta.competitionLinked=true;",1)
def entries(raw):
    need(0<len(raw)<=150*1024*1024,"Source archive size")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=z.infolist()
        need(len(infos)<100000 and len({x.filename for x in infos})==len(infos)
             and sum(x.file_size for x in infos)<=150*1024*1024,"Unsafe source archive")
        result={}
        for f in infos:
            if f.is_dir():continue
            p=f.filename.removeprefix("./")
            need(not p.startswith("/") and not {"",".",".."}.intersection(p.split("/")) and p not in result,"Unsafe archive member")
            result[p]=z.read(f)
    return result
def package_info(files):
    need("package.json" in files and "package-lock.json" in files,"Missing deployed package")
    pkg=json.loads(files["package.json"])
    need(pkg.get("scripts",{}).get("gcp-build")=="" and not any(p.startswith("src/") for p in files),
         "Unreviewed production rebuild/source configuration")
    return {"packageSha256":sha(files["package.json"]),"lockSha256":sha(files["package-lock.json"]),"compiledOnly":True}
def candidate_root():
    return HERE.parents[1]/"production"/"competition-attendance"
def build_payload(files,host,dest,candidate=None):
    candidate=candidate or candidate_root()
    sys.path.insert(0,str(candidate));p=importlib.import_module("patch_attendance")
    delta={**p.patch_functions({n:files[n] for n in TARGETS[:2]}),
           **p.patch_xp({n:files[n] for n in TARGETS[2:]})}
    assets=p.patch_hosting(host)
    expected=json.loads((candidate/"candidate-hashes.json").read_text())
    original={n+"/"+k:sha(v) for n,x in delta.items() for k,v in x.items()}|{k:sha(v) for k,v in assets.items()}
    need(original==expected and len(assets)==9 and len(original)==21,"Original reviewed candidate hash drift")
    output={}
    for n,changes in delta.items():
        changes[POLICY]=retry_policy(changes[POLICY])
        existing={"lib/competitions/"+n+".js"} if n in TARGETS[:2] else {"lib/modules/"+n+".js","lib/services/authoritativeXpService.js"}
        added={POLICY}|({"lib/competitions/competitionAttendance.js"} if n in TARGETS[:2] else set())
        need(set(changes)==existing|added and existing<=set(files[n]) and not (added&set(files[n])),"Source overlay scope drift")
        after={**files[n],**changes}
        # Check every literal relative import resolves in the actual live archive.
        import posixpath
        for rel,raw in changes.items():
            for _,ref in re.findall(r"""\brequire\(\s*(['"])(\.[^'"]+)\1\s*\)""",raw.decode()):
                target=posixpath.normpath(posixpath.join(posixpath.dirname(rel),ref))
                need(not target.startswith("../") and any(x in after for x in (target,target+".js",target+".json",target+".cjs",target+"/index.js")),"Missing dependency: "+target)
            path=dest/"modules"/n/rel;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(raw)
        output[n]={k:sha(v) for k,v in sorted(changes.items())}
    for path,raw in assets.items():
        f=dest/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
    result={"application":APP,"functions":output,"hosting":{k:sha(v) for k,v in assets.items()}}
    (dest/"manifest.json").write_text(json.dumps(result,sort_keys=True,indent=2))
    return result
def rules_closed(raw):
    s=raw.decode()
    need("competitionEventAttendance" not in s and len(re.findall(r"match\s+/\{",s))==1
         and re.search(r"match\s+/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}",s),
         "Live rules not demonstrably server-only; stop")
def function_metadata(pre,a,n):
    need(n in PINS,"Unexpected production Function")
    path=f"{pre.PARENT}/functions/{n}";row=a.get(pre.CF+path,"Read live Function "+n)
    b=row["buildConfig"];s=row["serviceConfig"]
    source=b["sourceProvenance"]["resolvedStorageSource"]
    need(row["name"]==path and row["state"]=="ACTIVE" and row["environment"]=="GEN_2"
         and b["entryPoint"]==n and b["runtime"]=="nodejs22" and s["revision"]==PINS[n][0]
         and s.get("allTrafficOnLatestRevision") is True and not row.get("eventTrigger"),"Live Function changed: "+n)
    need(source["bucket"]==f"gcf-v2-sources-{NUMBER}-us-central1" and source["object"]==n+"/function-source.zip"
         and str(source["generation"]).isdigit(),"Wrong live source provenance: "+n)
    return row,source
def audit(accept_path,out):
    guard(os.environ);accepted=acceptance(accept_path)
    sys.path.insert(0,str(HERE.parent/"honor-1129"))
    pre=importlib.import_module("release-production-preflight")
    a=pre.auth()
    firebase=a.get("https://firebase.googleapis.com/v1beta1/projects/"+PROJECT,"Verify production project")
    need(firebase["projectId"]==PROJECT and str(firebase["projectNumber"])==NUMBER,"Wrong Firebase project")
    out.mkdir(parents=True,exist_ok=False)
    release,version=pre.base.latest(a.get)
    cfg=a.get(pre.base.HOSTING+version,"Read rollback Hosting configuration")
    need(cfg["status"]=="FINALIZED" and isinstance(cfg["config"],dict),"Invalid Hosting rollback")
    inv=pre.base.inventory(a.get,version)
    ptr_url=pre.RULES+f"projects/{PROJECT}/releases/cloud.firestore"
    ptr=a.get(ptr_url,"Read active production Firestore Rules")["rulesetName"]
    need(ptr.startswith("projects/"+PROJECT+"/rulesets/"),"Unexpected Rules pointer")
    rules=a.get(pre.RULES+ptr,"Read active Rules bytes")["source"]["files"]
    need(len(rules)==1 and rules[0]["name"]=="firestore.rules","Unexpected active Rules files")
    raw_rules=rules[0]["content"].encode();rules_closed(raw_rules)
    (out/"active.firestore.rules").write_bytes(raw_rules)
    files={};evidence={};rows={}
    for n in (*TARGETS,*PRESERVED):
        row,source=function_metadata(pre,a,n)
        raw=pre.get_archive(a,n,source)
        need(sha(raw)==PINS[n][1],"Live source archive drift: "+n)
        members=entries(raw);package=package_info(members)
        run=a.get(pre.RUN+pre.PARENT+"/services/"+n.lower(),"Read serving transport")
        traffic=run.get("trafficStatuses",[])
        need(len(traffic)==1 and traffic[0].get("percent")==100 and traffic[0].get("revision","").split("/")[-1]==row["serviceConfig"]["revision"]
             and run.get("terminalCondition",{}).get("state")=="CONDITION_SUCCEEDED" and not run.get("reconciling"),"Live traffic not converged: "+n)
        need(function_metadata(pre,a,n)==(row,source),"Live source changed during comparison")
        rows[n]=row;files[n]=members
        evidence[n]={"revision":row["serviceConfig"]["revision"],"source":source,"archiveSha256":sha(raw),"metadataSha256":canonical(row),
                     "fileCount":len(members),"memberHashesSha256":canonical({k:sha(v) for k,v in members.items()}),"package":package,
                     "serving":{"ingress":run.get("ingress"),"invokerIamDisabled":run.get("invokerIamDisabled",False)}}
        print("Verified exact live archive",n,evidence[n]["revision"],flush=True)
    candidate=candidate_root();pins=json.loads((candidate/"pins.json").read_text())
    hosts={};observed={}
    for p,h in {**pins["hosting"],NEW_HOST:None}.items():
        path="/"+p.removeprefix("public/")
        need((path in inv)==(h is not None),"Hosting rollback inventory differs: "+p)
        observed[p]={}
        for origin in ORIGINS:
            with a.session.get(origin+quote(path,safe="/")+"?competition-readonly="+os.environ["GITHUB_RUN_ID"],headers={"Cache-Control":"no-cache","Accept-Encoding":"identity"},allow_redirects=False,timeout=(10,40)) as r:
                if h is None:need(r.status_code==404,"New helper unexpectedly exists: "+p)
                else:
                    need(r.status_code==200 and sha(r.content)==h,"Live Hosting baseline drift: "+p)
                    hosts[p]=r.content
                observed[p][origin]={"status":r.status_code,"sha256":h}
    manifest=build_payload(files,hosts,out/"payload",candidate)
    need(pre.base.latest(a.get)==(release,version) and pre.base.inventory(a.get,version)==inv
         and a.get(ptr_url,"Recheck Rules pointer")["rulesetName"]==ptr
         and all(function_metadata(pre,a,n)[0]==row for n,row in rows.items()),"Live target changed during read-only audit")
    result={"status":"PASS_COMPETITION_PRODUCTION_READ_ONLY","project":PROJECT,"application":APP,"readOnly":True,"deploymentAuthorized":False,
        "stagingAcceptanceRun":52412344981,"stagingAcceptanceSha256":ACCEPT_SHA,"stagingAcceptance":accepted,
        "functions":evidence,"hostingRollback":{"release":release,"version":version,"inventorySha256":canonical(inv),"configSha256":canonical(cfg["config"]),"fileCount":len(inv)},
        "hosting":observed,"rules":{"pointer":ptr,"sha256":sha(raw_rules)},"candidate":manifest}
    (out/"receipt.json").write_text(json.dumps(result,indent=2,sort_keys=True))
    print(result["status"],flush=True)
if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[1]=="audit":audit(Path(sys.argv[2]),Path(sys.argv[3]))
    else:raise SystemExit("Unknown read-only action")
