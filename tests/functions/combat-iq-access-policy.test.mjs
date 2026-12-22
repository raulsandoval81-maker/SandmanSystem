import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { combatIqActiveDiscipline, combatIqAthleteAge, combatIqAgeAccess, combatIqModeAccess, eligiblePacks, IQ_TIERS } from "../../public/assets/js/combat-iq/access-policy.js";
import { loadCombatIqProgress, recordCombatIqRound } from "../../public/assets/js/combat-iq/progress.js";

const root = (path) => new URL(`../../${path}`, import.meta.url);
const catalog = JSON.parse(await readFile(root("public/data/combat-iq/v2/catalog.json"), "utf8"));

test("IQ 0 is open without stripes while the reserved ladder stays unavailable", () => {
  assert.equal(combatIqModeAccess("learn").available, true);
  assert.equal(combatIqModeAccess("classic").available, true);
  assert.deepEqual(IQ_TIERS.slice(1).map(({ tier, available }) => [tier, available]), [[1, false], [2, false], [3, false], [4, false]]);
  assert.equal(combatIqModeAccess("corner-challenge").tier, 3);
  assert.equal(combatIqModeAccess("corner-challenge").available, false);
});

test("synthetic athletes receive only source-verified packs for their sport and age", () => {
  const packs = (athlete) => eligiblePacks(catalog, athlete).map(({ id }) => id);
  // This is the raw published-pack inventory, not an event eligibility or unlocked-mode claim.
  assert.deepEqual(packs({ age: 10, sport: "wrestling", stripeCount: 0 }), ["usaw-freestyle-iq1-2027", "usaw-kids-folkstyle-2027"]);
  assert.deepEqual(packs({ age: 15, track: "muaythai" }), ["ifma-youth-core-2026"]);
  assert.deepEqual(packs({ age: 16, primaryDiscipline: "boxing", experience: "full" }), ["usa-boxing-core-2026"]);
  assert.deepEqual(packs({ age: 30, activeDiscipline: "boxing", experience: "full" }), ["usa-boxing-core-2026"]);
  assert.deepEqual(packs({ age: 25, sport: "wrestling" }), ["cif-central-hs-folkstyle-2027", "usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027", "uww-senior-freestyle-2026"]);
  assert.deepEqual(packs({ age: 13, sport: "boxing", experience: "full" }), []);
  assert.deepEqual(packs({ age: 14, sport: "boxing", experience: "mini" }), []);
  assert.deepEqual(packs({ age: 14, sport: "boxing", experience: "full" }), ["usa-boxing-core-2026"]);
});

test("athlete age prefers a valid birth date and rejects impossible dates", () => {
  const now = new Date("2026-12-10T18:00:00Z");
  assert.equal(combatIqAthleteAge({ dateOfBirth: "2010-12-11", age: 17 }, now), 15);
  assert.equal(combatIqAthleteAge({ dateOfBirth: "2010-12-10" }, now), 16);
  assert.equal(combatIqAthleteAge({ dateOfBirth: "2010-02-31", age: 16 }, now), null);
});

test("ruleset review queues survive passing and progress does not key on track", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  let progress = loadCombatIqProgress(storage, "synthetic-athlete");
  progress = recordCombatIqRound(storage, "synthetic-athlete", progress, {
    packId: "usa-boxing-core-2026", qualifying: true, availableBaseXp: 25,
    breakdown: [{ questionId: "missed", xp: 0 }, { questionId: "a", xp: 5 }, { questionId: "b", xp: 5 }, { questionId: "c", xp: 5 }, { questionId: "d", xp: 5 }],
  });
  assert.equal(progress.packs["usa-boxing-core-2026"].lastQualification.passed, false);
  progress = recordCombatIqRound(storage, "synthetic-athlete", progress, {
    packId: "usa-boxing-core-2026", qualifying: true, availableBaseXp: 20,
    breakdown: [{ questionId: "a", xp: 5 }, { questionId: "b", xp: 5 }, { questionId: "c", xp: 5 }, { questionId: "d", xp: 5 }],
  });
  assert.equal(progress.packs["usa-boxing-core-2026"].lastQualification.passed, true);
  assert.deepEqual(progress.packs["usa-boxing-core-2026"].reviewQueue, ["missed"]);
  assert.deepEqual(loadCombatIqProgress(storage, "synthetic-athlete"), progress);
});

