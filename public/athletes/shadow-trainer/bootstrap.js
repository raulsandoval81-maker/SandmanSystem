import { auth, onAuthStateChanged, verifyShadowSelf } from "./auth-context.js";
import { resolveAthleteShadowRoute } from "/assets/js/athlete-shadow-route.js";

const message = document.getElementById("shadowAccessMessage");
const content = document.querySelector(".training-app");
async function loadAssignedTrainer() {
  const { user, verified } = await verifyShadowSelf();
  if (!user) {
    message.textContent = "Sign in to Athlete OS to open your assigned trainer.";
    return;
  }
  const params = new URLSearchParams(window.location.search);
  const route = resolveAthleteShadowRoute(verified, params.get("discipline") || "");
  if (!route || auth.currentUser?.uid !== user.uid) {
    message.textContent = "No verified Shadow Trainer is available for this sport and tier. Check with your coach.";
    return;
  }
  Object.assign(document.body.dataset, { assignedSport: route.discipline, assignedJourney: route.journey, assignedTier: route.tier });
  await import("/athletes/shadow-trainer/pilot-timer-v1.js?v=shadow-ios-audio-1");
  if (auth.currentUser?.uid !== user.uid) return;
  message.hidden = true;
  document.getElementById("shadowAccess").hidden = true;
  content.hidden = false;
  onAuthStateChanged(auth, next => {
    if (next?.uid !== user.uid) window.location.replace("/athletes/arsenal/");
  });
}

loadAssignedTrainer().catch(() => {
  message.textContent = "Could not verify your assigned Shadow Trainer. Return to Arsenal and try again.";
});

