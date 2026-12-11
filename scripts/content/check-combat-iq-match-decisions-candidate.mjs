import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadMatchDecisionsBank } from "../../public/assets/js/combat-iq/match-decisions-catalog.mjs";
import { matchDecisionsBankReady, planMatchDecisionsRound, gradeMatchDecisionsQualifier } from "../../public/assets/js/combat-iq/match-decisions.mjs";
import { selectPlayableQuestions } from "../../public/assets/js/combat-iq/question-bank.js";
import { planFoundationsRound } from "../../public/assets/js/combat-iq/foundations-next.js";
import { foundationsStylePacks } from "../../public/assets/js/combat-iq/foundations-style-packs.mjs";

const read = path => JSON.parse(readFileSync(new URL("../../" + path, import.meta.url), "utf8"));
const catalog = read("public/data/combat-iq/v2/catalog.json");
const scopes = [
  ["usaw-kids-folkstyle-2027", 6, 13], ["cif-central-hs-folkstyle-2027", 14, 120],
  ["usaw-freestyle-iq1-2027", 7, 120], ["usaw-greco-roman-iq1-2027", 14, 120],
  ["usa-boxing-core-2026", 14, 120], ["ifma-youth-core-2026", 8, 17],
];
const release = "owner-authorized-post-launch-review";
let trials = 0;
for (const [pack, lower, upper] of scopes) {
  const url = "/data/combat-iq/v2/match-decisions-" + pack + ".json";
  const bank = read("public" + url);
  assert.equal(bank.releaseAuthorization, release);
  assert.equal(bank.scenarios.length, 75);
  assert.equal(new Set(bank.scenarios.map(q => q.id)).size, 75);
  assert.ok(bank.scenarios.every(q => q.minimumAge === lower && q.maximumAge === upper
    && q.roundUse === "assessment" && q.reviewStatus === release && q.publicationStatus === "published"));
  const localFetch = async pathname => {
    assert.equal(pathname, url);
    return { ok: true, json: async () => bank };
  };
  assert.equal((await loadMatchDecisionsBank(pack, lower - 1, localFetch)).length, 0);
  assert.equal((await loadMatchDecisionsBank(pack, upper + 1, localFetch)).length, 0);
  assert.equal((await loadMatchDecisionsBank(pack, lower, async () => ({
    ok: true, json: async () => ({...bank, releaseAuthorization: undefined})
  }))).length, 0, "An owner-authorized card requires an explicit bank authorization");
  for (let age = lower; age <= upper; age++) {
    const selected = await loadMatchDecisionsBank(pack, age, localFetch);
    for (const difficulty of ["beginner", "intermediate", "advanced"]) {
      assert.equal(matchDecisionsBankReady(selected, pack, difficulty), true);
      for (let offset = 0; offset < 25; offset++) {
        const r = planMatchDecisionsRound(selected, pack, difficulty, offset);
        assert.equal(r.classic.length, 5);
        assert.equal(r.qualifying.length, 20);
        assert.equal(new Set([...r.classic, ...r.qualifying].map(q => q.decisionFamily)).size, 25);
        const answers = r.qualifying.map((q, n) => ({
          questionId: q.id, optionId: q.answerOptions.find(o => o.points === (n < 17 ? 5 : 0)).id
        }));
        const g = gradeMatchDecisionsQualifier(r.qualifying, answers, pack, difficulty, true);
        assert.equal(g.points, 85);
        assert.equal(g.passed, true);
        trials++;
      }
    }
  }
}
for (const [pack, min] of scopes.slice(2, 4)) {
  const entry = catalog.packs.find(x => x.id === pack);
  assert.equal(entry.ageEligibility.minimum, min);
  const bank = read("public" + entry.url);
  const filter = { sport: "wrestling", audience: "Athlete IQ", ownerAuthorizedFoundationsBankId: pack };
  for (let age = min; age <= entry.ageEligibility.maximum; age++) {
    const playable = selectPlayableQuestions(bank, {...filter, age}).questions;
    assert.equal(playable.length, 28);
    const round = planFoundationsRound(playable, "beginner");
    assert.equal(round.qualifying.length, 20);
    assert.equal(round.classic.length, 5);
  }
  assert.equal(selectPlayableQuestions(bank, {...filter, age: min-1}).questions.length, 0);
  assert.ok(selectPlayableQuestions(bank, {...filter, ownerAuthorizedFoundationsBankId: "unrelated", age: min}).questions.length < 25);
}
const expected = scopes.slice(0, 4).map(([id]) => catalog.packs.find(p => p.id === id));
const styles = age => foundationsStylePacks(expected, {age, activeDiscipline:"wrestling", readyPackIds:scopes.slice(2,4).map(([id])=>id)}).map(p=>p.id);
assert.deepEqual(styles(13), ["usaw-kids-folkstyle-2027", "usaw-freestyle-iq1-2027"]);
assert.deepEqual(styles(14), ["cif-central-hs-folkstyle-2027", "usaw-freestyle-iq1-2027", "usaw-greco-roman-iq1-2027"]);
console.log(`PASS: ${trials} exact Match Decisions draw and scoring checks, both alternate Foundations packs, age gates and authorization isolation.`);
