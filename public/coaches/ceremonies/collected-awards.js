import {auth, functions, httpsCallable} from "/assets/js/firebase-init.js";

const form = document.getElementById("record-award-form");
const fieldset = form.querySelector("fieldset");
const status = document.getElementById("record-award-status");
const list = document.getElementById("record-award-list");
const request = httpsCallable(functions,"collectedAthleteAwards");
const ranks = {
  youth:["Shadow","Prospect","Competitor","Contender","Champion"],
  teen:["Apprentice","Warrior","Hero","Veteran","Legend"],
  adult:["Apprentice","Warrior","Champion","Veteran","Mastery"],
};
const track = form.elements.namedItem("track");
const tier = form.elements.namedItem("tier");
let reviewedId = "";

track.addEventListener("change",() => {
  tier.replaceChildren(new Option("Select rank",""));
  (ranks[track.value] || []).forEach((label,index) => tier.add(new Option(label,"T"+index)));
});
form.elements.namedItem("athleteId").addEventListener("input",() => {
  reviewedId = "";
  list.replaceChildren();
});
async function show(athleteId) {
  const {data} = await request({action:"read",athleteId});
  list.replaceChildren();
  const rows = [...(data?.records || []),...(data?.legacyBadges || [])];
  for (const row of rows) {
    const li = document.createElement("li");
    const state = row.state === "presented" ? "Presented" : row.kind === "belt" ? "Earned · awaiting presentation" : "Earned";
    li.textContent = [row.rank,row.kind,row.sport || "Sport not recorded",state].join(" · ");
    list.append(li);
  }
  return rows.length;
}
form.addEventListener("submit",async (event) => {
  event.preventDefault();
  if (fieldset.disabled) return;
  const fields = new FormData(form), athleteId = String(fields.get("athleteId") || "").trim();
  const action = event.submitter?.value || "read";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(athleteId)) { status.textContent = "Enter an exact athlete ID."; return; }
  if (action !== "read" && reviewedId !== athleteId) {
    status.textContent = "Check the athlete’s saved awards before making any changes.";
    return;
  }
  const payload = {action,athleteId,sport:fields.get("sport"),track:fields.get("track"),tier:fields.get("tier"),
    kind:fields.get("kind"),linkLegacy:fields.get("linkLegacy") === "on"};
  if (action !== "read" && !window.confirm((action === "present" ? "Confirm this belt was handed to" : "Confirm this award was earned by")
      + " athlete " + athleteId + "?\n" + payload.sport + " · " + payload.track + " · "
      + tier.selectedOptions[0]?.text + " · " + payload.kind)) return;
  fieldset.disabled = true;
  try {
    await auth.authStateReady();
    if (!auth.currentUser || auth.currentUser.isAnonymous) throw Error("Sign in with your Coach or Admin account.");
    if (action === "read") {
      reviewedId = "";
      const count = await show(athleteId);
      reviewedId = athleteId;
      status.textContent = "Checked " + athleteId + ": " + count + " saved " + (count === 1 ? "award." : "awards.");
    } else {
      const {data} = await request(payload);
      status.textContent = data.changed ? "Recorded as " + data.state + "." : "Already recorded. Nothing changed.";
      try { await show(athleteId); }
      catch { status.textContent += " Refresh the saved list before making another change."; reviewedId = ""; }
    }
  } catch (error) {
    status.textContent = error.message || "Award history unavailable.";
  } finally {
    fieldset.disabled = false;
  }
});
