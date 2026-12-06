import { pathToFileURL } from "node:url";
const project="sandman-combat-staging", origin="https://"+project+".web.app";
const managed="https://us-central1-"+project+".cloudfunctions.net";
let step="fixture setup", browser;
function need(ok){if(!ok) throw new Error("Check failed");}
function allowed(r,own) {
  const u=new URL(r.url()), m=r.method();
  if (u.origin===origin || u.origin==="https://www.gstatic.com") return m==="GET" || m==="HEAD";
  if (u.origin==="https://identitytoolkit.googleapis.com") return m==="POST"&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if (u.origin==="https://securetoken.googleapis.com") return m==="POST"&&u.pathname==="/v1/token";
  if (u.origin==="https://firestore.googleapis.com") {
    const proj="projects/"+project+"/databases/(default)";
    if (u.pathname==="/google.firestore.v1.Firestore/Listen/channel") return ["POST","GET"].includes(m)&&u.searchParams.get("database")===proj;
    return ["GET","HEAD"].includes(m)&&u.pathname.startsWith("/v1/"+proj+"/");
  }
  if (u.origin===managed && ["/spartanSessionCall","/getAthleteProfileFeed"].includes(u.pathname)) {
    if (m==="OPTIONS") return true;
    if (m!=="POST") return false;
    try{const d=r.postDataJSON()?.data;return d?.athleteId===own &&
      (u.pathname==="/spartanSessionCall"?d.action==="load":d.authorizeOnly===true);
    }catch{return false;}
  }
  return false;
}
try {
  const f=JSON.parse(process.env.P0_STAGING_FIXTURES||"{}"), own=f.ownAthlete, fixture=f.roles?.athlete;
  const password=process.env.P0_STAGING_PASSWORD;
  const perRun = /^F4_STAGING_ARSENAL_[0-9]{6,20}$/.test(own || "") &&
    own === "F4_STAGING_ARSENAL_"+process.env.GITHUB_RUN_ID && fixture?.uid === own &&
    fixture.email === own.toLowerCase()+"@example.invalid" && process.env.P0_EPHEMERAL_ARSENAL_FIXTURE==="true";
  const priorFixture=typeof own==="string"&&/^staging-[a-zA-Z0-9_-]+$/.test(own)&&/^staging-[a-zA-Z0-9_-]+$/.test(fixture?.uid||"")&&/^[^@\s]+@example\.(com|net|org|invalid)$/.test(fixture?.email||"");
  need((priorFixture||perRun)&&password);
  const marker=await (await fetch(origin+"/staging-environment.json",{redirect:"error"})).json();
  need(marker.projectId===project&&marker.environment==="staging"&&marker.syntheticDataOnly===true);
  const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  browser=await chromium.launch({headless:true});
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
  await ctx.route("**/*",r=>allowed(r.request(),own)?r.continue():r.abort());
  const page=await ctx.newPage();
  step="synthetic sign-in";
  await page.goto(origin+"/staging-environment.json");
  need(new URL(page.url()).origin===origin);
  const result=await page.evaluate(async ({email,password,uid,project,own})=>{
    const {auth}=await import("/assets/js/firebase-init.js");
    const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
    if(auth.app.options.projectId!==project) return null;
    const {user}=await signInWithEmailAndPassword(auth,email,password);
    const token=await user.getIdTokenResult();
    if(user.uid!==uid||token.claims.aud!==project||token.claims.synthetic!==true) return null;
    const {resolveSignedInSelfAthlete}=await import("/assets/js/athlete-dashboard-data.js");
    const {athleteId,athlete}=await resolveSignedInSelfAthlete();
    if(!athlete||athleteId!==own) return null;
    const {athleteExperience}=await import("/assets/js/athlete-journey-routes.js");
    return {experience:athleteExperience(athlete,athleteId), profileType:athlete.profileType,
      disciplines:athlete.disciplines||{}, primary:athlete.primaryDiscipline||athlete.discipline||athlete.art||athlete.sport,
      earnedShared:athlete.unlocks?.strength===true, legacy:athlete.legacyAthlete===true||athlete.legacy===true,
      root:{stripeCount:athlete.stripeCount,stripesEarned:athlete.stripesEarned,stripes:athlete.stripes,
        xp:athlete.xp,currentTierXP:athlete.currentTierXP,tier:athlete.tier,rankName:athlete.rankName,
        progressionTier:athlete.progressionTier,tierCode:athlete.tierCode,tierName:athlete.tierName,rank:athlete.rank}};
  },{email:fixture.email,password,uid:fixture.uid,project,own});
  need(result?.experience==="mini"||result?.experience==="full");
  console.log("PASS: staging-only synthetic sign-in and ownership");
  step="canonical Hub routing";
  await page.goto(origin+"/athletes/hub/");
  await page.waitForURL(u=>u.origin===origin&&u.pathname===("/athletes/hub/"+result.experience+"-hub.html")&&u.searchParams.get("id")===own,{timeout:12000});
  console.log("PASS: verified athlete sent to correct Mini or Full Hub");
  const goArsenal=async(sport="")=>{
    const u=new URL("/athletes/arsenal/",origin);if(sport)u.searchParams.set("discipline",sport);
    await page.goto(u.href);
    await page.waitForURL(u=>u.origin===origin&&u.pathname===("/athletes/arsenal/"+(result.experience==="mini"?"mini-arsenal.html":"arsenal.html"))&&u.searchParams.get("id")===own,{timeout:12000});
  };
  if(result.experience==="full"){
    step="matching Full Arsenal cards";
    await goArsenal();
    await page.locator("#strength-card .lane-subtitle").getByText(/^Spartan/).first().waitFor({timeout:10000}).catch(async()=>{
      need((await page.locator("#strength-card .lane-subtitle").textContent()).trim().startsWith("Spartan"));
    });
    need((await page.locator("#honor-card .lane-subtitle").textContent()).trim().startsWith("Character"));
    need((await page.locator("#strength-card h2").textContent()).trim().startsWith("Strength"));
    need((await page.locator("#honor-card h2").textContent()).trim().startsWith("Honor"));
    console.log("PASS: matching Strength and Honor labels in Full Arsenal");
  }
  const record=sport=>result.primary===sport?result.root:result.disciplines[sport];
  if(result.experience!=="full"||result.profileType!=="teen"||!record("wrestling")||!record("boxing")){
    console.log("NOT RUN: teen Wrestling/Boxing comparison requires a staging fixture enrolled in both disciplines.");
    console.log("SIGNED-IN VERIFICATION PARTIAL");
    if (perRun) throw new Error("Ephemeral fixture did not exercise both sports");
  }else{
    step="teen profile discipline switch";
    await page.goto(origin+"/athletes/profile/?discipline=wrestling");
    await page.waitForURL(u=>u.origin===origin&&u.pathname==="/athletes/profile/athlete-profile.html",{timeout:12000});
    const checkProfile=async(sport)=>{
      const expected=await page.evaluate(({r,sport})=>import("/athletes/profile/development-progress.js").then(m=>m.profilePath2LegendBelt(m.profileCombatTier(r),sport)),{r:record(sport),sport});
      await page.locator("#rankBar .sm-belt-body."+expected).waitFor({timeout:10000});
      const xp=Math.max(0,Math.round(Number(record(sport).xp??record(sport).currentTierXP??0)||0));
      const txt=(await page.locator("#xpText").textContent()).trim();
      need(new RegExp("^"+xp+"(?:\\s*/|\\s+XP)").test(txt));
    };
    await checkProfile("wrestling");
    await page.locator(".rank-portrait__discipline select").selectOption("boxing");
    await page.waitForURL(u=>u.searchParams.get("discipline")==="boxing",{timeout:12000});
    await checkProfile("boxing");
    console.log("PASS: Wrestling and Boxing belt and XP switched to their own progression");
    // The Combat link is populated when Arsenal has resolved the athlete and sport.
    // Do not use Strength or Honor marketing copy as an access-readiness signal.
    const waitForArsenalSport=async(sport)=>{
      await page.waitForFunction(({sport,own})=>{
        const href=document.querySelector("#combat-card")?.getAttribute("href");
        if(!href) return false;
        const url=new URL(href,location.origin);
        return url.origin===location.origin&&url.pathname==="/athletes/arsenal/combat/"&&
          url.searchParams.get("discipline")===sport&&url.searchParams.get("id")===own;
      },{sport,own},{timeout:12000});
    };
    const checkArsenalAccess=async(lane,open)=>{
      const card=page.locator("#"+lane+"-card");
      const href=await card.getAttribute("href"), disabled=await card.getAttribute("aria-disabled");
      if(open){
        need(Boolean(href)&&disabled!=="true");
        const url=new URL(href,origin);
        need(url.origin===origin&&url.pathname==="/athletes/arsenal/"+lane+"/"&&url.searchParams.get("id")===own);
      }else{
        need(href===null&&disabled==="true");
      }
      return card;
    };
    if(!perRun){
      for(const sport of ["wrestling","boxing"]){
        step="Arsenal readiness ("+sport+")";
        await goArsenal(sport);
        await waitForArsenalSport(sport);
        const r=result.disciplines[sport]||record(sport);
        const open=result.earnedShared||Number(r.stripeCount??r.stripesEarned??r.stripes??0)>=(result.legacy?2:1);
        step="Strength access ("+sport+")";
        await checkArsenalAccess("strength",open);
      }
      console.log("PASS: Strength access matched each discipline’s unchanged eligibility");
    }
    if(perRun){
      for(const [sport,xp,cap,percent,open] of [
        ["wrestling","640","1,600","40%",true],
        ["boxing","180","1,000","18%",false],
      ]){
        step="Home Base XP and lock messages ("+sport+")";
        await page.goto(origin+"/athletes/hub/?discipline="+sport);
        await page.waitForURL(u=>u.origin===origin&&u.pathname==="/athletes/hub/full-hub.html"&&
          u.searchParams.get("id")===own&&u.searchParams.get("discipline")===sport,{timeout:12000});
        const combat=page.locator(".athlete-status-card--combat");
        await combat.getByText(xp+" / "+cap+" XP",{exact:true}).waitFor({timeout:12000});
        need((await combat.locator("strong").textContent()).includes(percent+" to next rank"));
        for(const lane of ["strength","honor"]){
          const card=page.locator(".athlete-status-card--"+lane);
          need(((await card.locator("strong").textContent()).trim()!=="Not yet unlocked")===open);
          if(!open)need(/Earn Stripe [12] in this sport/.test(await card.textContent()));
        }
        step="Arsenal readiness ("+sport+")";
        await goArsenal(sport);
        await waitForArsenalSport(sport);
        for(const lane of ["strength","honor"]){
          step="Arsenal "+lane+" access ("+sport+")";
          const card=await checkArsenalAccess(lane,open);
          if(!open){
            step="Arsenal "+lane+" lock explanation ("+sport+")";
            need(/^Earn Stripe [12] in Boxing\b/i.test((await card.locator("p").textContent()).trim()));
          }
        }
        console.log("PASS: Home Base and Arsenal "+sport+" access matched staging fixture expectations");
        if(open){
          step="Strength opens Spartan first";
          await page.locator("#strength-card").click();
          await page.waitForURL(u=>u.origin===origin&&/^\/athletes\/arsenal\/strength\/(?:index\.html)?$/.test(u.pathname),{timeout:12000});
          const primary=page.locator("#strength-spartan-assigned");
          await primary.waitFor({state:"visible",timeout:12000});
          need((await primary.getAttribute("href"))==="/athletes/lanes/f4-conditioning/?spartan=assigned");
          need(/Start Spartan|Continue Spartan|View Spartan Progress/.test(await primary.locator(".chapter-title").textContent()));
          need((await primary.locator("..").locator("a").first().getAttribute("id"))==="strength-spartan-assigned");
          step="Optional Iron Work coach phase";
          const iron=page.locator("#strength-iron-work"), status=page.locator(".lane-desc");
          await page.waitForFunction(()=>!document.querySelector("#strength-iron-work").hidden||
            /season is unavailable/.test(document.querySelector(".lane-desc").textContent),undefined,{timeout:12000});
          need(/Iron Work is optional/.test(await status.textContent()));
          if(await iron.isVisible()){
            need(/^Iron Work · (Preseason|In-Season|Postseason)$/.test((await iron.locator(".chapter-title").textContent()).trim()));
            need((await iron.getAttribute("href")).startsWith("/athletes/lanes/strength/?id="));
            console.log("PASS: signed-in Strength lands on Spartan first, with separate optional Iron Work");
          }else{
            console.log("PASS: signed-in Strength lands on Spartan first");
            console.log("NOT RUN: no verified coach season was available to display the optional Iron Work card");
          }
        }
      }
      console.log("PASS: both disciplines showed their actual XP and consistent Home Base and Arsenal locks");
    }
    console.log("SIGNED-IN VERIFICATION PASS");
  }
}catch{console.error("SIGNED-IN VERIFICATION STOPPED: "+step);process.exitCode=1;}
finally{if(browser)await browser.close();}
