import { openCompetitionAcademy } from "/assets/js/competition-staff-scope.js";
import { LOCATION_NAMES, loadPublishedLocationSchedule, normalizeScheduleDiscipline } from "/assets/js/location-schedule.js";
import { db, functions, httpsCallable } from "/assets/js/firebase-init.js";
import { requireCoach, isCoachAuthenticationError } from "/assets/js/coach-guard.js";
import { requireManagement, managementLoginUrl } from "/management/shared/guards/management-guard.js";

const callList = httpsCallable(functions, "listCompetitionEvents");
const callSave = httpsCallable(functions, "upsertCompetitionEvent");
const callPublication = httpsCallable(functions, "setCompetitionPublication");
const el = (id) => document.getElementById(id);
let records = [];
let reopenedAttendance = false;
let academyLocationId = "";
let loading = false;
let saving = false;
const pastEntry = location.pathname.startsWith("/coaches/competition-schedule/") &&
  new URLSearchParams(location.search).get("view") === "history";
let listMode = pastEntry ? "history" : "upcoming";
let publishing = false;
let offeredDisciplines = [];
const DISCIPLINE_LABELS = Object.freeze({
  wrestling: "Wrestling",
  boxing: "Boxing",
  "muay-thai": "Muay Thai",
  mma: "MMA",
  "submission-grappling": "Submission Grappling",
  "strength-honor": "Strength & Honor",
});

function updateDisciplineOptions(schedule) {
  const previous = el("disciplineFilter").value;
  const scope = new Set();
  if (schedule?.status === "published") {
    for (const row of schedule.weekly || []) {
      if (!row || String(row.provider || "").toLowerCase() === "yesc") continue;
      const normalized = normalizeScheduleDiscipline(row.discipline);
      const id = normalized === "kickboxing" ? "muay-thai" : normalized;
      if (Object.hasOwn(DISCIPLINE_LABELS, id)) scope.add(id);
    }
  }
  offeredDisciplines = Object.keys(DISCIPLINE_LABELS).filter((id) => scope.has(id));
  for (const name of ["disciplineFilter", "eventDiscipline"]) {
    const input = el(name);
    input.replaceChildren(...(offeredDisciplines.length
      ? offeredDisciplines.map((id) => new Option(DISCIPLINE_LABELS[id], id))
      : [new Option("No competition disciplines available", "")]));
    input.value = scope.has(previous) ? previous : offeredDisciplines[0] || "";
    input.disabled = !offeredDisciplines.length;
  }
}

function updateFormatOptions() {
  const format = el("competitionFormat");
  const wrestling = el("eventDiscipline").value === "wrestling";
  for (const option of format.options) {
    if (["dual-meet", "league-round-robin"].includes(option.value)) option.disabled = !wrestling;
  }
  if (!wrestling && ["dual-meet", "league-round-robin"].includes(format.value)) format.value = "regular";
}

function localCoachLoginUrl() {
  const returnUrl = window.location.pathname + window.location.search;
  return "/coaches/auth/login.html?returnUrl=" + encodeURIComponent(returnUrl);
}

if (!el("weighInAnchorTime")) {
  const label = document.createElement("label");
  label.innerHTML = 'Weigh-In / Event Anchor Time<input id="weighInAnchorTime" type="time"><small class="muted">Defaults to 6:00 AM for member countdowns.</small>';
  el("startAtField").after(label);
}
if (!el("eventTimeZone")) { const label = document.createElement("label"); label.innerHTML = 'Event timezone<input id="eventTimeZone" value="America/Los_Angeles" required>'; el("weighInAnchorTime").closest("label").after(label); }


// The canonical competition record already supports ageGroups. Coach confirms
// program audiences and exact division labels; do not infer from the title.
if (!el("ageGroups")) {
  const label = document.createElement("label");
  label.className = "wide";
  label.innerHTML = 'Age groups / eligible divisions<input id="ageGroups" maxlength="400" placeholder="Youth, 12U, 14U"><small class="muted">Enter verified program audiences (Youth, Teen, Adult) and actual event divisions, separated by commas. Leave blank if not confirmed.</small>';
  el("sanctionNote").closest("label").after(label);
}

