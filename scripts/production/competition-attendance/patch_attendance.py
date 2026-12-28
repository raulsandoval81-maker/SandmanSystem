"""Offline candidate overlay for the audited production source, never a deployer."""
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parent
PINS=json.loads((ROOT/"pins.json").read_text())
NAMES=("listCompetitionEvents","upsertCompetitionEvent")
def sha(x):return hashlib.sha256(x).hexdigest()
def need(ok,msg):
    if not ok:raise ValueError(msg)
def once(s,old,new):
    need(s.count(old)==1,"Source anchor changed")
    return s.replace(old,new,1)
def patch_functions(files):
    need(set(files)==set(NAMES),"Wrong Function set")
    result={}
    for n in NAMES:
        before=files[n]
        for path,digest in PINS["functions"][n].items():
            need(path in before and sha(before[path])==digest,"Audited module drift: "+path)
        entry="lib/competitions/"+n+".js"
        new="lib/competitions/competitionAttendance.js"
        need(new not in before and "lib/competitions/competitionParticipationPolicy.js" not in before,"Attendance module already exists")
        s=before[entry].decode()
        s=once(s,'const db = (0, firestore_1.getFirestore)();','const attendance=require("./competitionAttendance");\nconst db = (0, firestore_1.getFirestore)();')
        if n=="listCompetitionEvents":
            s=once(s,'    if (req.data?.scopeAction === "competition-plan") {','''    if (req.data?.scopeAction === "competition-attendance") {
        const academy = await (0, competitionAcademy_1.requireCompetitionAcademy)(actor, req.auth, req.data?.locationId);
        return attendance.getContext(db, academy, req.data);
    }
    if (req.data?.scopeAction === "competition-history") {
        const academy = await (0, competitionAcademy_1.requireCompetitionAcademy)(actor, req.auth, req.data?.locationId);
        return attendance.getHistory(db, academy, req.data);
    }
    if (req.data?.scopeAction === "competition-plan") {''')
        else:
            s=once(s,'        if (req.data?.competitionPlan !== undefined) {','''        if (req.data?.competitionAttendance !== undefined) {
            return attendance.saveAttendance(tx, db, owner, academy, req.data);
        }
        if (req.data?.competitionResults !== undefined) {
            return attendance.saveResults(tx, db, owner, academy, req.data);
        }
        if (req.data?.competitionPlan !== undefined) {''')
        result[n]={entry:s.encode(),new:(ROOT/"competitionAttendance.js").read_bytes(),"lib/competitions/competitionParticipationPolicy.js":(ROOT/"competitionParticipationPolicy.js").read_bytes()}
    return result
