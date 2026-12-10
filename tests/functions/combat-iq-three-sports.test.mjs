import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createClassicRound, evaluateQualification } from "../../public/assets/js/combat-iq/engine.js";
import { combatIqPackSupportsMode } from "../../public/assets/js/combat-iq/access-policy.js";
import { selectPlayableQuestions } from "../../public/assets/js/combat-iq/question-bank.js";

const root = (path) => new URL(`../../${path}`, import.meta.url);
const cases = [
  ["Youth Wrestling", "usaw-kids-folkstyle-2027.json", { sport: "wrestling", audience: "Athlete IQ", age: 10 }],
  ["Youth Muay Thai", "ifma-youth-core-2026.json", { sport: "muay-thai", audience: "Athlete IQ", age: 15 }],
  ["Teen Boxing", "usa-boxing-core-2026.json", { sport: "boxing", audience: "Athlete IQ", age: 16 }],
  ["Adult Boxing", "usa-boxing-core-2026.json", { sport: "boxing", audience: "Athlete IQ", age: 30 }],
];

for (const [label, filename, filters] of cases) {
  test(`${label} has full Classic and alternate qualifying rounds at every difficulty`, async () => {
    const bank = JSON.parse(await readFile(root(`public/data/combat-iq/v2/${filename}`), "utf8"));
    const playable = selectPlayableQuestions(bank, filters).questions;
    assert.ok(playable.length >= 10);
    for (const difficulty of ["beginner", "intermediate", "advanced"]) {
      const classic = createClassicRound(playable, { difficulty, size: 5, offset: 0 });
      const qualifying = createClassicRound(playable, { difficulty, size: 5, offset: 5 });
      assert.equal(classic.length, 5); assert.equal(qualifying.length, 5);
      assert.equal(classic.some((question) => qualifying.some((candidate) => candidate.id === question.id)), false);
    }
    for (const question of playable) {
      assert.equal(question.reviewStatus, "source-verified");
      assert.equal(question.publicationStatus, "published");
      assert.ok(question.rulesEdition); assert.ok(question.division); assert.ok(question.source.locator);
      assert.match(question.source.url, /^https:\/\//);
    }
  });
}

test("qualification uses fresh base IQ XP only at the exact 85 percent boundary", () => {
  assert.equal(evaluateQualification({ earnedBaseXp: 84, availableBaseXp: 100 }).passed, false);
  assert.equal(evaluateQualification({ earnedBaseXp: 85, availableBaseXp: 100 }).passed, true);
});

test("AAU and RMN exceptions remain separately labeled drafts outside playable banks", async () => {
  const catalog = JSON.parse(await readFile(root("public/data/combat-iq/v2/catalog.json"), "utf8"));
  const eventPrep = catalog.packs.filter((pack) => ["aau-wrestling-event-prep-2026", "rmn-event-prep-2026"].includes(pack.id));
  assert.equal(eventPrep.length, 2);
  assert.ok(eventPrep.every((pack) => pack.publicationStatus === "draft" && pack.reviewStatus === "draft"));
  assert.ok(eventPrep.every((pack) => pack.ruleset !== "USA Wrestling Kids Folkstyle Nationals"));
});

test("Senior Freestyle keeps Learn available with its five published questions", async () => {
  const bank = JSON.parse(await readFile(root("public/data/combat-iq/v1/wrestling-pilot.json"), "utf8"));
  const { questions } = selectPlayableQuestions(bank, { sport: "wrestling", audience: "Athlete IQ", age: 25 });
  assert.equal(questions.length, 5);
  assert.equal(combatIqPackSupportsMode("learn", questions.length), true);
  assert.equal(combatIqPackSupportsMode("classic", questions.length), false);
  assert.equal(combatIqPackSupportsMode("qualifying", questions.length), false);
  assert.equal(combatIqPackSupportsMode("learn", 0), false);
  assert.equal(combatIqPackSupportsMode("classic", 10), true);
  assert.equal(combatIqPackSupportsMode("qualifying", 10), true);
});

test("Youth Muay Thai points to the current IFMA edition, not local event rules", async () => {
  const catalog = JSON.parse(await readFile(root("public/data/combat-iq/v2/catalog.json"), "utf8"));
  const pack = catalog.packs.find((item) => item.id === "ifma-youth-core-2026");
  assert.match(pack.division, /not local event guidance/);
  const bank = JSON.parse(await readFile(root("public" + pack.url), "utf8"));
  assert.equal(bank.bankId, pack.id);
  assert.equal(bank.questions.length, 10);
  assert.ok(bank.questions.every((q) => q.rulesEdition === pack.edition &&
    q.source.url.includes("IFMA-Rules-and-Regulations-v3.057_110526.pdf")));
});