function pacificToday(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
el("scheduleYear").value = pacificToday().slice(0, 4);
if (pastEntry) {
  el("upcomingFilter").classList.remove("active");
  el("historyFilter").classList.add("active");
  // Preserve the selected entry lane through the existing academy re-authentication routes.
  for (const link of el("competitionRetry")?.querySelectorAll("a[href]") || []) {
    const url = new URL(link.href, location.origin);
    if (url.origin !== location.origin || !url.searchParams.has("returnUrl")) continue;
    url.searchParams.set("returnUrl", "/coaches/competition-schedule/?view=history");
    link.href = url.pathname + url.search;
  }
}


function academyScope() {
  return { locationId: academyLocationId };
}

function publicationScope() {
  return {
    seasonYear: Number(el("scheduleYear").value),
    programScope: el("disciplineFilter").value,
    ...academyScope(),
  };
}

function timestampDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (Number.isFinite(value.seconds)) return new Date(value.seconds * 1000);
  const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function countdown(record) {
  const now = new Date();
  if (record.timePrecision !== "datetime") {
    const days = Math.round((Date.parse(`${record.startDate}T00:00:00Z`) - Date.parse(`${pacificToday(now)}T00:00:00Z`)) / 86400000);
    return days > 0 ? `${days} DAYS` : "TODAY / IN PROGRESS";
  }
  const target = timestampDate(record.startAt);
  if (!target || target <= now) return "TODAY / IN PROGRESS";
  const ms = target - now;
  const days = Math.floor(ms / 86400000), hours = Math.floor(ms % 86400000 / 3600000);
  if (days) return `${days} DAYS · ${hours} HOURS`;
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  return hours ? `${hours} HOURS · ${minutes % 60} MINUTES` : `${minutes} MINUTES`;
}
function staffBucket(record) {
  const today = pacificToday(), finalDate = record.endDate || record.startDate;
  if (record.status === "active" && finalDate >= today) return "upcoming";
  const daysPast = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${finalDate}T00:00:00Z`)) / 86400000);
  return daysPast <= 90 ? "history" : "hidden";
}
function safe(value) { return String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "'":"&#39;", '"':"&quot;" }[char])); }
function safeHttpUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function competitionContextUrl(path, record) {
  const params = new URLSearchParams();
  if (record.competitionFormat) params.set("format", record.competitionFormat);
  if (record.eventId) params.set("eventId", record.eventId);
  if(location.pathname.startsWith("/coaches/"))params.set("competitionLinked","1");
  if (record.name) params.set("eventName", record.name);
  if (record.startDate) params.set("eventDate", record.startDate);
  if (record.locationName) params.set("location", record.locationName);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

function audienceLabel(plan = {}) {
  const levels = {developmental:"Developmental",open:"Open",advanced:"Advanced"};
  const audiences = {eligible:"All eligible",selected:"Coach selected",elite:"Elite invitation"};
  return plan.needsReview ? "Audience needs review" : `${levels[plan.level] || "Open"} · ${audiences[plan.audience] || "All eligible"}`;
}

async function openAudienceEditor(record) {
  if (!academyLocationId || loading || saving || publishing) return;
  if (document.getElementById("competitionAudienceDialog")) return;
  const academy = academyLocationId;
  const status = el("competitionStatus");
  const dialog = document.createElement("dialog");
  dialog.id = "competitionAudienceDialog";
  dialog.style.cssText = "width:min(92vw,38rem);max-height:85dvh;overflow:auto;border:1px solid #ccc;border-radius:14px;padding:1.25rem;background:white;color:#202020";
  const title = document.createElement("h2");
  title.textContent = "Audience & competition level";
  const eventName = document.createElement("p"); eventName.textContent = record.name;
  const output = document.createElement("p"); output.setAttribute("role","status"); output.textContent = "Loading authorized roster…";
  const close = document.createElement("button"); close.type="button"; close.className="button secondary"; close.textContent="Close";
  close.onclick=()=>dialog.close();
  dialog.append(title,eventName,output,close);
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
  try {
    const result = (await callList({scopeAction:"competition-plan",locationId:academy,eventId:record.eventId})).data;
    if (!dialog.open) return;
    if (academy!==academyLocationId || !result?.ok || result.eventId!==record.eventId || !Array.isArray(result.roster)) throw new Error("Roster or event scope changed. Reopen this event.");
    const form=document.createElement("form");
    const makeSelect=(label,choices,current)=>{
      const wrap=document.createElement("label");wrap.style.display="block";wrap.style.margin="12px 0";
      const caption=document.createElement("span");caption.textContent=label;
      const field=document.createElement("select");field.style.display="block";field.style.width="100%";
      for(const [value,text] of choices)field.append(new Option(text,value));
      field.value=current;wrap.append(caption,field);form.append(wrap);return field;
    };
    const plan=result.plan||{};
    if (!Number.isSafeInteger(plan.revision)) throw new Error("Stored audience requires administrator review.");
    const level=makeSelect("Competition level",[["developmental","Developmental"],["open","Open"],["advanced","Advanced"]],plan.level||"open");
    const audience=makeSelect("Who sees this competition?",[["eligible","All eligible athletes"],["selected","Selected athletes / small group"],["elite","Elite · individual invitations"]],plan.audience||"eligible");
    const info=document.createElement("p");info.textContent="Selection is an invitation, not confirmation that an athlete qualifies. Organizer rules still apply.";form.append(info);
    const search=document.createElement("input");search.type="search";search.placeholder="Find athlete";search.setAttribute("aria-label","Find athlete");
    const roster=document.createElement("div");roster.style.cssText="max-height:235px;overflow:auto;border:1px solid #ddd;border-radius:8px;padding:10px";
    const group=document.createElement("div");group.append(search,roster);form.append(group);
    const selected=new Set(plan.selectedAthleteIds||[]);
    const rows=[];
    function addRow(athlete,stale=false){
      const row=document.createElement("label");row.style.cssText="display:block;padding:6px;border-bottom:1px solid #eee";
      const box=document.createElement("input");box.type="checkbox";box.checked=selected.has(athlete.athleteId);
      const blocked=stale||!athlete.selectable;
      box.disabled=blocked&&!box.checked;
      box.onchange=()=>{if(box.checked)selected.add(athlete.athleteId);else{selected.delete(athlete.athleteId);if(blocked)box.disabled=true;}};
      const description=document.createElement("span");
      const status=stale?"No longer on this roster":athlete.eligibility==="match"?"Division match":athlete.eligibility==="review"?"Confirm division":"Not eligible";
      description.textContent=" "+athlete.displayName+" · "+status;
      if(blocked)description.style.color="#777";
      row.append(box,description);roster.append(row);rows.push({row,filter:(athlete.displayName+" "+athlete.athleteId).toLowerCase()});
    }
    for(const athlete of result.roster)addRow(athlete);
    for(const id of selected)if(!result.roster.some(a=>a.athleteId===id))addRow({athleteId:id,displayName:id},true);
    if(!rows.length){const empty=document.createElement("p");empty.textContent="No athletes on this academy and discipline roster.";roster.append(empty);}
    search.oninput=()=>{for(const {row,filter} of rows)row.hidden=!filter.includes(search.value.trim().toLowerCase());};
    const updateSelectionVisibility=()=>{group.hidden=audience.value==="eligible";};
    audience.onchange=updateSelectionVisibility;updateSelectionVisibility();
    const save=document.createElement("button");save.type="submit";save.className="button primary";save.textContent="Save audience & level";form.append(save);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(academy!==academyLocationId || save.disabled)return;
      if(audience.value==="eligible" && plan.audience && plan.audience!=="eligible" &&
        !window.confirm("Make this competition visible to all otherwise eligible athletes? Existing individual invitations will be cleared."))return;
      save.disabled=true;close.disabled=true;output.textContent="Saving audience only…";
      try {
        const response=(await callSave({eventId:record.eventId,locationId:academy,
          competitionPlan:{level:level.value,audience:audience.value,selectedAthleteIds:audience.value==="eligible"?[]:[...selected],expectedRevision:plan.revision,expectedEvent:result.expectedEvent}})).data;
        if(!response?.ok || response.eventId!==record.eventId)throw new Error("Audience save not verified.");
        status.textContent="Audience saved. Event dates and publication were not changed.";
        dialog.close();await load();
      } catch(error){output.textContent="Save failed: "+String(error?.message||"Unknown error");save.disabled=false;close.disabled=false;}
    };
    output.textContent=plan.needsReview?"Event details changed since the previous audience selection. Review before saving.":"Choose the level and audience.";
    dialog.insertBefore(form,close);
  } catch(error){if(dialog.open)output.textContent="Unable to open audience editor: "+String(error?.message||"Unknown error");}
}

async function openAttendanceEditor(record) {
  if (!academyLocationId || loading || saving || publishing || document.getElementById("competitionAttendanceDialog")) return;
  const academy = academyLocationId;
  const dialog = document.createElement("dialog");
  dialog.id = "competitionAttendanceDialog";
  dialog.style.cssText = "width:min(92vw,42rem);max-height:85dvh;overflow:auto;border:1px solid currentColor;border-radius:14px;padding:1.25rem;background:Canvas;color:CanvasText";
  const add=(tag,text,parent=dialog)=>{const x=document.createElement(tag);if(text)x.textContent=text;parent.append(x);return x;};
  add("h2","Competition Attendance").id="competitionAttendanceTitle";
  dialog.setAttribute("aria-labelledby","competitionAttendanceTitle");
  add("p",record.name);
  const output=add("p","Loading authorized competition roster…");
  output.setAttribute("role","status");
  const close=add("button","Close");
  close.type="button";close.className="button secondary";close.onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
  try {
    const result=(await callList({scopeAction:"competition-attendance",locationId:academy,eventId:record.eventId})).data;
    if(!dialog.open)return;
    if(academy!==academyLocationId||result?.ok!==true||result.eventId!==record.eventId||!Array.isArray(result.roster)||!Array.isArray(result.rows)||!Number.isSafeInteger(result.revision))throw new Error("Roster scope changed. Reopen this event.");
    const form=document.createElement("form");
    dialog.insertBefore(form,close);
    add("p","Plan the athletes you expect, then confirm who actually attends. An invitation or attendance does not award XP.",form);
    if(result.restrictedCount)add("p",result.restrictedCount+" previously recorded athlete(s) are no longer in this roster. Their saved history is unchanged.",form);
    if(!result.canCheckIn)add("p","Actual attendance opens on the scheduled event date. You can plan now.",form);
    const search=add("input","",form);search.type="search";search.placeholder="Find athlete";search.setAttribute("aria-label","Find athlete");search.style.cssText="width:100%;margin-bottom:10px";
    const list=add("div","",form);list.style.cssText="max-height:48dvh;overflow:auto;border:1px solid GrayText;border-radius:8px;padding:10px";
    const prior=new Map(result.rows.map(r=>[r.athleteId,r])), rows=[];
    for(const athlete of result.roster){
      const row=add("fieldset","",list);row.style.cssText="margin:0 0 8px;padding:8px;min-width:0";
      add("legend",athlete.displayName+(athlete.visitor?" · Approved visitor":""),row);
      if(athlete.eligibility==="review")add("small","Organizer division needs confirmation.",row);
      const old=prior.get(athlete.athleteId)||{athleteId:athlete.athleteId,planned:false,attendance:"unconfirmed"};
      const planLabel=add("label","",row);planLabel.style.display="block";
      const planned=add("input","",planLabel);planned.type="checkbox";planned.checked=old.planned;planned.disabled=result.readOnly;
      planLabel.append(" Intended participant");
      const attendanceLabel=add("label","Attendance ",row);attendanceLabel.style.display="block";
      const actual=add("select","",attendanceLabel);
      for(const [value,label] of [["unconfirmed","Not confirmed"],["present","Present"],["absent","Absent"]])actual.append(new Option(label,value));
      actual.value=old.attendance;actual.disabled=!result.canCheckIn;
      rows.push({row,old,planned,actual,filter:(athlete.displayName+" "+athlete.athleteId).toLowerCase()});
    }
    if(!rows.length)add("p","No eligible current athletes for this academy and discipline.",list);
    search.oninput=()=>{for(const r of rows)r.row.hidden=!r.filter.includes(search.value.trim().toLowerCase());};
    const save=add("button","Save competition attendance",form);save.type="submit";save.className="button";
    save.disabled=!rows.length||result.readOnly;
    form.onsubmit=async e=>{
      e.preventDefault();if(save.disabled||academy!==academyLocationId)return;
      const changed=rows.map(r=>({athleteId:r.old.athleteId,planned:r.planned.checked,attendance:r.actual.value})).filter((x,i)=>x.planned!==rows[i].old.planned||x.attendance!==rows[i].old.attendance);
      if(!changed.length){output.textContent="No changes to save.";return;}
      save.disabled=true;close.disabled=true;output.textContent="Saving attendance only…";
      try{
        const response=(await callSave({eventId:record.eventId,locationId:academy,competitionAttendance:{expectedRevision:result.revision,expectedEvent:result.expectedEvent,rows:changed}})).data;
        if(!response?.ok||response.eventId!==record.eventId||response.revision!==result.revision+1)throw new Error("Attendance save not verified.");
        el("competitionStatus").textContent="Competition attendance saved. No XP awarded.";
        dialog.close();
      }catch(error){output.textContent="Save failed: "+String(error?.message||"Unknown error");save.disabled=false;close.disabled=false;}
    };
    output.textContent="Review the roster and save your changes.";
  }catch(error){if(dialog.open)output.textContent="Unable to open competition attendance: "+String(error?.message||"Unknown error");}
}

function render() {
  const { seasonYear, programScope, locationId } = publicationScope();
  const yearRecords = records.filter((record) => Number(record.seasonYear) === seasonYear && record.locationIds?.length === 1 && record.locationIds[0] === locationId);
  const scheduleRecords = yearRecords.filter((record) => record.programScopes?.includes(programScope) && record.status === "active");
  const locationRequired = !locationId || loading || !offeredDisciplines.includes(programScope);
  el("disciplineFilter").disabled = loading || saving || publishing || !offeredDisciplines.length;
  el("competitionAcademy").disabled = loading || saving || publishing;
  el("newEventButton").disabled = locationRequired;
  const published = scheduleRecords.length > 0 && scheduleRecords.every((record) => record.publicationStatus === "published");
  const mixed = scheduleRecords.some((record) => record.publicationStatus === "published") && !published;
  el("schedulePublicationStatus").textContent = published ? "PUBLISHED" : mixed ? "MIXED / DRAFT" : "DRAFT";
  el("schedulePublicationStatus").className = `pill ${published ? "published" : "draft"}`;
  el("schedulePublicationButton").textContent = `${published ? "Unpublish" : "Publish"} Schedule${el("scheduleYear").validity.valid ? ` (${seasonYear})` : ""}`;
  el("schedulePublicationButton").disabled = saving || publishing || locationRequired || !el("scheduleYear").validity.valid || !scheduleRecords.length;
  el("schedulePublicationButton").dataset.next = published ? "draft" : "published";
  const shown = yearRecords.filter((record) => record.disciplineId === programScope || record.programScopes?.includes(programScope)).filter((record) => staffBucket(record) === listMode);
  el("listTitle").textContent = listMode === "upcoming" ? "Upcoming" : "History";
  el("eventCount").textContent = `${shown.length} event${shown.length === 1 ? "" : "s"}`;
  el("eventList").innerHTML = shown.length ? shown.map((record) => {
    const published = record.publicationStatus === "published";
    const registrationUrl = safeHttpUrl(record.registrationUrl);
    return `<article class="event-card ${record.disciplineId === "strength-honor" ? "strength-honor" : ""}"><div><div class="actions" style="justify-content:flex-start;margin-bottom:8px"><span class="pill ${published ? "published" : "draft"}">${published ? "PUBLISHED" : "DRAFT"}</span><span class="pill">${safe(DISCIPLINE_LABELS[record.disciplineId] || record.disciplineId || "Competition")}</span>${record.sanctionCard ? `<span class="pill">${safe(record.sanctionCard)}</span>` : ""}</div><h3>${safe(record.name)}</h3>${record.stage2CompetitionPlan ? `<p>${safe(audienceLabel(record.stage2CompetitionPlan))}${record.stage2CompetitionPlan.audience === "eligible" ? "" : ` · ${record.stage2CompetitionPlan.selectedCount || 0} selected`}</p>` : ""}${record.stage1CompetitionReview ? `<p>Organization: ${safe(record.stage1CompetitionReview.organization || "Unverified")}</p><p>Divisions: ${safe((record.stage1CompetitionReview.groups || []).join(" · ") || "Not confirmed")}</p><p>${safe(record.stage1CompetitionReview.note || "")}</p>` : ""}<p><span class="countdown">${safe(countdown(record))}</span> · ${record.dateTentative ? "Tentative date: " : ""}${safe(record.startDate)}${record.endDate ? `–${safe(record.endDate)}` : ""} · ${safe(record.locationName || "Location pending")}</p>${record.sanctionNote ? `<p>Sanction note: ${safe(record.sanctionNote)}</p>` : ""}${record.registrationDeadline ? `<p>Registration deadline: ${safe(record.registrationDeadline)}</p>` : ""}${registrationUrl ? `<p><a class="button secondary" href="${safe(registrationUrl)}" target="_blank" rel="noopener noreferrer">Registration</a></p>` : ""}</div><div class="actions">
  ${location.pathname.startsWith("/coaches/") && record.status === "active" ? `<button class="button" data-attendance="${safe(record.eventId)}">Plan / Attendance</button>` : ""}
  <a class="button secondary" href="${safe(competitionContextUrl("/coaches/execution/arena-flow/", record))}">Clipboard</a>
  <a class="button secondary" href="${safe(competitionContextUrl("/coaches/tools/coaches-event-log.html", record))}">Event Log</a>
  <a class="button secondary" href="${safe(competitionContextUrl(location.pathname.startsWith("/coaches/") ? "/coaches/arena-xp/" : ["dual-meet", "league-round-robin"].includes(record.competitionFormat) ? "/coaches/arena-xp/duel-arena.html" : "/coaches/arena-xp/", record))}">Arena XP</a>
  <button class="button secondary" data-audience="${safe(record.eventId)}">Audience &amp; Level</button>
  <button class="button secondary" data-edit="${safe(record.eventId)}">Edit</button>
</div></article>`;
  }).join("") : `<p class="empty">No ${listMode} competition events in this program.</p>`;
}
function toggleTime() { const known = el("timePrecision").value === "datetime"; el("startAtField").hidden = !known; el("startAt").required = known; }
function openEditor(record = {}) {
  el("eventEditor").hidden = false; el("editorTitle").textContent = record.eventId ? "Edit Competition" : "New Competition";
  el("eventDiscipline").disabled = Boolean(record.eventId);
  el("competitionForm").querySelector('[type="submit"]').textContent =
    record.publicationStatus === "published" ? "Save Event" : "Save Draft";
  const values = { eventId:"", eventName:"", competitionFormat:"", eventDiscipline:publicationScope().programScope, seasonYear:el("scheduleYear").value || pacificToday().slice(0, 4), startDate:"", endDate:"", timePrecision:"date", weighInAnchorTime:"", eventTimeZone:"America/Los_Angeles", locationName:"", sanctionCard:"", sanctionNote:"", ageGroups:"", registrationUrl:"", registrationDeadline:"", coachNotes:"", eventStatus:"active" };
  const supportedSanctions = new Set(["USAW", "SCWAY", "AAU", "RMN", "UNKNOWN"]);
  const sanctionCard = supportedSanctions.has(String(record.sanctionCard || "").toUpperCase()) ? String(record.sanctionCard).toUpperCase() : "";
  const source = { eventId:record.eventId, eventName:record.name, competitionFormat:record.competitionFormat, eventDiscipline:record.disciplineId, seasonYear:record.seasonYear, startDate:record.startDate, endDate:record.endDate, timePrecision:record.timePrecision, weighInAnchorTime:record.weighInAnchorTime, eventTimeZone:record.timeZone, locationName:record.locationName, sanctionCard, sanctionNote:record.sanctionNote, ageGroups:Array.isArray(record.ageGroups) ? record.ageGroups.join(", ") : "", registrationUrl:record.registrationUrl, registrationDeadline:record.registrationDeadline, coachNotes:record.coachNotes, eventStatus:record.status };
  Object.entries(values).forEach(([id, fallback]) => {
    const input = el(id);
    if (input) input.value = source[id] ?? fallback;
  });
  const startAt = timestampDate(record.startAt);
  el("startAt").value = startAt
    ? new Date(startAt.getTime() - startAt.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : "";
  updateFormatOptions();
  toggleTime();
}
async function load() {
  records = ((await callList(academyScope())).data?.events || []).filter((record) =>
    record.locationIds?.length === 1 && record.locationIds[0] === academyLocationId);
  render();
}

async function selectAcademy(academy, selectOnServer = false) {
  if (saving || publishing || loading) return;
  records = [];
  el("eventEditor").hidden = true;
  const name = el("competitionAcademyName");
  name.hidden = true;
  loading = true;
  render();
  const status = el("competitionStatus");
  status.classList.remove("error");
  try {
    const scope = selectOnServer
      ? (await callList({ scopeAction: "select-system", locationId: academy })).data.scope
      : { locationId: academy };
    academyLocationId = scope.locationId;
    name.textContent = LOCATION_NAMES[academyLocationId];
    name.hidden = false;
    const [facilitySchedule] = await Promise.all([
      loadPublishedLocationSchedule(db, academyLocationId), load(),
    ]);
    updateDisciplineOptions(facilitySchedule);
    status.textContent = offeredDisciplines.length
      ? "Academy access verified. Drafts remain staff-only until Publish."
      : "No competition disciplines are tagged in this academy’s published Weekly Schedule.";
  } catch (error) {
    records = [];
    academyLocationId = "";
    updateDisciplineOptions(null);
    status.classList.add("error");
    status.textContent = `Schedule unavailable: ${error.message}`;
  } finally {
    loading = false;
    render();
    const handoff=new URLSearchParams(location.search);
    if(!reopenedAttendance&&location.pathname.startsWith("/coaches/")&&handoff.get("competitionLinked")==="1"){
      const match=records.find(r=>r.eventId===handoff.get("eventId")&&r.status==="active");
      if(match){reopenedAttendance=true;await openAttendanceEditor(match);}
    }
  }
}

el("competitionForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (saving || publishing || loading) return;
  const precision = el("timePrecision").value;
  const status = el("competitionStatus");
  const existing = records.find((record) => record.eventId === el("eventId").value);
  const seasonYear = Number(el("seasonYear").value);
  status.classList.remove("error");
  status.textContent = "Saving…";
  try {
    if (!academyLocationId) throw new Error("A single assigned academy is required.");
    if (el("eventId").value && !existing) throw new Error("Event is outside the assigned academy.");
    const disciplineId = existing?.disciplineId || el("eventDiscipline").value;
    if (!offeredDisciplines.includes(disciplineId)) throw new Error("Select a discipline offered at this academy.");
    saving = true;
    render();
    await callSave({
      ...academyScope(),
      eventId: existing?.eventId,
      name: el("eventName").value,
      competitionFormat: el("competitionFormat").value,
      disciplineId,
      programScopes: existing?.programScopes ?? [disciplineId],
      seasonYear,
      startDate: el("startDate").value,
      endDate: el("endDate").value || null,
      startAt: precision === "datetime" ? new Date(el("startAt").value).toISOString() : null,
      endAt: null,
      timePrecision: precision,
      timeZone: el("eventTimeZone").value,
      weighInAnchorTime: el("weighInAnchorTime").value || null,
      locationIds: [academyLocationId],
      locationName: el("locationName").value,
      sanctionCard: el("sanctionCard").value || null,
      sanctionNote: el("sanctionNote").value || null,
      ageGroups:el("ageGroups").value.split(",").map(value => value.trim()).filter(Boolean),
      registrationUrl: (el("registrationUrl")?.value ?? existing?.registrationUrl) || null,
      registrationDeadline: (el("registrationDeadline")?.value ?? existing?.registrationDeadline) || null,
      status: el("eventStatus").value,
      coachNotes: el("coachNotes").value,
    });
    status.textContent = "Saved. Publication state was not changed.";
    el("eventEditor").hidden = true;
    el("scheduleYear").value = seasonYear;
    el("disciplineFilter").value = disciplineId;
    await load();
  } catch (error) {
    status.textContent = `Save failed: ${error.message}`;
    status.classList.add("error");
  } finally {
    saving = false;
    render();
  }
});
el("eventList").addEventListener("click", async (event) => {
  const button = event.target.closest("button"); if (!button) return;
  const id = button.dataset.edit || button.dataset.audience || button.dataset.attendance;
  const record = records.find((item) => item.eventId === id); if (!record) return;
  if (button.dataset.attendance) await openAttendanceEditor(record);
  else if (button.dataset.audience) await openAudienceEditor(record);
  else if (button.dataset.edit) openEditor(record);
});
el("schedulePublicationButton").addEventListener("click", async () => {
  const button = el("schedulePublicationButton");
  if (button.disabled) return;
  const scope = publicationScope();
  const publicationStatus = button.dataset.next;
  const status = el("competitionStatus");
  publishing = true;
  render();
  status.classList.remove("error");
  try {
    const result = await callPublication({ ...scope, publicationStatus });
    status.textContent = `${result.data?.updatedCount || 0} ${scope.seasonYear} schedule events ${publicationStatus === "published" ? "published" : "unpublished"}.`;
    await load();
  } catch (error) {
    status.textContent = `Publication failed: ${error.message}`;
    status.classList.add("error");
  } finally {
    publishing = false;
    render();
  }
});
el("scheduleYear").addEventListener("input", () => {
  el("eventEditor").hidden = true;
  render();
});
el("newEventButton").addEventListener("click", () => { if (academyLocationId && !el("newEventButton").disabled && !loading && !saving && !publishing) openEditor(); }); el("cancelEditButton").addEventListener("click", () => { el("eventEditor").hidden = true; }); el("timePrecision").addEventListener("change", toggleTime); el("eventDiscipline").addEventListener("change", updateFormatOptions); el("disciplineFilter").addEventListener("change", () => { el("eventEditor").hidden = true; render(); });
el("upcomingFilter").addEventListener("click", () => { listMode="upcoming"; el("upcomingFilter").classList.add("active"); el("historyFilter").classList.remove("active"); render(); });
el("historyFilter").addEventListener("click", () => { listMode="history"; el("historyFilter").classList.add("active"); el("upcomingFilter").classList.remove("active"); render(); });

const managementPortal = document.body.dataset.competitionPortal === "management";

async function init() {
  const status = el("competitionStatus");
  try {
    await (managementPortal ? requireManagement() : requireCoach());
  } catch (error) {
    status.classList.add("error");
    const authentication = managementPortal ? "Management access required." : (isCoachAuthenticationError(error) ? "Coach sign-in required." : "Coach authorization required.");
    status.innerHTML = `${authentication} <a href="${managementPortal ? managementLoginUrl() : localCoachLoginUrl()}">Sign in</a>`;
    return;
  }

  try {
    const { scope, academyOptions } = await openCompetitionAcademy(callList);
    if (!scope) {
      status.textContent = "Competition is locked until you verify your academy sign-in.";
      el("competitionRetry").hidden = false;
      return;
    }
    if (academyOptions.length) {
      const selector = el("competitionAcademy");
      for (const id of academyOptions) selector.add(new Option(LOCATION_NAMES[id], id));
      selector.value = scope?.locationId || "";
      el("competitionAcademyControl").hidden = false;
      el("competitionProtected").hidden = false;
      status.textContent = "Select an authorized academy to open its competition schedule.";
      selector.addEventListener("change", async () => {
        if (selector.value) await selectAcademy(selector.value, true);
        selector.value = academyLocationId;
      });
    }
    if (scope?.locationId) {
      await selectAcademy(scope.locationId);
      if (academyLocationId) el("competitionProtected").hidden = false;
      else el("competitionRetry").hidden = false;
    }
    render();
  } catch {
    status.classList.add("error");
    status.textContent = "Competition sign-in could not be verified.";
    el("competitionRetry").hidden = false;
  }
}

await init();

