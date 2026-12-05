import assert from "node:assert/strict";

export async function runCoachBrowser({ chromium, site, coaches, athleteId, date, read, advance, record }) {
  assert.equal(site, "https://sandman-combat-staging.web.app");
  assert.match(athleteId, /^F4_STG_QA_PASS_[0-9]+_[A-F0-9]+$/);
  assert.equal(coaches.length, 2);
  assert.notEqual(coaches[0].uid, coaches[1].uid);
  const browser = await chromium.launch({headless:true, channel:"chrome"});
  const contexts = [];
  const cleanUrl = (path) => {
    const u = new URL(path, site);
    assert.equal(u.origin, site);
    assert.ok(u.pathname.startsWith("/coaches/"));
    return u;
  };
  const step = async (label, fn) => {
    try { return await fn(); } catch(e) {
      const category = e?.name === "TimeoutError" ? "UI timeout" : e?.name === "AssertionError" ? "unexpected result" : "checkpoint did not complete";
      throw Error("Browser checkpoint failed: "+label+" ("+category+")");
    }
  };
  const panelState = (page, label) =>
    page.locator("#testing-state").filter({hasText:new RegExp("^"+label+"$")}).waitFor({state:"visible"});
  const functionReply = (page,name) => page.waitForResponse(r =>
    r.url() === "https://us-central1-sandman-combat-staging.cloudfunctions.net/"+name
    && r.request().method() === "POST");

  async function pageFor(coach, landing = "/coaches/testing/testing-command-center.html") {
    assert.match(coach.email, /^stg_test_coach_[ab]_[\da-f_]+@example\.invalid$/);
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const login = cleanUrl("/coaches/auth/login.html?returnUrl="+encodeURIComponent(landing));
    await page.goto(login.href);
    await page.locator("#email").fill(coach.email);
    await page.locator("#password").fill(coach.password);
    // Each fresh runner-only context is destroyed in finally; persistence here
    // keeps sign-in across the route transition, not across acceptance runs.
    await page.locator("#keepSignedIn").check();
    await page.locator("#loginBtn").click();
    await page.waitForURL(u => u.origin === site && !u.pathname.includes("/auth/") && !u.pathname.includes("login"));
    return page;
  }
  async function clickDialog(page, selector, pattern) {
    let seen;
    const dialog = new Promise(resolve => page.once("dialog", async d => {
      seen = d.message(); await d.accept(); resolve();
    }));
    await page.locator(selector).click();
    await Promise.race([dialog,new Promise((_, reject) => {
      const t=setTimeout(()=>reject(Error("Missing UI confirmation")),15000);t.unref();
    })]);
    assert.match(seen,pattern);
  }
  async function assertState(expected) {
    for(let i=0;i<15;i++){
      if((await read()).testing?.state === expected) return;
      await new Promise(r=>setTimeout(r,350));
    }
    throw Error("Unexpected fixture testing state");
  }
  const qp = new URLSearchParams({id:athleteId});
  const panel = cleanUrl("/coaches/testing/coach-athlete-panel.html?"+qp).href;
  async function ceremony(page, rx) {
    const target=cleanUrl("/coaches/ceremonies/index.html").href;
    if(page.url()===target) await page.reload();
    else await page.goto(target);
    const info = page.locator("#resultInfo");
    const terminal = info.filter({hasText:/^(Loaded |Load failed:)/});
    await terminal.waitFor({state:"visible"});
    const message = await info.innerText();
    if(message.startsWith("Load failed:")) {
      const category = /permission|access denied/i.test(message) ? "permissions" : /sign.?in|auth/i.test(message) ? "sign-in" : "other";
      throw Error("roster load rejected ("+category+")");
    }
    const row = page.locator("#roster tbody tr").filter({hasText:athleteId});
    if(!await row.isVisible()) throw Error("roster loaded but the fictional athlete is absent");
    if(!rx.test(await row.innerText())) throw Error("fictional athlete has the wrong planning status");
    if(await page.locator("#ceremonyDate").innerText()!=="Not scheduled here" ||
       await page.locator("input[type=date]").count()!==0) throw Error("ceremony date boundary differs");
  }

  const rosterIssues=[];
  async function checkCeremony(page, name, status) {
    try {
      await ceremony(page,status);
      record("Coach UI ceremony roster: "+name);
    } catch(e) {
      const issue=e?.name==="TimeoutError"?"planner never reported a completed load":String(e.message);
      const allowed=/^(planner never reported a completed load|roster load rejected \((permissions|sign-in|other)\)|roster loaded but the fictional athlete is absent|fictional athlete has the wrong planning status|ceremony date boundary differs)$/;
      const safe=allowed.test(issue)?issue:"unexpected planner error";
      rosterIssues.push(name+": "+safe);
      console.log("Ceremony check blocked: "+name+": "+safe);
    }
  }
  try {
    const [a,b] = await step("two isolated coach logins",()=>Promise.all(coaches.map(pageFor)));
    record("Coach UI: both fictional coaches signed in");
    await step("schedule test in coach panel",async()=>{
      await a.goto(panel);
    });
    await step("load the fictional athlete and Eligible to Test state",async()=>{
      await panelState(a,"Eligible to Test");
      assert.equal(await a.locator("#athlete-name").innerText(),"Synthetic QA Progression");
    });
    await step("submit the scheduled date",async()=>{
      await a.locator("#test-date").fill(date);
      const [response]=await Promise.all([functionReply(a,"scheduleTesting"),a.locator("#btn-ready").click()]);
      if(!response.ok()) {
        console.log("Coach UI: scheduleTesting returned HTTP "+response.status());
        throw Error("Schedule request did not succeed");
      }
    });
    await step("verify the saved scheduled state",async()=>{
      await assertState("READY");
      await panelState(a,"Test Scheduled");
    });
    await step("start scheduled test",async()=>{
      const [response]=await Promise.all([functionReply(a,"startTesting"),a.locator("#btn-start").click()]);
      assert.ok(response.ok());
      await assertState("TESTING");
      await panelState(a,"Test in Progress");
    });
    record("Coach UI: scheduled and started a test");
    const links = await step("generate panel links in Test Session",async()=>{
      await a.goto(cleanUrl("/coaches/testing/testing-command-center.html").href);
      for(const [key,value] of Object.entries({uid:athleteId,athleteName:"Synthetic QA Progression",testDate:date,coachA:coaches[0].uid,coachB:coaches[1].uid}))
        await a.locator("#"+key).fill(value);
      await a.locator("#generateBtn").click();
      const out=[];
      for(const id of ["launchA","launchB","launchLive"]){
        const u=cleanUrl(await a.locator("#"+id).getAttribute("href"));
        assert.equal(u.searchParams.get("uid"),athleteId);
        assert.ok(u.searchParams.get("sessionId"));
        out.push(u.href);
      }
      return out;
    });
    await step("submit Coach A and Coach B scores",async()=>{
      for(const [page,link] of [[a,links[0]],[b,links[1]]]){
        await page.goto(link);
        const controls=page.locator(".score-btn[data-score='5']");
        await controls.first().waitFor({state:"visible"});
        assert.equal(await controls.count(),20);
        for(const control of await controls.all()) await control.click();
        await page.locator("#testDate").fill(date);
        await clickDialog(page,"#saveBtn",/^Saved/);
      }
    });
    record("Coach UI: both panel scores submitted");
    await step("read both panel scores on Results Board",async()=>{
      await a.goto(links[2]);
      await a.getByText("Tests counted: 2",{exact:true}).waitFor({state:"visible"});
    });
    await step("submit Finalize Result and inspect the staging reply",async()=>{
      const [response] = await Promise.all([
        functionReply(a,"finalizeTestingSession"),
        clickDialog(a,"#finalizeBtn",/^(Result finalized: (PASS|FAIL)|Finalization failed: .+)$/)
      ]);
      const envelope = await response.json().catch(()=>null);
      const code = String(envelope?.error?.status||"").replace(/[^A-Z_]/g,"").slice(0,45);
      const message = String(envelope?.error?.message||"");
      const policy = /^(TWO_TO_THREE_PANEL_SUBMISSIONS_REQUIRED|MALFORMED_BASE_CHECK_SUBMISSION|INVALID_PANEL_SLOT|MALFORMED_PANEL_SCORES|MALFORMED_PANEL_SCORE_VALUE|PANEL_TOTAL_MISMATCH|DUPLICATE_PANEL_SLOT|DUPLICATE_PANEL_COACH|MISSING_REQUIRED_PANEL_SLOT)$/.test(message)?message:"";
      console.log("Finalize Result reply: HTTP "+response.status()+(code?" "+code:"")+(policy?" "+policy:""));
      assert.ok(response.ok());
      assert.equal(envelope?.result?.result,"PASS");
      await a.getByText(/^Authoritative PASS:/).waitFor({state:"visible"});
    });
    await step("verify saved result enters cooldown without promotion",async()=>{
      await assertState("COOLDOWN");
      const s=await read();assert.equal(s.testing.baseCheckV1?.decision,"PASS");assert.equal(s.tier,"T0");assert.equal(s.xp,1000);assert.equal(s.xpLifetime,4321);
    });
    record("Coach UI: finalized PASS, saved cooldown and retained rank");
    await step("Coach panel shows cooldown",async()=>{
      await a.goto(panel);
      await panelState(a,"Cooldown");
    });
    await step("promotion control is hidden during cooldown",async()=>{
      assert.equal(await a.locator("#btn-promote").isVisible(),false);
    });
    record("Coach UI: cooldown blocked promotion");
    // Evaluate the planner independently; a failure must not mask the promotion result.
    let planner;
    try {
      planner=await pageFor(coaches[0],"/coaches/ceremonies/index.html");
      await checkCeremony(planner,"cooldown appears as planning only",/Cooldown.*planning only/i);
    } catch {
      rosterIssues.push("fictional coach could not sign in to the ceremony planner");
    }
    await step("explicit promotion after simulated cooldown",async()=>{
      await advance();
      await a.goto(panel);
      const btn=a.locator("#btn-promote");
      await panelState(a,"Cooldown");
      await btn.waitFor({state:"visible"});
      await btn.click();
      await a.getByText(/Promoted one rank to T1/).first().waitFor({state:"visible"});
      const s=await read();assert.equal(s.tier,"T1");assert.equal(s.xp,0);assert.equal(s.xpLifetime,4321);assert.equal(s.stripeCount,0);
    });
    record("Coach UI: explicit promotion advanced one rank and preserved lifetime XP");
    if(planner) await checkCeremony(planner,"promoted athlete appears as promotion recorded",/Promotion recorded/i);
    if(rosterIssues.length) throw Error("Ceremony roster acceptance incomplete: "+rosterIssues.join("; "));
    record("Coach UI: ceremony planning roster passed; saving a ceremony date is not implemented");
  } finally {
    await Promise.allSettled(contexts.map(c=>c.close()));
    await browser.close();
  }
}
