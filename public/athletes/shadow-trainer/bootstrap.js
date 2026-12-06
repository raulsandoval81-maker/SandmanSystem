import { auth, db, collection, doc, getDoc, getDocs, limit, query, where } from "/assets/js/firebase-init.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
import { resolveAuthenticatedSelfAthlete } from "/assets/js/athlete-self-context.js";
import { resolveAthleteShadowRoute } from "/assets/js/athlete-shadow-route.js";

const message = document.getElementById("shadowAccessMessage");
const content = document.querySelector(".training-app");
function currentUser() {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  return new Promise((resolve, reject) => {
    const off = onAuthStateChanged(auth, user => { off(); resolve(user || null); },
      error => { off(); reject(error); });
  });
}

async function loadAssignedTrainer() {
  const user = await currentUser();
  if (!user) {
    message.textContent = "Sign in to Athlete OS to open your assigned trainer.";
    return;
  }
  const verified = await resolveAuthenticatedSelfAthlete({
    user,
    getAthleteById: async id => {
      const row = await getDoc(doc(db, "athletes", id));
      return row.exists() ? row.data() : null;
    },
    findAthletesByAuthUid: async uid => {
      const rows = await getDocs(query(collection(db, "athletes"), where("authUid", "==", uid), limit(2)));
      return rows.docs.map(row => ({ athleteId: row.id, athlete: row.data() }));
    },
  });
  const params = new URLSearchParams(window.location.search);
  const route = resolveAthleteShadowRoute(verified, params.get("discipline") || "");
  if (!route || auth.currentUser?.uid !== user.uid) {
    message.textContent = "No verified Shadow Trainer is available for this sport and tier. Check with your coach.";
    return;
  }
  Object.assign(document.body.dataset, { assignedSport: route.discipline, assignedJourney: route.journey, assignedTier: route.tier });
  await import("/lab/timer-engine/ui/athlete/sandman-timer-mobile.js?v=shadow-athlete-route-1");
  if (auth.currentUser?.uid !== user.uid) return;
  message.hidden = true;
  content.hidden = false;
  onAuthStateChanged(auth, next => {
    if (next?.uid !== user.uid) window.location.replace("/athletes/arsenal/");
  });
}

loadAssignedTrainer().catch(() => {
  message.textContent = "Could not verify your assigned Shadow Trainer. Return to Arsenal and try again.";
});
