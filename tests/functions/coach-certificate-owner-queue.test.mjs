import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const code=readFileSync(new URL("../../public/coaches/ceremonies/certificates/queue.js",import.meta.url),"utf8");
const program=code.replace(/^import[\s\S]*?from "[^"]+";\n/gm,"").replace("void loadQueue();","loadQueue();");
const item={athleteUid:"F4_SYN_READY",athleteName:"<Synthetic>",decision:{tier:0,stripe:2}};
const old={athleteUid:"F4_SYN_OLD",athleteName:"Old stripe progress",decision:{tier:0,stripe:1}};
function fixture(rows=[item],count=rows.length){return {ok:true,system:{certificates:count},queue:{certificates:rows,stripeAwards:[old]}}}
async function run(data,opts={}){
 const els={},calls=[];let reads=0;
 const document={getElementById(id){return els[id]??={textContent:"",innerHTML:"",addEventListener(){}}}};
 const ctx={document,console:{warn(){},error(){}},runtimeEnvironment:opts.env??"staging",
   requireCoach:async()=>{if(opts.denied)throw Error("Denied");return {user:{getIdToken:async()=>"synthetic-token"}}},
   getScopedCoachAthletes:async()=>{reads++;return {docs:[{id:"F4_SYN_WATCH",data:()=>({rosterStatus:"current",publicName:"Watch",stripeCount:0,xp:220,xpCap:1000})}]};},
   fetch:async(url,options)=>{calls.push({url,options});if(opts.offline)throw Error("offline");if(opts.status)return {ok:false,status:opts.status,json:async()=>data};return {ok:true,json:async()=>data}}};
 await vm.runInNewContext(program,ctx);
 return {els,calls,reads,ctx};
}
test("owner uses verified certificate array, not old stripe progress and keeps watch list",async()=>{
 const r=await run(fixture());
 assert.equal(r.els.countReady.textContent,"1");assert.equal(r.els.countApproaching.textContent,"1");assert.equal(r.els.countRecognitionTotal.textContent,"2");
 assert.match(r.els.recognitionQueue.innerHTML,/F4_SYN_READY/);assert.doesNotMatch(r.els.recognitionQueue.innerHTML,/F4_SYN_OLD/);
 assert.match(r.els.recognitionQueue.innerHTML,/&lt;Synthetic&gt;/);
 assert.match(r.els.recognitionQueue.innerHTML,/generator.html\?uid=F4_SYN_READY/);
 assert.equal(r.calls[0].url,"/testRecognitionQueue");assert.equal(r.calls[0].options.cache,"no-store");assert.equal(r.reads,1);
});
test("valid empty queue is zero; invalid response and offline never masquerade as empty",async()=>{
 assert.equal((await run(fixture([]))).els.countReady.textContent,"0");
 for (const [data,opts] of [[{ok:true,queue:{stripeAwards:[old]}},{}],[fixture([item],2),{}],[fixture([item,item]),{}],[fixture([{...item,decision:{tier:0,stripe:0}}]),{}],[fixture(),{offline:true}]]){
  const r=await run(data,opts);assert.equal(r.els.countReady.textContent,"—");assert.equal(r.els.countRecognitionTotal.textContent,"—");assert.match(r.els.recognitionQueue.innerHTML,/unavailable/);
 }
});
test("denied viewer makes no roster or endpoint read",async()=>{
 const r=await run(fixture(),{denied:true});assert.equal(r.reads,0);assert.equal(r.calls.length,0);assert.equal(r.els.countReady.textContent,"—");
});
test("manual engine origin stays local to staging and preserves production addresses",async()=>{
 assert.match(code,/getScopedCoachAthletes/);assert.doesNotMatch(code,/getDocs\(\s*collection\(db, "athletes"\)/);
 const r=await run(fixture());
 const stage=vm.runInNewContext(program.replace("loadQueue();","ENGINE_ENDPOINTS;"),{...r.ctx});
 assert.equal(stage.progression,"https://us-central1-sandman-combat-staging.cloudfunctions.net/testProgressionEngine");
 const prod=vm.runInNewContext(program.replace("loadQueue();","ENGINE_ENDPOINTS;"),{...r.ctx,runtimeEnvironment:"production"});
 assert.equal(prod.certificatePayload,"https://us-central1-sandmandashboard.cloudfunctions.net/testCertificatePayloadEngine");
});

test("HTML starts unconfirmed and requires the exact reviewed same-origin queue module",()=>{
 const html=readFileSync(new URL("../../public/coaches/ceremonies/certificates/queue.html",import.meta.url),"utf8");
 for(const id of ["countRecognitionTotal","countReady","countApproaching"]){
  assert.ok(html.includes(`id="${id}">—</strong>`));
 }
 const hash=createHash("sha256").update(code).digest();
 assert.ok(html.includes(`src="./queue.js?v=${hash.toString("hex").slice(0,12)}"`));
 assert.ok(html.includes(`integrity="sha256-${hash.toString("base64")}"`));
});
test("production readiness uses authenticated same-origin GET and rejects HTTP errors even with a valid-looking empty result",async()=>{
 for(const status of [401,403,500,503]){
  const r=await run(fixture([]),{env:"production",status});
  assert.equal(r.calls.length,1);
  const {url,options}=r.calls[0];
  assert.equal(url,"/testRecognitionQueue");
  assert.equal(options.method??"GET","GET");
  assert.equal(options.headers.Authorization,"Bearer synthetic-token");
  assert.equal(r.els.countReady.textContent,"—");
  assert.equal(r.els.countRecognitionTotal.textContent,"—");
  assert.equal(r.els.countApproaching.textContent,"1");
  assert.match(r.els.queueStatus.textContent,/certificate-ready check unavailable/i);
  assert.doesNotMatch(r.els.recognitionQueue.innerHTML,/generator.html|No certificates ready/);
 }
});
