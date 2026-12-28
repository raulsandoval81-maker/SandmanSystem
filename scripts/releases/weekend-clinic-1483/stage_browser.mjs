import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { safe } from "./stage_browser_policy.mjs";
const project="sandman-combat-staging", origin="https://sandman-combat-staging.web.app";
const host="santa-ynez-valley", ids=JSON.parse(process.env.CLINIC_FIXTURE_IDS||"{}");
const config=JSON.parse(process.env.P0_STAGING_FIXTURES||"{}").roles.coach;
const password=process.env.P0_STAGING_PASSWORD;
assert.equal(config.uid,"staging-coach-wrestling");
assert.ok(/@example\.(com|org|net|invalid)$/.test(config.email)&&password?.length>=12);
assert.ok(Object.values(ids).every(x=>/^staging-clinic-1483-\d+-(visitor|denied|archived)$/.test(x)));
const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 const rosterStatuses=[];
 page.on("response",r=>{const u=new URL(r.url()); if((u.origin===origin&&u.pathname==="/xp")||u.pathname==="/xpHttp") rosterStatuses.push(r.status());});
 await page.route("**/*",route=>safe(route.request())?route.continue():route.abort());
 await page.goto(origin+"/staging-environment.json");
 const marker=JSON.parse(await page.locator("body").innerText());
 assert.equal(marker.projectId,project);assert.equal(marker.syntheticDataOnly,true);
 const session=await page.evaluate(async ({email,password,project})=>{
   const {auth}=await import("/assets/js/firebase-init.js");
   const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
   if(auth.app.options.projectId!==project)return null;
   const {user}=await signInWithEmailAndPassword(auth,email,password);
   const {claims}=await user.getIdTokenResult();
   return {uid:user.uid,synthetic:claims.synthetic,aud:claims.aud,environment:claims.environment};
 },{email:config.email,password,project});
 assert.deepEqual(session,{uid:config.uid,synthetic:true,aud:project,environment:"staging"});
 await page.goto(origin+"/coaches/practice/index.html");
 const link=page.getByRole("link",{name:/Verify Weekend Clinic/});
 await link.waitFor({state:"visible",timeout:25000});
 await link.click();await page.waitForURL("**/coaches/daily-xp/?category=weekend-clinic");
 await page.locator("#clinicHost").waitFor({state:"visible",timeout:25000});
 await page.locator("#clinicHost").fill(host);
 await page.locator("#clinicHost").dispatchEvent("change");
 await page.locator("#clinicDiscipline").selectOption("wrestling");
 const visitor=page.locator(`tr[data-id="${ids.visitor}"]`);
 try { await visitor.waitFor({state:"visible",timeout:25000}); } catch(error) { console.error("Clinic roster UI timed out; HTTP statuses:",JSON.stringify(rosterStatuses)); throw error; }
 assert.match(await visitor.innerText(),/Approved visitor/);
 assert.equal(await page.locator(`tr[data-id="${ids.denied}"]`).count(),0);
 assert.equal(await page.locator(`tr[data-id="${ids.archived}"]`).count(),0);
 assert.equal(await page.locator("#weekendClinic").isVisible(),true);
 console.log("Signed-in staging Coach clinic screen passed; no award submitted.");
}finally{await browser.close();}
