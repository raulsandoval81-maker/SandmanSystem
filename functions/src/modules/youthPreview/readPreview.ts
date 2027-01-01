import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireAthleteProfileRead } from "../../services/athleteProfileReadAuthorization";
import { COACH_STAFF_ROLES, requireActiveStaff, requireStaffLocation } from "../../services/staffAuthorization";
import { athleteTiers, isDiscipline, previewResponse, programAtLocation } from "./policy";

export const readYouthCurriculumPreview = onCall(async req => {
  const denied = () => new HttpsError("permission-denied", "Preview unavailable.");
  if (!req.auth || req.auth.token.firebase?.sign_in_provider === "anonymous") throw denied();
  const { discipline, view, location, athleteId, cardId } = req.data || {};
  if (!isDiscipline(discipline) || (cardId !== undefined && typeof cardId !== "string")) throw denied();
  let response;
  if (view === "athlete") {
    if (typeof athleteId !== "string" || !/^F8_[A-Z0-9_-]+$/i.test(athleteId)) throw denied();
    const { athlete } = await requireAthleteProfileRead(req.auth, athleteId);
    const tiers = athleteTiers(athlete, discipline);
    if (!tiers) throw denied();
    response = previewResponse(discipline, tiers, cardId);
  } else if (view === "admin" || view === "coach") {
    const actor = await requireActiveStaff(req.auth.uid, view === "admin" ? ["admin"] : COACH_STAFF_ROLES);
    if (view === "coach") {
      requireStaffLocation(actor, location);
      if (!programAtLocation(discipline, location)) throw denied();
    }
    response = previewResponse(discipline, "staff", cardId);
  } else throw denied();
  if (!response) throw denied();
  return response;
});
