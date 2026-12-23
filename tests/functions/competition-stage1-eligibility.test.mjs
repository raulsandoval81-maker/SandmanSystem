import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const { evaluateCompetitionEligibility: evaluate } = require("../../functions/lib/competitions/competitionEligibility.js");
const wrestler = { enrolledDisciplines: ["wrestling"], birthDate: "2012-08-15", grade: 8 };
const event = (divisions, more = {}) => ({ status: "verified", disciplineId: "wrestling", divisions, ...more });
const cadet = { name: "16U", birthYears: [2011, 2012] };

test("16U uses the season's birth-year list instead of a Youth or Teen tag", () => {
  assert.equal(evaluate(event([cadet]), wrestler), "match");
  assert.equal(evaluate(event([cadet]), { ...wrestler, birthDate: "2013-01-01" }), "other");
  assert.equal(evaluate(event([cadet]), { enrolledDisciplines: ["wrestling"], birthYear: 2012 }), "match");
  assert.equal(evaluate(event([cadet]), { ...wrestler, birthYear: 2013 }), "review");
});
test("Selma Jan 2 requires both school grade and the flyer's exact birthday cutoff", () => {
  const selma = event([{ name: "Grades 6–8", grade: { min: 6, max: 8 }, bornOnOrAfter: "2011-06-15" }]);
  assert.equal(evaluate(selma, wrestler), "match");
  assert.equal(evaluate(selma, { ...wrestler, grade: 9 }), "other");
  assert.equal(evaluate(selma, { ...wrestler, birthDate: "2011-06-14" }), "other");
  assert.equal(evaluate(selma, { ...wrestler, birthDate: "2011-06-15" }), "match");
  assert.equal(evaluate(selma, { ...wrestler, grade: undefined }), "review");
  assert.equal(evaluate(selma, { ...wrestler, birthDate: undefined, birthYear: 2012 }), "review");
});
test("SCWAY calendar cutoff handles the birthday boundary", () => {
  const scway = event([{ name: "15U", age: { on: "2026-12-31", min: 13, max: 15 } }]);
  assert.equal(evaluate(scway, wrestler), "match");
  assert.equal(evaluate(scway, { ...wrestler, birthDate: "2010-12-31" }), "other");
  assert.equal(evaluate(scway, { ...wrestler, birthDate: "2011-01-01" }), "match");
});
test("division-specific qualification or selection is independent of age", () => {
  for (const entry of ["qualified", "selected"]) {
    const dual = event([{ ...cadet, entry }]);
    assert.equal(evaluate(dual, wrestler), "review");
    assert.equal(evaluate(dual, wrestler, new Set(["Junior"])), "review");
    assert.equal(evaluate(dual, wrestler, new Set(["16U"])), "match");
    assert.equal(evaluate(dual, { ...wrestler, birthDate: "2013-01-01" }, new Set(["16U"])), "other");
  }
});
test("unrelated disciplines, uncertain metadata, and spectator opportunities are distinct", () => {
  assert.equal(evaluate(event([cadet]), { ...wrestler, enrolledDisciplines: ["boxing"] }), "other");
  assert.equal(evaluate(event([cadet], { status: "tentative" }), wrestler), "review");
  assert.equal(evaluate(event([]), wrestler), "review");
  assert.equal(evaluate(event([{ ...cadet, birthYears: [] }]), wrestler), "review");
  assert.equal(evaluate(event([], { spectatorOnly: true }), wrestler), "spectator");
});
test("alternatives are evaluated independently and an explicit grade block is never inferred from age", () => {
  const regional = event([{ name: "Junior", grade: { min: 9, max: 12 } }, cadet]);
  assert.equal(evaluate(regional, wrestler), "match");
  assert.equal(evaluate(event([{ name: "Junior", grade: { min: 9, max: 12 } }]), wrestler), "other");
});

test("a division category must match when the organizer restricts entry", () => {
  const girls = event([{ ...cadet, category: "girls" }]);
  assert.equal(evaluate(girls, wrestler), "review");
  assert.equal(evaluate(girls, { ...wrestler, divisionCategory: "boys" }), "other");
  assert.equal(evaluate(girls, { ...wrestler, divisionCategory: "girls" }), "match");
});
