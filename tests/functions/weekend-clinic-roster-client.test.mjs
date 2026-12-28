import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source=fs.readFileSync(new URL("../../public/coaches/daily-xp/daily-grind.js",import.meta.url),"utf8");
const code=source.slice(source.indexOf("function currentClinicContext()"),source.indexOf("const ALL_PILLS ="));
test("changing host clears old selection, denies stale roster response, shows only returned eligible athletes",async()=>{
 const messages=[],pending=[],requests=[];
 const context=vm.createContext({clinicHost:{value:"santa-ynez-valley"},clinicDiscipline:{value:"wrestling"},clinicButton:{disabled:false},
   loadedClinicContext:null,clinicRosterSequence:0,isSaving:false,roster:[],filtered:[],render:()=>{},applyFilterAndRender:()=>{},
   setStatus:m=>messages.push(m),requireDailyGrindCoach:async()=>({user:{getIdToken:async()=>"fixture"}}),XP_URL:"/xp",
   fetch:async(url,opt)=>{requests.push(JSON.parse(opt.body).data);return new Promise(resolve=>pending.push(resolve))}});
 vm.runInContext(code,context);
 const first=vm.runInContext("reloadClinicRoster()",context);
 await new Promise(setImmediate);
 assert.equal(requests[0].hostLocationId,"santa-ynez-valley");
 context.clinicHost.value="lompoc";
 const second=vm.runInContext("reloadClinicRoster()",context);
 await new Promise(setImmediate);
 assert.equal(context.clinicButton.disabled,true);
 pending[1]({ok:true,json:async()=>({ok:true,hostLocationId:"lompoc",discipline:"wrestling",athletes:[{id:"approved-visitor"}]})});
 await second;
 pending[0]({ok:true,json:async()=>({ok:true,hostLocationId:"santa-ynez-valley",discipline:"wrestling",athletes:[{id:"old-location"}]})});
 await first;
 assert.equal(context.roster[0].id,"approved-visitor");
 assert.equal(context.clinicButton.disabled,false);
 assert.equal(context.loadedClinicContext.hostLocationId,"lompoc");
 context.clinicHost.value="unassigned";
 const third=vm.runInContext("reloadClinicRoster()",context);
 await new Promise(setImmediate);
 pending[2]({ok:false,json:async()=>({error:"Outside host scope"})});
 await third;
 assert.equal(context.roster.length,0);
 assert.equal(context.loadedClinicContext,null);
 assert.equal(context.clinicButton.disabled,true);
 assert.equal(messages.at(-1),"Outside host scope");
});
