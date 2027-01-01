import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { placements, ranks } from "../../functions/lib/modules/youthPreview/placements.js";
import { athleteTiers, previewResponse, programAtLocation } from "../../functions/lib/modules/youthPreview/policy.js";
import { canViewPlacement } from "../../public/assets/js/youth-simplified-skill-tree-policy.js";
import { programsForLocation, SESSION_ROOMS } from "../../public/coaches/execution/session-builder/session-entry-policy.js";

const sports = ["wrestling", "boxing", "muay-thai"];
const manifest = sport => JSON.parse(readFileSync("public/assets/data/youth-" + sport + "-placement-manifest.json")).placements;

test("all 363 immutable identities, proposed order, family status and original visibility match sources", () => {
  assert.equal(new Set(placements.map(row => row.id)).size, 363);
  assert.equal(new Set(placements.map(row => row.url)).size, 363);
  assert.equal(placements.filter(row => row.rank !== row.accessRank).length, 42);
  assert.equal(placements.filter(row => row.pending).length, 55);
  for (const sport of sports) {
    const seen = new Set();
    const source = manifest(sport);
    const rows = placements.filter(row => row.discipline === sport);
    assert.deepEqual(ranks.map(rank => rows.filter(row => row.rank === rank).length), [14,20,23,23,27,14]);
    for (const row of rows) {
      const live = source.find(entry => entry.cardId === row.id);
      assert.equal(row.url, live.originalCardPath.replace(/^public/, ""));
      assert.equal(row.title, live.skillTitle);
      assert.equal(row.family, live.familyId);
      assert.equal(row.pending, live.familyMappingStatus === "INFERRED_UNRESOLVED");
      assert.equal(row.accessRank, ranks[live.placement.startsWith("T") ? Number(live.placement[1]) : 5]);
      assert.ok(row.prerequisites.every(id => seen.has(id)));
      assert.doesNotMatch([row.title,row.objective,row.competency].join(" "), /\b(T[5-7]|Recruit|Warrior|Hero|Extension [123])\b/i);
      seen.add(row.id);
    }
  }
});

test("each athlete list, direct detail and prerequisite is scoped to original access", () => {
  for (const sport of sports) {
    const source = manifest(sport);
    for (let p = 0; p < 8; p++) for (let c = 0; c < 8; c++) {
      const profile = { disciplines: { [sport]: { progressionTier: "T"+p, curriculumTier: "T"+c } } };
      const tiers = athleteTiers(profile, sport);
      const expected = new Set(source.filter(entry => canViewPlacement(entry.placement, "T"+p, "T"+c)).map(entry => entry.cardId));
      const list = previewResponse(sport, tiers).cards;
      assert.deepEqual(new Set(list.map(row => row.id)), expected);
      for (const entry of source) {
        const detail = previewResponse(sport, tiers, entry.cardId);
        if (!expected.has(entry.cardId)) { assert.equal(detail, null); continue; }
        const card = detail.cards[0];
        assert.ok(card.prerequisites.every(ref => expected.has(ref.id)));
        assert.deepEqual(Object.keys(card).sort(), ["id","objective","prerequisites","rank","title"]);
      }
    }
  }
});

test("unavailable athlete tiers narrow the preview and never borrow another sport", () => {
  assert.equal(athleteTiers({tier:"T4"}, "boxing"), null);
  assert.equal(athleteTiers({disciplines:{boxing:{tier:"garbage"}}}, "boxing"), null);
  assert.equal(athleteTiers({disciplines:{boxing:{tier:"T4"}, box:{tier:"T0"}}}, "boxing"), null);
  assert.equal(athleteTiers({disciplines:{wrestling:{tier:"T4",enabled:false}}}, "wrestling"), null);
  assert.deepEqual(athleteTiers({tier:"T2"}, "wrestling"), {rank:2, extension:false});
  assert.equal(previewResponse("wrestling", "staff", "unknown"), null);
});

test("Coach program allowlist stays in parity with location-aware Coach navigation", () => {
  for (const room of SESSION_ROOMS) for (const sport of sports) {
    const assigned = programsForLocation(room.locationId).some(program => program.programId === "youth-z2h-"+sport);
    assert.equal(programAtLocation(sport, room.locationId), assigned);
  }
  assert.equal(programAtLocation("wrestling", "unknown"), false);
});

test("callable checks authentication, profile permission, server roles and location before projection", async t => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const staff = require("../../functions/lib/services/staffAuthorization.js");
  const profiles = require("../../functions/lib/services/athleteProfileReadAuthorization.js");
  const { readYouthCurriculumPreview } = require("../../functions/lib/modules/youthPreview/readPreview.js");
  t.mock.method(staff, "requireActiveStaff", async (uid, roles) => {
    if (!roles.includes(uid)) throw Error("Denied role");
    return { role: uid, staff: { locationIds: ["lompoc"] } };
  });
  t.mock.method(profiles, "requireAthleteProfileRead", async (auth, id) => {
    if (auth.uid !== "athlete" || id !== "F8_FIXTURE") throw Error("Denied profile");
    return { athlete: { disciplines: { boxing: { tier: "T0" } } } };
  });
  const run = (uid, data, provider = "password") => readYouthCurriculumPreview.run({
    auth: uid && { uid, token: { firebase: { sign_in_provider: provider } } }, data,
  });
  const admin = { discipline: "boxing", view: "admin" };
  assert.equal((await run("admin", admin)).cards.length, 121);
  for (const uid of [null, "athlete", "coach"]) await assert.rejects(run(uid, admin));
  await assert.rejects(run("admin", admin, "anonymous"));
  const coach = { view: "coach", discipline: "wrestling", location: "santa-ynez-valley" };
  await assert.rejects(run("coach", coach));
  await assert.rejects(run("coach", { ...coach, location: "lompoc" }));
  assert.equal((await run("admin", coach)).cards.length, 121);
  const athlete = { discipline: "boxing", view: "athlete", athleteId: "F8_FIXTURE" };
  assert.equal((await run("athlete", athlete)).cards.length, 14);
  await assert.rejects(run("athlete", { ...athlete, athleteId: "F8_OTHER" }));
  await assert.rejects(run("athlete", { ...athlete, cardId: "youth-boxing-t2-exit-angle" }));
});
