"""Signed-in competition flow acceptance on the isolated staging project.
One exact ephemeral event, six synthetic athletes, two visitor assignments;
three authorized browser result/attendance writes only. No XP award requests.
"""
import hashlib,importlib,io,json,os,re,subprocess,sys,zipfile
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request,build_opener,HTTPRedirectHandler

ROOT=Path(__file__).resolve().parent
PROJECT="sandman-combat-staging";HOST="santa-ynez-valley";HOME="lompoc"
ORIGIN=f"https://{PROJECT}.web.app";DB=f"projects/{PROJECT}/databases/(default)"
DOCS=f"https://firestore.googleapis.com/v1/{DB}/documents"
CF=f"https://cloudfunctions.googleapis.com/v2/projects/{PROJECT}/locations/us-central1/functions/"
RULES="https://firebaserules.googleapis.com/v1/"
REPO="raulsandoval81-maker/SandmanSystem";APP="52e6126a77614abc540fd6edf46e520498b09732"
INSTALL_DIGEST="81d8b8c99a64925b7ecdad800bc09a61300c355161f09e1838efbe0c665fdc4a"
WORKFLOW=REPO+"/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
ACTION="competition-flow-1495-stage-accept"
FAILED_RUN="52406962809";FAILED_DATE="2026-12-28"
OUTSIDER_COACH="staging-outsider-coach"
SAFE_ACADEMIES={"santa-ynez-valley","lompoc","elk-grove"}
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise RuntimeError("Unexpected redirect")
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def sha(data):return hashlib.sha256(data).hexdigest()
def guard(env):
    expected={"GITHUB_REPOSITORY":REPO,"GITHUB_ACTOR":"raulsandoval81-maker","GITHUB_REF":"refs/heads/main",
      "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":WORKFLOW,
      "CONFIRM_PROJECT":PROJECT,"CONFIRM_APP":APP,"COMPETITION_PHASE":ACTION}
    need(all(env.get(k)==v for k,v in expected.items()),"Wrong synthetic competition acceptance context")
    run=env.get("GITHUB_RUN_ID","");need(re.fullmatch(r"[1-9][0-9]{5,18}",run),"Wrong fixture run ID")
    return run
def val(v):
    if v is None:return {"nullValue":None}
    if isinstance(v,bool):return {"booleanValue":v}
    if isinstance(v,int):return {"integerValue":str(v)}
    if isinstance(v,str):return {"stringValue":v}
    if isinstance(v,list):return {"arrayValue":{"values":[val(x) for x in v]}}
    if isinstance(v,dict):return {"mapValue":{"fields":{k:val(x) for k,x in v.items()}}}
    raise RuntimeError("Unexpected fixture value")
def unval(v):
    if "booleanValue" in v:return v["booleanValue"]
    if "integerValue" in v:return int(v["integerValue"])
    if "stringValue" in v:return v["stringValue"]
    if "nullValue" in v:return None
    if "timestampValue" in v:return v["timestampValue"]
    if "arrayValue" in v:return [unval(x) for x in v["arrayValue"].get("values",[])]
    if "mapValue" in v:return {k:unval(x) for k,x in v["mapValue"]["fields"].items()}
    raise RuntimeError("Unexpected synthetic record value")
def fixtures(run,coach,date=None):
    need(re.fullmatch(r"[1-9][0-9]{5,18}",run) and coach=="staging-coach-wrestling","Unexpected synthetic fixture owner")
    date=date or datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
    event="staging-comp-1495-"+run
    keys=("local","visitor","absent","noncompeted","denied","archived")
    ids={k:"F4_COMP1495_"+run+"_"+k.upper() for k in keys}
    names={k:"Competition QA "+k+" "+run for k in keys}
    ev={"synthetic":True,"acceptanceRun":run,"eventId":event,"eventType":"competition","visibility":"internal","status":"active","publicationStatus":"draft","name":"Competition QA "+run,
        "startDate":date,"endDate":date,"seasonYear":int(date[:4]),"locationName":"Synthetic venue","locationIds":[HOST],"programScopes":["wrestling"],
        "disciplineId":"wrestling","teamIds":[],"competitionFormat":"regular","timeZone":"America/Los_Angeles","timePrecision":"date","createdBy":coach}
    data={"events/"+event:ev}
    for k,id in ids.items():
        data["athletes/"+id]={"synthetic":True,"acceptanceRun":run,"uid":id,"fullName":names[k],"publicName":names[k],
            "dob":"2012-01-01","locationId":HOME if k in ("visitor","denied","archived") else HOST,"rosterStatus":"archived" if k=="archived" else "current",
            "trackBase":"F4","tier":"T0","xp":40,"disciplineIds":["wrestling"]}
    for k in ("visitor","archived"):
        id=ids[k];data["athleteCrossTrainingAssignments/"+id+"_"+HOST]={"synthetic":True,"acceptanceRun":run,
            "athleteId":id,"homeLocationId":HOME,"hostLocationId":HOST,"status":"active","disciplineIds":["wrestling"],"approvedBy":coach}
    return {"eventId":event,"host":HOST,"ids":ids,"names":names,"eventName":ev["name"]},{p:{k:val(x) for k,x in d.items()} for p,d in data.items()}
