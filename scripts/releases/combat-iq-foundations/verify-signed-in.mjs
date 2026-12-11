// Browser assertions for the protected Foundations staging run.
// The protected caller owns synthetic login, manifest checks and fixture cleanup.
const origin = "https://sandman-combat-staging.web.app";
const assert = (ok, label) => { if (!ok) throw new Error(label); };
const distinct = (a, b) => [...a].every((id) => !b.has(id));
export const cases = Object.freeze([
  { age:13, sport:"wrestling", pack:"usaw-kids-folkstyle-2027", iqOne:"Style Switch" },
  { age:14, sport:"wrestling", pack:"cif-central-hs-folkstyle-2027", iqOne:"Style Switch" },
  { age:12, sport:"muay-thai", pack:"ifma-youth-core-2026", iqOne:"Ref’s Call" },
  { age:14, sport:"boxing", pack:"usa-boxing-core-2026", iqOne:"Ref’s Call" },
  { age:25, sport:"boxing", pack:"usa-boxing-core-2026", iqOne:"Ref’s Call" },
]);
async function answers(page, bank, count, misses = 0) {
  const prompt = page.locator("#questionText");
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    await prompt.waitFor({state:"visible"});
    const current = await prompt.innerText();
    const matches = bank.questions.filter((q) => q.prompt === current);
    const q = matches[0];
    assert(matches.length === 1 && !seen.has(q.id), "Ambiguous or repeated question in round");
    seen.add(q.id);
    const option = q.answerOptions.find(({xp}) => xp === (i < misses ? 0 : 5));
    assert(option, "Missing scoring option");
    await page.locator("#answerOptions").getByRole("button",{name:option.label,exact:true}).click();
    if (i + 1 < count) await page.waitForFunction((old) => {
      const el = document.querySelector("#questionText");
      return el && el.innerText !== old;
    },current);
  }
  const summary = page.locator("#roundSummary");
  await summary.waitFor({state:"visible"});
  const copy = await summary.innerText();
  assert(copy.includes(count + " answered"), "Wrong round length");
  return {seen, copy, summary};
}

export async function verifyFoundations(page, bank, test, {nextPoolReady = false} = {}) {
  const url = new URL(page.url());
  assert(url.origin === origin && /^\/athletes\/combat-iq\/(index\.html)?$/.test(url.pathname),
    "Refusing to test outside protected staging");
  const picker = page.locator("#modePicker");
  await picker.waitFor({state:"visible"});
  const pack = page.locator("#iqPack");
  assert(await pack.inputValue() === test.pack, "Wrong rules pack for signed-in age or discipline");
  if (test.sport === "wrestling") assert(!await pack.isVisible(), "Unexpected wrestling pack picker");
  assert(await page.locator('[data-mode="learn"]').isEnabled(), "Learn is not playable");
  assert(!(await picker.innerText()).includes("85%"), "Threshold leaked into the welcome screen");
  const ladder = page.locator("#iqLadder strong");
  assert(JSON.stringify(await ladder.allTextContents()) === JSON.stringify([
    "IQ 1 · " + test.iqOne, "IQ 2 · Head-to-Head", "IQ 3 · Survival", "IQ 4 · Ranked"
  ]), "Unexpected IQ modes");
  const difficultyLocked = () => page.locator('#iqDifficulty option[value="intermediate"]').evaluate((o) => o.disabled);
  assert(await difficultyLocked(), "Intermediate started unlocked");
  await page.locator('[data-mode="classic"]:enabled').click();
  const first = await answers(page, bank, 5);
  assert(!/not yet passed|unlocked|85%/i.test(first.copy), "Classic behaved like a qualifier");
  await first.summary.locator("[data-replay]").click();
  const replay = await answers(page, bank, 5);
  assert(distinct(first.seen, replay.seen), "Classic replay reused a question");
  await replay.summary.locator("[data-modes]").click();
  for (const [misses, score, copy] of [
    [4, "16 of 20 correct · 80%", "Not yet passed"],
    [3, "17 of 20 correct · 85%", nextPoolReady ? "Intermediate unlocked." : "Beginner passed."]
  ]) {
    await page.locator('[data-mode="qualifying"]:enabled').click();
    const intro = page.locator("#qualifyingIntro");
    await intro.getByText(/Get 17 of 20 correct \(85%\)/).waitFor();
    assert(!await page.locator("#questionText").isVisible(), "Qualifier skipped the notice");
    await intro.getByRole("button",{name:"Start round",exact:true}).click();
    const result = await answers(page, bank, 20, misses);
    assert(distinct(replay.seen, result.seen), "Qualifier reused a recent Classic question");
    assert(result.copy.includes(score) && result.copy.includes(copy), "Wrong result at passing boundary");
    await result.summary.locator("[data-modes]").click();
    assert(await difficultyLocked() === (misses === 4 || !nextPoolReady), "Wrong difficulty after qualification");
    assert(!await page.locator('[data-mode="rules-challenge"]').isVisible(), "Quiz score opened a rank-gated mode");
  }
}