def patch_hosting(files):
    need(set(files)==set(PINS["hosting"]),"Wrong Hosting set")
    for p,h in PINS["hosting"].items():need(sha(files[p])==h,"Hosting baseline drift: "+p)
    staff="public/coaches/competition-schedule/competition-schedule.js"
    hub="public/coaches/competition/index.html"
    page="public/coaches/competition-schedule/index.html"
    script=files[staff].decode()
    script=once(script,"\nfunction render() {","\n"+(ROOT/"attendanceEditor.js").read_text()+"\nfunction render() {")
    script=once(script,'  <a class="button secondary" href="${safe(competitionContextUrl("/coaches/execution/arena-flow/", record))}">Clipboard</a>',
                       '  ${location.pathname.startsWith("/coaches/") && record.status === "active" ? `<button class="button" data-attendance="${safe(record.eventId)}">Plan / Attendance</button>` : ""}\n  <a class="button secondary" href="${safe(competitionContextUrl("/coaches/execution/arena-flow/", record))}">Clipboard</a>')
    script=once(script,'const id = button.dataset.edit || button.dataset.audience;','const id = button.dataset.edit || button.dataset.audience || button.dataset.attendance;')
    script=once(script,'if (button.dataset.audience) await openAudienceEditor(record);','if (button.dataset.attendance) await openAttendanceEditor(record);\n  else if (button.dataset.audience) await openAudienceEditor(record);')
    # Only the Coach workflow gets linked event context; the Management shared script stays on its existing routes.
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
    result={staff:script.encode(),hub:(ROOT/"competition-index.html").read_bytes(),page:once(files[page].decode(),"competition-schedule.js?v=8","competition-schedule.js?v=9").encode()}
    for path in ("public/coaches/execution/arena-flow/index.html","public/coaches/tools/coaches-event-log.html","public/coaches/arena-xp/index.html","public/coaches/athletes/athlete.html"):
        html=files[path].decode()
        if path.endswith("athlete.html"):
            html=once(html,"</main>",'<section id="linkedCompetition" hidden aria-live="polite"></section>\n</main>')
        else:
            # Put status/roster immediately before existing page sections. In linked mode Event Log and Arena hide their legacy controls before JS.
            marker = '<p class="muted">Competition prep flow. Warm-up → controlled arena → hard finish.</p>' if "arena-flow" in path else '<p class="muted">Event-day control panel — call times, weigh-ins, who’s competing, and what to tell parents.</p>' if "event-log" in path else '</header>'
            html=once(html,marker,marker+'\n<section id="linkedCompetition" hidden aria-live="polite"></section>')
            if "event-log" in path or "arena-xp" in path:
                html=once(html,"</head>",'<script>if(new URLSearchParams(location.search).get("competitionLinked")==="1")document.documentElement.classList.add("linked-competition");</script><style>.linked-competition main > section:not(#linkedCompetition),.linked-competition main > .footer-actions{display:none!important}</style></head>')
        if "event-log" in path:
            html=once(html,"window.saveWeekend = async function(){","window.saveWeekend = async function(){\n      if(params.get('competitionLinked')==='1')throw Error('Use verified event results for linked competition.');")
            html=once(html,"    addAthRow();\n  </script>","    if(params.get('competitionLinked')!=='1')addAthRow();\n  </script>")
        html=once(html,"</body>",'<script type="module" src="/coaches/competition/linkedCompetition.js?v=1"></script>\n</body>')
        result[path]=html.encode()
    clipboard="public/coaches/execution/arena-flow/arena-flow.logic.js"
    logic=files[clipboard].decode()
    logic=once(logic,"window.savePlan = async function () {","window.savePlan = async function () {\n  if(competitionParams.get('competitionLinked')==='1'&&window.competitionFlowAuthorized!==true)throw Error('Verify the canonical event in Competition Schedule first.');")
    result[clipboard]=logic.encode()
    result["public/coaches/competition/linkedCompetition.js"]=(ROOT/"linkedCompetition.js").read_bytes()
    return result

def patch_xp(files):
    names=("xpHttp","incrementXp")
    need(set(files)==set(names),"Wrong XP Function set")
    out={}
    for n in names:
        before=files[n]
        for path,digest in PINS["xp"][n].items():need(path in before and sha(before[path])==digest,"XP release source drift: "+path)
        policy="lib/competitions/competitionParticipationPolicy.js"
        need(policy not in before,"Linked policy already exists")
        entry="lib/modules/"+n+".js"; engine="lib/services/authoritativeXpService.js"
        s=before[entry].decode(); e=before[engine].decode()
        marker='const authoritativeXpService_1 = require("../services/authoritativeXpService");'
        s=once(s,marker,marker+'\nconst participation=require("../competitions/competitionParticipationPolicy");')
        if n=="xpHttp":
            s=once(s,'if (String(payload.kind ?? "").trim().toUpperCase() !== "WEEKEND_CLINIC"\n                || payload.action', 'if ((String(payload.kind ?? "").trim().toUpperCase() !== "WEEKEND_CLINIC" && !participation.linkedMarker(payload))\n                || payload.action')
        else:
            s=once(s,'if (kind.toUpperCase() !== "WEEKEND_CLINIC")','if (kind.toUpperCase() !== "WEEKEND_CLINIC" && !participation.linkedMarker(payload))')
        marker='const crossTrainingPolicy_1 = require("../schedules/crossTrainingPolicy");'
        e=once(e,marker,marker+'\nconst participation=require("../competitions/competitionParticipationPolicy");')
        e=once(e,'const format = event?.competitionFormat;', 'const linked = await participation.verifyAward(tx, db, request, coachUid, athlete, event);\n    const format = event?.competitionFormat;')
        e=once(e,'if ((0, staffAuthorization_1.normalizeStaffRole)(staff.role) !== "admin" && (locations.length','if (!linked && (0, staffAuthorization_1.normalizeStaffRole)(staff.role) !== "admin" && (locations.length')
        out[n]={entry:s.encode(),engine:e.encode(),policy:(ROOT/"competitionParticipationPolicy.js").read_bytes()}
    return out
