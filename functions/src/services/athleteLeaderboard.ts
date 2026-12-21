/* Athlete Leaderboard scope and scoring; no Firestore or UI side effects. */
export type Data = Record<string, any>;
export const LIFETIME_COMPONENT_MODES = Object.freeze([
  "wrestling",
  "boxing",
  "muay-thai",
  "submission-grappling",
  "mma",
  "strength",
  "honor",
]);

export const PUBLIC_LIFETIME_COMBAT_DISCIPLINES = Object.freeze([
  "wrestling",
  "boxing",
  "muay-thai",
]);

export const RANK_MODE_LABELS = Object.freeze({
  progression: "Combat Progression",
  lifetime: "Sandman Lifetime XP",
  wrestling: "Wrestling Lifetime XP",
  boxing: "Boxing Lifetime XP",
  "muay-thai": "Muay Thai Lifetime XP",
  "submission-grappling": "Submission Grappling Lifetime XP",
  mma: "MMA Lifetime XP",
  strength: "Strength Lifetime XP",
  honor: "Honor Lifetime XP",
});

function xp(value: unknown) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function canonicalAssignedDiscipline(value = "") {
  const raw = String(value || "").trim().toLowerCase();
  if (["muay thai", "muaythai", "muay-thai", "kickboxing"].includes(raw)) {
    return "muay-thai";
  }
  return raw;
}

export function assignedLifetimeCombatDisciplines(athlete: Data = {}) {
  const assigned = [
    ...(Array.isArray(athlete.disciplineIds) ? athlete.disciplineIds : []),
    ...Object.keys(
      athlete.disciplines &&
      typeof athlete.disciplines === "object" &&
      !Array.isArray(athlete.disciplines)
        ? athlete.disciplines
        : {}
    ),
  ].map(canonicalAssignedDiscipline);

  return PUBLIC_LIFETIME_COMBAT_DISCIPLINES.filter((discipline) =>
    assigned.includes(discipline)
  );
}

export function lifetimeBreakdownFor(athlete: Data = {}) {
  const assignedDisciplines = assignedLifetimeCombatDisciplines(athlete);
  return {
    lifetimeXp: xp(athlete.lifetimeXp),
    combatXp: xp(athlete.lifetimeCombatXp),
    disciplines: assignedDisciplines.map((discipline) => ({
      discipline,
      xp: xp(athlete.lifetimeCombatByDiscipline?.[discipline]),
    })),
    strengthXp: xp(athlete.lifetimeStrengthXp),
    honorXp: xp(athlete.lifetimeHonorXp),
  };
}

export function isLifetimeRankMode(mode: string) {
  return mode === "lifetime" || LIFETIME_COMPONENT_MODES.includes(mode);
}

export function isLifetimeComponentMode(mode: string) {
  return LIFETIME_COMPONENT_MODES.includes(mode);
}

export function isLifetimeCombatDisciplineMode(mode: string) {
  return PUBLIC_LIFETIME_COMBAT_DISCIPLINES.includes(mode);
}

export function leaderboardScore(athlete: Data = {}, mode = "progression") {
  if (mode === "progression") return xp(athlete.xp);
  if (mode === "lifetime") return xp(athlete.lifetimeXp);
  if (mode === "strength") return xp(athlete.lifetimeStrengthXp);
  if (mode === "honor") return xp(athlete.lifetimeHonorXp);
  if (["wrestling", "boxing", "muay-thai", "submission-grappling", "mma"].includes(mode)) {
    return xp(athlete.lifetimeCombatByDiscipline?.[mode]);
  }
  return 0;
}

function normalizeDiscipline(value = "") {
  const raw =
    String(value || "")
      .trim()
      .toLowerCase();

  if (
    raw.includes("muay thai") ||
    raw.includes("muay-thai") ||
    raw.includes("muaythai") ||
    raw.includes("kickbox")
  ) {
    return "muay-thai";
  }

  if (
    raw.includes("submission") ||
    raw.includes("grappling")
  ) {
    return "submission-grappling";
  }

  if (
    raw === "mma" ||
    raw.includes("mixed martial")
  ) {
    return "mma";
  }

  if (raw.includes("wrest")) {
    return "wrestling";
  }

  if (raw.includes("box")) {
    return "boxing";
  }

  return raw;
}

