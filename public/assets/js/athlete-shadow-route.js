import { normalizeDisciplineId, findCanonicalDisciplineRecord } from "./discipline-policy.js";

import { adultStudy, isAdult, mmaTree } from "./adult-quest.js";

const pilotSports = new Set(["boxing", "muay-thai", "wrestling"]);
const inactive = new Set(["archived", "cancelled", "canceled", "disabled", "dropped", "frozen", "inactive",
  "paused", "removed", "revoked", "suspended", "withdrawn"]);
const norm = value => String(value ?? "").trim().toLowerCase();
const object = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const trackValues = ["programTrack", "journey", "track", "trackCode"];
const tierValues = ["tier", "curriculumTier", "progressionTier", "tierCode", "currentTier"];
const journeyAliases = new Map([
  ["f4", "path2legend"], ["foundry4", "path2legend"], ["p2l", "path2legend"], ["path2legend", "path2legend"],
  ["f8", "road2champion"], ["foundry8", "road2champion"], ["r2c", "road2champion"], ["z2h", "road2champion"],
  ["zero2hero", "road2champion"], ["road2champion", "road2champion"],
]);
const journeyCode = value => norm(value).replace(/[\s_-]+/g, "");
function statusBlocks(row) {
  return row.active === false || row.enabled === false ||
    [row.state, row.status, row.rosterStatus, row.enrollmentStatus].some(v => inactive.has(norm(v)));
}
function explicitValues(row, fields) {
  return fields.map(k => row[k]).filter(v => v !== null && v !== undefined && norm(v) !== "");
}
function journeyFor(row, sport, allowLegacyYouthStudy = false) {
  let values = explicitValues(row, trackValues);
  // Older Wrestling records also carry a discipline-qualified trackCode.
  // Treat it as corroborating metadata only when the plain journey agrees.
  const legacyWrestlingJourney = new Map([
    ["path2legend-wrestling", "path2legend"], ["zero2hero-wrestling", "road2champion"],
  ]).get(norm(row.trackCode));
  const legacyStudyJourney = allowLegacyYouthStudy && sport === "muay-thai" &&
    ["zero2hero-kickboxing", "zero2hero-muay-thai", "road2champion-kickboxing", "road2champion-muay-thai"].includes(norm(row.trackCode))
    ? "road2champion" : null;
  const corroborated = (sport === "wrestling" && legacyWrestlingJourney) || legacyStudyJourney;
  if (corroborated) {
    const plain = explicitValues(row, trackValues.filter(key => key !== "trackCode"));
    if (plain.length && plain.every(value => journeyAliases.get(journeyCode(value)) === corroborated)) {
      values = plain;
    }
  }
  const found = new Set(values.map(v => journeyAliases.get(journeyCode(v))));
  return found.size === 1 ? [...found][0] || null : null;
}
function tierFor(row) {
  const values = explicitValues(row, tierValues);
  const found = new Set(values.map(v => norm(v).match(/^(?:t)?([0-4])$/)?.[1]));
  return found.size === 1 && !found.has(undefined) ? "t" + [...found][0] : null;
}

// This helper consumes a record already obtained from the existing signed-in self resolver.
// A URL sport can select only a documented assignment; URL IDs, tier and track are never used.
function resolveSportAssignment({ athlete, athleteId } = {}, requestedSport = "", allowLegacyYouthStudy = false) {
  if (!athleteId || !object(athlete) || statusBlocks(athlete)) return null;
  const primary = normalizeDisciplineId(athlete.primaryDiscipline || athlete.discipline || athlete.art || athlete.sport);
  const requested = String(requestedSport ?? "").trim();
  const sport = normalizeDisciplineId(requested || athlete.activeDiscipline || primary);
  if (!pilotSports.has(sport)) return null;
  const declared = Array.isArray(athlete.disciplineIds) ? athlete.disciplineIds.map(normalizeDisciplineId) : null;
  // Once a canonical assignment list exists, a legacy progress record alone cannot grant access.
  if (declared ? !declared.includes(sport) : sport !== primary) return null;
  const records = object(athlete.disciplines) ? Object.keys(athlete.disciplines) : [];
  if (records.filter(id => normalizeDisciplineId(id) === sport).length > 1) return null;
  const match = findCanonicalDisciplineRecord(athlete, sport);
  const record = match?.record;
  if (match && (!object(record) || statusBlocks(record))) return null;
  if (sport !== primary && !object(record)) return null;
  // Existing profile policy keeps the primary sport's promoted tier on the root.
  // A secondary sport never reads the root tier or another sport's progression.
  const tier = tierFor(sport === primary ? athlete : record);
  const journey = object(record) && explicitValues(record, trackValues).length
    ? journeyFor(record, sport, allowLegacyYouthStudy) : journeyFor(athlete, sport, allowLegacyYouthStudy);
  if (!journey) return null;
  return Object.freeze({ discipline: sport, journey, tier });
}

export function athleteShadowHref(route) {
  if (!route || !pilotSports.has(route.discipline)) return "";
  return "/athletes/shadow-trainer/?discipline=" + encodeURIComponent(route.discipline);
}

export function resolveAthleteShadowRoute(verified, sport) {
  const assignment = resolveSportAssignment(verified, sport);
  return assignment?.tier ? assignment : null;
}

export function athleteSkillTreePage(verified, sport, experience) {
  if (verified?.athlete && isAdult(verified.athlete)) {
    return experience === "full" && adultStudy(verified.athlete, verified.athleteId) ? mmaTree : "";
  }
  const assignment = resolveSportAssignment(verified, sport, experience === "mini");
  if (!assignment) return "";
  // Study pages currently uppercase their document key. Only link a matching key.
  const id = verified.athleteId;
  if (id !== id.toUpperCase()) return "";
  const youth = assignment.journey === "road2champion";
  if (experience !== (youth ? "mini" : "full") || id.startsWith(youth ? "F4_" : "F8_")) return "";
  // Mini Arsenal has no active Boxing entry.
  if (youth && assignment.discipline === "boxing") return "";
  const folder = assignment.discipline === "muay-thai" ? "kickboxing" : assignment.discipline;
  return `/athletes/arsenal/combat/${youth ? "z2h" : "p2l"}/${folder}/study/skilltree.html`;
}

/** Explicitly label the verified alternate Youth study link if the selected sport has no tree.
 * This does not grant access to any sport or change Shadow Trainer eligibility.
 */
export function youthSkillTreeLink(verified, selectedSport) {
  const athlete = verified?.athlete;
  if (!athlete) return null;
  const preferred = normalizeDisciplineId(selectedSport || athlete.activeDiscipline ||
    athlete.primaryDiscipline || athlete.discipline || athlete.art || athlete.sport);
  const primary = normalizeDisciplineId(athlete.primaryDiscipline || athlete.discipline || athlete.art || athlete.sport);
  const candidates = [...new Set([preferred, primary, ...(
    Array.isArray(athlete.disciplineIds) ? athlete.disciplineIds.map(normalizeDisciplineId) : [])])].filter(Boolean);
  for (const sport of candidates) {
    const path = athleteSkillTreePage(verified, sport, "mini");
    if (path) return { path, sport, alternate: Boolean(preferred && sport !== preferred) };
  }
  return null;
}
