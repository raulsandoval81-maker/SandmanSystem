import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {allowed} from "./browser_policy.mjs";
const project="sandman-combat-staging",origin="https://sandman-combat-staging.web.app";
const fixture=JSON.parse(process.env.COMPETITION_FIXTURE||"{}");
const cfg=JSON.parse(process.env.P0_STAGING_FIXTURES||"{}").roles.coach,password=process.env.P0_STAGING_PASSWORD;
assert.equal(cfg.uid,"staging-coach-wrestling");
assert.ok(/@example\.(com|org|net|invalid)$/.test(cfg.email)&&password?.length>=12);
assert.ok(/^staging-comp-1495-[0-9]+$/.test(fixture.eventId)&&fixture.host==="santa-ynez-valley"&&Object.values(fixture.ids).every(x=>/^F4_COMP1495_[0-9]+_[A-Z]+$/.test(x)));
const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
const browser=await chromium.launch({headless:true});
const note="Synthetic local match observation";
let awardsAttempted=0,allowedWrites=0;
try{
 const page=await browser.newPage({viewport:{width:1366,height:900}});
 await page.route("**/*",route=>{
  const req=route.request();let body=null;try{body=req.postDataJSON()}catch{}
  if(req.method()==="POST"&&new URL(req.url()).pathname.endsWith("/xpHttp"))awardsAttempted++;
  const permitted=allowed({url:req.url(),method:req.method(),body},fixture);
  if(permitted&&req.method()==="POST"&&new URL(req.url()).pathname==="/upsertCompetitionEvent")allowedWrites++;
  return permitted?route.continue():route.abort();
 });
 await page.goto(origin+"/staging-environment.json");
 const marker=JSON.parse(await page.locator("body").innerText());assert.equal(marker.projectId,project);assert.equal(marker.syntheticDataOnly,true);
 const session=await page.evaluate(async({email,password,project})=>{
  const {auth}=await import("/assets/js/firebase-init.js");
  const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
  if(auth.app.options.projectId!==project)return null;
  const {user}=await signInWithEmailAndPassword(auth,email,password);const {claims}=await user.getIdTokenResult();
  return {uid:user.uid,synthetic:claims.synthetic,aud:claims.aud,environment:claims.environment};
 },{email:cfg.email,password,project});
 assert.deepEqual(session,{uid:cfg.uid,synthetic:true,aud:project,environment:"staging"});
 // Verify the actual landing page, then open one exact synthetic event in Schedule.
 await page.goto(origin+"/coaches/competition/");
 for(const name of ["Competition Schedule","Competition Attendance","Weekend Clipboard","Event Log","Arena XP","Athlete Tracking"]){
  await page.getByRole("link",{name:new RegExp(name)}).first().waitFor({state:"visible",timeout:25000});
 }
 const route=origin+"/coaches/competition-schedule/?competitionLinked=1&eventId="+fixture.eventId;
 await page.goto(route);
 const dialog=page.getByRole("dialog",{name:"Competition Attendance"});
 await dialog.waitFor({state:"visible",timeout:30000});
 const field=k=>dialog.locator("fieldset").filter({hasText:fixture.names[k]});
 await field("local").waitFor({state:"visible",timeout:25000});await field("visitor").waitFor({state:"visible",timeout:25000});
 assert.match(await field("visitor").innerText(),/Approved visitor/);
 assert.equal(await field("denied").count(),0);assert.equal(await field("archived").count(),0);
 // Plan first; no athlete is checked in just because planned.
 for(const k of ["local","visitor","absent","noncompeted"])await field(k).getByRole("checkbox",{name:"Intended participant"}).check();
 await dialog.getByRole("button",{name:"Save competition attendance"}).click();await dialog.waitFor({state:"hidden",timeout:25000});
 await page.goto(route);await dialog.waitFor({state:"visible",timeout:25000});await field("local").waitFor({state:"visible",timeout:25000});
 for(const k of ["local","visitor","absent","noncompeted"]){
  assert.equal(await field(k).locator("select").inputValue(),"unconfirmed");
  assert.equal(await field(k).getByRole("checkbox",{name:"Intended participant"}).isChecked(),true);
  await field(k).locator("select").selectOption(k==="absent"?"absent":"present");
 }
 await dialog.getByRole("button",{name:"Save competition attendance"}).click();await dialog.waitFor({state:"hidden",timeout:25000});
 const eventParams="?competitionLinked=1&eventId="+fixture.eventId;
 await page.goto(origin+"/coaches/execution/arena-flow/"+eventParams);
 const panel=page.locator("#linkedCompetition");
 await panel.getByText("3 confirmed present. Not an XP award.",{exact:true}).waitFor({state:"visible",timeout:25000});
 for(const k of ["local","visitor","noncompeted"])assert.match(await panel.innerText(),new RegExp(fixture.names[k]));
 assert.ok(!(await panel.innerText()).includes(fixture.names.absent));
 await panel.getByRole("link",{name:"Next · Event Log"}).click();
 const result= k=>panel.locator("fieldset").filter({hasText:fixture.names[k]});
 await result("local").waitFor({state:"visible",timeout:25000});assert.equal(await result("absent").count(),0);
 await result("local").locator("select").selectOption("competed");
 await result("local").getByRole("checkbox",{name:"Placed / podium"}).check();
 await result("local").getByRole("textbox",{name:"Match results / observations"}).fill(note);
 await result("visitor").locator("select").selectOption("wrestled-win");
 await result("noncompeted").locator("select").selectOption("did-not-compete");
 await panel.getByRole("button",{name:"Save verified results"}).click();
 await panel.getByText("Results saved. No XP awarded.",{exact:true}).waitFor({state:"visible",timeout:25000});
 // Refresh demonstrates results persist on the same canonical event.
 await page.reload();await result("local").waitFor({state:"visible",timeout:25000});
 assert.equal(await result("local").locator("select").inputValue(),"competed");
 assert.equal(await result("local").getByRole("textbox",{name:"Match results / observations"}).inputValue(),note);
 await panel.getByRole("link",{name:"Next · Arena XP"}).click();
 await panel.getByRole("heading",{name:"Verified participants · Arena XP"}).waitFor({state:"visible",timeout:25000});
 const localAward=panel.locator("section").filter({hasText:fixture.names.local}),visitorAward=panel.locator("section").filter({hasText:fixture.names.visitor});
 await localAward.getByRole("button",{name:"Weekend Battle · 15 XP"}).waitFor({state:"visible"});
 assert.equal(await localAward.getByRole("button",{name:"Podium · 5 XP"}).isEnabled(),true);
 assert.equal(await visitorAward.getByRole("button",{name:"Weekend Battle · 15 XP"}).isEnabled(),true);
 assert.ok(!(await panel.innerText()).includes(fixture.names.absent));assert.ok(!(await panel.innerText()).includes(fixture.names.noncompeted));
 assert.equal(await visitorAward.getByRole("link",{name:"Athlete Tracking"}).count(),0);
 await localAward.getByRole("link",{name:"Athlete Tracking"}).click();
 await panel.getByRole("heading",{name:"Verified competition history"}).waitFor({state:"visible",timeout:25000});
 await panel.getByText(note,{exact:true}).waitFor({state:"visible",timeout:25000});
 // Phone-sized view: actual new panel is within viewport; no awards.
 await page.setViewportSize({width:360,height:780});
 const rect=await panel.boundingBox();assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=361);
 assert.equal(awardsAttempted,0);assert.equal(allowedWrites,3);
 console.log("PASS signed-in six-step browser flow; only 3 exact fixture writes; zero XP requests.");
}finally{await browser.close();}
