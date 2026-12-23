"""Exact production Stage 1 metadata overlays, no network operations."""
import hashlib, io, json, re, zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parent
PINS=json.loads((ROOT/"production-pins.json").read_text())
TARGETS=("listCompetitionEvents","listMyCompetitionEvents","upsertCompetitionEvent")
HELPERS=("competitionStage1Review","competitionEligibility")
def sha(data):return hashlib.sha256(data).hexdigest()
def need(ok,message):
    if not ok:raise RuntimeError(message)
def replace_once(text,old,new):
    need(text.count(old)==1,"Expected one exact live source anchor")
    return text.replace(old,new,1)

def patch_member(name,raw):
    need(name in TARGETS and sha(raw)==PINS["functions"][name]["modules"]["lib/competitions/"+name+".js"],
         "Unreviewed production entry")
    s=raw.decode("utf-8")
    marker='const db = (0, firestore_1.getFirestore)();'
    s=replace_once(s,marker,'const competitionStage1Review_1 = require("./competitionStage1Review");\n'+marker)
    if name=="listCompetitionEvents":
        s=replace_once(s,"    return { ok: true, events };",'''    const annotatedEvents = events.map(event => {
        const review = (0, competitionStage1Review_1.reviewedCompetitionMetadata)(event);
        return review ? { ...event, stage1CompetitionReview: review } : event;
    });
    return { ok: true, events: annotatedEvents };''')
    elif name=="listMyCompetitionEvents":
        s=replace_once(s,"    return { ok: true, athleteId, events };",'''    const facts = (0, competitionStage1Review_1.competitionAthleteFacts)(athlete, [...new Set([...scopes.values()].flatMap(programs => [...programs]))]);
    const annotatedEvents = events.map(event => {
        const review = (0, competitionStage1Review_1.reviewedCompetitionMetadata)(event, facts);
        return review ? { ...event, stage1CompetitionReview: review } : event;
    });
    return { ok: true, athleteId, events: annotatedEvents };''')
    else:
        marker="        tx.set(ref, {\n            ...event,"
        s=replace_once(s,marker,'''        // Existing transactional academy authorization above remains authoritative.
        // Review metadata can only be attached to the exact unchanged existing event.
        let competitionReview;
        if (req.data?.competitionReview !== undefined) {
            if (!snap.exists || academy !== "santa-ynez-valley" || existing.eventType !== "competition" ||
                !Array.isArray(existing.locationIds) || existing.locationIds.length !== 1 ||
                existing.locationIds[0] !== academy) {
                throw new https_1.HttpsError("permission-denied", "Competition review requires authorized ownership of the existing event.");
            }
            if (existing.disciplineId !== "wrestling" || existing.visibility !== "internal" ||
                event.name !== existing.name || event.startDate !== existing.startDate ||
                event.endDate !== existing.endDate || event.locationName !== existing.locationName ||
                event.seasonYear !== existing.seasonYear || event.status !== existing.status ||
                event.disciplineId !== existing.disciplineId ||
                JSON.stringify(event.programScopes) !== JSON.stringify(existing.programScopes) ||
                JSON.stringify(event.locationIds) !== JSON.stringify(existing.locationIds) ||
                JSON.stringify(event.teamIds) !== JSON.stringify(existing.teamIds || [])) {
                throw new https_1.HttpsError("failed-precondition", "Save the reviewed metadata separately without changing event identity or scope.");
            }
            try {
                competitionReview = (0, competitionStage1Review_1.normalizeCompetitionReview)(req.data.competitionReview, event);
            } catch (error) {
                throw new https_1.HttpsError("invalid-argument", error instanceof Error ? error.message : "Invalid competition review.");
            }
            // Review-only operation: replace this field, not optional event fields or audit history.
            tx.update(ref, { competitionReview });
            return { ok: true, eventId: event.eventId, status: event.status, publicationStatus };
        }
        tx.set(ref, {
            ...event,''')
    return s.encode()

def unpack(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        infos=[r for r in z.infolist() if not r.is_dir()]
        need(len(infos)<10000 and sum(r.file_size for r in infos)<100_000_000,"Unexpected production archive size")
        names=[r.filename.removeprefix("./") for r in infos]
        need(len(names)==len(set(names)) and all(not p.startswith("/") and not {"","..","."}.intersection(p.split("/")) for p in names),"Unsafe archive paths")
        return {p:z.read(r) for p,r in zip(names,infos)}

def bundle(name,raw,compiled):
    pin=PINS["functions"][name]
    need(name in TARGETS and sha(raw)==pin["archiveSHA"],"Production rollback fingerprint changed")
    files=unpack(raw); before=dict(files); pkg=json.loads(files["package.json"])
    need(pkg.get("main")=="index.cjs" and pkg.get("engines",{}).get("node")=="22" and pkg.get("scripts")=={"gcp-build":""}
         and "package-lock.json" in files and "index.cjs" in files,"Unexpected production package or build behavior")
    for path,digest in pin["modules"].items():
        need(path in files and sha(files[path])==digest,"Production source member drift")
    entry="lib/competitions/"+name+".js"
    files[entry]=patch_member(name,files[entry])
    need(sha(files[entry])==pin["candidateEntry"],"Production overlay differs from reviewed code")
    for helper in HELPERS:
        rel="lib/competitions/"+helper+".js"
        need(rel not in files,"Existing helper conflicts with new reviewed module")
        files[rel]=(Path(compiled)/rel).read_bytes()
        need(sha(files[rel])==PINS["helpers"][rel],"Reviewed compiled helper differs")
    need({k for k in set(files)|set(before) if files.get(k)!=before.get(k)}=={entry,*["lib/competitions/"+h+".js" for h in HELPERS]},"Unexpected archive overlay")
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
        for path,data in sorted(files.items()):
            z.writestr(zipfile.ZipInfo(path,(2026,12,23,0,0,0)),data,compress_type=zipfile.ZIP_DEFLATED)
    result=out.getvalue();need(unpack(result)==files,"Archive overlay bytes differ")
    return result

def hosting_assets(candidate):
    assets={}
    for path,pin in PINS["hosting"].items():
        raw=(Path(candidate)/pin["candidatePath"]).read_bytes()
        need(sha(raw)==pin["candidate"],"Unreviewed Hosting candidate")
        assets[path]=raw
    need(len(assets)==5,"Unexpected Hosting scope")
    return assets