def http(token,url,data=None):
    need(url==DOCS+":commit" or url.startswith(DOCS+"/"),"Non-staging document endpoint denied")
    req=Request(url,data=None if data is None else json.dumps(data).encode(),method="GET" if data is None else "POST",
       headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
    try:
        with build_opener(NoRedirect()).open(req,timeout=45) as r:return r.status,json.load(r)
    except HTTPError as e:return e.code,{}
def get(token,p):return http(token,DOCS+"/"+p)
def create(token,records):
    need(all(get(token,p)[0]==404 for p in records),"Temporary paths not all absent")
    writes=[{"update":{"name":DB+"/documents/"+p,"fields":d},"currentDocument":{"exists":False}} for p,d in records.items()]
    need(http(token,DOCS+":commit",{"writes":writes})[0]==200,"Temporary synthetic create failed")
def receipt(path):
    raw=path.read_bytes();need(sha(raw)==INSTALL_DIGEST,"Wrong staging installation artifact")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(z.namelist()==["competition-stage-install.jsonl"],"Unexpected install receipt archive")
        last=json.loads(z.read(z.namelist()[0]).splitlines()[-1])
    need(last["stage"]=="PASS_COMPETITION_STAGING_INSTALL_ONLY" and last["project"]==PROJECT and last["application"]==APP and last["noRecordWrites"] is True and last["productionTouched"] is False and
         set(last["functions"])=={"listCompetitionEvents","upsertCompetitionEvent","xpHttp","incrementXp"},"Staging installation receipt not qualified")
    return last
def private_row(row,fixture,complete=False):
    d={k:unval(v) for k,v in row.get("fields",{}).items()}
    allowed={fixture["ids"][k] for k in ("local","visitor","noncompeted","absent")}
    bound=d.get("boundEvent",{})
    need(d.get("synthetic") is True and d.get("eventId")==fixture["eventId"] and d.get("academyId")==fixture["host"] and
         bound.get("eventId")==fixture["eventId"] and bound.get("name")==fixture["eventName"] and bound.get("locationIds")==[HOST] and
         isinstance(d.get("revision"),int) and 1<=d["revision"]<=3 and isinstance(d.get("rows"),list),"Unexpected private staging attendance result")
    rows=d["rows"];ids={x.get("athleteId") for x in rows}
    need(len(ids)==len(rows) and ids<=allowed and set(d.get("athleteIds",[]))==ids,"Unexpected attendance fixture members; no deletion")
    if complete:
        need(d["revision"]==3 and ids==allowed,"Attendance revisions/roster incomplete")
        rs={p["athleteId"]:p for p in rows}
        for k in ("local","visitor","noncompeted","absent"):
            x=rs[fixture["ids"][k]]
            expected={"local":"competed","visitor":"wrestled-win","noncompeted":"did-not-compete","absent":"unverified"}[k]
            need(x["planned"] is True and x["attendance"]==("absent" if k=="absent" else "present") and x["result"]["state"]==expected,"Fixture evidence differed")
        local=rs[fixture["ids"]["local"]]["result"]
        need(local["podium"] and local["note"]=="Synthetic local match observation","Saved match observation missing")
def same_fixture_fields(actual,expected):
    # The Firestore REST response omits the repeated values member for an
    # empty array. Only the synthetic event's intentionally empty teamIds
    # has that shape. Everything else, including field types, is exact.
    if not isinstance(actual,dict):return False
    actual=dict(actual)
    if expected.get("teamIds")=={"arrayValue":{"values":[]}} and actual.get("teamIds")=={"arrayValue":{}}:
        actual["teamIds"]={"arrayValue":{"values":[]}}
    return json.dumps(actual,sort_keys=True)==json.dumps(expected,sort_keys=True)
def cleanup(token,records,fixture,allow_attendance=True):
    deletes=[]
    for p,d in records.items():
        status,row=get(token,p)
        if status==404:continue
        need(status==200 and same_fixture_fields(row.get("fields"),d) and row.get("updateTime"),"Fixture differs; no cleanup attempted")
        deletes.append({"delete":DB+"/documents/"+p,"currentDocument":{"updateTime":row["updateTime"]}})
    path="competitionEventAttendance/"+fixture["eventId"];status,row=get(token,path)
    if status!=404:
        need(allow_attendance and status==200 and row.get("updateTime"),"Unexpected private attendance entry; no cleanup attempted")
        private_row(row,fixture);deletes.append({"delete":DB+"/documents/"+path,"currentDocument":{"updateTime":row["updateTime"]}})
    if deletes:need(http(token,DOCS+":commit",{"writes":deletes})[0]==200,"Exact cleanup failed")
    need(all(get(token,p)[0]==404 for p in (*records,path)),"Cleanup readback failed")
def outsider_expected_denial(status,row):
    # Mirror only the exact reviewed staging academy precondition. This does
    # not change authorization. Prove the fixture is a synthetic, active
    # Coach with no host assignment before accepting either denial.
    fields=row.get("fields",{})
    need(status==200 and fields.get("synthetic")==val(True),"Outsider fixture not verified synthetic")
    need(fields.get("role")==val("coach") and fields.get("status")==val("active"),"Outsider fixture not active Coach")
    locations=set()
    for key in ("locationIds","locations","locationId"):
        if key not in fields:continue
        value=unval(fields[key])
        for item in (value if isinstance(value,list) else [value]):
            need(item is None or isinstance(item,str),"Unexpected outsider location field")
            if item and item.strip():locations.add(item.strip())
    need(HOST not in locations,"Outsider fixture is authorized for host")
    # academyOptions throws failed-precondition for a non-admin unless
    # exactly one stored location exists and is in SAFE_ACADEMIES.
    if len(locations)!=1 or not locations<=SAFE_ACADEMIES:
        return (400,"FAILED_PRECONDITION")
    return (403,"PERMISSION_DENIED")
def denial_matches(response,expected):
    http_status,body=response
    return (http_status==expected[0] and isinstance(body,dict)
            and set(body)=={"error"} and isinstance(body["error"],dict)
            and body["error"].get("status")==expected[1])
def log_denial(label,response):
    status,body=response
    value=body.get("error",{}).get("status") if isinstance(body,dict) and isinstance(body.get("error"),dict) else None
    # Deliberately exclude message, request, record, claims, and response data.
    safe=value if value in ("UNAUTHENTICATED","PERMISSION_DENIED","FAILED_PRECONDITION","INVALID_ARGUMENT","NOT_FOUND","INTERNAL") else "OTHER_OR_SUCCESS"
    print(f"Staging {label} access check: HTTP {status}, {safe}",flush=True)
def clean_failed_run(token):
    # The failed attempt stopped on initial readback, before browser launch.
    # Do not accept an attendance document or any modified/mismatched fixture.
    fixture,records=fixtures(FAILED_RUN,"staging-coach-wrestling",FAILED_DATE)
    cleanup(token,records,fixture,allow_attendance=False)
    print("Exact previous failed-run staging fixture cleanup verified",flush=True)
def main(installed,output):
    run=guard(os.environ);last=receipt(installed)
    sys.path.insert(0,str(ROOT.parent/"honor-1129"))
    install=importlib.import_module("release-staging-install");pre,api,ready=install.pre,install.api,install.ready
    publisher=os.environ["COMPETITION_STAGE_PUBLISHER_TOKEN"]
    primary=ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    ready.require_permissions(publisher,ready.PROJECT_IAM,{"datastore.entities.get","datastore.entities.create","datastore.entities.delete"})
    for n,revision in last["functions"].items():
        row=api.request(primary,CF+n)
        need(row["name"]==f"projects/{PROJECT}/locations/us-central1/functions/{n}" and row["state"]=="ACTIVE" and row["serviceConfig"]["revision"]==revision,"Installed staging Function drift")
    pointer=pre.current_hosting(publisher)
    need(pointer["release"]==last["hostingRelease"] and pointer["version"]==last["hostingVersion"],"Installed stage Hosting drift")
    ptr=api.request(publisher,RULES+f"projects/{PROJECT}/releases/cloud.firestore")["rulesetName"]
    rules=api.request(publisher,RULES+ptr)["source"]["files"]
    need(len(rules)==1 and sha(rules[0]["content"].encode())=="ac2dc2ad20d61011ede1fdefc00f52837867495a0b1c32338c219b13be774c74","Stage rules changed")
    coach=json.loads(os.environ["P0_STAGING_FIXTURES"])["roles"]["coach"]["uid"]
    need(coach=="staging-coach-wrestling","Unexpected synthetic Coach identity")
    status,row=get(publisher,"staff/"+coach);fields=row.get("fields",{})
    need(status==200 and fields.get("synthetic")==val(True) and fields.get("role")==val("coach") and fields.get("status")==val("active") and
       (val(HOST) in fields.get("locationIds",{}).get("arrayValue",{}).get("values",[]) or fields.get("locationId")==val(HOST)),"Synthetic Coach scope differs")
    auth=pre.transport.sessions(publisher)
    (assigned,), (coach_token,athlete_token,outsider_token)=auth
    outsider_status,outsider_row=get(publisher,"staff/"+OUTSIDER_COACH)
    outsider_denial=outsider_expected_denial(outsider_status,outsider_row)
    fixture,records=fixtures(run,coach)
    path="competitionEventAttendance/"+fixture["eventId"]
    need(all(get(publisher,k)[0]==404 for k in (*records,path)),"Existing fixture path; no changes")
    need(run!=FAILED_RUN,"A fresh acceptance run is required")
    clean_failed_run(publisher)
    finished=False
    try:
        create(publisher,records)
        for k,d in records.items():
            status,row=get(publisher,k);need(status==200 and same_fixture_fields(row.get("fields"),d),"Temporary fixture readback differed")
        endpoint=f"https://us-central1-{PROJECT}.cloudfunctions.net/listCompetitionEvents"
        req={"data":{"scopeAction":"competition-attendance","locationId":HOST,"eventId":fixture["eventId"]}}
        headers={"Origin":ORIGIN}
        status,payload=pre.transport.call(endpoint,req,coach_token,headers)
        data=payload.get("result",payload)
        need(status==200 and data.get("ok") is True and data.get("eventId")==fixture["eventId"],"Coach attendance context unavailable")
        seen={a["athleteId"]:a for a in data["roster"] if a.get("athleteId") in fixture["ids"].values()}
        required={fixture["ids"][k] for k in ("local","visitor","absent","noncompeted")}
        need(set(seen)==required and seen[fixture["ids"]["visitor"]].get("visitor") is True,"Crossover roster did not match")
        # Capture both observed codes, never output response data. 401 is not
        # role-denial evidence for an authenticated fixture. 400 is accepted
        # only for the pre-proven invalid academy scope and exact app status.
        athlete_response=pre.transport.call(endpoint,req,athlete_token,headers)
        outsider_response=pre.transport.call(endpoint,req,outsider_token,headers)
        log_denial("athlete",athlete_response)
        log_denial("outsider Coach",outsider_response)
        need(denial_matches(athlete_response,(403,"PERMISSION_DENIED")),"Athlete denial not proven")
        need(denial_matches(outsider_response,outsider_denial),"Outsider Coach denial not proven")
        need(get(coach_token,path)[0]==403 and get(athlete_token,path)[0]==403,"Direct private client read allowed")
        env={**os.environ,"COMPETITION_FIXTURE":json.dumps(fixture)}
        subprocess.run(["node",str(ROOT/"stage_browser.mjs")],env=env,check=True,timeout=220)
        status,saved=get(publisher,path);need(status==200,"Private attendance/result record missing")
        private_row(saved,fixture,True)
        # No athlete changes, including XP, are allowed in the browser test.
        for k,d in records.items():
            status,actual=get(publisher,k);need(status==200 and same_fixture_fields(actual.get("fields"),d),"Original temporary fixture was modified")
        finished=True
    finally:
        cleanup(publisher,records,fixture)
        result={"status":"PASS_COMPETITION_STAGING_ACCEPTANCE" if finished else "STOP_NO_RETRY_COMPETITION_ACCEPTANCE_FAILED","project":PROJECT,"application":APP,"installedRun":52404822281,
          "syntheticFixtureDocuments":len(records),"cleanupVerified":True,"priorFixtureCleanupVerified":True,"priorFixtureRun":FAILED_RUN,"browserSixStep":finished,"authorizedVisitor":finished,"deniedAndArchivedExcluded":finished,"unauthorizedCoachAndAthleteDenied":finished,
          "actualResultsPersisted":finished,"xpRequests":0,"productionTouched":False}
        output.write_text(json.dumps(result,sort_keys=True)+"\n");print("Exact temporary staging cleanup verified",flush=True)
if __name__=="__main__":main(Path(sys.argv[1]),Path(sys.argv[2]))
