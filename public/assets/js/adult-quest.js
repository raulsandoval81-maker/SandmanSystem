import { normalizeDisciplineId as sport } from "./discipline-policy.js";
import { LADDER_Q2M } from "./ladder.service.js";

export const mmaTree = "/athletes/arsenal/combat/q2m/mma/study/skilltree.html";
const key = v => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const markers = a => [a.profileType, a.programTrack, a.journey, a.track, a.trackCode, a.program, a.ladderKey].map(key);
export const isAdult = a => markers(a).some(v => /^(adult|quest2mastery|questtomastery|q2m)(mma|submissiongrappling)?$/.test(v));
const incompatible = a => markers(a).some(v => /^(teen|youth|path2legend|p2l|f8|foundry8|road2champion|zero2hero|z2h|r2c|road2greatness|r2g)/.test(v));
const blocked = row => row.active === false || row.enabled === false ||
  [row.state,row.status,row.rosterStatus,row.enrollmentStatus].some(v =>
    /^(archived|cancelled|canceled|disabled|dropped|frozen|inactive|paused|removed|revoked|suspended|withdrawn)$/.test(key(v)));

function quantity(value) {
  if (typeof value !== "number" && !/^\d+$/.test(String(value ?? ""))) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

// Read-only. An explicit enrollment list overrides stale nested progress.
// Root progress belongs exclusively to the primary sport.
export function adultQuest(a, requested = "") {
  const primary = sport(a.primaryDiscipline || a.discipline || a.art || a.sport);
  const records = Object.entries(a.disciplines || {});
  const declared = Array.isArray(a.disciplineIds) ? a.disciplineIds.map(sport) : [primary];
  const ids = [...new Set(declared)].filter(id => {
    if (!["mma","submission-grappling","boxing","wrestling","muay-thai"].includes(id)) return false;
    const matches = records.filter(([k]) => sport(k) === id);
    if (!matches.length) return true; // An assigned secondary without progress gets an empty view.
    const row = matches[0][1];
    return matches.length === 1 && row && typeof row === "object" && !Array.isArray(row) &&
      !blocked(row) && !incompatible(row) && (!row.discipline || sport(row.discipline) === id);
  });
  const empty = { ids: [], discipline: "", combat: {}, rank: "", xp: null, stripes: null, message: "Discipline unavailable" };
  if (!isAdult(a) || incompatible(a) || blocked(a) || !ids.length) return empty;
  const discipline = [requested,a.activeDiscipline,primary,...ids].map(sport).find(id => ids.includes(id));
  const nested = records.find(([k]) => sport(k) === discipline)?.[1];
  const hasRootProgress = [a.tier,a.progressionTier,a.tierCode,a.currentTier,a.rankName,a.tierName,a.rank,
    a.tierNum,a.rankNum,a.xp,a.currentTierXP,a.xpCombat,a.stripeCount,a.stripesEarned,a.stripes].some(v => v != null);
  const combat = discipline === primary && hasRootProgress ? a : nested || {};
  const base = { ...empty, ids, discipline, combat, message: "Rank unavailable" };
  const tiers = [combat.tier, combat.progressionTier, combat.tierCode, combat.currentTier, combat.tierNum, combat.rankNum]
    .filter(v => v != null && v !== "").map(v => Number(/^([tr])?([0-4])$/i.exec(String(v).trim())?.[2]));
  const names = [combat.rankName,combat.tierName,combat.rank].filter(v => v != null && v !== "");
  const index = tiers[0] ?? LADDER_Q2M.findIndex(r => key(r.name) === key(names[0]));
  const rank = LADDER_Q2M[index];
  const storedColor = key(combat.rankColor);
  const colors = [["gray","grey","9ca3af"],["blue","2196f3","007aff"],["purple","9c27b0","af52de"],
    ["brown","6d2b24","8e6b3a"],["black","000000","111111"]];
  if (!tiers.length && !names.length) return base;
  if (!rank || (discipline === "mma" && storedColor && !colors[index].includes(storedColor)) ||
      tiers.some(t => t !== index) || names.some(v => key(v) !== key(rank.name)) ||
      (combat.xpCap != null && quantity(combat.xpCap) !== rank.cap)) {
    return { ...base, message: "Rank needs Coach review" };
  }
  const stripes = quantity(combat.stripeCount ?? combat.stripesEarned ?? combat.stripes);
  const xp = quantity(combat.xp ?? combat.currentTierXP ?? combat.xpCombat);
  const white = ["submission-grappling","wrestling"].includes(discipline);
  const art = rank.name.toLowerCase() + (index === 0 && white ? "-white" : "");
  return { ...base, index, rank: rank.name, cap: rank.cap, xp, stripes: stripes <= 4 ? stripes : null,
    garden: "/assets/images/badges/bonsai-portrait/older-" + art + ".webp", message: "" };
}

export function adultStudy(athlete, athleteId) {
  if (!athleteId || /^F8_/i.test(athleteId)) return null;
  const lane = adultQuest(athlete, "mma");
  return lane.discipline === "mma" && lane.rank ? lane : null;
}
