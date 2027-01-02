import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { memberXpProgress, rankProgressCopy, memberXpMilestone } from "../../public/assets/js/athlete-cleanup-copy.js";
import { formatCombatXp, renderDevelopmentProgress, staffXpThresholdDisplay } from "../../public/athletes/profile/development-progress.js";
test("family display uses earned XP and percent only, including near-full, full, missing cap and over-cap states",()=>{
 assert.deepEqual(memberXpProgress(1335,1600,"nearest"),{amount:"1,335 XP",percent:83,remaining:17});
 assert.deepEqual(memberXpProgress(1599,1600,"nearest"),{amount:"1,599 XP",percent:99,remaining:1});
 assert.deepEqual(memberXpProgress(1600,1600),{amount:"1,600 XP",percent:100,remaining:0});
 assert.deepEqual(memberXpProgress(1700,1600),{amount:"1,700 XP",percent:100,remaining:0});
 assert.deepEqual(memberXpProgress(83,0),{amount:"83 XP",percent:null,remaining:null});
 assert.equal(formatCombatXp(1335,1600,{showThreshold:false}),"1,335 XP · 83%");
 assert.equal(formatCombatXp(1335,1600),"1335 / 1600 XP · 83%");
 assert.equal(memberXpMilestone(1335,1600),"17% remaining to complete this tier's XP milestone");
 assert.match(memberXpMilestone(1600,1600),/Coach review is separate/);
 assert.deepEqual(rankProgressCopy(1335,1600),{status:"83% to next rank",amount:"1,335 XP"});
});
test("development progress accessible labels hide XP thresholds only for members",()=>{
 const el=()=>({attrs:{},setAttribute(k,v){this.attrs[k]=v;},innerHTML:"",closest(){return null;}});
 const staff=el(),member=el();
 assert.equal(renderDevelopmentProgress(staff,{kind:"strength",unitXP:150,step:400}),"150 / 400 XP");
 assert.equal(staff.attrs["aria-valuemax"],"400");
 assert.equal(renderDevelopmentProgress(member,{kind:"strength",unitXP:150,step:400,showThreshold:false}),"150 XP");
 assert.equal(member.attrs["aria-valuemax"],"100");
 assert.equal(member.attrs["aria-valuenow"],"37");
 assert.equal(member.attrs["aria-valuetext"],"150 XP (37%)");
 assert.equal(member.innerHTML,staff.innerHTML);
});
test("staff-only threshold helper keeps role and session safeguards when explicitly used",async()=>{
 const athlete={id:"F4_SYNTHETIC",authUid:"self"};
 let reads=0;
 const staff={role:"coach",status:"active"};
 async function result(uid,record=staff,active=true){
  return staffXpThresholdDisplay({user:{uid},athlete,readOwnStaff:async id=>{assert.equal(id,uid);reads++;return record},isCurrent:()=>active});
 }
 assert.equal(await result("self"),false);assert.equal(reads,0);
 assert.equal(await result("coach"),true);
 assert.equal(await result("management",{role:"management",status:"active"}),true);
 assert.equal(await result("parent",null),false);
 assert.equal(await result("inactive",{role:"coach",status:"inactive"}),false);
 assert.equal(await result("stale",staff,false),false);
 assert.equal(await staffXpThresholdDisplay({user:{uid:"blocked"},athlete,readOwnStaff:async()=>{throw Error("denied")},isCurrent:()=>true}),false);
 const source=readFileSync("public/assets/js/athlete-profile-read.js","utf8").replace(/^import[^\n]+\n/,"").replaceAll("export async function","async function");
 const calls=[];
 const context={auth:{currentUser:{uid:"own"}},db:{},functions:{},httpsCallable:()=>()=>{},doc:(_,collection,id)=>({collection,id}),getDoc:async path=>{calls.push(path);return {exists:()=>true,data:()=>staff}}};
 assert.equal(await runInNewContext(source+'\nreadOwnStaffXpDisplay("other");',{...context}),null); assert.equal(calls.length,0);
 assert.deepEqual(await runInNewContext(source+'\nreadOwnStaffXpDisplay("own");',{...context}),staff);
 assert.equal(calls[0].collection,"staff");assert.equal(calls[0].id,"own");
});
test("real Parent renderer emits 83%, 1,335 XP and 17% remaining without threshold text in English or Spanish",()=>{
 const source=readFileSync("public/parent/my-athlete/my-athlete.js","utf8");
 const code=source.slice(source.indexOf("function renderAthlete(a = {})"),source.indexOf("async function getAthleteByUid"));
 const render=(xp,cap)=>{
  const text={},html={},belt=[];
  runInNewContext(code+"\nrenderAthlete({});",{
   getParentCombatContext:()=>({athleteUid:"F4_FIXTURE",disciplineIds:["wrestling"],activeDiscipline:"wrestling",combat:{xpCap:cap,stripeCount:3,rankName:"Warrior"}}),
   renderParentDisciplineSelector:()=>{},getAthleteName:()=>"Fixture",getVirtueTag:()=>"HONOR",resolveLadder:()=>[],getTier:()=>"Warrior",canonicalPath2LegendRankName:()=> "Warrior",findCurrentTier:()=>({cap,stripes:4}),resolveParentDisciplineXp:()=>xp,
   memberXpProgress,getInitial:()=>"F",setText:(id,val)=>text[id]=val,setHTML:(id,val)=>html[id]=val,parentGardenArt:()=>"",showParentGarden:()=>{},gardenTrack:()=>"teen",youthCurrentBeltClass:()=>"",getColorClass:()=>"blue",renderSummaryStripeBoxes:(...args)=>belt.push(args),renderDigitalBelt:o=>JSON.stringify(o),esc:x=>x
  });
  return {text,html,belt};
 };
 const r=render(1335,1600);
 assert.equal(r.text["summary-xp"],"1,335 XP");
 assert.equal(r.text["summary-xp-percent"],"83%");
 assert.equal(r.text["summary-stripe"],"3/4");
 assert.match(r.html["milestone-xp"],/17% remaining/);assert.match(r.html["milestone-xp"],/Falta el 17%/);
 assert.doesNotMatch(JSON.stringify(r),/1600|1,600|265 XP/);
 assert.match(render(1600,1600).html["milestone-xp"],/Coach review is separate/);
});

test("athlete-facing profiles never request staff threshold visibility",()=>{
 for(const name of ["profile.js","mini-profile.js"]){
  const source=readFileSync("public/athletes/profile/"+name,"utf8");
  assert.match(source,/const showThreshold = false;/);
  assert.doesNotMatch(source,/staffXpThresholdDisplay\(|readOwnStaffXpDisplay/);
 }
 assert.equal(formatCombatXp(555,1000,{showThreshold:false}),"555 XP · 55%");
 assert.equal(formatCombatXp(555,1000),"555 / 1000 XP · 55%");
});
