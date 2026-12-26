import { board } from "../shared/bulletin-board.js";
import { requireRealUser } from "/assets/js/firebase-init-para.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { athleteExperience } from "/assets/js/athlete-journey-routes.js";
try {
  if (!(await requireRealUser())) throw Error("Sign-in required");
  const { athlete, athleteId } = await resolveSignedInSelfAthlete();
  if (!athleteId || !athlete || !athleteExperience(athlete, athleteId))
    throw Error("Athlete journey unavailable");
  await board("athlete", athleteId);
} catch (error) {
  document.getElementById("feed").textContent = error.message;
}
