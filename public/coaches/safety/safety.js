import { getScopedCoachAthletes } from "/assets/js/scoped-coach-athletes.js";
import {
  ensureSignedIn, functions, httpsCallable, auth
} from "/assets/js/firebase-init.js";

const athleteIdInput =
  document.getElementById("athleteSearch") ||
  document.getElementById("athleteIdInput");

const lookupBtn =
  document.getElementById("lookupBtn");

const statusEl =
  document.getElementById("status");

const safetyProfile =
  document.getElementById("profileBox") ||
  document.getElementById("safetyProfile");

const readSafetyProfile = httpsCallable(functions, "getCoachSafetyProfile");
let lookupGeneration = 0;
const identity = user => user?.uid && !user.isAnonymous ? user.uid : null;
let observedIdentity = null;

function clearProfile() {
  safetyProfile?.classList.add("hidden");
  safetyProfile?.replaceChildren();
}

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.style.color = isError ? "#fecaca" : "#ffdd48";
}

function escapeHTML(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function row(label, value) {
  return `
    <div class="profile-row">
      <div class="label">${escapeHTML(label)}</div>
      <div class="value">${escapeHTML(value || "—")}</div>
    </div>
  `;
}

async function findAthlete(term) {
  const clean = String(term || "").trim();
  const upper = clean.toUpperCase();

  const roster = await getScopedCoachAthletes();
  const direct = roster.docs.find(item => item.id === clean || item.id === upper);
  if (direct) return { ...direct.data(), id: direct.id };

  const checks = [
    ["uid", upper],
    ["uidCode", upper],
    ["dogTag", upper],
    ["mintVirtueTag", upper],
    ["publicName", clean],
    ["name", clean]
  ];
  const matches = roster.docs.filter(item => checks.some(([field, value]) => item.data()[field] === value));
  if (matches.length > 1) throw Object.assign(new Error("Multiple athletes match"), { code: "ambiguous-athlete" });
  if (matches.length === 1) return { ...matches[0].data(), id: matches[0].id };

  return null;
}

function renderProfile(a, safety) {
  safetyProfile.classList.remove("hidden");

  const parent = a.parent || {};
  const emergency = safety.emergency || {};
  const medical = /^none$/i.test(safety.medical || "") ? "None reported" : safety.medical || "";
  const source = value => value === "enrollment" ? "Approved enrollment (confirm current)"
    : value === "athlete" ? "Athlete record (confirm current)" : "Not recorded";

  safetyProfile.innerHTML = `
    <h3>Safety Profile</h3>

    ${row("Athlete", a.publicName || a.name || a.fullName || a.id)}
    ${row("UID", a.uid || a.uidCode || a.id)}
    ${row("DOB / Age", a.dob || a.age || "")}

    ${row("Parent / Guardian", parent.name || a.parentName || "")}
    ${row("Parent Phone", parent.phoneDigits || parent.phone || a.parentPhoneDigits || a.parentPhone || "")}
    ${row("Parent Email", parent.email || a.parentEmail || "")}

    ${row("Emergency Contact", emergency.name || "Not recorded")}
    ${row("Emergency Phone", emergency.phone || "Not recorded")}

    ${row("Emergency Contact Source", source(safety.emergencySource))}
    ${row("Medical Notes", medical || "Not recorded")}
    ${row("Medical Notes Source", source(safety.medicalSource))}
    ${safety.enrollmentStatus === "ambiguous" ? row("Enrollment", "Multiple matching records. Ask Management to verify.") : ""}
    <p class="profile-note">Confirm that safety information is current with the athlete or family.</p>
    ${row("Team / Location", a.team?.name || a.teamName || a.locationId || "")}
  `;
}

// Top-level module imports and auth restoration can finish after page load.
// Keep clicks unavailable until the listener is installed and mark readiness
// explicitly for the UI and signed-in acceptance test.
if (lookupBtn) {
  lookupBtn.disabled = true;
  lookupBtn.dataset.safetyReady = "false";
}
setStatus("Preparing safety lookup...");
try {
  await ensureSignedIn();
} catch {
  setStatus("Coach sign-in required.", true);
}
observedIdentity = identity(auth.currentUser);
auth.onAuthStateChanged(user => {
  const next = identity(user);
  if (next === observedIdentity) return; // Initial same-login notification is not a sign-out.
  observedIdentity = next;
  lookupGeneration++;
  clearProfile();
  setStatus(next ? "Ready." : "Coach sign-in required.", !next);
});

lookupBtn?.addEventListener("click", async () => {
  const generation = ++lookupGeneration;
  const uid = auth.currentUser?.uid;
  const term = athleteIdInput?.value?.trim() || "";
  clearProfile();
  if (!uid || auth.currentUser?.isAnonymous) {
    setStatus("Coach sign-in required.", true);
    return;
  }

  if (!term) {
    setStatus("Enter athlete UID, tag, or name.", true);
    return;
  }

  try {
    setStatus("Looking up safety profile...");
    safetyProfile?.classList.add("hidden");

    const athlete = await findAthlete(term);

    if (generation !== lookupGeneration || auth.currentUser?.uid !== uid) return;
    if (!athlete) {
      setStatus("No athlete found.", true);
      return;
    }

    const result = await readSafetyProfile({ athleteId: athlete.id });
    if (generation !== lookupGeneration || auth.currentUser?.uid !== uid) return;
    if (result.data?.athleteId !== athlete.id) throw new Error("Safety profile mismatch.");
    renderProfile(athlete, result.data);
    setStatus("Safety profile loaded.");
  } catch (err) {
    if (generation !== lookupGeneration || auth.currentUser?.uid !== uid) return;
    safetyProfile?.classList.add("hidden");
    safetyProfile?.replaceChildren();
    setStatus(err?.code === "ambiguous-athlete" ? "Multiple athletes match. Enter the exact Sandman ID." : "Safety information unavailable. Confirm with the family or Management.", true);
  }
});

if (lookupBtn) {
  lookupBtn.disabled = false;
  lookupBtn.dataset.safetyReady = "true";
}
setStatus(observedIdentity ? "Ready." : "Coach sign-in required.", !observedIdentity);
