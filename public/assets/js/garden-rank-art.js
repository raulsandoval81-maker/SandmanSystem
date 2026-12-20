// Presentation only: gym journey art never grants, calculates or changes rank.
const ranks = Object.freeze({
  youth: Object.freeze(["Shadow", "Prospect", "Competitor", "Contender", "Champion"]),
  teen: Object.freeze(["Apprentice", "Warrior", "Hero", "Veteran", "Legend"]),
});
const gymDiscipline = Object.freeze({
  wrestling: "white", boxing: "gray", "muay-thai": "gray", kickboxing: "gray",
});
const clean = value => String(value ?? "").trim();
const key = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const own = (object, prop) => Object.hasOwn(object, prop) ? object[prop] : undefined;

const youthIds = new Set(["road2champion", "r2c", "zero2hero", "z2h", "f8", "foundry8", "youth"]);
const teenIds = new Set(["path2legend", "p2l", "f4", "foundry4", "teen"]);
const separate = new Set(["quest2mastery", "questtomastery", "q2m", "road2greatness", "r2g", "adult"]);
const families = record => ["journey", "programTrack", "program", "track", "trackCode", "profileType"]
  .map(field => key(record?.[field]));

export function gardenTrack(athlete, combat, verifiedId = "") {
  const values = [...families(athlete), ...families(combat)];
  if (values.some(value => separate.has(value))) return "";
  const youth = values.some(value => youthIds.has(value));
  const teen = values.some(value => teenIds.has(value));
  if (youth && teen) return "";
  if (youth) return "youth";
  if (teen) return "teen";
  const id = clean(verifiedId).toUpperCase();
  if (id.startsWith("F8_")) return "youth";
  if (id.startsWith("F4_")) return "teen";
  return "";
}

function normalizedLane(value) {
  const lane = clean(value).toLowerCase().replace(/[_\s]+/g, "-");
  return lane === "muaythai" ? "muay-thai" : lane;
}

export function gardenRankArt({ track, rank, discipline } = {}) {
  const rail = own(ranks, track);
  const tone = own(gymDiscipline, normalizedLane(discipline));
  const i = rail?.indexOf(rank) ?? -1;
  if (!tone || i < 0) return "";
  return `/assets/images/garden-ranks/${track}-${rank.toLowerCase()}${i === 0 ? "-" + tone : ""}.png`;
}

function tierIndex(value) {
  const match = /^(?:T|R)?([0-4])$/i.exec(clean(value));
  return match ? Number(match[1]) : -1;
}

// Require an explicit selected-lane rank or tier. Never use another sport,
// defaults, a name from the page URL, or XP to choose artwork.
export function gardenArtForRecord({ track, discipline, combat, displayRank }) {
  const rail = own(ranks, track);
  if (!rail || !combat || !displayRank) return "";
  const shown = clean(displayRank).toLowerCase();
  const nameIndex = rail.findIndex(rank => rank.toLowerCase() === shown);
  const displayedTier = nameIndex >= 0 ? nameIndex : tierIndex(displayRank);
  if (displayedTier < 0) return "";

  const tier = [combat.progressionTier, combat.tier, combat.tierCode, combat.tierNum, combat.rankNum]
    .map(tierIndex).find(index => index >= 0);
  const storedName = [combat.rankName, combat.tierName, combat.rank]
    .map(value => clean(value).toLowerCase())
    .map(name => rail.findIndex(rank => rank.toLowerCase() === name))
    .find(index => index >= 0);
  if (tier !== undefined && storedName !== undefined && tier !== storedName) return "";
  const verifiedTier = tier ?? storedName;
  if (verifiedTier !== displayedTier) return "";
  return gardenRankArt({ track, rank: rail[verifiedTier], discipline });
}

export function parentGardenArt(athlete, context, displayRank) {
  if (!context?.disciplineIds?.includes(context.activeDiscipline) ||
      (!context.disciplineRecordKey && !context.usesTopLevelXp)) return "";
  const { combat, activeDiscipline, athleteUid } = context;
  return gardenArtForRecord({
    track: gardenTrack(athlete, combat, athleteUid),
    discipline: activeDiscipline,
    combat,
    displayRank,
  });
}
