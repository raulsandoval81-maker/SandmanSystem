import {test} from "node:test";
import assert from "node:assert/strict";
import {allowed,fixture} from "./stage_browser.mjs";
const run="52550000000",url="https://us-central1-sandman-combat-staging.cloudfunctions.net/facilitySafety";
const save={action:"save",locationId:"santa-ynez-valley",revision:0,confirmed:true,details:fixture(run)};
const r=(data,mode="management",dest=url)=>allowed({url:dest,method:"POST",body:{data}},mode,run);
test("allows only one exact synthetic Management save payload and scoped reads",()=>{
 assert.ok(r(save));assert.ok(r({action:"locations"},"coach"));assert.ok(r({action:"get",locationId:"santa-ynez-valley"},"coach"));
 for(const x of [{...save,revision:1},{...save,confirmed:false},{...save,locationId:"lompoc"},{...save,details:{...save.details,hospital:"Not synthetic"}},{...save,admin:true},{action:"get",locationId:"elk-grove"}])assert.equal(r(x),false);
 assert.equal(r(save,"coach"),false);
});
test("no production, direct Firestore writes, or unrelated staging functions",()=>{
 for(const dest of ["https://us-central1-sandmandashboard.cloudfunctions.net/facilitySafety","https://sandmancombat.com/","https://us-central1-sandman-combat-staging.cloudfunctions.net/xpHttp","https://firestore.googleapis.com/v1/projects/sandman-combat-staging/databases/(default)/documents:commit"])assert.equal(r(save,"management",dest),false);
 assert.equal(allowed({url:"https://firestore.googleapis.com/v1/projects/sandmandashboard/databases/(default)/documents/athletes",method:"GET"},"coach",run),false);
});
