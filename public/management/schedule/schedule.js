import { auth, db, doc, getDoc, serverTimestamp, setDoc } from "/assets/js/firebase-init.js";
import { managementLoginUrl, requireManagement } from "/management/shared/guards/management-guard.js";
import { LOCATION_NAMES, LOCATION_SCHEDULE_DRAFTS, LOCATION_SCHEDULES, SANTA_YNEZ_VALLEY_SCHEDULE_SEED, normalizeLocationId, normalizeSchedule, scheduleCategoryLabel, scheduleProviderLabel } from "/assets/js/location-schedule.js";
import { academyNoticeExpiry } from "/assets/js/schedule-notice-date.js";
import { resolveLocationScheduleLiveState } from "/assets/js/location-schedule-live-state.js";

const managerIdentity = document.getElementById("managerIdentity");
const locationSelect = document.getElementById("scheduleLocation");
const locationName = document.getElementById("scheduleLocationName");
const locationStatus = document.getElementById("scheduleLocationStatus");
const rowsEl = document.getElementById("scheduleRows");
const tableWrap = document.getElementById("scheduleTableWrap");
const emptyState = document.getElementById("scheduleEmptyState");
const message = document.getElementById("scheduleMessage");
const filterButtons = [...document.querySelectorAll("[data-filter]")];
const viewButtons = [...document.querySelectorAll("[data-view]")];
const viewLabel = document.getElementById("scheduleViewLabel");
const viewSummary = document.getElementById("scheduleViewSummary");

let context = null;
let activeFilter = "all";
let activeView = "weekly";
let current = normalizeSchedule({}, "santa-ynez-valley");

const clean = (value) => String(value ?? "").trim();
const esc = (value) => clean(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const clone = (value) => JSON.parse(JSON.stringify(value));

function permittedLocations(access) {
  if (access.isSystemAdmin) return Object.keys(LOCATION_NAMES);
  return (access.scope?.locationIds || []).map(normalizeLocationId).filter(Boolean);
}

function render() {
  locationName.textContent = current.locationName;
  locationStatus.textContent = current.status === "published" ? "Published copy loaded" : current.weekly.length ? "Draft" : "Unpublished";
  const liveState = resolveLocationScheduleLiveState(current.weekly, new Date(), current.timezone);
  const sourceRows = activeView === "daily"
    ? current.weekly.filter((row) => String(row.day || "").toLowerCase().includes(liveState.day.toLowerCase())).sort((a, b) => String(a.start || "").localeCompare(String(b.start || "")))
    : current.weekly;
  const rows = sourceRows.map((row) => ({ row, index: current.weekly.indexOf(row) })).filter(({ row }) => activeFilter === "all" || (row.category || row.type) === activeFilter);
  viewLabel.textContent = activeView === "daily" ? "Daily Schedule" : "Weekly Schedule";
  viewSummary.textContent = activeView === "daily" ? (liveState.state === "active" ? `Active now: ${liveState.row.title}` : liveState.state === "next" ? `Next: ${liveState.row.title} in ${liveState.minutesUntil} min` : liveState.state === "complete" ? "Today complete" : "No sessions today") : "Recurring Monday–Sunday view";
  emptyState.hidden = current.weekly.length > 0;
  tableWrap.hidden = current.weekly.length === 0;
  rowsEl.innerHTML = rows.map(({ row, index }) => `<tr><td>${esc(row.day)}</td><td><span class="schedule-class-name">${esc(row.title || row.name)}</span><br><small>${esc(row.details || "")}</small></td><td><span class="schedule-type schedule-type--${esc(row.category || row.type)}">${esc(scheduleCategoryLabel(row))}</span></td><td><span class="schedule-provider schedule-provider--${esc(row.provider)}">${esc(scheduleProviderLabel(row))}</span></td><td>${esc(row.label || row.time)}</td><td>${esc(row.instructor)}</td><td><div class="schedule-actions"><button class="schedule-action-btn" type="button" data-edit="${index}">Edit</button><button class="schedule-action-btn" type="button" data-remove="${index}">Remove</button></div></td></tr>`).join("");
  if (current.weekly.length && !rows.length) rowsEl.innerHTML = `<tr><td colspan="7">No ${activeFilter === "all" ? "scheduled" : esc(activeFilter)} classes in this view.</td></tr>`;
}

function promptText(en, es) {
  return document.documentElement.dataset.managementLanguage === "es" ? es : en;
}

function promptRow(existing = {}) {
  const title = prompt(promptText("Class name", "Nombre de la clase"), existing.title || existing.name || "");
  if (title === null) return null;
  const day = prompt(promptText("Day or days", "Día o días (en inglés)"), existing.day || "");
  if (day === null) return null;
  const label = prompt(promptText("Display time", "Horario que se mostrará"), existing.label || existing.time || "");
  if (label === null) return null;
  const startTime = clean(prompt(promptText("Start time (24-hour HH:MM)", "Hora de inicio (HH:MM, 24 horas)"), existing.start || ""));
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) throw new Error("Start time must use 24-hour HH:MM format.");
  const endTime = clean(prompt(promptText("End time (24-hour HH:MM)", "Hora de finalización (HH:MM, 24 horas)"), existing.end || ""));
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) throw new Error("End time must use 24-hour HH:MM format.");
  if (endTime <= startTime) throw new Error("End time must be later than start time.");
  const category = clean(prompt(promptText("Category: combat or fitness", "Categoría: escriba combat o fitness"), existing.category || existing.type || "combat")).toLowerCase();
  if (!["combat", "fitness"].includes(category)) throw new Error("Category must be combat or fitness.");
  const provider = clean(prompt(promptText("Provider: sandman or yesc", "Proveedor: escriba sandman o yesc"), existing.provider || "sandman")).toLowerCase();
  if (!["sandman", "yesc"].includes(provider)) throw new Error("Provider must be sandman or yesc.");
  return { ...existing, title: clean(title), day: clean(day), label: clean(label), start: startTime, end: endTime, category, provider, instructor: clean(prompt(promptText("Instructor", "Instructor"), existing.instructor || "")), details: clean(prompt(promptText("Ages / details", "Edades / detalles"), existing.details || "")), audience: existing.audience || "all", discipline: existing.discipline || "" };
}

