"""One protected staging-only event cycle. No deployment or real event writes."""
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request

import competition_stage1_parity as parity

p, m, legacy = parity.p, parity.m, parity.legacy
need = parity.need
ACTION = "competition-stage1-acceptance"
APPROVAL = "APPROVE_STAGE1_ONE_SYNTHETIC_EVENT_ONLY"
OUT = Path("competition-stage1-acceptance-receipt.json")
HOSTING = ("sites/sandman-combat-staging/channels/live/releases/1798045687580000",
           "sites/sandman-combat-staging/versions/2505e23859160f9a")
MANIFEST = "729c6bc7f7d3c62a3978f5cd47e96042f254ccbe34cfe759a6e14557d6674577"
ARCHIVES = {
    "listCompetitionEvents": ("listcompetitionevents-00002-pam","1798045557007167","afe8dedcf314e97568f296c2b93aaa4b6b14126c75930540358ffd1499fccb23"),
    "upsertCompetitionEvent": ("upsertcompetitionevent-00003-xez","1798045609618487","03949577f4e0b0fcba70f059a9944fba897cd558dd624a5cd5422a0634ee73a8"),
}
DATE = "2099-01-01"
YEAR = 2099

def guard(env):
    need(env.get("ACTION")==ACTION and env.get("CREATE_APPROVAL")==APPROVAL and not env.get("TRANSPORT_APPROVAL"),
         "Exact one-event staging approval required")
    return parity.guard({**env,"ACTION":parity.ACTION,"CREATE_APPROVAL":parity.APPROVAL})

def identity(run):
    need(re.fullmatch(r"[1-9][0-9]{0,19}",run),"Invalid event test run ID")
    name="STAGING QA DO NOT ATTEND "+run
    canonical=DATE+"-"+name.lower().replace(" ","-")
    event_id="academy-"+parity.sha(json.dumps([p.ACADEMY,YEAR,canonical],separators=(",",":")).encode())
    return event_id,name

def record(state,**changes):
    state.update(changes)
    tmp=OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(state,indent=2,sort_keys=True)+"\n")
    tmp.replace(OUT)

def baseline(token,data):
    need(p.active_hosting(token)==HOSTING and p.sha_json(parity.hosting_files(token,HOSTING[1]))==MANIFEST,
         "Staging Hosting moved since successful parity")
    result={}
    for name,(rev,gen,digest) in ARCHIVES.items():
        row=p.read_function(token,name)
        source={"bucket":"gcf-v2-sources-"+p.NUMBER+"-us-central1","object":name+"/function-source.zip","generation":gen}
        need(row["state"]=="ACTIVE" and row["serviceConfig"]["revision"]==rev
             and row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]==source,
             "Staging callable moved since successful parity: "+name)
        evidence=p.function_evidence(token,name,row,archive_verifier=lambda credential,pinned,entry: parity.sha(m.archive(credential,{"source":source,"sourceSha256":digest},row)))
        need(evidence["sourceSha256"]==digest,"Reviewed callable source changed")
        result[name]=(p.sha_json(row),parity.policy_evidence(token,row))
    result[parity.PRESERVED]=p.sha_json(m.read_baseline(token,parity.PRESERVED,data["functionBaseline"][parity.PRESERVED]))
    result[m.ENTRY]=parity.publication(token)
    return result

def event_url(event_id):
    need(re.fullmatch(r"academy-[a-f0-9]{64}",event_id),"Invalid test event target")
    return p.DOCUMENTS+"events/"+event_id

def get_event(token,event_id):
    url=event_url(event_id)
    try:
        with parity.OP.open(Request(url,headers={"Authorization":"Bearer "+token}),timeout=45) as response:
            return json.load(response)
    except HTTPError as e:
        if e.code==404:return None
        raise p.Blocked("Read test event HTTP "+str(e.code)) from None
    except (URLError,OSError):
        raise p.Blocked("Read test event failed") from None

def owned(doc,event_id,name,coach,manager):
    need(isinstance(doc,dict) and doc.get("name")=="projects/"+p.PROJECT+"/databases/(default)/documents/events/"+event_id
         and isinstance(doc.get("updateTime"),str),"Test event identity unverified")
    f={k:p.firestore_value(v) for k,v in doc.get("fields",{}).items()}
    need(f.get("eventId")==event_id and f.get("name")==name and f.get("synthetic") is True
         and f.get("locationIds")==[p.ACADEMY] and f.get("eventType")=="competition"
         and f.get("visibility")=="internal" and f.get("startDate")==DATE and str(f.get("seasonYear"))==str(YEAR)
         and f.get("disciplineId")=="wrestling" and f.get("programScopes")==["wrestling"]
         and f.get("competitionFormat")=="dual-meet" and f.get("createdBy")==coach
         and f.get("updatedBy") in {coach,manager} and f.get("publicationStatus") in ("draft","published"),
         "Test event ownership or scope not verified; no deletion")
    return f

def delete_owned(token,doc,event_id,name,coach,manager):
    owned(doc,event_id,name,coach,manager)
    url=event_url(event_id)+"?"+urlencode({"currentDocument.updateTime":doc["updateTime"]})
    try:
        with parity.OP.open(Request(url,method="DELETE",headers={"Authorization":"Bearer "+token}),timeout=45) as response:
            need(response.status==200,"Conditional test deletion unverified")
    except HTTPError as e:
        raise p.Blocked("Conditional test deletion HTTP "+str(e.code)) from None
    except (URLError,OSError):
        raise p.Blocked("Conditional test deletion uncertain; inspect receipt") from None

def matching(result,event_id):
    need(result.get("ok") is True and isinstance(result.get("events"),list),"Schedule read failed")
    return [e for e in result["events"] if e.get("eventId")==event_id]

