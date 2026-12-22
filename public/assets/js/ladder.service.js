// assets/js/ladder.service.js
// Shared ladder metadata, stripe progress, and color mapping.
// RESET-BASED system: athlete XP is current-tier XP and resets after promotion.

import {
  ROAD2CHAMPION_RANKS,
  resolveRoad2ChampionAthleteRank,
} from "./road2champion-progression.js";

// ============================
// LADDERS
// ============================

// ---------- Foundry 8 / Youth (R0–R4) ----------
// Five-rank Journey progression.
// Curriculum remains independently versioned/routed through curriculumTier.
export const LADDER_YOUTH = ROAD2CHAMPION_RANKS.map((rank) => Object.freeze({
  key: rank.key,
  name: rank.name,
  cap: rank.xpCap,
  stripes: rank.stripes,
  stripeThresholds: rank.stripeThresholds,
  color: rank.color,
}));
// Alias so pages can import either name
export const LADDER_F8 = LADDER_YOUTH;

export function canonicalF8XpCap(athlete = {}) {
  return resolveRoad2ChampionAthleteRank(athlete).xpCap;
}

export function canonicalF8RankName(athlete = {}) {
  return resolveRoad2ChampionAthleteRank(athlete).name;
}

// ---------- Foundry 4 / Teen (R0–R4) ----------
export const LADDER_F4 = [
  { key: "R0", name: "Apprentice", cap: 1000, stripe: 250, stripes: 4 },
  { key: "R1", name: "Warrior",    cap: 1600, stripe: 400, stripes: 4 },
  { key: "R2", name: "Hero",       cap: 2200, stripe: 550, stripes: 4 },
  { key: "R3", name: "Veteran",    cap: 2800, stripe: 700, stripes: 4 },
  { key: "R4", name: "Legend",     cap: 3200, stripe: 800, stripes: 4 }
];

// ---------- Quest2Mastery / Adult (R0–R4) ----------
export const LADDER_Q2M = [
  { key: "R0", name: "Apprentice", cap: 1000, stripe: 250, stripes: 4 },
  { key: "R1", name: "Warrior",    cap: 1600, stripe: 400, stripes: 4 },
  { key: "R2", name: "Hero",       cap: 2200, stripe: 550, stripes: 4 },
  { key: "R3", name: "Veteran",    cap: 2800, stripe: 700, stripes: 4 },
  { key: "R4", name: "Master",     cap: 3200, stripe: 800, stripes: 4 }
];

// Optional alias (if you ever prefer “teen” naming)
export const LADDER_TEEN = LADDER_F4;

const PATH2LEGEND_RANK_NAMES = Object.freeze({
  T0: "Apprentice", T1: "Warrior", T2: "Hero", T3: "Veteran", T4: "Legend",
});

export function canonicalPath2LegendRankName(athlete = {}, fallback = "") {
  const id = String(athlete.uid || athlete.uidCode || athlete.id || "").trim().toUpperCase();
  const track = String(athlete.journey || athlete.programTrack || athlete.program || athlete.track || athlete.trackCode || "").trim().toLowerCase();
  if (/quest2mastery|quest 2 mastery|q2m|adult/.test(track)) return String(fallback || "");
  const isPath2Legend = id.startsWith("F4_") || /path2legend|path 2 legend|p2l|foundry4/.test(track);
  if (!isPath2Legend) return String(fallback || "");
  const tier = String(athlete.progressionTier || athlete.tier || athlete.tierCode || "").trim().toUpperCase();
  if (PATH2LEGEND_RANK_NAMES[tier]) return PATH2LEGEND_RANK_NAMES[tier];
  return String(fallback || "").trim() === "Champion" ? "Hero" : String(fallback || "");
}

// ============================
// COLORS
// ============================

export const COLORS = {
  legend:     { text:"#FFFFFF", start:"#000000", end:"#000000", outline:"#FFFFFF" },
  hero:       { text:"#FFFFFF", start:"#111111", end:"#111111", outline:"#FFFFFF" }, // white rim/glow
  veteran:    { text:"#FFFFFF", start:"#8B3A0E", end:"#B55A1E", outline:"#A44918" },
  champion:   { text:"#FFFFFF", start:"#5F1EE6", end:"#2A147A", outline:"#2A147A" },
  warrior:    { text:"#FFFFFF", start:"#1B55D4", end:"#0D2D7A", outline:"#0D2D7A" },
  apprentice: { text:"#333333", start:"#FFFFFF", end:"#E9EEF3", outline:"#242A36" },
  commander:  { text:"#FFFFFF", start:"#7C3A16", end:"#A34E1E", outline:"#6C2F12" },
  competitor: { text:"#FFFFFF", start:"#22AA44", end:"#137D2B", outline:"#0C6A23" },
  combatant:  { text:"#FFFFFF", start:"#EA6A0F", end:"#FF7F1A", outline:"#CC5A0A" },
  recruit:    { text:"#111111", start:"#FFE47A", end:"#FFCF36", outline:"#D2A800" },
  shadow:     { text:"#111111", start:"#FFFFFF", end:"#FFFFFF", outline:"#CCCCCC" },

};

