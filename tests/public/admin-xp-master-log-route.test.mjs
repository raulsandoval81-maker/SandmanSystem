import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import vm from "node:vm";
const html=readFileSync("public/admin/system/xp-master-log.html","utf8");
const servicePath="/admin/services/xp-master-log.service.js";
const service=readFileSync(resolve("public", "."+servicePath),"utf8");
test("ledger imports the existing service at its canonical Hosting path",()=>{
 assert.equal([...html.matchAll(/<script type="module" src="([^"]+)"/g)].filter(x=>x[1].includes("xp-master-log")).map(x=>x[1]).join(),servicePath);
 assert.match(html,/id="adminShell"[^>]*hidden/);
});
test("existing ledger service is read-only and verifies Admin before querying",()=>{
 assert.ok(service.indexOf("await requireAdmin()")<service.indexOf("await getDocs(q)"));
 assert.match(service,/collection\(db, "xpLogs"\)/);
 assert.doesNotMatch(service,/\b(setDoc|updateDoc|addDoc|deleteDoc|writeBatch)\b/);
});
async function run(allowed){
 const nodes=new Map(), el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:id==="adminShell",textContent:"",innerHTML:"",style:{},addEventListener(){}});return nodes.get(id)};
 let reads=0,checks=0;
 const code=service.replace(/^import\s+[\s\S]*?\s+from\s+"[^"]+";\s*/gm,"");
 await vm.runInNewContext(code,{document:{querySelector:()=>el("rows"),getElementById:el},requireAdmin:async()=>{checks++;if(!allowed)throw Error("Denied")},db:{},collection:()=>{},query:()=>{},orderBy:()=>{},limit:()=>{},getDocs:async()=>{assert.equal(checks,1);reads++;return {empty:false,docs:[{data:()=>({uid:"synthetic-athlete",lane:"combat",amount:10})}]}},console:{error(){}}});
 return {el,reads,checks};
}
test("authorized synthetic ledger loads without any production records",async()=>{
 const r=await run(true);
 assert.equal(r.reads,1);assert.equal(r.el("adminShell").hidden,false);assert.match(r.el("rows").innerHTML,/synthetic-athlete/);assert.equal(r.el("rowCount").textContent,"1");
});
test("denied viewer never queries the ledger and shell remains hidden",async()=>{
 const r=await run(false);
 assert.equal(r.checks,1);assert.equal(r.reads,0);assert.equal(r.el("adminShell").hidden,true);
});
