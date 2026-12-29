"""Read-only reconciliation of the interrupted #1522 release. Never deploy or retry."""
import copy, json, os, re, sys
from pathlib import Path
import production_preflight as p
import production_release as r

WORKFLOW=p.REPO+"/.github/workflows/recognition-1520-production-reconcile.yml@refs/heads/main"
PHASE="READ_ONLY_RECONCILE_RECOGNITION_1522"
FAILED_SHA="e4e5da62ab6f6e4a1433eba7e1fe6cc7f48fa2475ce6bc47ad7d7a32749d753c"
OP="projects/sandmandashboard/locations/us-central1/operations/operation-1798584025687-663cd79f326c2-8d564e2f-35ff2c86"
CANDIDATE_ZIP="407849dcb3c7c844f0912d366a3efe4238a84ce1bb0effb31ca2c1ddedaa6a99"
INACTIVE="sites/sandman-main/versions/9bd1dfedb7912b4b"
PREVIOUS="sites/sandman-main/versions/717848d6f9436bff"
need,sha,digest=p.need,p.sha,p.digest

def guard(env):
    wanted={"GITHUB_REPOSITORY":p.REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":p.PROJECT,"CONFIRM_APP":p.APP,"RECONCILE_APPROVAL":PHASE,"CONFIRM_FAILURE":FAILED_SHA}
    need(all(env.get(k)==v for k,v in wanted.items()) and re.fullmatch("[a-f0-9]{40}",env.get("GITHUB_SHA","")) and env.get("CONFIRM_HEAD")==env["GITHUB_SHA"],"Wrong read-only reconciliation context")

def failed_receipt(raw):
    need(sha(raw)==FAILED_SHA,"Wrong interrupted release artifact")
    entries=p.entries(raw)
    need(set(entries)=={"recognition-release.jsonl"},"Unexpected failure receipt contents")
    rows=[json.loads(x) for x in entries["recognition-release.jsonl"].splitlines()]
    need(all(x["project"]==p.PROJECT for x in rows),"Wrong receipt project")
    need(rows==[
        {"event":"LIVE_COMPATIBILITY_PROVED","project":p.PROJECT,"rollbackArchiveSha256":r.ARCHIVE_SHA,"candidateArchiveSha256":CANDIDATE_ZIP,"changedArchiveMembers":[p.MODULE,r.SRC]},
        {"event":"inactive-hosting-version","project":p.PROJECT,"version":INACTIVE},
        {"event":"reconcile_if_interrupted","project":p.PROJECT,"resource":p.NAME},
        {"event":"function-operation","project":p.PROJECT,"operation":OP},
        {"event":"STOP_NO_RETRY","project":p.PROJECT,"uncertainResource":"function","previousHosting":PREVIOUS,"previousRevision":r.OLD_REV,"published":None}],"Unexpected interrupted release receipt")
    return rows

def paths(a,b,prefix=""):
    """Report paths only; never expose values (which can contain secrets)."""
    if a==b:return []
    if isinstance(a,dict) and isinstance(b,dict):
        out=[]
        for k in sorted(set(a)|set(b)):
            name=prefix+"/"+k
            if k not in a or k not in b:out.append(name)
            else:out.extend(paths(a[k],b[k],name))
        return out
    if isinstance(a,list) and isinstance(b,list) and len(a)==len(b):
        return [v for i,(x,y) in enumerate(zip(a,b)) for v in paths(x,y,prefix+"/"+str(i))]
    return [prefix or "/"]

def normalize_revision(version):
    keys=("scaling","vpcAccess","timeout","serviceAccount","containers","volumes","executionEnvironment","encryptionKey","maxInstanceRequestConcurrency","serviceMesh","sessionAffinity","healthCheckDisabled","nodeSelector")
    config=copy.deepcopy({k:version.get(k) for k in keys})
    need(bool(config["containers"]),"Missing runtime container")
    for c in config["containers"]:
        need(bool(c.pop("image",None)),"Missing runtime source image")
        if isinstance(c.get("buildInfo"),dict):c["buildInfo"].pop("sourceLocation",None)
    return config

def source_comparison(old,current,manifest):
    changed=sorted(k for k in set(old)|set(current) if old.get(k)!=current.get(k))
    expected={p.MODULE:manifest["compiled"][p.MODULE],r.SRC:manifest["source"][r.SOURCE_REPO]}
    hashes={k:sha(current[k]) if k in current else None for k in sorted(expected)}
    return {"exactCandidateMemberDelta":set(old)==set(current) and changed==sorted(expected) and hashes==expected,
            "unchangedMemberCount":sum(k in current and old[k]==current[k] for k in old),
            "changedMembers":changed,"candidateMemberHashes":hashes}

def read_only(audit,stage,failure,out):
    guard(os.environ);failed_receipt(failure.read_bytes());baseline,inv,h,m=r.bundle(audit,stage)
    pre,e=p.load_helpers();api=pre.auth();reader=e.Reader(api.headers["Authorization"].removeprefix("Bearer "))
    e.verify_project(reader);out.mkdir(parents=True,exist_ok=False)
    result={"status":"RECONCILIATION_INCOMPLETE","project":p.PROJECT,"application":p.APP,"operation":OP,"cloudWrites":False,"deploymentAuthorized":False,"recordReads":False,"baselineIamPolicyAvailable":False,"baselineFullFunctionConfigurationAvailable":False,"findings":{}}
    f=result["findings"]
    def save():
        (out/"receipt.json").write_text(json.dumps(result,sort_keys=True,indent=2)+"\n")
    def check(name,fn):
        try:f[name]=fn()
        except Exception as ex:
            # Only exception type; provider response/details could contain sensitive values.
            f[name]={"unavailable":type(ex).__name__}
        save()
    try:
        operation=api.get(p.CF+OP,"Read exact interrupted Function operation")
        f["operation"]={"done":operation.get("done") is True,"hasError":bool(operation.get("error")),"targetMatches":operation.get("response",{}).get("name")==p.TARGET}
        # Read serving state even if convergence failed; do not attempt to alter it.
        row=api.get(p.CF+p.TARGET,"Read exact Recognition Function")
        service=api.get(p.RUN,"Read Recognition Cloud Run service")
        revision=row.get("serviceConfig",{}).get("revision","")
        need(re.fullmatch(r"testrecognitionqueue-[0-9]{5}-[a-z0-9]+",revision),"Unexpected revision identity")
        need(row.get("name")==p.TARGET and row.get("buildConfig",{}).get("entryPoint")==p.NAME and row.get("environment")=="GEN_2","Unexpected target")
        source=row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
        old_function=baseline["function"]
        f["function"]={"revision":revision,"state":row.get("state"),"source":source,"configurationSha256":digest(row),
                       "originalConfigurationMatches":digest(row)==old_function["configurationSha256"],
                       "runtime":row["buildConfig"].get("runtime"),"ingress":service.get("ingress"),
                       "invokerIamDisabled":service.get("invokerIamDisabled",False),
                       "ingressMatches":service.get("ingress")==old_function["ingress"],
                       "invokerFlagMatches":service.get("invokerIamDisabled",False)==old_function["invokerIamDisabled"],
                       "traffic": [{"revision":x.get("revision","").rsplit("/",1)[-1],"percent":x.get("percent")} for x in service.get("trafficStatuses",[])],
                       "allTrafficLatest":row.get("serviceConfig",{}).get("allTrafficOnLatestRevision"),"reconciling":service.get("reconciling",False)}
        save()
        def compare_revisions():
            old=api.get(p.RUN+"/revisions/"+r.OLD_REV,"Read original Cloud Run revision")
            cur=api.get(p.RUN+"/revisions/"+revision,"Read active Cloud Run revision")
            a,b=normalize_revision(old),normalize_revision(cur)
            return {"strictRuntimeMatches":a==b,"differencePaths":paths(a,b),"oldRuntimeSha256":digest(a),"newRuntimeSha256":digest(b),
                    "activeIdentityMatchesFunction":cur.get("serviceAccount")==row["serviceConfig"].get("serviceAccountEmail"),
                    "oldIdentityMatchesActive":old.get("serviceAccount")==cur.get("serviceAccount")}
        check("runtime",compare_revisions)
        def compare_source():
            old=pre.get_archive(api,p.NAME,r.SOURCE);current=pre.get_archive(api,p.NAME,source)
            need(sha(old)==r.ARCHIVE_SHA,"Old source archive mismatch")
            result=source_comparison(p.entries(old),p.entries(current),m)
            return {**result,"oldArchiveSha256":sha(old),"activeArchiveSha256":sha(current),"candidateArchiveExactlyMatches":sha(current)==CANDIDATE_ZIP}
        check("source",compare_source)
        check("currentIam",lambda:{"policySha256":[digest(x) for x in r.iam_invariants(api)],"priorFullPolicyFingerprintAvailable":False})
        def compare_inventory():
            current=p.inventory(e,reader);before=copy.deepcopy(inv);before["v2"].pop(p.TARGET);current["v2"].pop(p.TARGET)
            return {"unrelatedFunctionsMatch":current==before,"differencePaths":paths(before,current)}
        check("functionInventory",compare_inventory)
        def compare_hosting():
            active,config,files=e.hosting(reader)
            inactive=api.get(r.HOST+INACTIVE,"Read exact prepared inactive Hosting version")
            rows=reader.list(r.HOST+INACTIVE+"/files","files")
            candidate_files,_=r.hosting_overlay(h["files"],m)
            return {"activeVersion":active["version"],"activeRelease":active["release"],"unchanged":(active,config,files)==(h["metadata"],h["config"],h["files"]),
                    "inactiveVersion":inactive.get("name"),"inactiveFinalized":inactive.get("status")=="FINALIZED",
                    "inactiveExactCandidate":inactive.get("config")==h["config"] and len(rows)==len(candidate_files) and {x["path"]:x["hash"] for x in rows}==candidate_files}
        check("hosting",compare_hosting)
        check("rules",lambda:{"unchanged":e.rules(reader)[0]==baseline["rules"]})
        check("public",lambda:{"baselineAndUnauthenticatedDenialVerified":bool(p.verify_public())})
        row2=api.get(p.CF+p.TARGET,"Recheck target unchanged during read-only run")
        service2=api.get(p.RUN,"Recheck service unchanged during read-only run")
        f["stableReadback"]=row2==row and service2==service
        result["status"]="REVIEW_REQUIRED_READ_ONLY"
        save()
        print(json.dumps({"status":result["status"],"revision":revision,"findings":{k:v for k,v in f.items() if k in {"source","runtime","hosting","rules","stableReadback","operation"}}},sort_keys=True),flush=True)
    finally:save()

if __name__=="__main__":
    if len(sys.argv)==5 and sys.argv[1]=="verify":
        r.bundle(Path(sys.argv[2]),Path(sys.argv[3]));failed_receipt(Path(sys.argv[4]).read_bytes());print("Pinned recovery evidence verified")
    elif len(sys.argv)==6 and sys.argv[1]=="audit":
        read_only(*(Path(x) for x in sys.argv[2:]))
    else:raise SystemExit("Unexpected read-only reconciliation action")
