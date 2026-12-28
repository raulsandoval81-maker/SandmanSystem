"""Reconstruct exact staging-only #1495 candidate from two verified, read-only audit receipts."""
import hashlib, json, sys, zipfile
from pathlib import Path
import importlib.util
ROOT=Path(__file__).resolve().parent
DEFAULT_CANDIDATE=ROOT.parents[1]/"production"/"competition-attendance"
STAGE_SHA="bc06f416d0cf7df61737b55ba78310f087846a7f7c6b7402e1225d5f879d0c87"
COMP_SHA="615ba91ccbac387c3486d3a8167a8c6663cc90e5cfb96d5adf48d3cc569a4cd9"
APP="52e6126a77614abc540fd6edf46e520498b09732"
PROJECT="sandman-combat-staging"
SIX=("listCompetitionEvents","upsertCompetitionEvent","xpHttp","incrementXp","listMyCompetitionEvents","setCompetitionPublication")
TARGETS=SIX[:4]
STAFF=TARGETS[:2]
HELPERS=("competitionAudience","competitionAudienceService","competitionEligibility","competitionScope","competitionStage1Review")
def sha(raw):return hashlib.sha256(raw).hexdigest()
def need(ok,msg):
    if not ok:raise ValueError(msg)
def once(s,old,new):
    need(s.count(old)==1,"Expected single reviewed source anchor")
    return s.replace(old,new,1)
def read_artifact(path,digest):
    raw=path.read_bytes();need(sha(raw)==digest,"Audit artifact digest differs")
    with zipfile.ZipFile(path) as z:
        names=[i.filename for i in z.infolist() if not i.is_dir()]
        need(len(names)==len(set(names)) and all(not n.startswith("/") and not {"..",".",""}.intersection(n.split("/")) for n in names),"Unsafe audit ZIP")
        need(sum(i.file_size for i in z.infolist())<10_000_000,"Unexpected audit size")
        files={n:z.read(n) for n in names}
    return files,json.loads(files["receipt.json"])
def stage_source(stage,r):
    need(r["status"]=="PASS_COMPETITION_STAGING_READONLY" and r["project"]==PROJECT and r["application"]==APP and r["readOnly"] and not r["productionTouched"],"Wrong staging audit receipt")
    need(set(r["functions"])==set(SIX),"Incorrect staging Function audit scope")
    for n,f in r["functions"].items():
        need(f.get("revision") and f.get("archiveSha256") and f["package"]["emptyGcpBuild"] and f["package"]["hasLockfile"] and not f["package"]["hasSourceTree"],"Unreviewed staging package")
        for path,digest in f["modules"].items():need(sha(stage[n+"/"+path])==digest,"Staging module digest mismatch")
    for path,f in r["hosting"].items():
        if f["status"]==200:need(sha(stage["public/"+path])==f["sha256"],"Staging Hosting digest mismatch")
    need(sha(stage["active.firestore.rules"])==r["rules"]["sha256"],"Rules receipt differs")
    need(r["hosting"]["coaches/competition/linkedCompetition.js"]["status"]==404,"New Hosting file already exists")
def candidate_module(candidate,path):
    return (candidate/path).read_bytes()
def prod_helpers(files,receipt,stage_pins,n,candidate_pins):
    need(receipt["status"]=="PASS_COMPETITION_SOURCE_READ_ONLY" and receipt["readOnly"] and receipt["project"]=="sandmandashboard","Wrong competition source receipt")
    common={}
    for h in HELPERS:
        path="lib/competitions/"+h+".js"
        data=files[n+"/"+path];need(sha(data)==receipt["functions"][n]["modules"][path]==candidate_pins["functions"][n][path],"Production helper pin drift")
        need(path not in stage_pins[n]["modules"],"Staging unexpectedly already has helper")
        common[path]=data
    # Common existing dependencies must be exact proven equivalents, not replaced.
    for path in ("lib/competitions/competitionPolicy.js","lib/schedules/crossTrainingPolicy.js","lib/services/staffAuthorization.js"):
        need(stage_pins[n]["modules"][path]==receipt["functions"][n]["modules"][path]==candidate_pins["functions"][n][path],"Existing helper mismatch")
    return common
