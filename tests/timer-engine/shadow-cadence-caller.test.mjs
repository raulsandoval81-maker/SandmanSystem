import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const root = process.argv[2] || ".";
const src = readFileSync(root + "/public/lab/timer-engine/engine/shadow-cadence-caller.js", "utf8");
const { CADENCE_MODES, cadenceGapMs, ShadowCadenceCaller } = await import("data:text/javascript;base64,"+Buffer.from(src).toString("base64"));
function fixture({speechMs=300}={}) {
 let time=0, serial=0, talking=false, visible=true, done=null, called=[], canceled=0;
 const queue=new Map();
 const schedule=(fn,ms)=>{ const id=++serial; queue.set(id,{at:time+ms,fn}); return id; };
 const unschedule=id=>queue.delete(id);
 const caller=new ShadowCadenceCaller({now:()=>time,schedule,unschedule,available:()=>visible,
   cancelSpeech:()=>{canceled++; if(done!==null) unschedule(done);done=null;talking=false;},
   speak:(word,cb)=>{assert.equal(talking,false);talking=true;called.push([time,word]);done=schedule(()=>{talking=false;done=null;cb()},speechMs);}
 });
 function advance(ms) {
  const end=time+ms;
  while(true){const next=[...queue.entries()].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;queue.delete(next[0]);time=next[1].at;next[1].fn();}
  time=end;
 }
 return {caller,advance,called,queue,setVisible:v=>{visible=v},get canceled(){return canceled},get talking(){return talking}};
}
test("four independent command pacing modes",()=>{
 assert.deepEqual(CADENCE_MODES.map(m=>m.id),[1,2,3,4]);
 assert.ok(cadenceGapMs(1,0,0)>cadenceGapMs(2,0,0));
 assert.ok(cadenceGapMs(2,0,0)>cadenceGapMs(3,0,0));
 assert.throws(()=>cadenceGapMs(5,0,0),RangeError);
});
test("Level 4 starts slow slow and rotates the Coach's patterns across all ten rounds",()=>{
 const slow=cadenceGapMs(1,0,0),fast=cadenceGapMs(3,0,0);
 const patterns=[[slow,slow,fast,fast],[slow,fast,fast,fast],[slow,fast,fast,slow]];
 for(let round=0;round<10;round++)assert.deepEqual(Array.from({length:8},(_,i)=>cadenceGapMs(4,round,i)),[...patterns[round%3],...patterns[round%3]]);
});
test("commands remain unchanged; pace modifies gaps after each utterance, not the voice or order",()=>{
 for(const mode of [1,2,3,4]){
  const f=fixture(); f.caller.start({mode,roundIndex:0,commands:["Snap","Shoot","Sprawl","Spin"],windowMs:25000});f.advance(20000);
  assert.deepEqual(f.called.map(x=>x[1]),["Snap","Shoot","Sprawl","Spin"]);
  let last=-300;
  f.called.forEach(([at],i)=>{assert.equal(at-last,300+cadenceGapMs(mode,0,i));last=at;});
 }
});
test("variable cadence continues across authored actions within a round",()=>{
 const f=fixture();f.caller.start({mode:4,roundIndex:0,commands:["Snap","Shoot"],windowMs:20000});f.advance(5000);
 f.caller.start({mode:4,roundIndex:0,commands:["Sprawl","Spin"],windowMs:20000});f.advance(5000);
 assert.deepEqual(f.called,[ [1600,"Snap"],[3500,"Shoot"],[5500,"Sprawl"],[6300,"Spin"] ]);
 f.caller.start({mode:4,roundIndex:1,commands:["Fake"],windowMs:20000});f.advance(3000);
 assert.deepEqual(f.called.at(-1),[11600,"Fake"]);
});
test("pause, stop, or a new action cancels prior cues and stale callbacks",()=>{
 const f=fixture({speechMs:4000});f.caller.start({mode:3,roundIndex:0,commands:["Snap","Shoot"],windowMs:10000});f.advance(700);
 f.caller.cancel();f.advance(10000);assert.deepEqual(f.called.map(x=>x[1]),["Snap"]);assert.equal(f.talking,false);
 f.caller.start({mode:3,roundIndex:0,commands:["Fake","Go"],windowMs:10000});f.advance(600);
 f.caller.start({mode:3,roundIndex:0,commands:["Sprawl"],windowMs:10000});f.advance(12000);
 assert.deepEqual(f.called.map(x=>x[1]),["Snap","Fake","Sprawl"]);
});
test("no cues are called or continue after action deadline; no catch-up while hidden",()=>{
 const f=fixture({speechMs:4000});f.caller.start({mode:3,roundIndex:0,commands:["Snap","Shoot"],windowMs:2000});
 f.advance(3000);assert.deepEqual(f.called.map(x=>x[1]),["Snap"]);assert.equal(f.talking,false);
 f.caller.start({mode:1,roundIndex:1,commands:["Go"],windowMs:20000});f.setVisible(false);f.advance(19000);f.setVisible(true);
 assert.deepEqual(f.called.map(x=>x[1]),["Snap"]);
});
test("completion fires once without changing the round or XP",()=>{
 const f=fixture();let complete=0;f.caller.start({mode:3,roundIndex:0,commands:["Snap"],windowMs:20000,onComplete:()=>complete++});f.advance(20000);assert.equal(complete,1);
 assert.equal(f.queue.size,0);
});
