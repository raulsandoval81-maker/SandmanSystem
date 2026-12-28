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
        need(new not in before,"Attendance module already exists")
        s=before[entry].decode()
        s=once(s,'const db = (0, firestore_1.getFirestore)();','const attendance=require("./competitionAttendance");\nconst db = (0, firestore_1.getFirestore)();')
        if n=="listCompetitionEvents":
            s=once(s,'    if (req.data?.scopeAction === "competition-plan") {','''    if (req.data?.scopeAction === "competition-attendance") {
        const academy = await (0, competitionAcademy_1.requireCompetitionAcademy)(actor, req.auth, req.data?.locationId);
        return attendance.getContext(db, academy, req.data);
    }
    if (req.data?.scopeAction === "competition-plan") {''')
        else:
            s=once(s,'        if (req.data?.competitionPlan !== undefined) {','''        if (req.data?.competitionAttendance !== undefined) {
            return attendance.saveAttendance(tx, db, owner, academy, req.data);
        }
        if (req.data?.competitionPlan !== undefined) {''')
        result[n]={entry:s.encode(),new:(ROOT/"competitionAttendance.js").read_bytes()}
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
    return {staff:script.encode(),hub:(ROOT/"competition-index.html").read_bytes(),page:once(files[page].decode(),"competition-schedule.js?v=8","competition-schedule.js?v=9").encode()}
