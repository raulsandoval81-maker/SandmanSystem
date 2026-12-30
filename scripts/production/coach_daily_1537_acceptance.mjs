// Operator-only. No credential handling, storage export, Hosting upload or write mode.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";

const target = "7aa4e25cec751ebb882cb68b4989affd2dae7224";
const origins = ["https://sandmancombat.com","https://sandman-main.web.app"];
const read = path => execFileSync("git",["show",target+":public"+path],{encoding:"utf8"});
const modules = new Set([
  "/assets/js/coach-guard.js","/assets/js/staff-context.js","/assets/js/runtime-environment.js",
  "/assets/js/athlete-lane-context.js","/assets/js/scoped-coach-athletes.js",
  "/assets/js/coach-lane-submissions.js","/coaches/today/today.js","/coaches/today/daily-clarity.js"
]);

function permitted(url,method) {
  const {origin,pathname} = new URL(url);
  if (method==="GET" && origin==="https://www.gstatic.com")
    return pathname.startsWith("/firebasejs/10.13.1/") && pathname.endsWith(".js");
  if (origin==="https://firestore.googleapis.com")
    return ["GET","POST","OPTIONS"].includes(method) &&
      pathname==="/google.firestore.v1.Firestore/Listen/channel";
  if (!["OPTIONS","POST"].includes(method)) return false;
  return [
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup",
    "https://securetoken.googleapis.com/v1/token",
    "https://us-central1-sandmandashboard.cloudfunctions.net/listAthleteAssessmentPins"
  ].includes(origin+pathname);
}

// The actual SDK writer is never imported by Daily. Capture never delegates to the network.
function capture(ref,data,options) {
  const keys = ["management","strength","honor","conditioning","conditioningRequests","iron","recognition","testing"];
  const b = data.dailyBreakdown;
  const location = globalThis.expectedLocation;
  const id = location.toLowerCase().replace(/[^a-z0-9_-]+/g,"-");
  const valid = data.locationId===location && ref.path==="system/coach-dashboard-summary-"+id &&
    options.merge===true && data.source==="daily-operations" &&
    Object.keys(data).sort().join() === "counts,dailyBreakdown,locationId,source,updatedAt" &&
    Object.keys(data.counts).join()==="daily" && Object.keys(b).length===keys.length &&
    keys.every(k=>Number.isSafeInteger(b[k]) && b[k]>=0) &&
    keys.reduce((sum,k)=>sum+b[k],0)===data.counts.daily;
  if (!valid) { globalThis.invalidSummary=true; throw Error("Unexpected summary"); }
  globalThis.proposal={honor:b.honor,strength:b.strength,total:data.counts.daily};
}

// Supply a dedicated, already authenticated Playwright context with serviceWorkers: "block".
// No other pages, routes, traces, recording or persistent profile. Always dispose it.
export async function accept(context,origin,{location,honor,strength}) {
  assert.ok(origins.includes(origin) && location && [honor,strength].every(n=>Number.isSafeInteger(n)&&n>=0));
  assert.equal(context.pages().length,0);
  assert.equal(context.serviceWorkers().length,0);
  let blocked=false, recognition=false;
  try {
    const page = await context.newPage();
    const url=origin+"/coaches/today/";
    await context.route("**/*",async route=>{
      const request=route.request(), u=new URL(request.url()), method=request.method();
      const js=body=>route.fulfill({contentType:"text/javascript",body});
      if(u.origin===origin && method==="GET"){
        if(u.href===url) return route.fulfill({contentType:"text/html",body:read("/coaches/today/index.html")
          .replace(/<script[^>]*>.*?<\/script>|<link[^>]*>/g,"").replace(/href="[^"]*"/g,"")});
        if(modules.has(u.pathname)) return js(read(u.pathname));
        if(u.pathname==="/assets/js/read-sdk.js") return js(read("/assets/js/firebase-init.js"));
        if(u.pathname==="/assets/js/firebase-init.js") return js(
          'export {auth,db,doc,collection,query,where,limit,getDoc,getDocs,onSnapshot,functions,httpsCallable,serverTimestamp} from "./read-sdk.js";'+
          'export const setDoc='+capture.toString()+';');
        if(u.href===origin+"/testRecognitionQueue"){
          const result=await route.fetch({maxRedirects:0});
          recognition=result.status()===200;
          return route.fulfill({response:result});
        }
        if(u.pathname==="/favicon.ico") return route.fulfill({status:204});
      }
      if(permitted(u.href,method)) return route.continue();
      blocked=true;
      return route.abort();
    });
    await page.goto(url);
    await page.evaluate(async location=>{
      globalThis.expectedLocation=location;
      const {requireCoach}=await import("/assets/js/coach-guard.js");
      const actor=await requireCoach();
      if(actor.role!=="coach" || actor.scope.locationIds[0]!==location) throw Error("Coach scope mismatch");
      await import("/coaches/today/daily-clarity.js");
      await import("/coaches/today/today.js");
    },location);
    await page.waitForFunction(()=>globalThis.proposal || globalThis.invalidSummary,null,{timeout:45000});
    const result=await page.evaluate(()=>{
      const text=id=>document.getElementById(id).textContent;
      return {...globalThis.proposal,valid:!globalThis.invalidSummary,
        displayed:text("count-honor")===String(globalThis.proposal?.honor) &&
          text("strength-review-ping").startsWith(globalThis.proposal?.strength+" Strength · ")};
    });
    assert.ok(result.valid && result.displayed && recognition && !blocked);
    assert.equal(result.honor,honor);
    assert.equal(result.strength,strength);
    return {...result,origin,recognition,writer:"isolated"};
  } catch {
    throw Error("Coach acceptance incomplete. No release approval.");
  } finally { await context.close(); }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const base="https://firestore.googleapis.com/";
  assert.ok(permitted(base+"google.firestore.v1.Firestore/Listen/channel","POST"));
  for(const path of ["google.firestore.v1.Firestore/Write/channel","v1/documents:commit","v1/documents:batchWrite"])
    assert.equal(permitted(base+path,"POST"),false);
  assert.equal(permitted("https://us-central1-sandmandashboard.cloudfunctions.net/testRecognitionQueue","GET"),false);
  globalThis.expectedLocation="north";
  const data={locationId:"north",counts:{daily:0},updatedAt:1,source:"daily-operations",
    dailyBreakdown:{management:0,strength:0,honor:0,conditioning:0,conditioningRequests:0,iron:0,recognition:0,testing:0}};
  const ref={path:"system/coach-dashboard-summary-north"};
  capture(ref,data,{merge:true});
  assert.equal(globalThis.proposal.total,0);
  assert.throws(()=>capture({path:"system/other"},data,{merge:true}));
  assert.throws(()=>capture(ref,{...data,counts:{daily:1}},{merge:true}));
  console.log("PASS isolated summary and network guards (synthetic only)");
}
