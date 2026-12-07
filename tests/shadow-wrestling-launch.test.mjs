import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
const read = path => readFileSync(new URL("../public" + path, import.meta.url), "utf8");
const moduleURL = src => "data:text/javascript;base64," + Buffer.from(src).toString("base64");
const policy = moduleURL(read("/assets/js/discipline-policy.js"));
const { resolveAthleteShadowRoute: resolve, athleteShadowHref: href } = await import(moduleURL(
  read("/assets/js/athlete-shadow-route.js").replace("./discipline-policy.js", policy)
));
const route = (overrides = {}, sport = "wrestling") => resolve({ athleteId: "STAGING_ONLY",
  athlete: { primaryDiscipline: "wrestling", programTrack: "f4", tier: "T1", ...overrides }
}, sport);
test("Both Wrestling journeys resolve their assigned tiers on the shared screen", () => {
  assert.deepEqual(route(), {discipline:"wrestling", journey:"path2legend", tier:"t1"});
  assert.deepEqual(route({programTrack:"f8", tier:"T4"}), {discipline:"wrestling", journey:"road2champion", tier:"t4"});
  assert.equal(href(route()), "/athletes/shadow-trainer/?discipline=wrestling");
});
test("Legacy, missing and conflicting tiers never choose a different workout", () => {
  for (const tier of ["T5","T6","T7","",null]) assert.equal(route({programTrack:"f8",tier}), null);
  assert.equal(route({curriculumTier:"T2"}), null);
});
test("Access stays assignment-based and the secondary sport uses its own tier", () => {
  assert.equal(resolve({athlete:{primaryDiscipline:"wrestling"}}, "wrestling"), null);
  assert.equal(route({disciplineIds:["boxing"]}), null);
  assert.equal(route({status:"frozen"}), null);
  assert.equal(route({disciplines:{wrestling:{status:"paused"}}}), null);
  const assigned = {primaryDiscipline:"boxing", disciplineIds:["boxing","wrestling"],
    disciplines:{wrestling:{tier:"T3",programTrack:"f4"}}};
  assert.deepEqual(route(assigned), {discipline:"wrestling",journey:"path2legend",tier:"t3"});
  assert.equal(route({...assigned, disciplines:{}}), null);
});
test("Existing live sports keep their routes; MMA cannot silently borrow another journey", () => {
  for (const sport of ["boxing","muay-thai"]) {
    assert.equal(href(route({primaryDiscipline:sport},sport)), "/athletes/shadow-trainer/?discipline=" + sport);
  }
  assert.equal(route({primaryDiscipline:"mma",programTrack:"q2m"},"mma"), null);
});
test("Wrestling pages keep original Train links and start the opt-in launcher hidden", () => {
  for (const [code,journey,highest] of [["p2l","path2legend",4],["z2h","road2champion",7]]) {
    const page = read("/athletes/arsenal/combat/" + code + "/wrestling/index.html");
    assert.ok(page.includes('id="assignedShadowLauncher" data-discipline="wrestling" data-journey="' + journey + '" hidden'));
    assert.ok(page.includes('src="/athletes/shadow-trainer/combat-entry.js"'));
    for (let i=0;i<=highest;i++) assert.ok(page.includes("/train/t" + i + ".html"));
  }
});

test("Discipline-qualified legacy Wrestling code agrees with plain Path2Legend fields", () => {
  const assigned = {programTrack:"path2legend", journey:"path2legend", track:"path2legend",
    trackCode:"path2legend-wrestling", tier:"T1"};
  const fields = {...assigned, disciplineIds:["wrestling","boxing"]};
  const expected = {discipline:"wrestling",journey:"path2legend",tier:"t1"};
  assert.deepEqual(route(fields), expected);
  assert.deepEqual(route({...fields, disciplines:{wrestling:assigned}}), expected);
  assert.equal(route({...fields, disciplines:{wrestling:{...assigned, track:"f8"}}}), null);
  assert.equal(route({...fields, track:"f8"}), null);
  assert.equal(route({...fields, trackCode:"path2legend-boxing"}), null);
  assert.equal(route({programTrack:null, trackCode:"path2legend-wrestling"}), null);
  assert.equal(route({...fields, primaryDiscipline:"boxing"}, "boxing"), null);
  assert.equal(route({...fields, status:"frozen"}), null);
  assert.equal(route({...fields, disciplineIds:["boxing"]}), null);
});
