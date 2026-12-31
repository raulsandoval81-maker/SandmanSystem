import { auth, functions, httpsCallable } from "/assets/js/firebase-init.js";
import { requireCoach, coachLoginUrl } from "/assets/js/coach-guard.js";
import { getScopedCoachAthletes } from "/assets/js/scoped-coach-athletes.js";
import { DISCIPLINE_LABELS, normalizeDisciplineId } from "/assets/js/discipline-policy.js";

const $ = id => document.getElementById(id);
const OPEN_ASSESSMENT_STATUSES = new Set(["ASSESSMENT_NEEDED", "IN_ASSESSMENT"]);
const SKILL_DISCIPLINES = new Set(["wrestling", "boxing", "muay-thai"]);

// Keep the selector consistent with the existing roster's positive enrollment checks.
// The canonical Skill Check callable still authorizes the specific athlete and discipline.
const RETIRED_DISCIPLINE_STATES = new Set([
  "archived", "cancelled", "canceled", "disabled", "dropped", "frozen",
  "inactive", "paused", "removed", "revoked", "suspended", "withdrawn",
  "pending", "expired", "former"
]);
function inactiveDiscipline(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return true;
  return record.active === false || record.enabled === false ||
    record.archived === true || record.deleted === true ||
    record.archivedAt != null || record.deletedAt != null || record.revokedAt != null ||
    [record.status, record.memberStatus, record.enrollmentStatus, record.rosterStatus, record.state]
      .some(v => RETIRED_DISCIPLINE_STATES.has(String(v ?? "").trim().toLowerCase()));
}
function confirmedLegacyPlacement(record, id) {
  if (inactiveDiscipline(record)) return false;
  const active = record.active === true || [record.status, record.memberStatus, record.enrollmentStatus, record.rosterStatus]
    .some(v => ["active", "current", "enrolled"].includes(String(v ?? "").trim().toLowerCase()));
  const placed = normalizeDisciplineId(record.discipline) === id &&
    !!String(record.locationId || "").trim() && record.createdAt != null;
  return active || placed;
}
function athleteDisciplineIds(data = {}) {
  const records = new Map();
  if (data.disciplines && typeof data.disciplines === "object" && !Array.isArray(data.disciplines)) {
    for (const [key, record] of Object.entries(data.disciplines)) {
      const id = normalizeDisciplineId(key);
      if (!records.has(id)) records.set(id, []);
      records.get(id).push(record);
    }
  }
  const explicit = Array.isArray(data.disciplineIds) ? data.disciplineIds
    : Array.isArray(data.disciplines) ? data.disciplines : null;
  const primary = normalizeDisciplineId(data.primaryDiscipline || data.discipline || data.art || data.sport || data.trackDiscipline || data.activeDiscipline);
  const candidates = explicit === null
    ? [primary, ...[...records].filter(([id, entries]) => entries.length === 1 && confirmedLegacyPlacement(entries[0], id)).map(([id]) => id)]
    : explicit;
  return [...new Set(candidates.map(normalizeDisciplineId).filter(id =>
    DISCIPLINE_LABELS[id] &&
    !(records.get(id) || []).some(record => inactiveDiscipline(record) ||
      (record.discipline && normalizeDisciplineId(record.discipline) !== id))
  ))];
}


async function loadAssessmentCount() {
  const el = $("assessmentCount");
  try {
    const {uid} = await requireCoach();
    const response = await httpsCallable(functions, "listAthleteAssessmentPins")();
    const pins = Array.isArray(response?.data?.pins) ? response.data.pins
      : Array.isArray(response?.data) ? response.data : null;
    if (auth.currentUser?.uid !== uid || response?.data?.ok === false || !pins || pins.some(pin => typeof pin?.status !== "string")) throw new Error("Assessment requests unavailable");
    const count = pins.filter(pin => OPEN_ASSESSMENT_STATUSES.has(String(pin?.status || "").trim().toUpperCase())).length;
    el.textContent = count === 0 ? "No requests pending" : count + (count === 1 ? " request pending" : " requests pending");
    el.dataset.pending = String(count > 0);
    auth.onAuthStateChanged(user => {
      if (user?.uid !== uid) { el.textContent = "Requests unavailable"; el.dataset.pending = "false"; }
    });
  } catch {
    el.textContent = "Requests unavailable";
    el.dataset.pending = "false";
  }
}

function option(value, label) {
  const el = document.createElement("option");
  el.value = value;
  el.textContent = label;
  return el;
}
async function loadQuickSkillCheck() {
  const status = $("quickSkillStatus"), form = $("quickSkillForm");
  const athlete = $("quickAthlete"), discipline = $("quickDiscipline"), open = $("quickOpen");
  const available = new Map();
  const clear = () => {
    available.clear();
    form.hidden = true;
    athlete.replaceChildren(option("", "Select an athlete"));
    discipline.replaceChildren(option("", "Select a discipline"));
    discipline.disabled = open.disabled = true;
  };
  let uid;
  try {
    ({uid} = await requireCoach());
    const snapshot = await getScopedCoachAthletes({ confirmedOnly: true });
    if (auth.currentUser?.uid !== uid) throw new Error("Coach session changed");
    const entries = snapshot.docs.map(doc => ({id: doc.id, data: doc.data() || {}}))
      .filter(({data}) => String(data.rosterStatus || "current") === "current")
      .map(({id,data}) => ({id, name: data.publicName || data.fullName || data.name || id,
        disciplines: athleteDisciplineIds(data).filter(id => SKILL_DISCIPLINES.has(id))}))
      .filter(entry => entry.disciplines.length)
      .sort((a,b) => String(a.name).localeCompare(String(b.name)) || a.id.localeCompare(b.id));
    for (const entry of entries) {
      available.set(entry.id, entry.disciplines);
      athlete.append(option(entry.id, entry.name + " · " + entry.id));
    }
    if (!entries.length) {
      status.textContent = "No current athletes with supported Skill Check disciplines.";
      return;
    }
    const update = () => {
      open.disabled = !available.get(athlete.value)?.includes(discipline.value);
    };
    athlete.addEventListener("change", () => {
      const ids = available.get(athlete.value) || [];
      discipline.replaceChildren(option("", "Select a discipline"), ...ids.map(id => option(id, DISCIPLINE_LABELS[id])));
      discipline.disabled = !ids.length;
      if (ids.length === 1) discipline.value = ids[0];
      update();
    });
    discipline.addEventListener("change", update);
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!available.get(athlete.value)?.includes(discipline.value)) return;
      if (auth.currentUser?.uid !== uid) {
        clear(); status.hidden = false; status.textContent = "Coach session changed. Sign in again."; return;
      }
      const url = new URL("/coaches/skill-check/", location.origin);
      url.searchParams.set("id", athlete.value);
      url.searchParams.set("discipline", discipline.value);
      location.assign(url.href);
    });
    auth.onAuthStateChanged(user => {
      if (user?.uid !== uid) {
        clear(); status.hidden = false; status.textContent = "Coach session changed. Sign in again.";
      }
    });
    form.hidden = false;
    status.hidden = true;
  } catch (error) {
    clear();
    status.hidden = false;
    status.classList.add("is-error");
    status.textContent = uid ? "Athlete list unavailable. Refresh to retry." : "Coach access required. ";
    if (!uid) {
      const link = document.createElement("a");
      link.href = coachLoginUrl(); link.textContent = "Sign in as Coach"; status.append(link);
    }
  }
}
if ($("assessmentCount")) loadAssessmentCount();
if ($("quickSkillForm")) loadQuickSkillCheck();
