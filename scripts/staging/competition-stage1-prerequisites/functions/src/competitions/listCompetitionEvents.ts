import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { OPERATIONAL_STAFF_ROLES, requireActiveStaff } from "../services/staffAuthorization";
import { academyOptions, isAcademyCompetition, requireCompetitionAcademy, requireSyntheticStaging } from "./competitionAcademy";
import { normalizeCompetitionDiscipline } from "./competitionPolicy";

const db = getFirestore();

export const listCompetitionEvents = onCall(async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
  requireSyntheticStaging(req);
  const actor = await requireActiveStaff(req.auth.uid, OPERATIONAL_STAFF_ROLES, "Active staff access required.");
  const choices = academyOptions(actor);
  const action = req.data?.scopeAction;
  if (action === "status") return { ok: true, scope: { locationId: choices.length === 1 ? choices[0] : null }, academyOptions: choices.length > 1 ? choices : [] };
  if (action === "select-system") return { ok: true, scope: { locationId: requireCompetitionAcademy(actor, req.data?.locationId) }, academyOptions: choices.length > 1 ? choices : [] };
  if (action !== undefined) throw new HttpsError("invalid-argument", "Unknown scope action.");
  const academy = requireCompetitionAcademy(actor, req.data?.locationId);
  const discipline = normalizeCompetitionDiscipline(req.data?.disciplineId);
  const snap = await db.collection("events").where("eventType", "==", "competition").get();
  const events = snap.docs
    .map((doc): Record<string, any> => ({ eventId: doc.id, ...doc.data() }))
    .filter((event) => event.visibility === "internal")
    .filter((event) => isAcademyCompetition(event.locationIds, academy) && event.synthetic === true)
    .filter((event) => !discipline || event.disciplineId === discipline || (Array.isArray(event.programScopes) && event.programScopes.includes(discipline)))
    .sort((a, b) => String(a.startDate || "").localeCompare(String(b.startDate || "")) || String(a.name || "").localeCompare(String(b.name || "")));
  return { ok: true, events };
});
