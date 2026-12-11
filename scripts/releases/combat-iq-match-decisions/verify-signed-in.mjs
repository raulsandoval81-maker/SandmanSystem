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
  if (test.sport === "wrestling") {
    const options = await pack.locator("option").evaluateAll(nodes => nodes.map(n => n.value));
    assert(options.includes("usaw-freestyle-iq1-2027"), "Freestyle Foundations missing");
    assert(options.includes("usaw-greco-roman-iq1-2027") === (test.age >= 14), "Greco age gate failed");
  }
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

export async function verifyMatchDecisions(page, bank, test, extraBanks = new Map()) {
  const url = new URL(page.url());
  assert(url.origin === origin && /^\/athletes\/combat-iq\/(index\.html)?$/.test(url.pathname), "Not staging");
  const open = page.locator('[data-mode="rules-challenge"]:enabled');
  await open.waitFor({state:"visible"});
  assert((await open.innerText()).includes("Match Decisions"), "Wrong rank-one mode");
  const picker = page.locator("#iqPack");
  if (test.sport === "wrestling") {
    for (const [id, candidate] of extraBanks) {
      if (id.includes("greco-roman") && test.age < 14) continue;
      await picker.selectOption(id);
      await open.waitFor({state:"visible"});
      await open.click();
      await page.getByRole("button",{name:"Classic · 5 scenarios",exact:true}).click();
      const prompt=page.locator('h2:has-text("Scenario 1 of 5") + p');
      await prompt.waitFor({state:"visible"});
      const alternateText=await prompt.innerText();
      assert(candidate.scenarios.some(q=>q.prompt===alternateText), "Wrong alternate bank");
      await page.getByRole("button",{name:"Leave round",exact:true}).click();
      await page.getByRole("button",{name:"Back to Foundations",exact:true}).click();
    }
    await picker.selectOption(test.pack);
    await open.waitFor({state:"visible"});
  }
  await open.click();
  async function play(count, misses=0) {
    const seen = new Set();
    for (let i=0;i<count;i++) {
      const p = page.locator(`h2:has-text("Scenario ${i+1} of ${count}") + p`);
      await p.waitFor({state:"visible"});
      const text=await p.innerText();
      const card = bank.scenarios.find(q=>q.prompt===text);
      assert(card && !seen.has(card.decisionFamily) && card.roundUse==="assessment", "Wrong or repeated assessment family");
      seen.add(card.decisionFamily);
      const a = card.answerOptions.find(o=>o.points===(i<misses?0:5));
      await page.getByRole("button",{name:a.text,exact:true}).click();
      if(count===20){
        assert(await page.getByText("Answer recorded.",{exact:true}).isVisible(), "No recording receipt");
        assert(!(await page.locator("main").innerText()).includes(a.feedback), "Feedback shown before submission");
      } else {
        await page.getByText("5 of 5 points. "+a.feedback,{exact:true}).waitFor();
      }
      await page.getByRole("button",{name:i+1===count?"See result":"Next scenario",exact:true}).click();
    }
    return seen;
  }
  await page.getByRole("button",{name:"Classic · 5 scenarios",exact:true}).click();
  const first=await play(5);
  await page.getByRole("button",{name:"Replay Classic",exact:true}).click();
  const repeat=await play(5);
  assert(distinct(first,repeat),"Classic family overlap on replay");
  await page.getByRole("button",{name:"Choose another round",exact:true}).click();
  for (const [misses,expected] of [[4,"Not yet passed"],[3,"Passed"]]) {
    await page.getByRole("button",{name:"Qualifying Round",exact:true}).click();
    await page.getByText(/85 out of 100/).waitFor();
    await page.getByRole("button",{name:"Start qualifying",exact:true}).click();
    const scored=await play(20,misses);
    assert(distinct(repeat,scored),"Qualifier reused Classic family");
    await page.getByRole("heading",{name:expected,exact:true}).waitFor();
    await page.getByText((100-5*misses)+" out of 100 points",{exact:true}).waitFor();
    assert(await page.getByText("Review your answers",{exact:true}).isVisible(), "Review unavailable at result");
    await page.getByRole("button",{name:"Choose another round",exact:true}).click();
    const intermediate=page.locator('select option[value="intermediate"]').last();
    assert(await intermediate.evaluate(el=>el.disabled)===(misses===4),"Unexpected difficulty after qualifier");
  }
}
