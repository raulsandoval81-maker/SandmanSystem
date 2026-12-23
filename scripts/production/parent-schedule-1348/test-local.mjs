import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync("public/coaches/competition-schedule/competition-schedule.js","utf8").replace(/^import .*;\n/gm,"");
function harness(role){
  const map = new Map();
  const calls = [];
  const mk = (value="") => ({value, hidden:false, disabled:false, dataset:{}, options:[], validity:{valid:true}, classList:{add(){},remove(){}}, on:{}, addEventListener(k,v){this.on[k]=v}, replaceChildren(...c){this.options=c}, querySelector(){return this.submit??=mk()}, add(x){this.options.push(x)}});
  const getElementById = (id) => {if(!map.has(id))map.set(id,mk());return map.get(id);};
  const get=getElementById;
  get("timePrecision").value="date";
  get("competitionFormat").options=["","regular","dual-meet","league-round-robin"].map(value=>mk(value));
  const state={calendars:{"santa-ynez-valley":{status:"published",weekly:[{discipline:"wrestling"},{discipline:"boxing"},{discipline:"Muay Thai"},{discipline:"kickboxing"},{discipline:"mma",provider:"yesc"}]},"other":{status:"published",weekly:[{discipline:"boxing"},{discipline:"mma"}]},"off":{status:"draft",weekly:[{discipline:"mma"}]}},events:[]};
  let readyResolve;
  const ctx=vm.createContext({document:{getElementById,body:{dataset:{competitionPortal:role}}},window:{location:{pathname:"/x",search:""}},functions:{},db:{},LOCATION_NAMES:{"santa-ynez-valley":"Santa Ynez Valley",other:"Other",off:"Off"},
    Option:function(text,value){this.text=text;this.value=value},URL,URLSearchParams,console,
    normalizeScheduleDiscipline:v=>String(v??"").trim().toLowerCase().replaceAll(" ","-"),
    loadPublishedLocationSchedule:async(_db,id)=>state.calendars[id],
    requireManagement:async()=>calls.push(role),requireCoach:async()=>calls.push(role),isCoachAuthenticationError:()=>false,managementLoginUrl:()=>"/login",
    openCompetitionAcademy:async()=>({scope:{locationId:"santa-ynez-valley"}, academyOptions:[]}),
    httpsCallable:(_f,n)=>async payload=>{calls.push([n,payload]); if(n==="listCompetitionEvents"){if(payload.scopeAction)return {data:{scope:{locationId:payload.locationId}}};return {data:{events:state.events.filter(e=>e.locationIds[0]===payload.locationId)}};}
      if(n==="upsertCompetitionEvent"){state.events.push({...payload,eventId:"new",publicationStatus:"draft"});return {data:{}};}
      return {data:{updatedCount:1}};
    }});
  const executable=source.replace(/await init\(\);\s*$/,"globalThis.ready=init();");
  assert.notEqual(executable,source);
  vm.runInContext(executable,ctx);
  return {get,calls,state,ctx};
}
for(const role of ["coach","management"]){
  const {get,calls,state,ctx}=harness(role);
  await ctx.ready;
  const opts=id=>get(id).options.map(x=>x.value);
  assert.deepEqual(opts("disciplineFilter"),["wrestling","boxing","muay-thai"]);
  assert.deepEqual(opts("eventDiscipline"),["wrestling","boxing","muay-thai"]);
  assert.ok(!get("newEventButton").disabled);
  for(const sport of ["boxing","muay-thai"]){
    get("disciplineFilter").value="wrestling";
    get("newEventButton").on.click();
    get("eventDiscipline").value=sport;
    get("competitionFormat").value="league-round-robin";
    get("eventDiscipline").on.change();
    assert.equal(get("competitionFormat").value,"regular");
    get("eventName").value="Example "+sport;
    get("ageGroups").value="Teen, 16U";
    get("startDate").value="2099-01-04";
    get("seasonYear").value="2099";
    await get("competitionForm").on.submit({preventDefault(){}});
    const [,payload]=calls.filter(x=>x[0]==="upsertCompetitionEvent").at(-1);
    assert.deepEqual(JSON.parse(JSON.stringify(payload.programScopes)),[sport]);
    assert.equal(payload.disciplineId,sport);
    assert.deepEqual(JSON.parse(JSON.stringify(payload.ageGroups)),["Teen","16U"]);
    assert.equal(payload.locationId,"santa-ynez-valley");
    assert.match(get("eventList").innerHTML,new RegExp(sport==="boxing"?"Boxing":"Muay Thai"));
    assert.doesNotMatch(get("eventList").innerHTML, /pill">Wrestling/);
    await get("schedulePublicationButton").on.click();
    const [,pub]=calls.filter(x=>x[0]==="setCompetitionPublication").at(-1);
    assert.equal(pub.programScope,sport);
    assert.equal(pub.seasonYear,2099);
  }
  vm.runInContext('openEditor({eventId:"existing",ageGroups:["Youth","12U"],publicationStatus:"published"})',ctx);
  assert.equal(get("ageGroups").value,"Youth, 12U");
  await vm.runInContext('selectAcademy("other", true)',ctx);
  assert.deepEqual(opts("disciplineFilter"),["boxing","mma"]);
  assert.deepEqual(opts("eventDiscipline"),["boxing","mma"]);
  assert.equal(get("scheduleYear").value,2099);
  await vm.runInContext('selectAcademy("off", true)',ctx);
  assert.deepEqual(opts("disciplineFilter"),[""]);
  assert.ok(get("newEventButton").disabled);
  assert.ok(get("schedulePublicationButton").disabled);
  assert.match(get("competitionStatus").textContent,/No competition disciplines/);
  console.log("PASS",role,"facility options, draft labels, save and publish scopes, MMA, empty state");
}