test("Combat IQ code has no stripe gate or athlete XP ledger write", async () => {
  const sources = await Promise.all([
    "public/athletes/combat-iq/combat-iq.js", "public/assets/js/combat-iq/access-policy.js", "public/assets/js/combat-iq/progress.js",
  ].map((path) => readFile(root(path), "utf8")));
  const joined = sources.join("\n");
  assert.doesNotMatch(joined, /stripe|lifetimeXp|activeRank|combatXp|strengthXp|honorXp|setDoc|updateDoc|addDoc/i);
});

test("signed-in profiles can use the verified nested birth date without opening adult packs", () => {
  const now = new Date("2026-12-10T18:00:00Z");
  const teen = { profileType: "teen", primaryDiscipline: "wrestling", experience: "full", profile: { dob: "2012-12-10" } };
  const age = combatIqAthleteAge(teen, now);
  assert.equal(age, 14);
  assert.deepEqual(eligiblePacks(catalog, { ...teen, age }).map(({ id }) => id), ["cif-central-hs-folkstyle-2027", "usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027"]);
  assert.equal(combatIqAthleteAge({ profile: { dateOfBirth: "2012-12-11T00:00:00.000Z" } }, now), 13);
  assert.equal(combatIqAthleteAge({ dateOfBirth: " ", profile: { dob: { toDate: () => new Date("2012-12-10T00:00:00Z") } } }, now), 14);
  assert.equal(combatIqAthleteAge({ profile: { dob: "invalid" }, age: 21 }, now), null);
  assert.equal(combatIqAthleteAge({ profile: { dob: "2012-02-31T00:00:00Z" } }, now), null);
  assert.equal(combatIqAthleteAge({ age: "" }, now), null);
  assert.equal(combatIqAthleteAge({ profile: { dob: "2012-12-10" }, dob: "2014-12-10" }, now), 12);
});

test("Combat IQ follows the enrolled profile selection and never borrows another sport’s packs", () => {
  const athlete = { age: 14, experience: "full", activeDiscipline: "wrestling",
    disciplineIds: ["wrestling", "boxing", "mma"], disciplines: { wrestling: {}, boxing: {} } };
  const packs = (profileSelection) => eligiblePacks(catalog, athlete, profileSelection).map(({ id }) => id);
  assert.equal(combatIqActiveDiscipline(athlete, "Boxing"), "boxing");
  assert.deepEqual(packs("Boxing"), ["usa-boxing-core-2026"]);
  assert.deepEqual(packs("wrestling"), ["cif-central-hs-folkstyle-2027", "usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027"]);
  assert.deepEqual(packs("muay-thai"), ["cif-central-hs-folkstyle-2027", "usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027"]);
  assert.deepEqual(packs("mma"), []);
  assert.deepEqual(packs(""), ["cif-central-hs-folkstyle-2027", "usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027"]);
  assert.deepEqual(eligiblePacks(catalog, { ...athlete, age: 13 }, "boxing"), []);

  const first = catalog.packs.find(({ id }) => id === "cif-central-hs-folkstyle-2027");
  const alternate = { ...first, id: "synthetic-wrestling-ruleset", style: "Freestyle",
    label: "Synthetic second ruleset" };
  const expanded = eligiblePacks({ packs: [...catalog.packs, alternate] }, athlete, "wrestling").map(({ id }) => id);
  assert.equal(expanded.length, 4);
  assert.ok(expanded.includes("synthetic-wrestling-ruleset"));
});

test("Combat IQ minimum age is nine regardless of rank; birthday and invalid age fail closed", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  for (const age of [7, 8, 9, 13, 14, 16, 35]) {
    const profile = { age, sport: "wrestling", rank: "T0" };
    assert.equal(combatIqAgeAccess(profile, now).allowed, age >= 9);
    if (age < 9) assert.deepEqual(eligiblePacks(catalog, profile), []);
  }
  assert.equal(combatIqAgeAccess({ dob: "2017-12-23", age: 9 }, now).allowed, false);
  assert.equal(combatIqAgeAccess({ dob: "2017-12-22", age: 8 }, now).allowed, true);
  assert.equal(combatIqAgeAccess({}, now).allowed, false);
  assert.equal(combatIqAgeAccess({ dob: "invalid", age: 13 }, now).allowed, false);
});