rowsEl?.addEventListener("click", (event) => {
  const edit = event.target.closest("[data-edit]");
  const remove = event.target.closest("[data-remove]");
  try {
    if (edit) {
      const index = Number(edit.dataset.edit);
      const row = promptRow(current.weekly[index]);
      if (row) current.weekly[index] = row;
    }
    if (remove && confirm(promptText("Remove this class from the draft?", "¿Quitar esta clase del borrador?"))) current.weekly.splice(Number(remove.dataset.remove), 1);
    render();
  } catch (error) {
    message.textContent = error.message;
  }
});

async function loadLocation(locationId) {
  const id = normalizeLocationId(locationId);
  message.textContent = "Loading location schedule…";
  const [draftSnap, publishedSnap] = await Promise.all([
    getDoc(doc(db, LOCATION_SCHEDULE_DRAFTS, id)),
    getDoc(doc(db, LOCATION_SCHEDULES, id)),
  ]);
  if (draftSnap.exists()) current = { ...normalizeSchedule(draftSnap.data(), id), status: "draft" };
  else if (publishedSnap.exists()) current = { ...normalizeSchedule(publishedSnap.data(), id), status: "draft" };
  else if (id === "santa-ynez-valley") current = clone(SANTA_YNEZ_VALLEY_SCHEDULE_SEED);
  else current = { ...normalizeSchedule({}, id), status: "draft" };
  current.locationId = id;
  current.locationName = LOCATION_NAMES[id];
  activeFilter = "all";
  filterButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.filter === "all"));
  message.textContent = current.weekly.length ? "Review this draft, then save or publish explicitly." : "This location has no draft or published schedule.";
  render();
}

async function saveDraft() {
  const id = current.locationId;
  await setDoc(doc(db, LOCATION_SCHEDULE_DRAFTS, id), { ...current, status: "draft", updatedAt: serverTimestamp(), updatedBy: context.user.uid }, { merge: false });
  message.textContent = "Draft saved. Published audiences are unchanged.";
  locationStatus.textContent = "Draft saved";
}