// Map display name -> color token key
export function colorKeyFor(name = "") {
  const n = String(name).toLowerCase();
  if (n === "legend")     return "legend";
  if (n === "master" || n === "mastery") return "legend";
  if (n === "hero")       return "hero";
  if (n === "veteran")    return "veteran";
  if (n === "champion")   return "champion";
  if (n === "warrior")    return "warrior";
  if (n === "apprentice") return "apprentice";
  if (n === "commander")  return "commander";
  if (n === "competitor") return "competitor";
  if (n === "combatant")  return "combatant";
  if (n === "recruit")    return "recruit";
  if (n === "shadow")     return "shadow";
  return "apprentice";
}
export function getLadderForAthlete(a = {}) {
  const id = String(a.uid || a.uidCode || a.id || "").toUpperCase();

  const track = String(
    a.programTrack ||
    a.track ||
    a.trackCode ||
    ""
  ).toLowerCase();

  const rank = String(a.rankName || "").toLowerCase();

  // Quest2Mastery / Adult
  if (
    [track, a.journey, a.profileType, a.ladderKey].some(v => /^(quest2mastery|questtomastery|q2m|adult)(mma)?$/.test(String(v).toLowerCase().replace(/[^a-z0-9]/g,""))) ||
    track.includes("adult")
  ) {
    return LADDER_Q2M;
  }

  // Explicit Path2Legend identity wins before legacy rank-name fallbacks.
  if (
    track.includes("path2legend") ||
    track.includes("p2l") ||
    track.includes("foundry4")
  ) {
    return LADDER_F4;
  }

  // Foundry 8 / Youth
  if (
    id.startsWith("F8_") ||
    track.includes("foundry8") ||
    rank === "shadow" ||
    rank === "recruit" ||
    rank === "contender" ||
    rank === "combatant" || // legacy compatibility
    rank === "competitor" ||
    rank === "commander" ||
    rank === "hero" // legacy stored five-rank T4 compatibility
  ) {
    return LADDER_F8;
  }

  // Default Foundry 4 Teen
  return LADDER_F4;
}

export function getAthleteStripeInfo(a = {}) {
  const xp = Math.max(0, Number(a.xp || 0));
  const ladder = getLadderForAthlete(a);

  const rankName = String(
    a.rankName ||
    a.tierName ||
    ""
  ).trim();

  const tierCode = String(
    a.progressionTier ||
    a.tier ||
    a.tierCode ||
    "T0"
  )
    .trim()
    .toUpperCase();

  const ladderKey = tierCode.replace(/^T/, "R");

  const currentTier =
    ladder.find((item) =>
      String(item.name || "").toLowerCase() ===
      rankName.toLowerCase()
    ) ||
    ladder.find((item) =>
      String(item.key || "").toUpperCase() === ladderKey
    ) ||
    ladder[0];

  const fallbackCap = Number(currentTier?.cap || 1000);

  const xpCap = Math.max(1, Number(
    ladder === LADDER_F8 ? currentTier?.cap : (a.xpCap || fallbackCap)
  ));

  const stripesTotal = Math.max(
    1,
    Number(currentTier?.stripes || 4)
  );

  const stripeThresholds =
    Array.isArray(currentTier?.stripeThresholds) &&
    currentTier.stripeThresholds.length
      ? currentTier.stripeThresholds
      : Array.from(
          { length: stripesTotal },
          (_, index) => ((index + 1) * xpCap) / stripesTotal
        );

  const stripesEarned = Math.max(
    0,
    Math.min(
      stripesTotal,
      stripeThresholds.filter(
        (threshold) => xp >= Number(threshold)
      ).length
    )
  );

  return {
    tier: {
      name:
        rankName ||
        currentTier?.name ||
        "Apprentice"
    },
    nextTier: null,
    totalXP: xp,
    capXP: xpCap,
    xpInTier: xp,
    percent: Math.round(
      Math.min(100, (xp / xpCap) * 100)
    ),
    stripesTotal,
    stripesEarned,
    xpToNextStripe:
      stripesEarned < stripesTotal
        ? Math.max(
            0,
            Math.ceil(
              Number(stripeThresholds[stripesEarned])
            ) - xp
          )
        : 0,
    xpToNextTier: Math.max(0, xpCap - xp),
    status: `Stripes ${stripesEarned}/${stripesTotal}`
  };
}
// ============================
// STRIPES / PROGRESS
// ============================

