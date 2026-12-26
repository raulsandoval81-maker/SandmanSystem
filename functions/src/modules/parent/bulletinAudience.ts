import type { DocumentData as Row } from "firebase-admin/firestore";
import { normalizeScheduleDisciplineId } from "../../schedules/crossTrainingPolicy";
import { normalizeStaffScope } from "../../services/staffAuthorization";

export const disciplines = [
  "wrestling",
  "boxing",
  "muay-thai",
  "mma",
  "submission-grappling",
  "fitness",
];
export const journeys = ["road2champion", "path2legend", "quest2mastery"];
export function disciplineId(value: unknown) {
  const id = normalizeScheduleDisciplineId(value);
  if (["kickboxing", "kick-boxing", "kickbox"].includes(id)) return "muay-thai";
  return id === "mixed-martial-arts" ? "mma" : id;
}
function journey(value: unknown) {
  const key = String(value || "")
    .toLowerCase()
    .replace(/[-_ ]/g, "");
  if (
    /^(questtomastery|quest2mastery|q2m)(mma|submissiongrappling)?$/.test(key)
  )
    return "quest2mastery";
  return (
    new Map([
      ["r2c", journeys[0]],
      ["p2l", journeys[1]],
      ["q2m", journeys[2]],
    ]).get(key) || key
  );
}
export function facilities(staff: Row) {
  return normalizeStaffScope(staff).locationIds.filter((id) =>
    /^[\w-]{1,128}$/.test(id),
  );
}
// A facility-only record belongs only to the facility-only namespace.
// Multiple academies require a verified mapping before publishing.
export function academy(staff: Row) {
  const ids = normalizeStaffScope(staff).academyIds;
  return ids.length > 1 ? null : ids[0] || "";
}
export function staffMatches(staff: Row, n: Row) {
  return (
    !!n.locationId &&
    facilities(staff).includes(n.locationId) &&
    academy(staff) === (n.academyId || "")
  );
}
function active(row: Row) {
  const blocked = [
    "archived",
    "cancelled",
    "canceled",
    "disabled",
    "dropped",
    "frozen",
    "inactive",
    "paused",
    "removed",
    "revoked",
    "suspended",
    "withdrawn",
    "pending",
    "expired",
  ];
  return (
    row.active !== false &&
    row.enabled !== false &&
    !row.deleted &&
    !row.revokedAt &&
    ![row.state, row.status, row.rosterStatus, row.enrollmentStatus].some(
      (value) => blocked.includes(String(value).trim().toLowerCase()),
    )
  );
}
export function matchesEnrollment(a: Row, n: Row) {
  if (
    !n.locationId ||
    !active(a) ||
    !["all", "discipline"].includes(n.scope ?? "all")
  )
    return false;
  const primary = disciplineId(
    a.primaryDiscipline || a.discipline || a.art || a.sport,
  );
  const records = new Map<string, Row>();
  for (const ids of [a.disciplineIds, a.disciplines]) {
    if (Array.isArray(ids))
      for (const id of ids)
        if (typeof id === "string") records.set(disciplineId(id), {});
  }
  if (a.disciplines && !Array.isArray(a.disciplines)) {
    for (const [key, record] of Object.entries(a.disciplines))
      records.set(disciplineId(key), (record ?? { active: false }) as Row);
  }
  if (primary && !records.size) records.set(primary, {});
  for (const [id, r] of records) {
    if (!disciplines.includes(id) || typeof r !== "object" || !active(r))
      continue;
    if (
      (r.locationId ||
        a.locationId ||
        a.location?.id ||
        a.academyLocationId) !== n.locationId
    )
      continue;
    if ((r.academyId || a.academyId || "") !== (n.academyId || "")) continue;
    if (n.scope === "discipline" && disciplineId(n.discipline) !== id) continue;
    const track =
      r.programTrack ||
      r.journey ||
      r.trackCode ||
      r.track ||
      (id === primary || (!primary && records.size === 1)
        ? a.programTrack || a.journey || a.trackCode || a.track
        : "");
    if (
      !n.journey ||
      n.journey === "all" ||
      (journeys.includes(n.journey) && journey(track) === n.journey)
    )
      return true;
  }
  return false;
}