def synthetic_attendance(raw):
    s=raw.decode()
    s=once(s,'const raw=snap.data();','const raw=snap.data();\n  if(raw.synthetic!==true)fail("permission-denied","Synthetic staging event required.");')
    s=once(s,'const a=doc.data();','const a=doc.data();\n  if(a.synthetic!==true)return null;')
    s=once(s,'const a={id:doc.id,...doc.data()};const id=','const a={id:doc.id,...doc.data()};if(a.synthetic!==true)continue;const id=')
    s=once(s,'const r=snap.data();','const r=snap.data();\n  if(r.synthetic!==true)fail("permission-denied","Synthetic staging attendance required.");')
    s=once(s,'tx.set(ref,{eventId:id,academyId:academy,boundEvent:bind(event),athleteIds:rows.map','tx.set(ref,{synthetic:true,eventId:id,academyId:academy,boundEvent:bind(event),athleteIds:rows.map')
    s=once(s,'tx.set(ref,{eventId:id,academyId:academy,boundEvent:bind(event),athleteIds:[...map.keys()]','tx.set(ref,{synthetic:true,eventId:id,academyId:academy,boundEvent:bind(event),athleteIds:[...map.keys()]')
    s=once(s,'const a=athlete.data();','const a=athlete.data();\n  if(a.synthetic!==true)fail("permission-denied","Synthetic staging athlete required.");')
    return s.encode()
def synthetic_policy(raw):
    s=raw.decode()
    s=once(s,'function scope(e,athlete,id,academy,assignments,now=new Date()){','function scope(e,athlete,id,academy,assignments,now=new Date()){\n  if(e?.synthetic!==true||athlete?.synthetic!==true)return false;\n  assignments=assignments.filter(a=>a.synthetic===true);')
    s=once(s,'async function verifyAward(tx,db,request,coachUid,athlete,event){','async function verifyAward(tx,db,request,coachUid,athlete,event,syntheticActor=false){')
    s=once(s,'request.meta.competitionLinked=true;','request.meta.eventId=id;request.meta.competitionLinked=true;')
    s=once(s,'const rec=snapshot.data(), academy=rec.academyId;','const rec=snapshot.data(), academy=rec.academyId;\n  if(rec.synthetic!==true||!syntheticActor||event?.synthetic!==true||athlete.synthetic!==true)fail("permission-denied","Synthetic staging participation required.");')
    s=once(s,'if(!s.exists||!staff.isAuthorizedStaffRecord','if(!s.exists||raw.synthetic!==true||!staff.isAuthorizedStaffRecord')
    return s.encode()
def stage_staff(stage,r,prod,pr,candidate,pins):
    result={}
    for n in STAFF:
        entry="lib/competitions/"+n+".js";s=stage[n+"/"+entry].decode()
        need("requireSyntheticStaging)(req)" in s,"Synthetic staff guard missing")
        s=once(s,'const db = (0, firestore_1.getFirestore)();','const attendance=require("./competitionAttendance");\nconst db = (0, firestore_1.getFirestore)();')
        if n=="listCompetitionEvents":
            s=once(s,'    if (action !== undefined)','''    if (action === "competition-attendance" || action === "competition-history") {
        const academy = (0, competitionAcademy_1.requireCompetitionAcademy)(actor, req.data?.locationId);
        if (actor.staff.synthetic !== true) throw new https_1.HttpsError("permission-denied", "Synthetic staging staff record required.");
        return action === "competition-attendance" ? attendance.getContext(db, academy, req.data) : attendance.getHistory(db, academy, req.data);
    }
    if (action !== undefined)''')
        else:
            s=once(s,'    const auditRole = (0, competitionPolicy_1.competitionAuditRole)(owner.role);','''    if (req.data?.competitionAttendance !== undefined || req.data?.competitionResults !== undefined) {
        if (owner.staff.synthetic !== true) throw new https_1.HttpsError("permission-denied", "Synthetic staging staff record required.");
        if (req.data?.competitionAttendance !== undefined && req.data?.competitionResults !== undefined) throw new https_1.HttpsError("invalid-argument", "Separate attendance from results.");
        return db.runTransaction(async(tx) => req.data?.competitionAttendance !== undefined ? attendance.saveAttendance(tx, db, owner, academy, req.data) : attendance.saveResults(tx, db, owner, academy, req.data));
    }
    const auditRole = (0, competitionPolicy_1.competitionAuditRole)(owner.role);''')
        helpers=prod_helpers(prod,pr,r["functions"],n,pins)
        result[n]={entry:s.encode(),**helpers,
          "lib/competitions/competitionAttendance.js":synthetic_attendance(candidate_module(candidate,"competitionAttendance.js")),
          "lib/competitions/competitionParticipationPolicy.js":synthetic_policy(candidate_module(candidate,"competitionParticipationPolicy.js"))}
    return result