export function disciplineIdsOf(data: Data = {}) {
  return Array.from(
    new Set(
      [
        ...(Array.isArray(data.disciplineIds)
          ? data.disciplineIds
          : []),

        ...Object.keys(
          data.disciplines || {}
        ),

        data.activeDiscipline,
        data.primaryDiscipline,
        data.discipline,
        data.art,
        data.sport,
        data.trackDiscipline
      ]
        .map(normalizeDiscipline)
        .filter(Boolean)
    )
  );
}

function resolveActiveDiscipline(
  data: Data = {},
  requested = ""
) {
  const allowed =
    disciplineIdsOf(data);

  const wanted =
    normalizeDiscipline(requested);

  if (
    wanted &&
    allowed.includes(wanted)
  ) {
    return wanted;
  }

  const preferred =
    normalizeDiscipline(
      data.activeDiscipline ||
      data.primaryDiscipline ||
      data.discipline ||
      data.art ||
      data.sport ||
      ""
    );

  if (
    preferred &&
    allowed.includes(preferred)
  ) {
    return preferred;
  }

  return allowed[0] || "";
}

function combatForDiscipline(
  data: Data = {},
  discipline = ""
) {
  const normalized =
    normalizeDiscipline(discipline);

  return (
    data.disciplines?.[normalized] ||
    data
  );
}

function normalizeTrack(
  raw = "",
  docId = ""
) {
  const value =
    String(raw || "")
      .toLowerCase();

  const id =
    String(docId || "")
      .toUpperCase();

  if (
    value.includes("f8") ||
    value.includes("foundry8") ||
    value.includes("zero2hero") ||
    value.includes("z2h") ||
    id.startsWith("F8_")
  ) {
    return "foundry8";
  }

  return "foundry4";
}

function normalizeProgramTrack(
  raw = "",
  track = ""
) {
  const value =
    String(raw || "")
      .trim()
      .toLowerCase();

  if (
    value.includes("zero2hero") ||
    value.includes("z2h")
  ) {
    return "zero2hero";
  }

  if (
    value.includes("quest2mastery") ||
    value.includes("q2m") ||
    value.includes("mastery")
  ) {
    return "quest2mastery";
  }

  if (
    value.includes("path2legend") ||
    value.includes("p2l") ||
    value.includes("foundry4")
  ) {
    return "path2legend";
  }

  return track === "foundry8"
    ? "zero2hero"
    : "path2legend";
}

function normalizeTier(
  raw = "",
  rank = ""
) {
  const tier =
    String(raw || "")
      .trim()
      .toLowerCase();

  const rankName =
    String(rank || "")
      .trim()
      .toLowerCase();

  if (/^t\d+$/.test(tier)) {
    return tier;
  }

  const tierNumber =
    tier.match(/\d+/)?.[0];

  if (tierNumber !== undefined) {
    return `t${tierNumber}`;
  }

  const rankTierMap: Record<string,string> = {
    shadow: "t0",
    apprentice: "t0",
    recruit: "t1",
    contender: "t2",
    competitor: "t3",
    warrior: "t1",
    champion: "t2",
    veteran: "t3",
    commander: "t6",
    legend: "t4",
    hero: "t7",
    master: "t4"
  };

  return rankTierMap[rankName] || "t0";
}

function normalizeRank(
  raw = "",
  track = ""
) {
  const rank =
    String(raw || "")
      .trim()
      .toLowerCase();

  if (rank) return rank;

  return track === "foundry8"
    ? "shadow"
    : "apprentice";
}

function normalizeXp(value: unknown = 0) {
  const xp = Number(value || 0);
  return Number.isFinite(xp) ? xp : 0;
}

function getTierOrder(track: string) {
  if (track === "foundry8") {
    return [
      "t0",
      "t1",
      "t2",
      "t3",
      "t4",
      "t5",
      "t6",
      "t7"
    ];
  }

  return [
    "t0",
    "t1",
    "t2",
    "t3",
    "t4"
  ];
}

function getTierIndex(
  tier: string,
  track: string
) {
  const order =
    getTierOrder(track);

  const index =
    order.indexOf(
      normalizeTier(tier)
    );

  return index === -1
    ? 0
    : index;
}

