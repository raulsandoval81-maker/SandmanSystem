import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as access from "../../public/assets/js/combat-iq/access-policy.js";
import * as engine from "../../public/assets/js/combat-iq/engine.js";
import { selectPlayableQuestions } from "../../public/assets/js/combat-iq/question-bank.js";

const { wrestlingIqStripe, combatIqAthleteAge, selectIqRun } = access;
const fromRoot = (path) => new URL(`../../${path}`, import.meta.url);
const bank = JSON.parse(await readFile(fromRoot("public/data/combat-iq/v1/wrestling-pilot.json"), "utf8"));

test("uses wrestling progression only, preferring stored earned stripes to aliases", () => {
  assert.equal(wrestlingIqStripe({ primaryDiscipline: "boxing", stripeCount: 4, disciplines: {
    Boxing: { stripeCount: 4 }, Wrestling: { stripeCount: 2, stripesEarned: 4 },
  } }), 2);
  assert.equal(wrestlingIqStripe({ discipline: "boxing", stripeCount: 4 }), 0);
  assert.equal(wrestlingIqStripe({ discipline: "Wrestling", stripesEarned: "3" }), 3);
  assert.equal(wrestlingIqStripe({ discipline: "Wrestling", stripes: 4, xp: 0 }), 4);
  for (const stripeCount of [null, true, -1, 5, 2.8, "3e0"]) {
    assert.equal(wrestlingIqStripe({ discipline: "wrestling", stripeCount, xp: 9999 }), 0);
  }
});

test("Level 0 is open; levels unlock one per stripe and remain replayable", () => {
  const questions = access.IQ_LEVELS.map((level) => ({ level }));
  for (const stripe of access.IQ_LEVELS) {
    for (const level of access.IQ_LEVELS) {
      const result = selectIqRun({ stripe, level, questions, mode: "learn" });
      assert.equal(result.reason, level > stripe ? "level-locked" : null);
      assert.deepEqual(result.questions, level > stripe ? [] : [questions[level]]);
    }
  }
  assert.equal(selectIqRun({ stripe: 4, level: 4, questions: [], mode: "learn" }).reason, "no-pack");
});

test("timed mode requires Stripe 3 and only uses unlocked question levels", () => {
  const questions = [{}, { level: 2 }, { level: 3 }, { level: 4 }];
  const run = (stripe) => selectIqRun({ stripe, level: 0, mode: "corner-challenge", questions });
  assert.equal(run(2).reason, "timed-locked");
  assert.deepEqual(run(3).questions, questions.slice(0, 3));
  assert.deepEqual(run(4).questions, questions);
});

test("adult-only bank excludes underage, unknown, and conflicting minor profiles", () => {
  const now = new Date("2026-12-10T18:00:00Z");
  assert.equal(combatIqAthleteAge({ dateOfBirth: "2006-12-11", age: 20 }, now), 19);
  assert.equal(combatIqAthleteAge({ dateOfBirth: "2006-12-10" }, now), 20);
  assert.equal(combatIqAthleteAge({ dateOfBirth: "2006-02-31", age: 20 }, now), null);
  assert.equal(combatIqAthleteAge({ profileType: "youth", age: 22 }, now), null);
  assert.equal(combatIqAthleteAge({}), null);
  assert.equal(selectPlayableQuestions(bank, { age: 13 }).questions.length, 0);
  assert.equal(selectPlayableQuestions(bank, { age: 19 }).questions.length, 0);
  assert.equal(selectPlayableQuestions(bank, { age: 20 }).questions.length, 5);
});

test("route gates direct timed links and buttons with the same verified wrestling stripe", async () => {
  const source = await readFile(fromRoot("public/athletes/combat-iq/combat-iq.js"), "utf8");
  const athlete = (stripeCount, age = 23) => ({ disciplines: { wrestling: { stripeCount } }, age });
  async function open(viewer) {
    const fields = new Map();
    let reads = 0;
    function el() {
      return {
        listeners: {}, replaceChildren(...children) { this.children = children; },
        addEventListener(name, handler) { this.listeners[name] = handler; }, scrollIntoView() {},
      };
    }
    function get(id) {
      if (!fields.has(id)) fields.set(id, el());
      return fields.get(id);
    }
    get("#game").hidden = true;
    const document = {
      querySelector: get, querySelectorAll: () => [get('[data-mode="learn"]'), get('[data-mode="corner-challenge"]')],
      createElement: el, documentElement: { dataset: {} },
    };
    get('[data-mode="learn"]').dataset = { mode: "learn" };
    get('[data-mode="corner-challenge"]').dataset = { mode: "corner-challenge" };
    await runInNewContext(`(async () => {${source.replace(/^import .*;$/gm, "")}})()`, {
      ...access, ...engine, document, URLSearchParams, location: { search: "?mode=corner-challenge&stripe=4&age=23" },
      resolveSignedInSelfAthlete: async () => ({ athlete: viewer }),
      loadCombatIqBank: async (_, filters) => { reads += 1; return selectPlayableQuestions(bank, filters); },
      window: { setInterval: () => 1, clearInterval() {} },
    });
    return { get, reads };
  }
  const signedOut = await open(null);
  assert.equal(signedOut.reads, 0);
  assert.equal(signedOut.get("#game").hidden, true);
  assert.match(signedOut.get("#loadError").textContent, /Sign in/);
  const locked = await open(athlete(2));
  assert.equal(locked.get("#game").hidden, true);
  assert.equal(locked.get('[data-mode="corner-challenge"]').disabled, true);
  assert.match(locked.get("#iqModeNotice").textContent, /Stripe 3/);
  locked.get('[data-mode="corner-challenge"]').listeners.click();
  assert.equal(locked.get("#game").hidden, true);
  assert.equal(locked.get("#iqLevel").children[0].disabled, false);
  assert.equal(locked.get("#iqLevel").children[3].disabled, true);
  locked.get('[data-mode="learn"]').listeners.click();
  assert.equal(locked.get("#game").hidden, false);
  assert.equal(locked.get("#timerGroup").hidden, true);
  const unlocked = await open(athlete(3));
  assert.equal(unlocked.get("#game").hidden, false);
  assert.equal(unlocked.get("#timerGroup").hidden, false);
  assert.equal(unlocked.get("#iqLevel").children[4].disabled, true);
  const youth = await open(athlete(4, 13));
  assert.equal(youth.get("#iqLevel").children[0].disabled, false);
  assert.equal(youth.get("#game").hidden, true);
  assert.equal(youth.get('[data-mode="learn"]').disabled, true);
  assert.match(youth.get("#iqLevelStatus").textContent, /no published question pack/);
});
