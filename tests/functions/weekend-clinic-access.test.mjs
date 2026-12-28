import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const { clinicContext, clinicAthleteEligibility, requireClinicAwardAccess, listWeekendClinicRoster } = require("./lib/services/weekendClinicAccess");
const now = new Date("2026-12-27T18:00:00Z");
const actor = host => ({ uid:"coach",role:"coach",staff:{role:"coach",status:"active",locationIds:[host]} });
const record = (home, rosterStatus="current") => ({locationId:home,rosterStatus,disciplineIds:["wrestling"],xp:40});
const assignment = (home,host,patch={}) => ({id:"visitor",athleteId:"visitor",homeLocationId:home,hostLocationId:host,status:"active",approvedBy:"coach",disciplineIds:["wrestling"],...patch});
for (const [home,host] of [["lompoc","santa-ynez-valley"],["santa-ynez-valley","lompoc"]]) {
  test("clinic accepts only current approved crossover "+home+" → "+host, () => {
    assert.equal(clinicContext(actor(host),{hostLocationId:host,discipline:"wrestling"}).hostLocationId, host);
    assert.throws(()=>clinicContext(actor(home),{hostLocationId:host,discipline:"wrestling"}),/outside the staff member/);
    const check=(athlete,assignments,discipline="wrestling")=>clinicAthleteEligibility({athleteId:"visitor",athlete,hostLocationId:host,discipline,assignments,now});
    assert.equal(check(record(home),[assignment(home,host)]).kind,"visitor");
    assert.equal(check(record(host),[]).kind,"local");
    for (const args of [[record(home),[]],[record(home),[assignment(home,host,{status:"revoked"})]],[record(home),[assignment(home,host,{activeTo:"2026-12-26"})]],[record(home),[assignment(home,host,{approvedBy:""})]],[record(home,"archived"),[assignment(home,host)]],[record(home),[assignment(home,host,{disciplineIds:["boxing"]})]],[record(home),[assignment(home,host)],"boxing"]]) assert.equal(check(...args).eligible,false);
  });
}
test("backend rechecks active staff and exact assignment in award transaction", async () => {
  const host="santa-ynez-valley",home="lompoc",athlete=record(home);
  const db={doc:path=>({path}),collection:name=>({where:(field,op,value)=>({name,field,op,value})})};
  let approved=true,active=true;
  const tx={get:async ref=>ref.path?{exists:true,data:()=>({...actor(host).staff,status:active?"active":"inactive"})}:{docs:approved?[{id:"visitor",data:()=>assignment(home,host)}]:[]}};
  const meta={hostLocationId:host,discipline:"wrestling"};
  assert.equal((await requireClinicAwardAccess(tx,db,"coach","visitor",athlete,meta,now)).crossTrainingAssignmentId,"visitor");
  approved=false;await assert.rejects(requireClinicAwardAccess(tx,db,"coach","visitor",athlete,meta,now),/CLINIC_ATHLETE_NOT_AUTHORIZED/);
  active=false;await assert.rejects(requireClinicAwardAccess(tx,db,"coach","visitor",athlete,meta,now),/Active Coach/);
});
test("server roster exposes only eligible host athletes and approved visitors", async()=>{
  const host="santa-ynez-valley", home="lompoc";
  const doc=(id,data)=>({id,exists:true,data:()=>data});
  const visitors=[doc("visitor",record(home)),doc("archived",record(home,"archived")),doc("unapproved",record(home))];
  const sets={athletes:[doc("local",record(host))],athleteCrossTrainingAssignments:[doc("a",assignment(home,host)),doc("b",assignment(home,host,{athleteId:"archived"})),doc("c",assignment(home,host,{athleteId:"unapproved",approvedBy:""}))]};
  const db={collection:name=>{const q={where:()=>q,get:async()=>({docs:sets[name]})};return q;},doc:path=>({id:path.split("/").pop()}),getAll:async(...refs)=>visitors.filter(d=>refs.some(r=>r.id===d.id))};
  const result=await listWeekendClinicRoster(actor(host),{hostLocationId:host,discipline:"wrestling"},db,now);
  assert.deepEqual(result.athletes.map(a=>a.id).sort(),["local","visitor"]);
  assert.equal(result.athletes.find(a=>a.id==="visitor").attendanceEligibility,"visitor");
  assert.equal("parentUid" in result.athletes[0],false);
});
test("only clinic raw kind uses host authorization; ordinary XP guard and live scoped roster are preserved",()=>{
  const read=p=>fs.readFileSync(new URL("../../"+p,import.meta.url),"utf8");
  for(const p of ["functions/src/modules/xpHttp.ts","functions/src/modules/incrementXp.ts"]) assert.match(read(p),/!== "WEEKEND_CLINIC"[\s\S]{0,250}requireCoachAthleteAccessById/);
  assert.match(read("functions/src/modules/xpHttp.ts"), /!== "WEEKEND_CLINIC"[\s\S]{0,200}payload\.action === "closeRecordedHonorReview"[\s\S]{0,150}requireCoachAthleteAccessById/);
  const service=read("functions/src/services/authoritativeXpService.ts");
  assert.match(service,/request\.amount = weekendClinicXp[\s\S]{0,300}requireClinicAwardAccess/);
  const js=read("public/coaches/daily-xp/daily-grind.js");
  assert.match(js,/subscribeScopedCoachAthletes\(/);
  assert.doesNotMatch(js,/onSnapshot\(\s*colRef/);
  assert.match(js,/action: "listWeekendClinicRoster"/);
  assert.match(js,/hostLocationId: clinicContext\.hostLocationId/);
});