def stage_xp(stage,r,candidate,pins):
    result={}
    for n in TARGETS[2:]:
        entry="lib/modules/"+n+".js";engine="lib/services/authoritativeXpService.js"
        before=r["functions"][n]["modules"]
        for path in (entry,"lib/services/weekendClinicAccess.js","lib/services/staffAuthorization.js","lib/schedules/crossTrainingPolicy.js"):
            need(before[path]==pins["xp"][n][path],"Unexpected XP baseline difference: "+path)
        s=stage[n+"/"+entry].decode();e=stage[n+"/"+engine].decode()
        marker='const authoritativeXpService_1 = require("../services/authoritativeXpService");'
        s=once(s,marker,marker+'\nconst participation=require("../competitions/competitionParticipationPolicy");')
        if n=="xpHttp":
            s=once(s,'const payload = req.body?.data ?? req.body ?? {};','''const payload = req.body?.data ?? req.body ?? {};
            // Server-authenticated staging marker; never trust browser metadata.
            if (payload.meta && typeof payload.meta === "object") {
                delete payload.meta._verifiedStagingCompetitionActor;
                if (decoded.synthetic === true && /^(ARENA[/]|CHAMPIONSHIP[/]|PRESTIGE$)/i.test(String(payload.kind??"").trim())) payload.meta._verifiedStagingCompetitionActor = true;
            }
            if (participation.linkedMarker(payload) && decoded.synthetic !== true)
                throw new https_1.HttpsError("permission-denied", "Synthetic staging Coach required.");''')
            s=once(s,'if (String(payload.kind ?? "").trim().toUpperCase() !== "WEEKEND_CLINIC"\n                || payload.action','if ((String(payload.kind ?? "").trim().toUpperCase() !== "WEEKEND_CLINIC" && !participation.linkedMarker(payload))\n                || payload.action')
        else:
            s=once(s,'const payload = req.data || {};','''const payload = req.data || {};
    if (payload.meta && typeof payload.meta === "object") {
        delete payload.meta._verifiedStagingCompetitionActor;
        if (req.auth.token.synthetic === true && /^(ARENA[/]|CHAMPIONSHIP[/]|PRESTIGE$)/i.test(String(payload.kind??"").trim())) payload.meta._verifiedStagingCompetitionActor = true;
    }
    if (participation.linkedMarker(payload) && req.auth.token.synthetic !== true)
        throw new https_1.HttpsError("permission-denied", "Synthetic staging Coach required.");''')
            s=once(s,'if (kind.toUpperCase() !== "WEEKEND_CLINIC")','if (kind.toUpperCase() !== "WEEKEND_CLINIC" && !participation.linkedMarker(payload))')
        marker='const crossTrainingPolicy_1 = require("../schedules/crossTrainingPolicy");'
        e=once(e,marker,marker+'\nconst participation=require("../competitions/competitionParticipationPolicy");')
        e=once(e,'async function validateCompetitionAward(tx, db, request, coachUid, athlete) {','async function validateCompetitionAward(tx, db, request, coachUid, athlete, verifiedStagingActor) {')
        e=once(e,'const request = normalizeXpRequest(input);','const request = normalizeXpRequest(input);\n    const verifiedStagingActor = request.meta._verifiedStagingCompetitionActor === true;\n    delete request.meta._verifiedStagingCompetitionActor;')
        e=once(e,'? await validateCompetitionAward(tx, db, request, coachUid, athlete) : undefined;','? await validateCompetitionAward(tx, db, request, coachUid, athlete, verifiedStagingActor) : undefined;')
        e=once(e,'const format = event?.competitionFormat;', 'const linked = await participation.verifyAward(tx, db, request, coachUid, athlete, event, verifiedStagingActor);\n    const format = event?.competitionFormat;')
        e=once(e,'if ((0, staffAuthorization_1.normalizeStaffRole)(staff.role) !== "admin" && (locations.length','if (!linked && (0, staffAuthorization_1.normalizeStaffRole)(staff.role) !== "admin" && (locations.length')
        result[n]={entry:s.encode(),engine:e.encode(),"lib/competitions/competitionParticipationPolicy.js":synthetic_policy(candidate_module(candidate,"competitionParticipationPolicy.js"))}
        if n=="xpHttp":need(all("exports."+k in e for k in ("autoAwardStagingSpartan","autoAwardStagingHonor","autoAwardStagingIron")),"Staging XP pilot overwritten")
    return result