/* =========================
   SORTING
========================= */

export type Athlete = { id: string; data: Data };
export type Options = { mode: string; view: "tier" | "overall"; privateView: boolean; discipline: string; sandmanWide?: true };
type Entry = {
  id: string; track: string; programTrack: string; discipline: string; tier: string;
  rank: string; stripe: number; xp: number; lifetimeXp: number;
  lifetimeStrengthXp: number; lifetimeHonorXp: number;
  lifetimeCombatByDiscipline: Data; assigned: string[];
};
export const BOARD_MODES = new Set(["progression", "lifetime", "wrestling", "boxing", "muay-thai", "strength", "honor"]);

function group(id: string) {
  return /^F[48]_/i.test(id) ? id.slice(0, 2).toUpperCase() : "";
}

export function belongsToCaller(row: Athlete, uid: string) {
  return Boolean(uid && group(row.id) && (row.data.authUid === uid ||
    (row.data.authUid == null && row.id === uid)));
}

export function scopeValue(value: unknown): string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : "";
}

export function cohort(owner: Athlete, candidate: Athlete) {
  if (!group(owner.id) || group(owner.id) !== group(candidate.id)) return false;
  const location = scopeValue(owner.data.locationId);
  const academy = scopeValue(owner.data.academyId);
  const candidateLocation = scopeValue(candidate.data.locationId);
  const candidateAcademy = scopeValue(candidate.data.academyId);
  if (!location && !academy) return false;
  // A known location never widens to another location; an academy mismatch
  // also excludes rows if either athlete has an explicit academy.
  return location ? location === candidateLocation && academy === candidateAcademy
    : Boolean(academy && academy === candidateAcademy);
}

export function eligible({id,data}: Athlete, stageFixture = false) {
  const rawName = String(data.publicName || data.fullName || data.name
    || [data.firstName, data.lastName].filter(Boolean).join(" ")).toLowerCase();
  const key = id.toUpperCase();
  return data.active !== false && String(data.rosterStatus || "").toLowerCase() !== "suspended"
    && String(data.discipline?.state || "").toLowerCase() !== "suspended"
    && data.isDev !== true && data.isTest !== true && data.devMode !== true
    && (stageFixture || (data.synthetic !== true && !key.includes("_STAGING_")))
    && !key.includes("_TEST_") && !key.includes("GHOST") && !rawName.includes("dev") && !rawName.includes("ghost");
}

function progressionXp(data: Data, discipline: string) {
  const selected = normalizeDiscipline(discipline);
  const assigned = disciplineIdsOf(data);
  // A preferred/active sport is not necessarily the primary sport.
  const primary = normalizeDiscipline(data.primaryDiscipline) ||
    (assigned.length === 1 ? assigned[0] : "");
  const lane = data.disciplines?.[selected];
  if (selected && selected === primary) {
    for (const raw of [data.xp, data.currentTierXP]) {
      if (typeof raw !== "number" && (typeof raw !== "string" || !raw.trim())) continue;
      const value = Number(raw);
      if (Number.isFinite(value) && value >= 0) return value;
    }
  }
  return xp(lane?.xp ?? lane?.currentTierXP);
}

function entry(row: Athlete, discipline: string, lifetime = false): Entry {
  const data = row.data;
  const combat = combatForDiscipline(data, discipline);
  const track = normalizeTrack((lifetime
    ? combat.track || combat.trackCode
    : combat.track || combat.trackCode || combat.programTrack || combat.journey)
    || data.track || data.trackCode || (lifetime ? "" : data.programTrack || data.journey), row.id);
  const rank = normalizeRank(combat.rankName || combat.rank || combat.tierName, track);
  return {
    id: row.id, track, discipline, rank,
    programTrack: normalizeProgramTrack(combat.programTrack || combat.journey || data.programTrack || data.journey, track),
    tier: normalizeTier(group(row.id) === "F8" ? combat.progressionTier ?? data.progressionTier ?? combat.tier : combat.tier, rank),
    stripe: normalizeXp(combat.stripeCount ?? combat.stripes),
    xp: lifetime ? normalizeXp(combat.xp) : progressionXp(data, discipline),
    lifetimeXp: normalizeXp(data.lifetimeXp ?? data.xpLifetime ?? data.totalLifetimeXp ?? 0),
    lifetimeHonorXp: normalizeXp(data.lifetimeHonorXp), lifetimeStrengthXp: normalizeXp(data.lifetimeStrengthXp),
    lifetimeCombatByDiscipline: data.lifetimeCombatByDiscipline && typeof data.lifetimeCombatByDiscipline === "object" &&
      !Array.isArray(data.lifetimeCombatByDiscipline) ? data.lifetimeCombatByDiscipline : {},
    assigned: assignedLifetimeCombatDisciplines(data),
  };
}

