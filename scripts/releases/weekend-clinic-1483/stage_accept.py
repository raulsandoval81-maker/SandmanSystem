"""Three explicitly approved temporary staging athletes; no award submission."""
import hashlib, importlib, io, json, os, re, subprocess, sys, zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler
import prepare as p
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"honor-1129"))
install=importlib.import_module("release-staging-install");pre,api,ready=install.pre,install.api,install.ready
PROJECT="sandman-combat-staging"
ORIGIN="https://sandman-combat-staging.web.app"
DB=f"projects/{PROJECT}/databases/(default)"
ROOT=f"https://firestore.googleapis.com/v1/{DB}/documents"
HOST="santa-ynez-valley"
HOME="lompoc"
INSTALL_RECEIPT="939cd5e54b04be48d00d16e833c0bee94133acdd3e9d5de08362abf22fb35cf7"
WORKFLOW="raulsandoval81-maker/SandmanSystem/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise RuntimeError("Unexpected redirect")
def guard():
    expected={"GITHUB_REPOSITORY":"raulsandoval81-maker/SandmanSystem","GITHUB_REF":"refs/heads/main",
              "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_RUN_ATTEMPT":"1",
              "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":p.APP,"CLINIC_PHASE":"weekend-clinic-1483-stage-accept"}
    p.require(all(os.environ.get(k)==v for k,v in expected.items()),"Wrong protected staging acceptance context")
    run=os.environ.get("GITHUB_RUN_ID","")
    p.require(re.fullmatch(r"[1-9][0-9]{5,18}",run),"Invalid managed fixture run")
    return run
def val(v):
    if isinstance(v,bool):return {"booleanValue":v}
    if isinstance(v,int):return {"integerValue":str(v)}
    if isinstance(v,str):return {"stringValue":v}
    if isinstance(v,list):return {"arrayValue":{"values":[val(x) for x in v]}}
    raise RuntimeError("Unexpected fixture value")
def fixtures(run,coach):
    prefix=f"staging-clinic-1483-{run}"
    records={};ids={k:prefix+"-"+k for k in ("visitor","denied","archived")}
    for k,i in ids.items():
        records[f"athletes/{i}"]={"uid":i,"publicName":"Clinic synthetic "+k,"synthetic":True,"clinicRunMarker":prefix,"locationId":HOME,
              "rosterStatus":"archived" if k=="archived" else "current","trackBase":"F4","tier":"T0","xp":40,"disciplineIds":["wrestling"]}
    for k in ("visitor","archived"):
        i=ids[k]
        records[f"athleteCrossTrainingAssignments/{i}_{HOST}"]={"athleteId":i,"homeLocationId":HOME,"hostLocationId":HOST,"status":"active","disciplineIds":["wrestling"],"approvedBy":coach,"synthetic":True,"clinicRunMarker":prefix}
    return ids,{k:{f:val(v) for f,v in fields.items()} for k,fields in records.items()}