def stage_hosting(stage,r,candidate):
    paths=("coaches/competition-schedule/competition-schedule.js","coaches/competition/index.html","coaches/competition-schedule/index.html",
       "coaches/execution/arena-flow/index.html","coaches/tools/coaches-event-log.html","coaches/arena-xp/index.html",
       "coaches/athletes/athlete.html","coaches/execution/arena-flow/arena-flow.logic.js")
    files={"public/"+p:stage["public/"+p] for p in paths}
    staff="public/coaches/competition-schedule/competition-schedule.js"
    hub="public/coaches/competition/index.html"
    page="public/coaches/competition-schedule/index.html"
    script=files[staff].decode()
    script=once(script,"\nfunction render() {","\n"+(candidate/"attendanceEditor.js").read_text()+"\nfunction render() {")
    script=once(script,'  <a class="button secondary" href="${safe(competitionContextUrl("/coaches/execution/arena-flow/", record))}">Clipboard</a>',
                       '  ${location.pathname.startsWith("/coaches/") && record.status === "active" ? `<button class="button" data-attendance="${safe(record.eventId)}">Plan / Attendance</button>` : ""}\n  <a class="button secondary" href="${safe(competitionContextUrl("/coaches/execution/arena-flow/", record))}">Clipboard</a>')
    script=once(script,'const id = button.dataset.edit;','const id = button.dataset.edit || button.dataset.attendance;')
    script=once(script,'if (button.dataset.edit) openEditor(record);','if (button.dataset.attendance) await openAttendanceEditor(record);\n  else if (button.dataset.edit) openEditor(record);')
    script=once(script,'if (record.eventId) params.set("eventId", record.eventId);','if (record.eventId) params.set("eventId", record.eventId);\n  if(location.pathname.startsWith("/coaches/"))params.set("competitionLinked","1");')
    script=once(script,'competitionContextUrl(["dual-meet", "league-round-robin"].includes(record.competitionFormat) ? "/coaches/arena-xp/duel-arena.html" : "/coaches/arena-xp/", record)','competitionContextUrl(location.pathname.startsWith("/coaches/") ? "/coaches/arena-xp/" : ["dual-meet", "league-round-robin"].includes(record.competitionFormat) ? "/coaches/arena-xp/duel-arena.html" : "/coaches/arena-xp/", record)')
    script=once(script,'let records = [];','let records = [];\nlet reopenedAttendance = false;')
    script=once(script,'    loading = false;\n    render();\n  }\n}\n\nel("competitionForm")','''    loading = false;
    render();
    const handoff=new URLSearchParams(location.search);
    if(!reopenedAttendance&&location.pathname.startsWith("/coaches/")&&handoff.get("competitionLinked")==="1"){
      const match=records.find(r=>r.eventId===handoff.get("eventId")&&r.status==="active");
      if(match){reopenedAttendance=true;await openAttendanceEditor(match);}
    }
  }
}

el("competitionForm")''')
    result={staff:script.encode(),hub:(candidate/"competition-index.html").read_bytes(),page:once(files[page].decode(),"competition-schedule.js?v=8","competition-schedule.js?v=9").encode()}
    for path in ("public/coaches/execution/arena-flow/index.html","public/coaches/tools/coaches-event-log.html","public/coaches/arena-xp/index.html","public/coaches/athletes/athlete.html"):
        html=files[path].decode()
        if path.endswith("athlete.html"):
            html=once(html,"</main>",'<section id="linkedCompetition" hidden aria-live="polite"></section>\n</main>')
        else:
            marker='<p class="muted">Competition prep flow. Warm-up → controlled arena → hard finish.</p>' if "arena-flow" in path else '<p class="muted">Event-day control panel — call times, weigh-ins, who’s competing, and what to tell parents.</p>' if "event-log" in path else '</header>'
            html=once(html,marker,marker+'\n<section id="linkedCompetition" hidden aria-live="polite"></section>')
            if "event-log" in path or "arena-xp" in path:
                html=once(html,"</head>",'<script>if(new URLSearchParams(location.search).get("competitionLinked")==="1")document.documentElement.classList.add("linked-competition");</script><style>.linked-competition main > section:not(#linkedCompetition),.linked-competition main > .footer-actions{display:none!important}</style></head>')
        if "event-log" in path:
            html=once(html,"window.saveWeekend = async function(){","window.saveWeekend = async function(){\n      if(params.get('competitionLinked')==='1')throw Error('Use verified event results for linked competition.');")
            html=once(html,"    addAthRow();\n  </script>","    if(params.get('competitionLinked')!=='1')addAthRow();\n  </script>")
        html=once(html,"</body>",'<script type="module" src="/coaches/competition/linkedCompetition.js?v=1"></script>\n</body>')
        result[path]=html.encode()
    clipboard="public/coaches/execution/arena-flow/arena-flow.logic.js"
    result[clipboard]=once(files[clipboard].decode(),"window.savePlan = async function () {","window.savePlan = async function () {\n  if(competitionParams.get('competitionLinked')==='1'&&window.competitionFlowAuthorized!==true)throw Error('Verify the canonical event in Competition Schedule first.');").encode()
    result["public/coaches/competition/linkedCompetition.js"]=(candidate/"linkedCompetition.js").read_bytes()
    need(len(result)==9,"Wrong staging Hosting path count")
    return result
