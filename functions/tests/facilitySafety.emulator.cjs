const test = require("node:test");
const assert = require("node:assert/strict");
if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "") || process.env.GCLOUD_PROJECT !== "demo-sandman-facility") throw new Error("Isolated synthetic emulator required.");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const app = initializeApp({projectId:"demo-sandman-facility"});
const db=getFirestore(app);
const {facilitySafety}=require("../lib/modules/facilitySafety");
const sy="santa-ynez-valley", lp="lompoc";
const actors={manager:{role:"management",status:"active",locationIds:[sy]}, manager2:{role:"management",status:"active",locationIds:[lp]}, coach:{role:"coach",status:"active",locations:[sy]}, both:{role:"coach",status:"active",locationIds:[sy,lp]}, outsider:{role:"coach",status:"active",locationIds:["elk-grove"]}, inactive:{role:"coach",status:"inactive",locationIds:[sy]}, parent:{role:"parent",status:"active",locationIds:[sy]}, admin:{role:"admin",status:"active"}};
const details={address:"Synthetic address",firstAid:"Synthetic cabinet",aed:"Verified no AED on site (fixture only)",exits:"Synthetic exits",hospital:"",contacts:"Synthetic staff contact"};
const call=(actor,data,provider="password")=>facilitySafety.run({auth:actor?{uid:"fixture_"+actor,token:{firebase:{sign_in_provider:provider}}}:undefined,data});
test.before(async()=>{assert.equal((await db.collection("facility_safety").get()).size,0);const batch=db.batch();Object.entries(actors).forEach(([k,v])=>batch.set(db.doc("staff/fixture_"+k),v));await batch.commit();});
test.after(async()=>{const batch=db.batch();Object.keys(actors).forEach(k=>batch.delete(db.doc("staff/fixture_"+k)));for(const id of [sy,lp,"elk-grove"])batch.delete(db.doc("facility_safety/"+id));await batch.commit();assert.equal((await db.collection("facility_safety").get()).size,0);assert.equal((await db.collection("staff").get()).size,0);await deleteApp(app);});
test("location discovery uses established location IDs and assigned scope",async()=>{
 const r=await call("both",{action:"locations"}); assert.deepEqual(r.locations.map(x=>x.id),[sy,lp]);assert.equal(r.canEdit,false);
 assert.equal((await call("manager",{action:"locations"})).canEdit,true);
 assert.equal((await call("admin",{action:"locations"})).locations.length,3);
});
test("missing details return explicit empty fields and no verification date",async()=>{
 const r=await call("coach",{action:"get",locationId:sy});assert.equal(r.reviewedAt,null);assert.equal(r.revision,0);assert.ok(Object.values(r.details).every(x=>x===""));
});
test("only active scoped staff can read; fabricated IDs and anonymous denied",async()=>{
 for(const actor of ["inactive","parent","nobody","outsider"]) await assert.rejects(call(actor,{action:"get",locationId:sy}),{code:"permission-denied"});
 await assert.rejects(call(null,{action:"get",locationId:sy}),{code:"unauthenticated"});
 await assert.rejects(call("coach",{action:"get",locationId:sy},"anonymous"),{code:"unauthenticated"});
 await assert.rejects(call("admin",{action:"get",locationId:"system-team"}),{code:"invalid-argument"});
 await assert.rejects(call("coach",{action:"get",locationId:lp}),{code:"permission-denied"});
});
const save=(actor,locationId,revision,extra={})=>call(actor,{action:"save",locationId,revision,confirmed:true,details,...extra});
test("Coach, unrelated Management and inactive staff cannot write, even forged role",async()=>{
 for(const actor of ["coach","both","manager2","inactive","parent"]) await assert.rejects(save(actor,sy,0,{role:"admin"}),{code:"permission-denied"});
 assert.equal((await db.collection("facility_safety").get()).size,0);
});
test("save requires explicit verification, valid revision and bounded known fields",async()=>{
 for(const extra of [{confirmed:false},{revision:-1},{details:{...details,privateMedical:"fixture"}},{details:{...details,address:7}},{details:{...details,contacts:"x".repeat(501)}}])
 await assert.rejects(save("manager",sy,0,extra),{code:"invalid-argument"});
});
test("Management saves one record; both-city Coach sees host details only",async()=>{
 assert.equal((await save("manager",sy,0)).revision,1);
 const r=await call("both",{action:"get",locationId:sy});
 assert.deepEqual(r.details,details);assert.ok(r.reviewedAt>0);assert.equal(r.revision,1);assert.equal(r.canEdit,false);assert.equal(r.reviewedBy,undefined);
 assert.equal((await call("both",{action:"get",locationId:lp})).reviewedAt,null);
 const lpDetails={...details,address:"Synthetic second location"};
 await save("manager2",lp,0,{details:lpDetails});
 assert.deepEqual((await call("both",{action:"get",locationId:lp})).details,lpDetails);
});
test("concurrent revisions reject stale changes without overwriting",async()=>{
 const results=await Promise.allSettled([save("manager",sy,1),save("manager",sy,1,{details:{...details,address:"Synthetic alternative"}})]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(results.find(x=>x.status==="rejected").reason.code,"aborted");
 assert.equal((await call("coach",{action:"get",locationId:sy})).revision,2);
});
test("revocation removes both read and write immediately",async()=>{
 await db.doc("staff/fixture_manager").update({status:"inactive"});
 try {await assert.rejects(call("manager",{action:"get",locationId:sy}),{code:"permission-denied"});await assert.rejects(save("manager",sy,2),{code:"permission-denied"});}
 finally {await db.doc("staff/fixture_manager").update({status:"active"});}
});
test("direct client access to facility record is denied under unchanged repository rules", async()=>{
 const base="http://"+process.env.FIRESTORE_EMULATOR_HOST+"/v1/projects/demo-sandman-facility/databases/(default)/documents/facility_safety/"+sy;
 const now=Math.floor(Date.now()/1000);
 const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
 for (const actor of ["coach","manager","admin","parent",null]) {
   const token=actor?encode({alg:"none",typ:"JWT"})+"."+encode({sub:"fixture_"+actor,user_id:"fixture_"+actor,uid:"fixture_"+actor,aud:"demo-sandman-facility",iss:"https://securetoken.google.com/demo-sandman-facility",iat:now,exp:now+3600,firebase:{sign_in_provider:"password"}})+".":null;
   const headers={"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})};
   for(const method of ["GET","PATCH"]){
     const response=await fetch(base,{method,headers,...(method==="PATCH"?{body:JSON.stringify({fields:{locationId:{stringValue:sy}}})}:{})});
     assert.equal(response.status,403,actor+" "+method);
   }
 }
});
