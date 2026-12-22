import { readCoachedStrengthPhase, resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { resolveF8RemoteAccess } from "/assets/js/f8-strength-honor-access.js";
import { loadSpartanDelivery } from "/assets/js/spartan-session-client.js?v=spartan-revision-1";
import { spartanCardLabel } from "/assets/js/athlete-pillar-card-labels.js";
import { ironWorkPhase } from "/assets/js/athlete-cleanup-copy.js";
import { athleteJourney } from "/assets/js/athlete-journey-routes.js";

const note = document.querySelector(".lane-desc");
const assigned = document.getElementById("strength-spartan-assigned");
const detail = document.getElementById("strength-spartan-session");
const library = document.getElementById("strength-conditioning");
const iron = document.getElementById("strength-iron-work");

async function load() {
  const { athleteId, athlete } = await resolveSignedInSelfAthlete();
  if (!athleteId || !athlete) {
    note.textContent = "Sign in as an athlete to see your training.";
    return;
  }
  const legacyTeenRoute = athleteId.startsWith("F4");
  const track = legacyTeenRoute ? "f4" : athleteId.startsWith("F8") ? "f8"
    : ["quest2mastery", "q2m"].includes(athleteJourney(athlete)) ? "f4" : "";
  if (!track) { note.textContent = "Training is not available for this track."; return; }
  if (track === "f8" && !resolveF8RemoteAccess(athlete).strength) {
    note.textContent = "Remote Strength is not available yet. Check your Arsenal eligibility.";
    return;
  }

  note.textContent = "Start with Spartan. Iron Work is optional when you have a weight room.";
  assigned.href = `/athletes/lanes/${track}-conditioning/?spartan=assigned`;
  assigned.hidden = false;
  if (legacyTeenRoute) {
    library.href = `/athletes/lanes/f4-conditioning/?id=${encodeURIComponent(athleteId)}`;
    library.hidden = false;
  }
  await Promise.allSettled([
    loadSpartanDelivery(athleteId).then(state => {
      const label = spartanCardLabel(state);
      if (state?.revisionSession?.track === track) {
        assigned.querySelector(".chapter-title").textContent = `Revise Spartan · Session ${state.revisionSession.sessionN}`;
        detail.textContent = "Coach requested a revision.";
      } else if (state.complete === true) {
        assigned.querySelector(".chapter-title").textContent = "View Spartan Progress";
        detail.textContent = label;
      } else if (state?.delivery?.state === "ready") {
        assigned.querySelector(".chapter-title").textContent = `Start Spartan · Session ${state.nextSessionN}`;
        detail.textContent = "Your scheduled workout is ready.";
      } else if (["scheduled", "paused", "hold", "locked"].includes(state?.delivery?.state)) {
        assigned.hidden = true;
        note.textContent = state.delivery.state === "scheduled"
          ? `Next workout opens ${new Date(state.delivery.opensAt).toLocaleString("en-US",{timeZone:"America/Los_Angeles",weekday:"short",hour:"numeric",minute:"2-digit"})} Pacific.`
          : state.delivery.state === "paused" ? "Future workouts paused by Coach." : "No workout ready.";
      } else if (label !== "Spartan" && state.session.track === track) {
        assigned.querySelector(".chapter-title").textContent = state.nextSessionN > 1 ? "Continue Spartan" : "Start Spartan";
        detail.textContent = label;
      }
    }),
    readCoachedStrengthPhase().then(({ phase, source }) => {
      const context = ironWorkPhase(phase, source);
      if (!context) { note.textContent += " The Iron Work season is unavailable."; return; }
      iron.querySelector(".chapter-title").textContent = `Iron Work · ${context.label}`;
      iron.href = `/athletes/lanes/strength/?id=${encodeURIComponent(athleteId)}`;
      iron.hidden = false;
    }),
  ]);
}

load().catch(() => { note.textContent = "Couldn’t verify Strength access. Reload to try again."; });
