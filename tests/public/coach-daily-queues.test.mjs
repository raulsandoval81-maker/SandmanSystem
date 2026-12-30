import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import vm from "node:vm";
import {resolveLaneSubmissionIdentity} from "../../public/assets/js/athlete-lane-context.js";

const script = path => readFileSync("public/"+path,"utf8")
  .replace(/^import [^;]+;\n/gm,"").replace(/^export /gm,"");
const helper = script("assets/js/coach-lane-submissions.js");
const daily = script("coaches/today/today.js").replace("void initialize();","initialize();");
const north = {locationIds:["north"]};
async function fixture({denied, roster = ["a","b"], cached, recognition = {ok:true,queue:{stripeAwards:[]}}, management = []} = {}) {
  const listeners = new Map(), elements = {}, writes = [], queries = [], requests = [];
  let publish;
  const context = vm.createContext({
    resolveLaneSubmissionIdentity,
    console:{warn(){},error(){}}, db:{}, functions:{}, window:{location:{pathname:"",search:""}},
    document:{
      getElementById:id=>elements[id]??={replaceChildren(){},classList:{add(){}},append(){}},
      querySelector:()=>({}),createElement:()=>({})},
    requireCoach:async()=>{
      if(denied) throw Error("denied");
      return {uid:"c",scope:north, staff:{role:"coach",scope:north},user:{getIdToken:async()=>"fixture"}};
    },
    collection:(_,name)=>name, where:(...args)=>args, query:(name,filter)=>({name,filter}),
    getDocs:async q=>{
      queries.push(q);
      return {docs:roster.map(id=>({id})),metadata:{fromCache:cached}};
    },
    doc:(...args)=>({id:args.at(-1)}),
    onSnapshot:(ref,options,next,error)=>{
      listeners.set(ref.id,{next,error,options});
      return ()=>listeners.delete(ref.id);
    },
    getScopedCoachAthletes:async()=>({docs:[]}),
    httpsCallable:()=>async()=>({data:management}),
    fetch:async (url,options)=>{
      requests.push([url,options.headers.Authorization]);
      return {ok:!!recognition,json:async()=>recognition};
    },
    setTimeout:fn=>(publish=fn),clearTimeout:()=>{publish=null;},
    serverTimestamp:()=>1,setDoc:async(ref,data)=>writes.push([ref.id,data.counts.daily])
  });
  await vm.runInContext(helper+"\n"+daily,context);
  await new Promise(resolve=>setImmediate(resolve));
  const emit=(id,data,metadata={})=>listeners.get(id).next({id,exists:()=>!!data,data:()=>data,metadata});
  const flush=async()=>{const fn=publish;publish=null;await fn?.();};
  return {listeners,elements,writes,queries,requests,emit,flush};
}
const pending = lane=>({status:"pending",body:"synthetic",lane});
test("scoped, deduplicated Coach queues, same-origin Recognition and complete location summary",async()=>{
  const f=await fixture();
  assert.deepEqual(f.queries.map(q=>q.filter),[["coachUid","==","c"],["coachIds","array-contains","c"],["locationId","==","north"]]);
  assert.deepEqual(f.requests,[["/testRecognitionQueue","Bearer fixture"]]);
  assert.equal(f.listeners.size,2);
  assert.equal(f.listeners.get("a").options.includeMetadataChanges,true);
  f.emit("a",{"HON-001":pending("honor"),"STR-001":pending("strength"),"HON-002":{...pending("honor"),status:"approved"},strength_iron_latest:{status:"pending",submittedAt:1}});
  await f.flush();assert.equal(f.writes.length,0);
  f.emit("b",{honor_segment1_session2:pending("honor")});
  await f.flush();
  assert.equal(f.elements["count-strength"].textContent,"1");
  assert.equal(f.elements["count-honor"].textContent,"2");
  assert.deepEqual(f.writes,[["coach-dashboard-summary-north",4]]);
  f.emit("a",null);f.emit("b",null);
  f.listeners.get("b").error(Error("denied"));
  await f.flush();
  assert.equal(f.writes.length,1);
  assert.equal(f.listeners.size,0);
  for(const key of ["strength","honor"]) assert.equal(f.elements["count-"+key].textContent,"Unavailable");
});
test("cached absence and uncommitted changes cannot publish; confirmed empty can",async()=>{
  const f=await fixture({roster:["a"]});
  for(const metadata of [{fromCache:true},{hasPendingWrites:true}]){
    f.emit("a",null,metadata);await f.flush();assert.equal(f.writes.length,0);
  }
  f.emit("a",null);await f.flush();
  assert.equal(f.elements["count-honor"].textContent,"0");
  assert.equal(f.elements["count-strength"].textContent,"0");
  assert.deepEqual(f.writes,[["coach-dashboard-summary-north",0]]);
});
test("empty server roster is distinct from access denial, incomplete queues or cached roster",async()=>{
  const empty=await fixture({roster:[]});await empty.flush();assert.equal(empty.writes[0][1],0);
  for(const opts of [{denied:true},{cached:true},{recognition:null},{recognition:{ok:true}},{management:{}}]){
    const f=await fixture({roster:[],...opts});await f.flush();assert.equal(f.writes.length,0);
    if(opts.denied)assert.equal(f.queries.length,0);
    if("recognition" in opts)assert.equal(f.elements["count-recognition"].textContent,"Unavailable");
  }
});

