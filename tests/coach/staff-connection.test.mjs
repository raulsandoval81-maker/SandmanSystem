import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
const service = fs.readFileSync(process.env.STAFF_SERVICE || path.resolve("public/admin/services/staff.service.js"), "utf8");
const init = fs.readFileSync(process.env.FIREBASE_INIT || path.resolve("public/assets/js/firebase-init.js"), "utf8");
test("uses the shared, compatible Firestore instance and exported APIs",()=>{
  assert.match(service, /import \{ db, functions, httpsCallable, collection, getDocs \} from "\/assets\/js\/firebase-init.js"/);
  assert.doesNotMatch(service,/gstatic\.com\/firebasejs/);
  assert.match(init,/export\s*\{[\s\S]*?\bcollection\b[\s\S]*?\bgetDocs\b/);
});
const db = {}, functions = {}, calls = [];
const raw = {role:"coach", status:"active", locationIds:["santa-ynez-valley"]};
const scope = {locationIds:raw.locationIds};
const context = {
  db, functions, 
  collection: (instance,name)=>{assert.equal(instance,db); assert.equal(name,"staff");return {name}},
  getDocs: async ref=>{assert.equal(ref.name,"staff");return {docs:[{id:"synthetic-coach",data:()=>raw}]}},
  normalizeStaffContext: r=>({...r,scope}),
  httpsCallable:(instance,name)=>{ assert.equal(instance,functions); assert.equal(name,"updateStaffGovernance"); return async payload=>{calls.push(payload);return {data:{ok:true}}}},
};
const code = service.replace(/^import[^;]+;\n/gm,"").replace(/^export /gm,"");
const api = vm.runInNewContext(code + "\n({loadStaffRows,saveStaffAccess})",context);
test("staff loader reads the existing collection and preserves location scope",async()=>{
  const rows=await api.loadStaffRows();
  assert.equal(rows.length,1);assert.equal(rows[0].uid,"synthetic-coach");
  assert.deepEqual(rows[0].locationIds,["santa-ynez-valley"]);
});
test("existing governance call can save both cities without changing role or status",async()=>{
  assert.deepEqual(await api.saveStaffAccess("synthetic-coach",{role:"coach",status:"active",locationIds:["santa-ynez-valley","lompoc"]}),{ok:true});
  assert.equal(calls.length,1);assert.equal(calls[0].staffUid,"synthetic-coach");
  assert.equal(calls[0].role,"coach");assert.equal(calls[0].status,"active");
  assert.deepEqual(calls[0].locationIds,["santa-ynez-valley","lompoc"]);
});
test("invalid role or status never invokes governance",async()=>{
  await assert.rejects(api.saveStaffAccess("synthetic-coach",{role:"owner",status:"active",locationIds:[]}));
  await assert.rejects(api.saveStaffAccess("synthetic-coach",{role:"coach",status:"unknown",locationIds:[]}));
  assert.equal(calls.length,1);
});