def build(stage_path,comp_path,candidate,dest,check_inventory=True):
    stage,r=read_artifact(stage_path,STAGE_SHA);prod,pr=read_artifact(comp_path,COMP_SHA)
    stage_source(stage,r)
    pins=json.loads((candidate/"pins.json").read_text())
    # Pin the merged candidate source rather than an editable branch.
    reviewed=json.loads((ROOT/"candidate-source-pins.json").read_text())
    for rel,digest in reviewed.items():need(sha((candidate/rel).read_bytes())==digest,"Merged application source changed: "+rel)
    func={**stage_staff(stage,r,prod,pr,candidate,pins),**stage_xp(stage,r,candidate,pins)}
    hosting=stage_hosting(stage,r,candidate)
    allfiles={**hosting,**{"modules/"+n+"/"+k:v for n,delta in func.items() for k,v in delta.items()}}
    hashes={k:sha(v) for k,v in sorted(allfiles.items())}
    if check_inventory:need(hashes==json.loads((ROOT/"staging-candidate-hashes.json").read_text()),"Candidate staging inventory differs")
    dest.mkdir(parents=True,exist_ok=True)
    for k,v in allfiles.items():
        path=dest/k;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(v)
    manifest={"application":APP,"project":PROJECT,"hosting":{k:sha(v) for k,v in sorted(hosting.items())},
              "functions":{n:{k:sha(v) for k,v in sorted(d.items())} for n,d in func.items()}}
    (dest/"manifest.json").write_text(json.dumps(manifest,indent=2,sort_keys=True)+"\n")
    return hashes
if __name__=="__main__":
    need(len(sys.argv) in (4,5),"Usage: build_stage.py STAGE_AUDIT COMP_AUDIT DEST [CANDIDATE_DIR]")
    build(Path(sys.argv[1]),Path(sys.argv[2]),Path(sys.argv[4]) if len(sys.argv)==5 else DEFAULT_CANDIDATE,Path(sys.argv[3]))
