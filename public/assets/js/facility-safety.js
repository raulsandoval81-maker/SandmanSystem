import { auth, functions, httpsCallable } from "/assets/js/firebase-init.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";

const root = document.querySelector("[data-facility-mode]");
const edit = root?.dataset.facilityMode === "management";
const call = httpsCallable(functions, "facilitySafety");
const el = id => document.getElementById(id);
const location = el("facilityLocation"), status = el("facilityStatus"), review = el("facilityReview");
const fields = ["address", "firstAid", "aed", "exits", "hospital", "contacts"];
const reload = el("facilityReload");
const form = el("facilityForm"), fieldset = el("facilityFields"), confirm = el("facilityConfirmed"), save = el("facilitySave");
let uid = null, generation = 0, revision = null, pending = false, authorized = new Set(), canEdit = false;
const userId = user => user?.uid && !user.isAnonymous ? user.uid : null;
function clear() {
  revision = null;
  review.textContent = "";
  for (const id of fields) {
    const field = el("facility-" + id);
    if (edit) field.value = "";
    else field.textContent = "Not verified";
  }
  if (edit) { fieldset.disabled = true; confirm.checked = false; save.disabled = true; }
}
function stillCurrent(token, chosen, identity) {
  return generation === token && uid === identity && userId(auth.currentUser) === identity && location.value === chosen;
}
function populate(record) {
  for (const id of fields) {
    const value = typeof record.details?.[id] === "string" ? record.details[id] : "";
    const field = el("facility-" + id);
    if (edit) field.value = value;
    else field.textContent = value || "Not verified";
  }
  revision = record.revision;
  const time = Number.isFinite(record.reviewedAt) ? new Date(record.reviewedAt) : null;
  review.textContent = time && !Number.isNaN(time.valueOf()) ? "Management last reviewed: " + time.toLocaleString("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "short" }) : "No Management review recorded.";
  const missing = fields.filter(id => !record.details?.[id]).length;
  status.textContent = missing ? missing + " of 6 details unverified. Confirm missing information with Management." : "Management-reviewed details. Verify on site before practice.";
  if (edit && canEdit && record.canEdit) fieldset.disabled = false;
}
async function load() {
  const token = ++generation, identity = uid, chosen = location.value;
  clear();
  if (!identity || !authorized.has(chosen)) { status.textContent = "Select the actual training location."; return; }
  status.textContent = "Loading facility details…";
  try {
    const { data } = await call({ action: "get", locationId: chosen });
    if (!stillCurrent(token, chosen, identity)) return;
    if (data.locationId !== chosen || !Number.isSafeInteger(data.revision) || data.revision < 0) throw new Error("Wrong location.");
    populate(data);
  } catch {
    if (stillCurrent(token, chosen, identity)) { clear(); status.textContent = "Facility details unavailable. Confirm the information directly with Management."; }
  }
}
location.addEventListener("change", () => { reload.disabled = !authorized.has(location.value); if (!pending) void load(); });
reload.addEventListener("click", () => { if (!pending && authorized.has(location.value)) void load(); });
if (edit) {
  confirm.addEventListener("change", () => { save.disabled = !confirm.checked || revision === null || pending; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!canEdit || pending || !confirm.checked || revision === null || !authorized.has(location.value)) return;
    const identity = uid, chosen = location.value, token = ++generation;
    if (!stillCurrent(token, chosen, identity)) return;
    pending = true; location.disabled = true; reload.disabled = true; fieldset.disabled = true; save.disabled = true;
    status.textContent = "Saving reviewed details…";
    try {
      await call({ action: "save", locationId: chosen, revision, confirmed: true, details: Object.fromEntries(fields.map(id => [id, el("facility-" + id).value])) });
      if (stillCurrent(token, chosen, identity)) await load();
    } catch {
      if (stillCurrent(token, chosen, identity)) { clear(); status.textContent = "Save not confirmed. Reload the location and review again before retrying."; }
    } finally {
      pending = false;
      if (uid && userId(auth.currentUser) === uid) { location.disabled = authorized.size === 0; reload.disabled = !authorized.has(location.value); }
    }
  });
}
onAuthStateChanged(auth, async user => {
  const identity = userId(user);
  if (identity && identity === uid) return;
  uid = identity; const token = ++generation;
  clear(); authorized = new Set(); canEdit = false;
  location.replaceChildren(new Option("Select location", "")); location.disabled = true; reload.disabled = true;
  status.textContent = identity ? "Checking authorized locations…" : "Sign in as authorized staff to view facility details.";
  if (!identity) return;
  try {
    const { data } = await call({ action: "locations" });
    if (token !== generation || userId(auth.currentUser) !== identity) return;
    canEdit = data.canEdit === true;
    if (edit && !canEdit) { status.textContent = "Management access required."; return; }
    for (const item of data.locations || []) {
      if (typeof item.id !== "string" || typeof item.name !== "string") continue;
      authorized.add(item.id); location.add(new Option(item.name, item.id));
    }
    location.disabled = authorized.size === 0 || pending;
    status.textContent = authorized.size ? "Select the actual training location." : "No authorized training locations assigned.";
  } catch {
    if (token === generation && userId(auth.currentUser) === identity) status.textContent = "Facility access unavailable. Confirm details directly with Management.";
  }
});