def views(creds,athlete,event_id,status):
    for role in ("coach","management"):
        result=parity.call_entry("listCompetitionEvents",creds[role],{"locationId":p.ACADEMY,"disciplineId":"wrestling"})
        rows=matching(result,event_id)
        need(len(rows)==(0 if status is None else 1),"Unexpected staff test visibility")
        if status is not None:need(rows[0].get("publicationStatus")==status and rows[0].get("synthetic") is True,"Staff test status mismatch")
    result=parity.call_entry(parity.PRESERVED,creds["parent"],{"athleteId":athlete})
    need(result.get("athleteId")==athlete,"Wrong guardian athlete")
    rows=matching(result,event_id)
    need(len(rows)==(1 if status=="published" else 0),"Unexpected Parent test visibility")
    if rows:need(rows[0].get("publicationStatus")=="published","Parent test event not published")

def publication(creds,role,event_id,status):
    need(role in ("management","coach") and status in ("published","draft"),"Invalid test publication")
    out=parity.call_entry(m.ENTRY,creds[role],{"eventId":event_id,"locationId":p.ACADEMY,"publicationStatus":status})
    need(out.get("ok") is True and out.get("eventId")==event_id and out.get("publicationStatus")==status
         and out.get("updatedCount")==1,"Test publication outcome unverified")

def cycle(token,state,creds,athlete,coach,manager,event_id,name):
    need(get_event(token,event_id) is None,"Test event already exists; do not touch")
    views(creds,athlete,event_id,None)
    checks={}
    create_confirmed=False
    create_denied=False
    record(state,phase="create-request",eventId=event_id)
    try:
        payload={"name":name,"seasonYear":YEAR,"startDate":DATE,"timePrecision":"date","disciplineId":"wrestling",
                 "programScopes":["wrestling"],"locationId":p.ACADEMY,"locationIds":[p.ACADEMY],"competitionFormat":"dual-meet",
                 "locationName":"SYNTHETIC QA ONLY","status":"active","publicationStatus":"draft","createOnly":True}
        try:
            out=parity.call_entry(p.SAVE,creds["coach"],payload)
        except p.Blocked as exc:
            create_denied=bool(re.search(r"HTTP (400|401|403|404|409)$",str(exc)))
            raise
        need(out.get("ok") is True and out.get("eventId")==event_id and out.get("publicationStatus")=="draft","Draft create outcome unverified")
        create_confirmed=True
        need(owned(get_event(token,event_id),event_id,name,coach,manager)["publicationStatus"]=="draft","Draft not saved")
        views(creds,athlete,event_id,"draft")
        checks["draft"]="Coach saved; both staff see it; Parent cannot"
        record(state,phase="publish-request",checks=checks)
        publication(creds,"management",event_id,"published")
        need(owned(get_event(token,event_id),event_id,name,coach,manager)["publicationStatus"]=="published","Publication not saved")
        views(creds,athlete,event_id,"published")
        checks["published"]="Management published; Parent sees exact test event"
        record(state,phase="unpublish-request",checks=checks)
        publication(creds,"coach",event_id,"draft")
        need(owned(get_event(token,event_id),event_id,name,coach,manager)["publicationStatus"]=="draft","Unpublication not saved")
        views(creds,athlete,event_id,"draft")
        checks["unpublished"]="Coach unpublished; Parent no longer sees it"
    finally:
        # A timeout can precede a server commit. Never repeat the create.
        if not create_confirmed and not create_denied:time.sleep(65)
        record(state,phase="cleanup-check",checks=checks)
        doc=get_event(token,event_id)
        if doc is not None:
            need(not create_denied,"Create was denied; existing record will not be deleted")
            record(state,phase="conditional-delete-request")
            delete_owned(token,doc,event_id,name,coach,manager)
        need(get_event(token,event_id) is None,"Test event still exists")
        record(state,phase="cleanup-verified",cleanup="exact test event absent")
    views(creds,athlete,event_id,None)
    checks["cleanup"]="Exact event absent from store, Coach, Management and Parent"
    return checks

def run(env):
    data=guard(env)
    token=env.get("STAGING_TOKEN")
    need(bool(token),"Protected staging token required")
    event_id,name=identity(env["GITHUB_RUN_ID"])
    state={"status":"STOP_NO_RETRY","phase":"read-only-preflight","runId":env["GITHUB_RUN_ID"],"project":p.PROJECT,"eventId":event_id,"priorParityRun":"51389441795"}
    record(state)
    pins=baseline(token,data)
    creds,athlete=parity.fixtures(env,token)
    parity.signed_checks(creds,athlete)
    roles,_,_=p.fixture_inputs(env)
    coach,manager=roles["coach"]["uid"],roles["management"]["uid"]
    need(coach!=manager,"Test actors must be distinct")
    permissions=["datastore.entities.get","datastore.entities.delete"]
    result=p.read_json("Check staging cleanup permission","https://cloudresourcemanager.googleapis.com/v1/projects/"+p.PROJECT+":testIamPermissions",token,{"permissions":permissions})
    need(set(permissions)<=set(result.get("permissions",[])),"Staging cleanup permission not verified; no event created")
    checks=cycle(token,state,creds,athlete,coach,manager,event_id,name)
    need(baseline(token,data)==pins,"Staging scheduler drifted during test")
    record(state,status="PASS_STAGE1_SYNTHETIC_EVENT_CYCLE",phase="verified",checks=checks,realEventWrites=0)
    print(state["status"])

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--guard-only"]:guard(os.environ)
        else:
            need(not sys.argv[1:],"Unexpected test arguments")
            run(os.environ)
    except Exception as exc:
        print("STOP_NO_RETRY",str(exc) if isinstance(exc,p.Blocked) else type(exc).__name__,file=sys.stderr)
        sys.exit(1)
