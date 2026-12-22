import {auth, functions, httpsCallable} from "/assets/js/firebase-init.js";

const form = document.getElementById("record-award-form");
const fieldset = form.querySelector("fieldset");
const status = document.getElementById("record-award-status");
const list = document.getElementById("record-award-list");
const request = httpsCallable(functions,"collectedAthleteAwards");
const ranks = {
  youth:["Shadow","Prospect","Competitor","Contender","Champion"],
  teen:["Apprentice","Warrior","Hero","Veteran","Legend"],
  adult: ["Apprentice", "Warrior", "Hero", "Veteran", "Master"],
};
const track = form.elements.namedItem("track");
const tier = form.elements.namedItem("tier");
let reviewedId = "", reviewedBelts = [];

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
  reviewedBelts = (data?.records || []).filter((row) => row.kind === "belt" && ["earned","presented"].includes(row.state));
  for (const row of rows) {
    const li = document.createElement("li");
    const state = row.state === "presented" ? "Presented" : row.kind === "belt" ? "Earned · awaiting presentation" : "Earned";
    const stripes = row.kind === "belt" && Number.isInteger(row.earnedStripes) &&
      row.earnedStripes >= 0 && row.earnedStripes <= 4 ? [row.earnedStripes + " verified " + (row.earnedStripes === 1 ? "stripe" : "stripes")] : [];
    li.textContent = [row.needsRankReview ? row.rank + " (Coach review)" : row.rank,row.kind,row.sport || "Sport not recorded",state,...stripes].join(" · ");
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
  if (action === "set-belt-stripes") {
    const count = fields.get("earnedStripes");
    if (typeof count !== "string" || !/^[0-4]$/.test(count) || payload.kind !== "belt" ||
        !reviewedBelts.some((row) => row.sport === payload.sport && row.track === payload.track && row.tier === payload.tier)) {
      status.textContent = "Select an existing earned belt and choose its verified stripe count.";
      return;
    }
    if (!window.confirm("Save " + count + " verified belt stripes for athlete " + athleteId + "?\n" +
        payload.sport + " · " + payload.track + " · " + tier.selectedOptions[0]?.text)) return;
    payload.earnedStripes = Number(count);
    payload.confirmVerifiedStripes = true;
  } else if (action !== "read" && !window.confirm((action === "present" ? "Confirm this belt was handed to" : "Confirm this award was earned by")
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
      status.textContent = action === "set-belt-stripes" && data.changed ? "Verified belt stripes saved." :
        data.changed ? "Recorded as " + data.state + "." : "Already recorded. Nothing changed.";
      try { await show(athleteId); }
      catch { status.textContent += " Refresh the saved list before making another change."; reviewedId = ""; }
    }
  } catch (error) {
    status.textContent = error.message || "Award history unavailable.";
  } finally {
    fieldset.disabled = false;
  }
});
