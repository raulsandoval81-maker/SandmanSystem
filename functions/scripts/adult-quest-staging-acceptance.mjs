import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const project="sandman-combat-staging", origin="https://"+project+".web.app";
const repo="raulsandoval81-maker/SandmanSystem", target="11dd8bf0e47171060744b9db1ffdf7fd91f09578";
const version="sites/"+project+"/versions/2d7d8a94a8121728";
const release="sites/"+project+"/channels/live/releases/1797965340749000";
const action="adult-quest-1325-signed-in", approval="APPROVE_ADULT_1325_DISPOSABLE_STAGING_ACCEPTANCE";
const ranks=["Apprentice","Warrior","Hero","Veteran","Master"], caps=[1000,1600,2200,2800,3200], counts=[20,25,30,30,30];
const run=process.env.GITHUB_RUN_ID||"";
const uid=i=>"Q2M_STAGING_ACCEPT_"+run+"_"+i;
const dbName="projects/"+project+"/databases/(default)";
function need(ok){if(!ok)throw Error("Acceptance assertion failed");}
function guard(){
  const e=process.env;
  need(e.GITHUB_REPOSITORY===repo&&e.GITHUB_WORKFLOW_REF===repo+"/.github/workflows/staging-exact-sha-release.yml@refs/heads/main"&&
    e.GITHUB_EVENT_NAME==="workflow_dispatch"&&e.GITHUB_REF==="refs/heads/main"&&e.GITHUB_RUN_ATTEMPT==="1"&&/^\d{6,20}$/.test(run)&&
    e.CONFIRM_PROJECT===project&&e.CONFIRM_TARGET===target&&e.CONFIRM_HEAD===e.GITHUB_SHA&&/^[a-f0-9]{40}$/.test(e.GITHUB_SHA||"")&&
    e.STAGING_ACTION===action&&e.FIXTURE_APPROVAL===approval);
}
function allowed(req, key, ids){
  const u=new URL(req.url()), m=req.method(), read=["GET","HEAD"].includes(m);
  if(u.origin===origin||u.origin==="https://www.gstatic.com")return read;
  if(u.origin==="https://identitytoolkit.googleapis.com")return m==="POST"&&u.searchParams.get("key")===key&&["/v1/accounts:signInWithPassword","/v1/accounts:lookup"].includes(u.pathname);
  if(u.origin==="https://securetoken.googleapis.com")return m==="POST"&&u.searchParams.get("key")===key&&u.pathname==="/v1/token";
  if(u.origin==="https://firestore.googleapis.com"){
    if(u.pathname==="/google.firestore.v1.Firestore/Listen/channel")return (read||m==="POST")&&u.searchParams.get("database")===dbName;
    return read&&u.pathname.startsWith("/v1/"+dbName+"/");
  }
  if(u.origin!=="https://us-central1-"+project+".cloudfunctions.net")return false;
  if(!["/getAthleteProfileFeed","/getAthleteSkillsSummary","/collectedAthleteAwards","/spartanSessionCall","/challengeBlockCall"].includes(u.pathname))return false;
  if(m==="OPTIONS")return true;
  if(m!=="POST")return false;
  let d;try{d=req.postDataJSON()?.data}catch{return false;}
  if(!d||!ids.includes(d.athleteId||d.uid))return false;
  if(u.pathname==="/collectedAthleteAwards")return d.action==="read";
  if(["/spartanSessionCall","/challengeBlockCall"].includes(u.pathname))return d.action==="load";
  return true;
}
async function hosting(path){
  const r=await fetch(origin+path,{redirect:"error",signal:AbortSignal.timeout(15000)});
  need(r.ok&&new URL(r.url).origin===origin);return r.text();
}
async function baseline(token){
  const r=await fetch("https://firebasehosting.googleapis.com/v1beta1/sites/"+project+"/channels/live/releases?pageSize=1",{headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(15000)});
  need(r.ok);const x=(await r.json()).releases?.[0];need(x?.name===release&&x?.version?.name===version);
  const marker=JSON.parse(await hosting("/staging-environment.json"));need(marker.projectId===project&&marker.environment==="staging"&&marker.syntheticDataOnly===true);
  const runtime=(await hosting("/assets/js/runtime-environment.js")).trim();
  const prefix='export const runtimeEnvironment = "staging";\nexport const runtimeFirebaseConfig = Object.freeze(';
  need(runtime.startsWith(prefix)&&runtime.endsWith(");")&&!runtime.includes("sandmandashboard"));
  const config=JSON.parse(runtime.slice(prefix.length,-2));need(config.projectId===project&&config.authDomain===project+".firebaseapp.com"&&config.appId.startsWith("1:991554514268:")&&config.apiKey);
  return config;
}
function fixture(i){
  const id=uid(i), name="Synthetic Adult "+ranks[i], email=id.toLowerCase()+"@example.invalid";
  const xp=caps[i]/2, row={synthetic:true,syntheticDataOnly:true,adultQuestAcceptanceRun:run,authUid:id,uid:id,name,fullName:name,
    active:true,status:"active",rosterStatus:"active",profileType:"adult",journey:"QUEST2MASTERY",programTrack:"QUEST2MASTERY",
    dateOfBirth:"1998-01-01",locationId:"santa-ynez-valley",academyId:"staging-academy",primaryDiscipline:"mma",discipline:"mma",
    disciplineIds:["mma","boxing"],tier:"T"+i,rankName:ranks[i],xp,xpCap:caps[i],stripeCount:2,
    disciplines:{mma:{active:true,tier:"T"+i,rankName:ranks[i],xp,xpCap:caps[i],stripeCount:2},
      boxing:{active:true,tier:"T0",rankName:"Apprentice",xp:0,xpCap:1000,stripeCount:0}}};
  return {id,name,email,i,xp,row};
}
async function browserTest(){
  guard();const i=Number(process.env.FIXTURE_RANK);need(Number.isInteger(i)&&i>=0&&i<5);
  const f=fixture(i), other=uid((i+1)%5), password=process.env.FIXTURE_PASSWORD,key=process.env.FIXTURE_API_KEY;
  need(password&&key&&!!process.env.P0_PLAYWRIGHT);
  const {chromium}=await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  const browser=await chromium.launch({headless:true});let stage="browser", failures=[];
  async function test(label,fn){stage=label;try{await fn();console.log("PASS "+ranks[i]+" "+label);}catch{failures.push(label);console.log("FAIL "+ranks[i]+" "+label);}}
  try{
    for(const width of [390,1440]){
      const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:"block"});
      await ctx.route("**/*",r=>allowed(r.request(),key,[f.id,other])?r.continue():r.abort());
      const p=await ctx.newPage();p.setDefaultTimeout(10000);
      // Only the disposable Apprentice profile, after owner/progression checks passed.
      async function preview(page){
        if(i!==0)return;
        need(!!process.env.RUNNER_TEMP);
        const dir=join(process.env.RUNNER_TEMP,"adult-quest-preview"); mkdirSync(dir,{recursive:true});
        await p.screenshot({path:join(dir,`${width}-${page}.png`),fullPage:true,animations:"disabled",timeout:15000});
      }
      const path=(s,d="mma",id=f.id)=>origin+s+"?id="+encodeURIComponent(id)+"&discipline="+d;
      const go=async(s,d="mma",id=f.id)=>p.goto(path(s,d,id),{waitUntil:"domcontentloaded"});
      const tree="/athletes/arsenal/combat/q2m/mma/study/skilltree.html";
      try{
        await test(width+" sign-in and verified ownership",async()=>{
          await p.goto(origin+"/staging-environment.json");
          need(await p.evaluate(async({email,password,id,project})=>{
            const {auth}=await import("/assets/js/firebase-init.js");
            if(auth.app.options.projectId!==project)return false;
            const {signInWithEmailAndPassword}=await import("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js");
            const {user}=await signInWithEmailAndPassword(auth,email,password);
            const {claims}=await user.getIdTokenResult();
            if(user.uid!==id||claims.aud!==project||claims.synthetic!==true)return false;
            const {resolveSignedInSelfAthlete}=await import("/assets/js/athlete-dashboard-data.js");
            const a=await resolveSignedInSelfAthlete();return a.athleteId===id&&a.athlete?.synthetic===true;
          },{email:f.email,password,id:f.id,project}));
        });
        if(failures.includes(width+" sign-in and verified ownership"))continue;
        await test(width+" Home Base and rank art",async()=>{
          await go("/athletes/hub/full-hub.html");await p.locator("#homeWelcomeGarden").waitFor({state:"visible"});
          await p.waitForFunction(rank=>{const el=document.querySelector("#homeWelcomeGarden");return el?.complete&&el.naturalWidth>0&&el.src.includes("older-"+rank);},ranks[i].toLowerCase());
          need((await p.locator("#homeWelcomeTitle").textContent()).includes(f.name));
          need(await p.locator(".athlete-journey-grid .athlete-journey-card").count()===4);
          await preview("01-home-base");
        });
        await test(width+" My Progress rank, belt, XP",async()=>{
          await go("/athletes/profile/adult-profile.html");
          await p.waitForFunction(rank=>document.querySelector("#out-rank")?.textContent.trim()===rank,ranks[i]);
          need((await p.locator("#rankBar").innerHTML()).includes("belt"));
          await p.waitForFunction(x=>document.querySelector("#xpText")?.textContent.replaceAll(",","").includes(String(x)),f.xp);
          const xp=(await p.locator("#xpText").textContent()).replaceAll(",","");
          need(xp.includes(String(f.xp))&&xp.includes(String(caps[i])));
          need((await p.locator("#xpPercent").textContent()).includes("50"));
          await preview("02-my-progress");
        });
        await test(width+" secondary explicit zero XP",async()=>{
          await go("/athletes/profile/adult-profile.html","boxing");
          await p.waitForFunction(()=>document.querySelector("#out-rank")?.textContent.trim()==="Apprentice");
          await p.waitForFunction(()=>/^0\s*\//.test(document.querySelector("#xpText")?.textContent.trim()||""));
          const xp=(await p.locator("#xpText").textContent()).replaceAll(",","");
          need(/^0\s*\//.test(xp.trim())&&(await p.locator("#xpPercent").textContent()).includes("0%"));
        });
        await test(width+" Arsenal direct MMA link",async()=>{
          await go("/athletes/arsenal/arsenal.html");
          await p.waitForFunction(t=>document.querySelector("#combat-card")?.getAttribute("href")?.includes(t),tree);
          const href=new URL(await p.locator("#combat-card").getAttribute("href"),origin);
          need(href.origin===origin&&href.pathname===tree&&href.searchParams.get("id")===f.id);
          await preview("03-arsenal");
        });
        await test(width+" MMA rank study and locked tiers",async()=>{
          await go(tree);await p.locator("#mmaTree").waitFor({state:"visible"});
          for(let n=0;n<5;n++){
            const row=p.locator('[data-tier="T'+n+'"].rank-tree');need(await row.count()===1);
            need((await row.textContent()).includes(ranks[n]));
            need(await row.locator(".simple-skill").count()===(n<=i?counts[n]:0));
            need((await row.getAttribute("class")).includes(n>i?"locked-rank":n===i?"current-rank":"rank-tree"));
          }
          const paths=await p.locator(".simple-skill").evaluateAll(els=>els.map(el=>el.dataset.cardPath));
          need(new Set(paths).size===paths.length);
          await preview("04-mma-skill-tree");
        });
        if(width===390){
          await test("cross-athlete tree denied",async()=>{
            await go(tree,"mma",other);
            const result=await p.waitForFunction(({own,foreign,tree})=>{
              const u=new URL(location.href), root=document.querySelector("#mmaTree");
              const invisible=!root||root.hidden||root.getClientRects().length===0;
              if(u.origin!==location.origin||!invisible)return false;
              if(u.pathname===tree&&u.searchParams.get("id")===foreign&&
                document.querySelector("#skillTreeMessage")?.textContent==="Unable to verify your MMA assignment and rank. Contact your coach.")return "explicit denial";
              if(["/athletes/arsenal/","/athletes/arsenal/arsenal.html"].includes(u.pathname)&&u.searchParams.get("id")===own)return "verified own Arsenal redirect";
              return false;
            },{own:f.id,foreign:other,tree});
            console.log("Foreign ID outcome: "+await result.jsonValue());
            need(!(await p.locator("#mmaTree").isVisible()));
          });
          if(i===0)await test("anonymous collections denied at Firebase callable",async()=>{
            const r=await fetch("https://us-central1-"+project+".cloudfunctions.net/collectedAthleteAwards",{
              method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({data:{action:"read",athleteId:f.id}}),
              redirect:"error",signal:AbortSignal.timeout(15000)});
            const body=await r.json();need(r.status===401&&body.error?.status==="UNAUTHENTICATED");
          });
          await test("MMA skills and collections callable self/other",async()=>{
            await p.goto(origin+"/staging-environment.json");
            const res=await p.evaluate(async({id,other})=>{
              const {functions,httpsCallable}=await import("/assets/js/firebase-init.js");
              const call=async(name,data)=>{try{const r=await httpsCallable(functions,name)(data);return {ok:true,data:r.data};}catch(e){return {ok:false,code:e.code||"unknown"};}};
              const skills=await call("getAthleteSkillsSummary",{athleteId:id,discipline:"mma"});
              const awards=await call("collectedAthleteAwards",{athleteId:id,action:"read"});
              const otherSkills=await call("getAthleteSkillsSummary",{athleteId:other,discipline:"mma"});
              const otherAwards=await call("collectedAthleteAwards",{athleteId:other,action:"read"});
              return {skills:skills.ok&&skills.data?.athleteId===id&&Array.isArray(skills.data?.skills),
                awards:awards.ok&&Array.isArray(awards.data?.records)&&Array.isArray(awards.data?.legacyBadges),skillsCode:skills.code||"ok",awardsCode:awards.code||"ok",
                otherSkills:otherSkills.code,otherAwards:otherAwards.code};
            },{id:f.id,other});
            console.log("CALLABLE RESULT "+JSON.stringify(res));need(res.skills&&res.awards&&res.otherSkills==="functions/permission-denied"&&res.otherAwards==="functions/permission-denied");
          });
        }
      }finally{await ctx.close();}
    }
  }finally{await browser.close();}
  if(failures.length)process.exitCode=1;
}
async function parent(){
  guard();const token=process.env.SANDMAN_STAGING_ACCESS_TOKEN;need(token);
  const {verifyStagingBoundary}=await import("../../scripts/staging/verify-staging-boundary.mjs");
  need((await verifyStagingBoundary()).projectId===project);
  const config=await baseline(token);
  const {initializeApp,deleteApp}=await import("firebase-admin/app");
  const {getAuth}=await import("firebase-admin/auth");
  const {Firestore}=await import("@google-cloud/firestore");
  const app=initializeApp({projectId:project,credential:{getAccessToken:async()=>({access_token:token,expires_in:1800})}},"adult-quest-fixtures");
  const auth=getAuth(app), db=new Firestore({projectId:project}), made=[];let passed=false,clean=true,stage="preflight";
  async function user(id){try{return await auth.getUser(id);}catch(e){if(e.code==="auth/user-not-found")return null;throw e;}}
  try{
    const fixtures=ranks.map((_,i)=>fixture(i));
    for(const f of fixtures){need(!(await user(f.id))&&!(await db.doc("athletes/"+f.id).get()).exists);}
    for(const f of fixtures){
      stage="create synthetic "+ranks[f.i];const password=randomBytes(24).toString("base64url")+"!9";console.log("::add-mask::"+password);
      const ref=db.doc("athletes/"+f.id), entry={...f,ref,password,authStarted:true,docStarted:false};made.push(entry);
      await auth.createUser({uid:f.id,email:f.email,password,displayName:f.name,emailVerified:true});
      await auth.setCustomUserClaims(f.id,{synthetic:true,environment:"staging",adultQuestAcceptanceRun:run});
      entry.docStarted=true;await ref.create(f.row);
    }
    const env=Object.fromEntries(["PATH","HOME","TMPDIR","RUNNER_TEMP","GITHUB_REPOSITORY","GITHUB_WORKFLOW_REF","GITHUB_EVENT_NAME","GITHUB_REF","GITHUB_RUN_ATTEMPT","GITHUB_RUN_ID","GITHUB_SHA","CONFIRM_PROJECT","CONFIRM_TARGET","CONFIRM_HEAD","FIXTURE_APPROVAL","STAGING_ACTION","P0_PLAYWRIGHT"].map(k=>[k,process.env[k]]).filter(([,v])=>v!==undefined));
    let good=true;
    for(const f of made){
      stage="browser "+ranks[f.i];
      const result=spawnSync(process.execPath,["functions/scripts/adult-quest-staging-acceptance.mjs","--browser"],{stdio:"inherit",timeout:180000,env:{...env,FIXTURE_RANK:String(f.i),FIXTURE_PASSWORD:f.password,FIXTURE_API_KEY:config.apiKey}});
      if(result.status!==0)good=false;
    }
    stage="read-only fixture integrity";
    for(const f of made){const snap=await f.ref.get();assert.deepEqual(snap.data(),f.row);}
    await baseline(token);
    passed=good;
  }catch{console.error("ADULT ACCEPTANCE STOPPED: "+stage);}
  finally{
    for(const f of made){
      try{
        if(f.docStarted){await db.runTransaction(async tx=>{const snap=await tx.get(f.ref);if(snap.exists){need(snap.get("synthetic")===true&&snap.get("adultQuestAcceptanceRun")===run&&snap.get("authUid")===f.id);tx.delete(f.ref);}});}
        if(f.authStarted){const a=await user(f.id);if(a){need(a.email===f.email&&a.displayName===f.name&&(a.customClaims?.adultQuestAcceptanceRun===run||!Object.keys(a.customClaims||{}).length));await auth.deleteUser(f.id);}}
        need(!(await user(f.id))&&!(await f.ref.get()).exists);
      }catch{clean=false;console.log("STOP: cleanup could not verify "+f.id);}
    }
    await db.terminate();await deleteApp(app);
    console.log(clean?"PASS: all attempted temporary fixtures are absent":"STOP: fixture cleanup pending");
  }
  console.log(passed&&clean?"PASS_ADULT_SIGNED_IN_ACCEPTANCE":"STOP_ADULT_ACCEPTANCE_NOT_VERIFIED");
  if(!passed||!clean)process.exitCode=1;
}
if(process.argv[2]==="--verify"){
  const fake=(url,method,data)=>({url:()=>url,method:()=>method,postDataJSON:()=>({data})});
  const fn="https://us-central1-"+project+".cloudfunctions.net/collectedAthleteAwards";
  need(allowed(fake(fn,"POST",{athleteId:"fixture",action:"read"}),"key",["fixture"]));
  need(!allowed(fake(fn,"POST",{athleteId:"fixture",action:"award"}),"key",["fixture"]));
  need(!allowed(fake(fn,"POST",{athleteId:"real",action:"read"}),"key",["fixture"]));
  need(!allowed(fake("https://us-central1-sandmandashboard.cloudfunctions.net/collectedAthleteAwards","POST",{athleteId:"fixture",action:"read"}),"key",["fixture"]));
  need(!allowed(fake("https://firestore.googleapis.com/google.firestore.v1.Firestore/Write/channel?database="+dbName,"POST"),"key",["fixture"]));
  console.log("PASS: test-only request boundary");
}else if(process.argv[2]==="--browser")await browserTest();
else await parent();