async function publish() {
  if (!confirm(promptText(`Publish the current ${current.locationName} schedule to Parent, Athlete, Coach, and public views?`, `¿Publicar el horario actual de ${current.locationName} en las vistas de familias, deportistas, entrenadores y público?`))) return;

  const id = current.locationId;

  const publishedPayload = {
    locationId: id,
    locationName: LOCATION_NAMES[id],
    timezone: current.timezone || "America/Los_Angeles",
    status: "published",
    weekly: current.weekly,
    events: current.events,
    banner: current.banner,
    publishedAt: serverTimestamp()
  };

  await setDoc(
    doc(db, LOCATION_SCHEDULES, id),
    publishedPayload,
    { merge: false }
  );

  await setDoc(
    doc(db, LOCATION_SCHEDULE_DRAFTS, id),
    {
      ...current,
      locationId: id,
      locationName: LOCATION_NAMES[id],
      status: "draft",
      updatedAt: serverTimestamp(),
      updatedBy: context.user.uid
    },
    { merge: false }
  );

  message.textContent = "Published successfully. All schedule audiences now read this version.";
  locationStatus.textContent = "Published";
}

locationSelect?.addEventListener("change", () => loadLocation(locationSelect.value).catch((error) => { message.textContent = error.message; }));
filterButtons.forEach((button) => button.addEventListener("click", () => { activeFilter = button.dataset.filter || "all"; filterButtons.forEach((item) => item.classList.toggle("is-active", item === button)); render(); }));
viewButtons.forEach((button) => button.addEventListener("click", () => { activeView = button.dataset.view || "weekly"; viewButtons.forEach((item) => item.classList.toggle("is-active", item === button)); render(); }));
document.getElementById("printScheduleBtn")?.addEventListener("click", () => {
  window.print();
});

document.getElementById("addClassBtn")?.addEventListener("click", () => { try { const row = promptRow(); if (row) current.weekly.push(row); render(); } catch (error) { message.textContent = error.message; } });
document.getElementById("saveDraftBtn")?.addEventListener("click", () => saveDraft().catch((error) => { message.textContent = error.message; }));
document.getElementById("publishScheduleBtn")?.addEventListener("click", () => publish().catch((error) => { message.textContent = error.message; }));
document.getElementById("previewScheduleBtn")?.addEventListener("click", () => window.open(`/locations/${current.locationId}/schedule.html`, "_blank", "noopener"));

async function start() {
  context = await requireManagement();
  managerIdentity.textContent = `${clean(context.staff?.fullName || context.staff?.displayName || context.user.email || "Approved Management Account")} — ${context.user.email || "Authenticated"}`;
  const allowed = permittedLocations(context);
  [...locationSelect.options].forEach((option) => { option.hidden = !allowed.includes(option.value); option.disabled = !allowed.includes(option.value); });
  if (!allowed.length) throw new Error("No authorized schedule location is assigned.");
  locationSelect.value = allowed.includes(locationSelect.value) ? locationSelect.value : allowed[0];
  await loadLocation(locationSelect.value);
}

start().catch((error) => {
  console.error("[management-schedule] startup failed", error);

  const errorMessage =
    error?.message ||
    "Management Schedule could not load.";

  managerIdentity.textContent = errorMessage;
  message.textContent = errorMessage;

  const requiresAuthentication =
    !auth.currentUser ||
    auth.currentUser.isAnonymous ||
    /authentication required/i.test(errorMessage);

  if (requiresAuthentication) {
    setTimeout(
      () => window.location.replace(managementLoginUrl()),
      1200
    );
  }
});

document.getElementById("scheduleNoticeBtn")?.addEventListener("click",()=>{
  try{
    const body=prompt(promptText("Schedule notice (practice cancellation, holiday closure or changed time/location). Leave blank to clear the active notice.", "Aviso de horario (cancelación de práctica, cierre por festivo o cambio de hora o lugar). Deje el campo vacío para quitar el aviso activo."),current.banner?.text||"");
    if(body===null)return;
    if(!body.trim()){if(!confirm(promptText("Clear the active schedule notice from the draft?", "¿Quitar del borrador el aviso de horario activo?")))return;current.banner={active:false,text:""};}
    else{
      if(body.trim().length>300)throw new Error("Keep the schedule notice within 300 characters.");
      const through=prompt(promptText("Show through which academy-local date? YYYY-MM-DD", "¿Hasta qué fecha local de la academia debe mostrarse? AAAA-MM-DD"), "");
      if(through===null)return;
      const expiry=academyNoticeExpiry(through,current.timezone);
      if(Date.parse(expiry)<=Date.now())throw new Error("Choose today or a future date.");
      current.banner={active:true,text:body.trim(),expiresAt:expiry};
    }
    message.textContent="Schedule notice updated in draft. Save or publish explicitly.";
  }catch(err){message.textContent=err.message||"Unable to prepare notice.";}
});
