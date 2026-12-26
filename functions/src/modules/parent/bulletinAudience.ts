import type { DocumentData as Row } from "firebase-admin/firestore";
import {
  athleteHomeLocationId,
  classifyPracticeAthleteEligibility,
  normalizeScheduleDisciplineId,
} from "../../schedules/crossTrainingPolicy";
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
const statuses = (row: Row) =>
  [
    row.status,
    row.memberStatus,
    row.rosterStatus,
    row.enrollmentStatus,
    // approveAndActivate writes the postal state here, independently of roster status.
    /^[a-z]{2}$/i.test(String(row.state)) ? undefined : row.state,
  ]
    .filter((v) => v != null && v !== "")
    .map((v) => String(v).trim().toLowerCase());
export function historical(row: Row) {
  return (
    row.active === false ||
    row.enabled === false ||
    !!row.deleted ||
    row.deletedAt != null ||
    !!row.archived ||
    row.archivedAt != null ||
    row.revokedAt != null ||
    statuses(row).some((v) =>
      [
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
        "former",
      ].includes(v),
    )
  );
}
const current = (row: Row) =>
  row.active === true ||
  statuses(row).some((v) => ["active", "current", "enrolled"].includes(v));
// The roster switch changes only rosterStatus. Descriptive profile status
// cannot countermand current placement. historical() still checks all denials.
export const currentRoster = (row: Row) => row.rosterStatus === "current";
const uncertain = (row: Row, rosterControlled = false) =>
  (row.rosterStatus != null && !currentRoster(row)) ||
  statuses(
    rosterControlled ? { ...row, status: undefined, state: undefined } : row,
  ).some((v) => !["active", "current", "enrolled"].includes(v)) ||
  (row.active != null && typeof row.active !== "boolean") ||
  (row.enabled != null && typeof row.enabled !== "boolean");
const valid = (id: unknown): id is string =>
  typeof id === "string" && /^[\w-]{1,128}$/.test(id);
type Scope = {
  locationId: string;
  academyId: string;
  discipline: string;
  journey: string;
};
function dateOK(value: any) {
  if (value == null) return true;
  if (typeof value.toMillis === "function")
    return Number.isFinite(value.toMillis());
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
// Only server roster data and the protected assignment collection enter here.
export function enrollmentScopes(
  a: Row,
  athleteId: string,
  assignments: Row[] = [],
  now = new Date(),
) {
  const scopes: Scope[] = [];
  const rejected: string[] = [];
  const primary = disciplineId(
    a.primaryDiscipline || a.discipline || a.art || a.sport,
  );
  const records = new Map<string, Row>();
  const duplicates = new Set<string>();
  for (const ids of [a.disciplineIds, a.disciplines])
    if (Array.isArray(ids))
      for (const id of ids)
        if (typeof id === "string") records.set(disciplineId(id), {});
  const mapped = new Set<string>();
  if (a.disciplines && !Array.isArray(a.disciplines))
    for (const [key, record] of Object.entries(a.disciplines)) {
      const id = disciplineId(key);
      if (mapped.has(id)) duplicates.add(id);
      mapped.add(id);
      records.set(id, (record ?? { active: false }) as Row);
    }
  if (primary && !records.size) records.set(primary, {});
  // Practice includes the primary enrollment alongside additional disciplines.
  // Never grant a selected UI discipline or override an inactive record.
  if (currentRoster(a) && a.primaryDiscipline && !records.has(primary))
    records.set(primary, {});
  const home = athleteHomeLocationId(a);
  for (const [id, r] of records) {
    if (
      !disciplines.includes(id) ||
      typeof r !== "object" ||
      Array.isArray(r) ||
      historical(a) ||
      historical(r) ||
      a.isDev === true
    )
      continue;
    const locationId =
      r.locationId || a.locationId || a.location?.id || a.academyLocationId;
    const academyId = r.academyId || a.academyId || "";
    // approveAndActivate and addDisciplineToAthlete write both the ID and a
    // timestamped placement. Practice defaults missing rosterStatus to current.
    const activated =
      a.isCanonical === true &&
      a.isDev === false &&
      Array.isArray(a.disciplineIds) &&
      a.disciplineIds.some((v: unknown) => disciplineId(v) === id) &&
      disciplineId(r.discipline) === id &&
      valid(r.locationId) &&
      typeof r.createdAt?.toMillis === "function" &&
      r.createdAt.toMillis() > 0 &&
      r.createdAt.toMillis() <= now.getTime();
    if (!current(a) && !current(r) && !activated) {
      rejected.push("unverified");
      continue;
    }
    if (
      uncertain(a, currentRoster(a) || activated) ||
      uncertain(r) ||
      duplicates.has(id) ||
      (locationId != null && locationId !== "" && !valid(locationId)) ||
      (academyId && !valid(academyId)) ||
      (r.academyId && a.academyId && r.academyId !== a.academyId) ||
      (r.discipline && disciplineId(r.discipline) !== id)
    ) {
      rejected.push("conflict");
      continue;
    }
    // A roster label cannot substitute for a placement. Keep this denial
    // distinct from malformed, duplicate or contradictory authorizations.
    if (!locationId) {
      rejected.push("missingPlacement");
      continue;
    }
    const track = journey(
      r.programTrack ||
        r.journey ||
        r.trackCode ||
        r.track ||
        (id === primary || (!primary && records.size === 1)
          ? a.programTrack || a.journey || a.trackCode || a.track
          : ""),
    );
    const sites = new Set([locationId]);
    for (const x of assignments) {
      if (
        !valid(x.hostLocationId) ||
        x.athleteId !== athleteId ||
        !valid(x.approvedBy) ||
        (x.academyId && x.academyId !== academyId) ||
        historical(x) ||
        uncertain(x) ||
        !dateOK(x.activeFrom) ||
        !dateOK(x.activeTo) ||
        !home
      )
        continue;
      const ids = Array.isArray(x.disciplineIds)
        ? x.disciplineIds
        : [x.disciplineId];
      const eligible = classifyPracticeAthleteEligibility({
        athleteId,
        athlete: a,
        hostLocationId: x.hostLocationId,
        disciplineId: id,
        assignments: [{ ...x, disciplineIds: ids.map(disciplineId) }],
        now,
      });
      if (eligible.eligible && eligible.kind === "visitor")
        sites.add(eligible.hostLocationId);
    }
    for (const site of sites)
      scopes.push({
        locationId: site,
        academyId,
        discipline: id,
        journey: journeys.includes(track) ? track : "",
      });
  }
  return { scopes, rejected };
}
export function matchesEnrollment(scopes: Scope[], n: Row) {
  return (
    ["all", "discipline"].includes(n.scope ?? "all") &&
    scopes.some(
      (s) =>
        s.locationId === n.locationId &&
        s.academyId === (n.academyId || "") &&
        (n.scope !== "discipline" ||
          disciplineId(n.discipline) === s.discipline) &&
        (!n.journey || n.journey === "all" || s.journey === n.journey),
    )
  );
}