function displayName(data: Data) {
  // Never fall back to a legal name, account ID, or other private field.
  return typeof data.publicName === "string" ? data.publicName.trim().slice(0, 80) || "Athlete" : "Athlete";
}

export function buildAthleteLeaderboard(owner: Athlete, candidates: Athlete[], options: Options, stageFixture = false) {
  const {mode, view, privateView} = options;
  const discipline = resolveActiveDiscipline(owner.data, options.discipline);
  const current = entry(owner, discipline);
  const wide = options.sandmanWide === true;
  // Server-only flag. The callable has already verified participation for every wide candidate.
  const rows = candidates.filter(row =>
    (wide ? Boolean(group(owner.id) && group(owner.id) === group(row.id)) : cohort(owner, row))
    && eligible(row, stageFixture && row.id === owner.id));
  if (wide && (mode !== "progression" || !options.privateView || !discipline)) {
    throw new Error("Sandman-wide requires signed-in sport Rank XP");
  }
  const names = new Map(rows.map(row => [row.id, displayName(row.data)]));
  let entries: Entry[];
  if (isLifetimeRankMode(mode)) {
    entries = rows.map(row => entry(row, resolveActiveDiscipline(row.data, row.data.activeDiscipline), true));
    if (isLifetimeCombatDisciplineMode(mode)) {
      entries = entries.filter(row => row.assigned.includes(mode));
    } else if (isLifetimeComponentMode(mode)) {
      entries = entries.filter(row => leaderboardScore(row, mode) > 0);
    }
  } else {
    entries = discipline ? rows.filter(row => disciplineIdsOf(row.data).includes(discipline))
      .map(row => entry(row, discipline))
      .filter(row => row.track === current.track && row.programTrack === current.programTrack &&
        (view !== "tier" || row.tier === current.tier)) : [];
  }
  entries.sort((a, b) => isLifetimeRankMode(mode)
    ? leaderboardScore(b, mode) - leaderboardScore(a, mode)
    : getTierIndex(b.tier, b.track) - getTierIndex(a.tier, a.track) || b.xp - a.xp || b.stripe - a.stripe);
  const position = entries.findIndex(row => row.id === owner.id);
  const project = (row: Entry, index: number) => ({
    position: index + 1, displayName: names.get(row.id) || "Athlete",
    tier: isLifetimeRankMode(mode) ? null : row.tier,
    rank: isLifetimeRankMode(mode) ? null : row.rank,
    stripe: wide || isLifetimeRankMode(mode) ? null : row.stripe,
    score: leaderboardScore(row, mode), isSelf: row.id === owner.id,
  });
  const start = Math.max(0, position - 2);
  const score = position < 0 ? 0 : leaderboardScore(entries[position], mode);
  const previous = position > 0 ? entries[position - 1] : null;
  const hasTarget = privateView && position >= 0 && (!isLifetimeRankMode(mode) || score > 0);
  return {
    board: {discipline, programTrack: current.programTrack, tier: current.tier, rank: current.rank},
    top: entries.slice(0, 8).map(project),
    zone: privateView && position >= 0 ? entries.slice(start, position + 3).map((row,i) => project(row,start+i)) : [],
    ownPosition: position < 0 ? null : position + 1,
    ownLifetime: privateView && position >= 0 && mode === "lifetime" ? lifetimeBreakdownFor({
      ...owner.data, lifetimeXp: entries[position].lifetimeXp,
    }) : null,
    target: !hasTarget ? {kind:"none"} : previous
      ? {kind:"next", displayName:names.get(previous.id) || "Athlete", position, xp:Math.max(0,leaderboardScore(previous,mode)-score+1)}
      : {kind:"first"},
  };
}