def http(token, url, data=None):
    p.require(url==ROOT+":commit" or url.startswith(ROOT+"/"),"Non-staging document endpoint")
    req=Request(url,data=None if data is None else json.dumps(data).encode(),
                method="GET" if data is None else "POST",
                headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
    try:
        with build_opener(NoRedirect()).open(req,timeout=45) as res:return res.status,json.load(res)
    except HTTPError as e:return e.code,{}
def read(token,path): return http(token,ROOT+"/"+path)
def create(token,records):
    for path in records:p.require(read(token,path)[0]==404,"Fixture path is not absent")
    writes=[{"update":{"name":DB+"/documents/"+path,"fields":fields},"currentDocument":{"exists":False}} for path,fields in records.items()]
    status,_=http(token,ROOT+":commit",{"writes":writes});p.require(status==200,"Synthetic create failed")
def cleanup(token,records):
    deletes=[]
    for path,fields in records.items():
        status,row=read(token,path)
        if status==404:continue
        p.require(status==200 and row.get("fields")==fields and row.get("updateTime"),"Temporary record changed; no deletion attempted")
        deletes.append({"delete":DB+"/documents/"+path,"currentDocument":{"updateTime":row["updateTime"]}})
    if deletes:
        status,_=http(token,ROOT+":commit",{"writes":deletes});p.require(status==200,"Exact cleanup failed")
    p.require(all(read(token,k)[0]==404 for k in records),"Cleanup not verified")
def accepted_receipt(path):
    raw=path.read_bytes();p.require(p.sha(raw)==INSTALL_RECEIPT,"Wrong install receipt")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        p.require(z.namelist()==["clinic-stage-install.jsonl"],"Unexpected archive shape")
        rows=[json.loads(l) for l in z.read("clinic-stage-install.jsonl").splitlines()]
    last=rows[-1]
    p.require(last["stage"]=="PASS_STAGING_INSTALL_ONLY" and last["noRecordWrites"] is True and last["project"]==PROJECT
        and last["application"]==p.APP and set(last["functions"])==set(p.TARGETS),"Install receipt does not qualify")
    return last
def main(path,output):
    run=guard();receipt=accepted_receipt(path);token=os.environ["CLINIC_STAGING_PUBLISHER_TOKEN"]
    primary=ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    ready.require_permissions(token,ready.PROJECT_IAM,{"datastore.entities.get","datastore.entities.create","datastore.entities.delete"})
    for n,revision in receipt["functions"].items():
        live=api.request(primary,pre.function_url(n));p.require(live["state"]=="ACTIVE" and live["serviceConfig"]["revision"]==revision,"Installed stage Function drift")
    p.require(pre.current_hosting(token)["release"]==receipt["hostingRelease"],"Installed stage Hosting drift")
    auth=pre.transport.sessions(token)
    pre.transport.verify(auth);install.verify_xp_http(auth)
    coach_uid=json.loads(os.environ["P0_STAGING_FIXTURES"])["roles"]["coach"]["uid"]
    p.require(coach_uid=="staging-coach-wrestling","Unexpected synthetic Coach")
    status,coach=read(token,"staff/"+coach_uid)
    recorded=coach.get("fields",{})
    p.require(status==200 and recorded.get("synthetic")==val(True) and recorded.get("role")==val("coach") and recorded.get("status")==val("active") and
        (val(HOST) in recorded.get("locationIds",{}).get("arrayValue",{}).get("values",[]) or recorded.get("locationId")==val(HOST)),"Synthetic Coach host mismatch")
    ids,records=fixtures(run,coach_uid)
    # Check every exact path before committing anything; cleanup will not touch
    # records that predate this run even if their names collide.
    p.require(all(read(token,k)[0]==404 for k in records),"Temporary fixture paths already exist")
    finished=False
    try:
        create(token,records)
        for k,fields in records.items():
            status,row=read(token,k);p.require(status==200 and row.get("fields")==fields,"Synthetic fixture readback differed")
        (assigned,), (coach_token,athlete_token,outsider_token)=auth
        endpoint=f"https://us-central1-{PROJECT}.cloudfunctions.net/xpHttp"
        request={"data":{"action":"listWeekendClinicRoster","hostLocationId":HOST,"discipline":"wrestling"}}
        h={"Origin":ORIGIN}
        status,roster=pre.transport.call(endpoint,request,coach_token,h)
        p.require(status==200 and roster.get("ok") is True,"Coach clinic roster unavailable")
        matches={a["id"]:a for a in roster["athletes"] if a.get("id") in ids.values()}
        p.require(set(matches)=={ids["visitor"]} and matches[ids["visitor"]]["attendanceEligibility"]=="visitor"
            and matches[ids["visitor"]]["homeLocationId"]==HOME,"Incorrect crossover roster")
        p.require(pre.transport.call(endpoint,request,outsider_token,h)[0]==403,"Unrelated Coach was not denied")
        p.require(pre.transport.call(endpoint,request,athlete_token,h)[0]==403,"Non-Coach was not denied")
        env={**os.environ,"CLINIC_FIXTURE_IDS":json.dumps(ids)}
        subprocess.run(["node",str(HERE/"stage_browser.mjs")],env=env,check=True,timeout=120)
        finished=True
    finally:
        cleanup(token,records)
        output.write_text(json.dumps({"status":"PASS_STAGING_CLINIC_ACCEPTANCE" if finished else "STOP_NO_RETRY_ACCEPTANCE_FAILED",
            "project":PROJECT,"application":p.APP,"installedRun":52351627731,"syntheticRecords":len(records),"cleanupVerified":True,
            "realAwards":0,"approvedVisitor":finished,"unauthorizedAndArchivedExcluded":finished,"unrelatedCoachDenied":finished,
            "browser":finished,"productionTouched":False},sort_keys=True)+"\n")
        print("Exact temporary fixture cleanup verified",flush=True)
if __name__=="__main__":main(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