// Policy: stripes earned by % thresholds (not by tier.stripe size).
// Default: 4 stripes => 25/50/75/100.
function thresholdsFor(stripes = 4) {
  if (!Number.isFinite(stripes) || stripes <= 0) return [];
  if (stripes === 1) return [100];
  if (stripes === 2) return [50, 100];
  if (stripes === 3) return [33, 66, 100]; // only if you ever set stripes=3
  return [25, 50, 75, 100];
}

function findTierByCap(ladder, totalXP = 0) {
  let idx = 0;

for (let i = 0; i < ladder.length; i++) {
  const cap = ladder[i]?.cap ?? 0;

  if (totalXP <= cap) {
    idx = i;
    break;
  }

  if (i === ladder.length - 1) {
    idx = i;
  }
}
  const tier = ladder[idx];
  const prevCap = idx === 0 ? 0 : (ladder[idx - 1]?.cap ?? 0);
  const nextTier = ladder[idx + 1] || null;

  const start = prevCap;
  const cap = tier?.cap ?? (prevCap + 1);
  const span = Math.max(1, cap - start);

  const xpInTier = Math.max(0, totalXP - start);
  const pct = Math.round(Math.min(100, (xpInTier / span) * 100));

  return { idx, tier, nextTier, start, cap, span, xpInTier, pct };
}

// If you ever want “final tier loop” behavior, flip this on.
// Leaving it OFF prevents confusing UI for athletes.
const FINAL_TIER_LOOP_ENABLED = false;
const FINAL_TIER_LOOP_SPAN = 1000;

/**
 * Primary API: given a ladder + totalXP, return progress + stripes.
 * Return shape matches belt-bar.js expectations:
 * { tier, nextTier, capXP, xpInTier, percent, stripesTotal, stripesEarned, ... }
 */
export function getStripeInfo(ladder, totalXP = 0) {
  if (!Array.isArray(ladder) || ladder.length === 0) return {};

  const { tier, nextTier, start, cap, span, xpInTier, pct } = findTierByCap(ladder, totalXP);
  const nameKey = String(tier?.name || "").toLowerCase();

  // Optional: final tier loop (Legend only, and only if enabled)
  if (FINAL_TIER_LOOP_ENABLED && nameKey.includes("legend")) {
    const finalStart = start;
    const xpSince = Math.max(0, totalXP - finalStart);

    const cycle = Math.floor(xpSince / FINAL_TIER_LOOP_SPAN);
    const inCycle = xpSince % FINAL_TIER_LOOP_SPAN;
    const percent = Math.round((inCycle / FINAL_TIER_LOOP_SPAN) * 100);
    const label = `${tier.name} ${roman(cycle + 1)} • ${percent}%`;

    return {
      tier,
      nextTier: null,
      totalXP,
      capXP: span,
      xpInTier,
      percent,
      stripesTotal: 0,
      stripesEarned: 0,
      xpToNextStripe: 0,
      xpToNextTier: 0,
      status: label,
    };
  }

  // Normal tiers
  const configuredStripes = Number.isFinite(tier?.stripes) ? (tier.stripes || 0) : 0;
  const th = thresholdsFor(configuredStripes || 4);

  const stripesTotal = th.length;
  const stripesEarned = th.filter(t => pct >= t).length;

  let xpToNextStripe = 0;
  if (stripesEarned < th.length) {
    const nextPct = th[stripesEarned] / 100;
    const need = Math.ceil(nextPct * span) - xpInTier;
    xpToNextStripe = Math.max(0, need);
  }

  const xpToNextTier = nextTier ? Math.max(0, (cap - totalXP)) : 0;

  return {
    tier,
    nextTier,
    totalXP,
    capXP: span,
    xpInTier,
    percent: pct,
    stripesTotal,
    stripesEarned,
    xpToNextStripe,
    xpToNextTier,
    status: stripesTotal ? `Stripes ${stripesEarned}/${stripesTotal}` : "",
  };
}

// Utility: one-line label
export function formatTierLine(ladder, totalXP = 0) {
  const info = getStripeInfo(ladder, totalXP);
  if (!info?.tier) return "";
  return info.nextTier
    ? `${info.tier.name} → ${info.nextTier.name}`
    : `${info.tier.name} (final)`;
}

// ============================
// INTERNALS
// ============================

function roman(n) {
  const M=["","M","MM","MMM"], C=["","C","CC","CCC","CD","D","DC","DCC","DCCC","CM"];
  const X=["","X","XX","XXX","XL","L","LX","LXX","LXXX","XC"], I=["","I","II","III","IV","V","VI","VII","VIII","IX"];
  return M[Math.floor(n/1000)] + C[Math.floor((n%1000)/100)] + X[Math.floor((n%100)/10)] + I[n%10];
}
