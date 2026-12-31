import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";

const { chromium } = await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR, "node_modules/playwright/index.mjs")));
const origin = "https://competition-fixture.test";
const hub = fs.readFileSync("public/coaches/competition/index.html", "utf8");
const shell = fs.readFileSync("public/coaches/_ui/coach-shell.js", "utf8");
const shellCss = fs.readFileSync(process.env.SHELL_CSS, "utf8");
const opsCss = fs.readFileSync(process.env.OPS_CSS, "utf8");
const labels = ["Plan Competition","Quick Start Clipboard","Record Past Competition","Manual Arena XP"];
const links = ["/coaches/competition-schedule/","/coaches/execution/arena-flow/","/coaches/competition-schedule/?view=history","/coaches/arena-xp/"];

// Synthetic Coach, intercepted resources only. No user credentials or live app requests.
async function fixture(page, allowed=true) {
  const assets = new Map([
    ["/coaches/competition/",[hub,"text/html"]],
    ["/coaches/_ui/coach-shell.js",[shell,"text/javascript"]],
    ["/coaches/_ui/coach-shell.css",[shellCss,"text/css"]],
    ["/coaches/_ui/operations-hub.css",[opsCss,"text/css"]],
    ["/assets/js/coach-guard.js",[
      allowed
        ? 'export async function requireCoach(){return {staff:{displayName:"Coach Fixture"}};} export function coachLoginUrl(){return "/coaches/auth/login.html";}'
        : 'export async function requireCoach(){throw Error("denied");} export function coachLoginUrl(){return "/coaches/auth/login.html";}',
      "text/javascript"]],
    ["/assets/js/portal-frame.js",["export function mountFrame(){}","text/javascript"]],
    ["/assets/js/notice-attention.js",["export function drawerRefresh(){return ()=>{}} export function refreshCommunications(){} export function watchAttention(){}","text/javascript"]]
  ]);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    const match = url.origin === origin && assets.get(url.pathname);
    if (!match) return route.abort();
    await route.fulfill({status:200,body:match[0],contentType:match[1]});
  });
}
const b=await chromium.launch({headless:true});
try {
  for(const [width,height] of [[360,850],[390,844],[768,1024],[844,390],[1366,950]]) {
    for(const theme of ["light","dark"]) {
      const page=await b.newPage({viewport:{width,height}});
      await page.addInitScript(theme => localStorage.setItem("coachHubTheme",theme),theme);
      await fixture(page);
      await page.goto(origin+"/coaches/competition/");
      await page.getByText("Coach Fixture",{exact:true}).waitFor();
      await page.locator(".competition-choice-panel").waitFor({state:"visible"});
      assert.equal(await page.locator("main h1").textContent(),"Competition Operations");
      assert.equal(await page.locator("nav[aria-label='Competition tools']").count(),0);
      assert.equal(await page.locator("main .competition-choice").count(),4);
      assert.deepEqual(await page.locator("main .competition-choice h3").allTextContents(),labels);
      assert.deepEqual(await page.locator("main .competition-choice").evaluateAll(es=>es.map(e=>e.getAttribute("href"))),links);
      assert.equal(await page.locator(".competition-start").isVisible(),true);
      assert.ok((await page.locator("#competitionDate").innerText()).trim());
      const columns=await page.locator(".competition-choice-grid").evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length);
      assert.equal(columns,width<=650?1:2);
      const overflow=await page.locator("main").evaluate(e=>e.scrollWidth>e.clientWidth+1);
      assert.equal(overflow,false,"Competition main content overflows at "+width+" "+theme);
      const boxes=await page.locator(".competition-choice").evaluateAll(es=>es.map(e=>{
        const r=e.getBoundingClientRect();return {width:r.width,height:r.height};
      }));
      assert.ok(boxes.every(x=>x.width>120&&x.height>44));
      assert.ok(await page.locator("#coachShellDrawer a[href='/coaches/competition/']").count());
      if(process.env.SCREENSHOT_DIR){
        fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});
        await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,"competition-"+width+"-"+height+"-"+theme+".png"),fullPage:true});
      }
      console.log("PASS", width,height,theme);
      await page.close();
    }
  }
  const denied=await b.newPage();
  await fixture(denied,false);
  await denied.goto(origin+"/coaches/competition/");
  await denied.getByRole("link",{name:"Sign in as Coach"}).waitFor();
  assert.equal(await denied.locator(".competition-choice-panel").isVisible(),false);
  assert.equal(await denied.locator(".competition-start").isVisible(),false);
  await denied.close();
  console.log("PASS denied Coach hides entry and identity");
  console.log("PASS 11 isolated browser checks");
}finally{await b.close();}
