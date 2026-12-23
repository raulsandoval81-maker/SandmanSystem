"""Offline reconciliation against the exact Stage 1 production module bytes.
No network, cloud or database access. Never wholesale-replace staff callables.
"""
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parent
PINS=json.loads((ROOT/"stage2-pins.json").read_text())
NAMES=("listCompetitionEvents","listMyCompetitionEvents","upsertCompetitionEvent")
def sha(raw):return hashlib.sha256(raw).hexdigest()
def need(ok,msg):
    if not ok:raise ValueError(msg)
def once(s,old,new):
    need(s.count(old)==1,"Stage 1 source anchor mismatch")
    return s.replace(old,new,1)

def patch_sources(sources):
    need(set(sources)==set(NAMES) and all(sha(raw)==PINS["stage1Modules"][name] for name,raw in sources.items()),"Stage 1 production code drift")
    member=sources["listMyCompetitionEvents"].decode()
    start=member.index("const clean = (value)")
    end=member.index("exports.listMyCompetitionEvents = (0, https_1.onCall)")
    existing_scope=member[start:end]
    need("function competitionScopes(" in existing_scope and "classifyPracticeAthleteEligibility" in existing_scope,"Existing scope helper moved")
    # Move (not reimplement) the exact production scope helper and event team/
    # academy/discipline checks into one reusable module.
    start_match=member.index("        const discipline = disciplineKey(event.disciplineId);",end)
    end_match=member.index("    }).sort((a, b)",start_match)
    existing_match=member[start_match:end_match]
    teams_line='    const teams = new Set(list(athlete.teamIds).concat(list(athlete.teams), clean(athlete.teamId)).filter(Boolean));'
    scope='"use strict";\nconst crossTrainingPolicy_1 = require("../schedules/crossTrainingPolicy");\nconst competitionPolicy_1 = require("./competitionPolicy");\n'+existing_scope
    scope+='function athleteTeams(athlete) {\n'+teams_line.replace("const teams = ","return ")+'\n}\n'
    scope+='function eventMatchesScopes(event, scopes, teams) {\n'+existing_match+'}\nmodule.exports={clean,list,competitionScopes,athleteTeams,eventMatchesScopes};\n'
    member=once(member,existing_scope,'const {clean,list,competitionScopes,athleteTeams,eventMatchesScopes}=require("./competitionScope");\nconst competitionAudience_1=require("./competitionAudienceService");\n')
    member=once(member,teams_line,'    const teams = athleteTeams(athlete);')
    member=once(member,existing_match,'        return eventMatchesScopes(event, scopes, teams);\n')
    member=once(member,"    return { ok: true, athleteId, events: annotatedEvents };","    return { ok: true, athleteId, events: await competitionAudience_1.memberEvents(db, annotatedEvents, athleteId) };")
    staff=sources["listCompetitionEvents"].decode()
    staff=once(staff,"const db = (0, firestore_1.getFirestore)();",'const competitionAudience_1=require("./competitionAudienceService");\nconst db = (0, firestore_1.getFirestore)();')
    staff=once(staff,"    if (req.data?.scopeAction !== undefined) {",'''    if (req.data?.scopeAction === "competition-plan") {
        const academy = await (0, competitionAcademy_1.requireCompetitionAcademy)(actor, req.auth, req.data?.locationId);
        return competitionAudience_1.getContext(db, academy, req.data?.eventId);
    }
    if (req.data?.scopeAction !== undefined) {''')
    staff=once(staff,"    return { ok: true, events: annotatedEvents };","    return { ok: true, events: await competitionAudience_1.staffEvents(db, annotatedEvents) };")
    save=sources["upsertCompetitionEvent"].decode()
    save=once(save,"const db = (0, firestore_1.getFirestore)();",'const competitionAudience_1=require("./competitionAudienceService");\nconst db = (0, firestore_1.getFirestore)();')
    save=once(save,"        let event;",'''        // The existing active-staff, academy and transaction guards have already run.
        // Audience-only saves never use the normal event edit path.
        if (req.data?.competitionPlan !== undefined) {
            return competitionAudience_1.savePlan(tx, db, owner, academy, req.data);
        }
        let event;''')
    return {"listCompetitionEvents":staff.encode(),"listMyCompetitionEvents":member.encode(),"upsertCompetitionEvent":save.encode(),"competitionScope":scope.encode()}

def patch_archive_members(sources,cross_training):
    # Caller obtains the exact existing family archive, not an older main copy.
    need(sha(cross_training)==PINS["crossTrainingPolicySHA256"],"Live shared scope module changed")
    members=patch_sources(sources)
    common={f"lib/competitions/{k}.js":members[k] for k in ("competitionScope",)}
    common.update({f"lib/competitions/{k}.js":(ROOT/(k+".js")).read_bytes() for k in ("competitionAudience","competitionAudienceService")})
    output={}
    for name in NAMES:
        output[name]={**common,f"lib/competitions/{name}.js":members[name]}
        if name!="listMyCompetitionEvents":
            # These two staff archives do not currently contain this shared
            # module. Copy the exact existing member archive dependency.
            output[name]["lib/schedules/crossTrainingPolicy.js"]=cross_training
    return output

