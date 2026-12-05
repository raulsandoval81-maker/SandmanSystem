import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import {
  athleteArsenalPage, canonicalAthleteHref, persistVerifiedAthleteId,
  clearUnverifiedAthleteId,
} from "/assets/js/athlete-journey-routes.js?v=presentation-1";

const params = new URLSearchParams(location.search);
const routingStatus = document.getElementById("arsenal-route-status") || document.querySelector("main > p");
const retryButton = document.getElementById("arsenal-route-retry");
const accessLink = document.getElementById("arsenal-route-access");

const isTemporarilyUnavailable = error => ["unavailable", "firestore/unavailable"].includes(error?.code);

function showRoutingFailure(message, canRetry = false) {
  if (routingStatus) routingStatus.textContent = message;
  if (retryButton) retryButton.hidden = !canRetry;
  if (accessLink) accessLink.hidden = false;
}

async function resolveSelfWithOneRetry() {
  try {
    return await resolveSignedInSelfAthlete();
  } catch (error) {
    if (!isTemporarilyUnavailable(error)) throw error;
    if (routingStatus) routingStatus.textContent = "Reconnecting to Athlete Arsenal…";
    await new Promise(resolve => setTimeout(resolve, 300));
    // Repeat the same authenticated ownership lookup; never use URL/storage IDs as proof.
    return await resolveSignedInSelfAthlete();
  }
}

retryButton?.addEventListener("click", () => location.reload());

async function routeArsenal() {
  try {
    const { athleteId, athlete } = await resolveSelfWithOneRetry();
    if (!athleteId || !athlete) {
      clearUnverifiedAthleteId();
      location.replace("/athletes/auth/");
      return;
    }
    const page = athleteArsenalPage(athlete, athleteId);
    if (!page) {
      clearUnverifiedAthleteId();
      showRoutingFailure("Unable to determine the authorized Arsenal.");
      return;
    }
    persistVerifiedAthleteId(athleteId);
    const discipline = String(
      params.get("discipline") || localStorage.getItem(`sandman_active_discipline_${athleteId}`) || ""
    ).trim();
    location.replace(canonicalAthleteHref(page, athleteId, discipline));
  } catch (error) {
    clearUnverifiedAthleteId();
    if (isTemporarilyUnavailable(error)) {
      showRoutingFailure("Athlete Arsenal is temporarily unavailable.", true);
    } else {
      showRoutingFailure("Unable to route Arsenal securely.");
    }
    console.error("[Athlete Arsenal Router] verified lookup failed:", error?.code || "runtime-error");
  }
}
routeArsenal();
