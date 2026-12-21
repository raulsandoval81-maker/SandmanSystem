import test from "node:test";
import assert from "node:assert/strict";
import { buildAthleteLeaderboard } from "../../functions/src/services/athleteLeaderboard.ts";

function athlete(id, overrides = {}) {
  return { id, data: {
    locationId: "example-home", publicName: "Sample " + id, xp: 1270,
    lifetimeXp: 3000, lifetimeCombatByDiscipline: { wrestling: 900 },
    primaryDiscipline: "wrestling", activeDiscipline: "boxing",
    disciplineIds: ["wrestling", "boxing"],
    disciplines: {
      wrestling: { xp: 1240, rank: "Warrior", tier: "T1", journey: "path2legend" },
      boxing: { xp: 130, rank: "Apprentice", tier: "T0", journey: "path2legend" },
    }, ...overrides
  }};
}
const options = { mode: "progression", view: "overall", privateView: true, discipline: "wrestling" };
function selfScore(row, overrides = {}) {
  return buildAthleteLeaderboard(row, [row], { ...options, ...overrides }).top[0].score;
}

test("authoritative primary XP ranks locally while a remote location remains excluded", () => {
  const owner = athlete("F4_EXAMPLE");
  const peer = athlete("F4_PEER", { xp: 1255 });
  const remote = athlete("F4_REMOTE", { xp: 1400, locationId: "example-away" });
  const board = buildAthleteLeaderboard(owner, [owner, peer, remote], options);
  assert.deepEqual(board.top.map(({score,isSelf}) => [score,isSelf]), [[1270,true],[1255,false]]);
  assert.equal(board.zone[0].score, 1270);
});
test("secondary Boxing stays on its own record even when active", () => {
  assert.equal(selfScore(athlete("F4_EXAMPLE"), { discipline: "boxing" }), 130);
});
test("older single-discipline athletes keep top-level XP", () => {
  const row = athlete("F4_LEGACY", { primaryDiscipline: undefined, activeDiscipline: undefined,
    disciplineIds: undefined, disciplines: undefined, discipline: "wrestling", xp: 855 });
  assert.equal(selfScore(row), 855);
});
test("a valid zero remains authoritative; absent primary values fall back to the discipline", () => {
  assert.equal(selfScore(athlete("F4_ZERO", { xp: 0 })), 0);
  assert.equal(selfScore(athlete("F4_CAP", { xp: undefined, currentTierXP: "1270" })), 1270);
  assert.equal(selfScore(athlete("F4_FALLBACK", { xp: null })), 1240);
});
test("ambiguous multi-sport legacy records do not borrow top-level XP", () => {
  const row = athlete("F4_MULTI", { primaryDiscipline: undefined });
  assert.equal(selfScore(row), 1240);
  assert.equal(selfScore(row, { discipline: "boxing" }), 130);
});
test("lifetime totals and sport lifetime totals are unchanged", () => {
  const row = athlete("F4_LIFETIME");
  assert.equal(selfScore(row, {mode:"lifetime"}), 3000);
  assert.equal(selfScore(row, {mode:"wrestling"}), 900);
});