def patch_hosting(staff_raw,member_raw):
    need(sha(staff_raw)==PINS["staffHostingSHA256"] and sha(member_raw)==PINS["memberHostingSHA256"],"Existing schedule Hosting code drift")
    staff=staff_raw.decode();member=member_raw.decode()
    staff=once(staff,"function render() {",(ROOT/"audienceEditor.js").read_text()+"\nfunction render() {")
    staff=once(staff,'<h3>${safe(record.name)}</h3>','<h3>${safe(record.name)}</h3>${record.stage2CompetitionPlan ? `<p>${safe(audienceLabel(record.stage2CompetitionPlan))}${record.stage2CompetitionPlan.audience === "eligible" ? "" : ` · ${record.stage2CompetitionPlan.selectedCount || 0} selected`}</p>` : ""}')
    staff=once(staff,'  <button class="button secondary" data-edit="${safe(record.eventId)}">Edit</button>','  <button class="button secondary" data-audience="${safe(record.eventId)}">Audience &amp; Level</button>\n  <button class="button secondary" data-edit="${safe(record.eventId)}">Edit</button>')
    staff=once(staff,'  const id = button.dataset.edit;','  const id = button.dataset.edit || button.dataset.audience;')
    staff=once(staff,'  if (button.dataset.edit) openEditor(record);','  if (button.dataset.audience) await openAudienceEditor(record);\n  else if (button.dataset.edit) openEditor(record);')
    marker='  const review = event.stage1CompetitionReview;\n  if (review) {'
    member=once(member,marker,'''  const plan = event.stage2CompetitionPlan;
  if (plan) {
    const label = document.createElement("p");
    label.className = "parent-competition-eligibility";
    const level = {developmental:"Developmental",open:"Open",advanced:"Advanced"}[plan.level] || "";
    const invitation = plan.invited ? (plan.audience === "elite" ? "Elite invitation" : "Coach-selected invitation") : "";
    label.textContent = [level, invitation].filter(Boolean).join(" · ");
    if (label.textContent) (card.querySelector(".member-competition-main") || card).append(label);
  }
  const review = event.stage1CompetitionReview;
  if (review) {''')
    return {"public/coaches/competition-schedule/competition-schedule.js":staff.encode(),"public/assets/js/competition-events.js":member.encode()}

def unpack(raw):
    import io,zipfile
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=[i for i in z.infolist() if not i.is_dir()]
        names=[i.filename.removeprefix("./") for i in infos]
        need(len(names)==len(set(names)) and sum(i.file_size for i in infos)<=100_000_000
             and all(not p.startswith("/") and not {"","..","."}.intersection(p.split("/")) for p in names),"Unsafe Function archive")
        return {p:z.read(i) for p,i in zip(names,infos)}

def build_archives(archives):
    """Future protected installer can use this; only exact Stage 1 bytes accepted."""
    import io,zipfile
    need(set(archives)==set(NAMES) and all(sha(v)==PINS["stage1Archives"][n] for n,v in archives.items()),"Production archive drift")
    before={n:unpack(archives[n]) for n in NAMES}
    for n,files in before.items():
        pkg=json.loads(files["package.json"])
        need(pkg.get("main")=="index.cjs" and pkg.get("engines",{}).get("node")=="22" and pkg.get("scripts")=={"gcp-build":""} and "package-lock.json" in files,"Unreviewed build configuration")
        for path,digest in PINS["stage1SharedHelpers"].items():
            need(path in files and sha(files[path])==digest,"Stage 1 review helper drifted")
    sources={n:before[n]["lib/competitions/"+n+".js"] for n in NAMES}
    cross=before["listMyCompetitionEvents"]["lib/schedules/crossTrainingPolicy.js"]
    delta=patch_archive_members(sources,cross)
    result={}
    for n in NAMES:
        original=before[n];files=dict(original)
        for path,raw in delta[n].items():
            if path=="lib/competitions/"+n+".js":
                need(path in original,"Missing existing Function entry")
            else:need(path not in original,"Unexpected pre-existing new module")
            if path.startswith("lib/competitions/"):need(sha(raw)==PINS["candidateModules"][Path(path).stem],"Unreviewed candidate module")
            files[path]=raw
        need({p for p in set(original)|set(files) if original.get(p)!=files.get(p)}==set(delta[n]),"Unreviewed archive overlay")
        out=io.BytesIO()
        with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
            for path,data in sorted(files.items()):z.writestr(zipfile.ZipInfo(path,(2026,12,23,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
        result[n]=out.getvalue();need(unpack(result[n])==files,"Bundle integrity mismatch")
    return result