test("Hub reads the matching location, hides confirmed zero and retains a valid ping on denial",async()=>{
  const nodes = {};
  let receive,fail;
  const ctx = {
    console:{warn(){}},db:{},doc:(_,group,id)=>group+"/"+id,
    requireCoach:async()=>({scope:north}),
    document:{getElementById:()=>null,querySelector:key=>nodes[key]??={dataset:{},setAttribute(){}}},
    onSnapshot:(path,next,error)=>{
      assert.equal(path,"system/coach-dashboard-summary-north");
      receive=next;fail=error;
    }
  };
  await vm.runInNewContext(script("coaches/hub/operation-counts.js").replace("void loadOperationCounts();","loadOperationCounts();"),ctx);
  const send=daily=>receive({exists:()=>true,data:()=>({counts:{daily,practice:3}})});
  send(4);
  const badge=nodes['[data-operation-count="daily"]'];
  assert.equal(badge.textContent,"4");
  fail(Error("denied"));
  assert.equal(badge.hidden,false);
  assert.equal(badge.textContent,"4");
  send(0);
  assert.equal(badge.hidden,true);
  assert.equal(nodes['[data-operation-count="practice"]'].textContent,"3");
});

test("Recognition roster rejects cached empties only in confirmed mode",async()=>{
  const api=vm.runInNewContext(script("assets/js/scoped-coach-athletes.js")+"\ngetScopedCoachAthletes",{
    auth:{currentUser:{uid:"c"}},db:{},doc:()=>({}),getDoc:async()=>({data:()=>({role:"coach",status:"active",locationIds:["north"]})}),
    collection:()=>({}),query:()=>({}),where:()=>({}),getDocs:async()=>({docs:[],metadata:{fromCache:true}})
  });
  await assert.rejects(api({confirmedOnly:true}),/unavailable/);
  assert.equal((await api()).size,0);
});

test("Daily includes pending work in later review segments and ignores invalid and blank entries",async()=>{
  const f=await fixture({roster:["a"]});
  f.emit("a",{
    "HON2-001":pending("honor"),honor_segment3_session1:pending("honor"),
    "STR-CAP-001":pending("strength"),"STR-PERF-002":pending("strength"),
    strength_segment2_session3:pending("strength"),
    "HON-000":pending("honor"),"STR-008":{...pending("strength"),body:" "}
  });
  await f.flush();
  assert.equal(f.elements["count-strength"].textContent,"3");
  assert.equal(f.elements["count-honor"].textContent,"2");
  assert.deepEqual(f.writes,[["coach-dashboard-summary-north",5]]);
});
