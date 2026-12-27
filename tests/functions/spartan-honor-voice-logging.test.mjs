import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { repCount } from "../../public/assets/js/spartan-workout-results.js";

const clockSource = readFileSync("public/assets/js/spartan-workout-clock.js","utf8");
const mount = clockSource.slice(clockSource.indexOf("function mountSpartanClock"));
const honorSource = readFileSync("public/athletes/lanes/honor/honor.js","utf8");
const honorMount = honorSource.slice(honorSource.indexOf("function mountHonorDictation"), honorSource.indexOf("async function loadHonorSession"));
function setupNodes() {
  const made=[];
  function node(tag="div") {
    const element={tag, textContent:"",value:"",hidden:false,disabled:false,isConnected:true,attrs:{},dataset:{},children:[],
      style:{setProperty(k,v){this[k]=v;}},
      before(...nodes){this.beforeNodes=nodes;},after(...nodes){this.afterNodes=nodes;},append(...nodes){this.children.push(...nodes);},prepend(...nodes){this.children.unshift(...nodes);},remove(){},
      setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];},
      showModal(){this.open=true;},close(){this.open=false;},focus(){this.focused=true;},
      handlers:{},addEventListener(k,v){this.handlers[k]=v;},
      click(){if(!this.disabled)return this.handlers.click?.();}, dispatchEvent(e){this.handlers[e.type]?.(e);},
    };made.push(element);return element;
  }
  const body=node();body.classList=new Set();body.classList.remove=body.classList.delete.bind(body.classList);
  let now=0, tick, nextId=0;
  const timers=new Map();
  const timeout=(fn,delay)=>{const id=++nextId;timers.set(id,{fn,at:now+delay});return id;};
  const captures=[];
  class Speech {
    static async available(){return "available";}
    get processLocally(){return this.local;}
    set processLocally(v){this.local=v;}
    constructor(){captures.push(this);}
    start(){this.started=true;this.onstart?.();}
    abort(){this.aborted=true;}
    stop(){this.stopped=true;}
    result(text){const result=[{transcript:text}];result.isFinal=true;this.onresult?.({results:[result],resultIndex:0});}
  }
  const document={body,visibilityState:"visible",createComment:()=>node(),createElement:node,addEventListener(){}};
  const context={document,window:{SpeechRecognition:Speech,addEventListener(){}},Event:class {constructor(type){this.type=type;}},
    performance:{now:()=>now},setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{tick=undefined;},
    setTimeout:timeout,clearTimeout:id=>timers.delete(id),
  };
  return {node,made,captures,context,advance(ms){const target=now+ms;while(now<target){now=Math.min(target,now+100);tick?.();for(const [id,t] of [...timers])if(t.at<=now&&timers.delete(id))t.fn();}}};
}
async function setupClock({supported=true,voice=true,rest=25}={}) {
  const c=setupNodes(), host=c.node(), nodes=new Map(), writes=[];
  host.querySelector=k=>{if(!nodes.has(k))nodes.set(k,c.node());return nodes.get(k);};
  const select=name=>host.querySelector("[data-clock-"+name+"]");
  const post=c.node();
  Object.assign(c.context,{root:{querySelector:k=>k==="[data-spartan-clock]"?host:post},workout:{rounds:1,interval:{workSec:4,restSec:rest},sequence:["Push-ups","Squats"]},
    opts:{editable:true,preferenceKey:"test"},mountWorkoutResults:()=>({log(index,count){writes.push([index,count]);return true;},focus(){}}),repCount,
    localStorage:{getItem:()=>voice?"on":"off"},});
  if(!supported)delete c.context.window.SpeechRecognition;
  runInNewContext(mount+"\nmountSpartanClock(root,workout,opts)",c.context);
  select("start").click(); await new Promise(resolve=>setImmediate(resolve));
  return {...c,host,select,writes};
}
test("Spartan listens beyond the old limit without stopping or extending the clock",async()=>{
  const c=await setupClock();c.advance(4000);
  assert.equal(c.host.dataset.phase,"rest");assert.equal(c.select("time").textContent,"0:25");
  c.advance(20000);assert.equal(c.captures.length,1);assert.equal(c.captures[0].aborted,undefined);
  assert.equal(c.select("time").textContent,"0:05");
  c.captures[0].result("twenty five");assert.deepEqual(c.writes,[[0,25]]);
  c.advance(5000);assert.equal(c.host.dataset.phase,"work");assert.equal(c.select("move").textContent,"Squats");
  c.advance(4000);assert.equal(c.host.dataset.phase,"complete");
  c.advance(19000);c.captures[1].result("twenty six");assert.deepEqual(c.writes,[[0,25],[1,26]]);
});
test("Spartan rest silence restarts the recognizer and the exact work transition cancels stale speech",async()=>{
  const c=await setupClock({rest:5});c.advance(4000);
  const first=c.captures[0];first.onerror({error:"no-speech"});first.onend();
  c.advance(1000);assert.equal(c.captures.length,2);
  c.advance(4000);assert.equal(c.host.dataset.phase,"work");assert.equal(c.captures[1].aborted,true);
  first.result("17");c.captures[1].result("18");assert.deepEqual(c.writes,[]);
});
test("Spartan unsupported local voice does not delay the workout",async()=>{
  const c=await setupClock({supported:false,rest:2});c.advance(4000);assert.equal(c.host.dataset.phase,"rest");
  c.advance(2000);assert.equal(c.select("move").textContent,"Squats");assert.equal(c.captures.length,0);
});
test("Spartan voice off leaves workout timing unchanged",async()=>{
  const c=await setupClock({voice:false,rest:5});c.advance(4000);assert.equal(c.host.dataset.phase,"rest");
  c.advance(5000);assert.equal(c.select("move").textContent,"Squats");
  c.advance(4000);assert.equal(c.host.dataset.phase,"complete");assert.equal(c.captures.length,0);assert.deepEqual(c.writes,[]);
});
test("zero-rest workouts keep their continuous interval and prompt only at finish",async()=>{
  const c=await setupClock({rest:0});c.advance(4000);assert.equal(c.host.dataset.phase,"work");assert.equal(c.captures.length,0);
  c.advance(4000);assert.equal(c.host.dataset.phase,"complete");c.captures[0].result("20");
  assert.deepEqual(c.writes,[[1,20]]);
});
test("Honor dictation appends only final text, waits for stop, and leaves submission to athlete",async()=>{
  const c=setupNodes(), first=c.node("textarea"), second=c.node("textarea"), locked=c.node("textarea");locked.disabled=true;first.value="Existing";
  c.context.root={querySelectorAll:()=>[first,second,locked]};
  const helper=runInNewContext(honorMount+"\nmountHonorDictation(root)",c.context);
  const [one,status]=first.afterNodes[0].children;
  const [two]=second.afterNodes[0].children;
  await one.click();assert.equal(helper.isActive(),true);const input=c.captures[0];assert.equal(input.processLocally,true);
  input.result("reflection");assert.equal(first.value,"Existing reflection");assert.equal(second.value,"");
  await one.click();assert.equal(input.stopped,true);assert.equal(helper.isActive(),true);
  input.result("finished");input.onend();assert.equal(first.value,"Existing reflection finished");assert.equal(helper.isActive(),false);
  input.result("stale");assert.equal(first.value,"Existing reflection finished");
  await two.click();c.captures[1].result("Second");helper.lock(true);assert.equal(second.value,"Second");assert.equal(two.disabled,true);assert.equal(locked.afterNodes,undefined);
  assert.match(honorSource,/if \(dictation\.isActive\(\)\)/);
  assert.match(status.textContent,/Review/);
});
test("Honor unsupported browser focuses keyboard and never opens a speech service",async()=>{
  const c=setupNodes(), field=c.node("textarea");delete c.context.window.SpeechRecognition;c.context.root={querySelectorAll:()=>[field]};
  const helper=runInNewContext(honorMount+"\nmountHonorDictation(root)",c.context);
  const [button,status]=field.afterNodes[0].children;await button.click();assert.equal(field.focused,true);
  assert.match(status.textContent,/keyboard’s microphone/);assert.equal(helper.isActive(),false);assert.equal(c.captures.length,0);
});

const resultsSource = readFileSync("public/assets/js/spartan-workout-results.js","utf8").replaceAll("export function","function");
async function setupVoiceFeedback({supported=true,availability="available",promptHangs=false}={}) {
  const c=setupNodes(), host=c.node(), nodes=new Map(), resultRoot=c.node(), post=c.node();
  host.querySelector=k=>{if(!nodes.has(k))nodes.set(k,c.node());return nodes.get(k);};
  const select=name=>host.querySelector("[data-clock-"+name+"]");
  const says=[],canceled=[];
  let speaking=null;
  const {setTimeout,clearTimeout}=c.context;
  c.context.window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
  c.context.window.speechSynthesis={
    cancel(){if(speaking){canceled.push(speaking.u.text);clearTimeout(speaking.job);speaking=null;}},
    speak(u){says.push(u.text);if(promptHangs&&u.text==="Rest. Reps?"){speaking={u};return;}
      const job=setTimeout(()=>{speaking=null;u.onend?.();},600);speaking={u,job};},
  };
  if(!supported) delete c.context.window.SpeechRecognition;
  else c.context.window.SpeechRecognition.available=async()=>availability;
  Object.assign(c.context,{root:{querySelector:k=>k==="[data-spartan-clock]"?host:k==="[data-spartan-results]"?resultRoot:post},
    workout:{rounds:1,interval:{workSec:5,restSec:25},sequence:["Push-ups","Squats"]},
    opts:{editable:true,preferenceKey:"test"},localStorage:{getItem:()=>"on"}});
  const summary=runInNewContext(resultsSource+"\n"+mount+"\nmountSpartanClock(root,workout,opts)",c.context);
  await new Promise(resolve=>setImmediate(resolve));
  const setup=c.made.find(n=>n.className==="spartan-rep-preference");
  const mic=c.made.find(n=>n.className==="spartan-mic-status");
  const last=c.made.find(n=>n.className==="spartan-mic-status spartan-last-rep");
  const total=c.made.find(n=>n.className==="spartan-results-total");
  select("start").click();
  return {...c,host,select,summary,setup,mic,last,total,says,canceled};
}
test("single-shot recognition logs to the actual rep table and keeps confirmation visible",async()=>{
  const c=await setupVoiceFeedback();
  assert.match(c.setup.textContent,/On-device voice available/);
  c.advance(5000);c.advance(20000);
  assert.equal(c.captures.length,1);assert.equal(c.captures[0].continuous,false);
  assert.equal(c.captures[0].processLocally,true);
  c.captures[0].result("twenty five reps");
  assert.match(c.mic.textContent,/25 reps logged/);assert.match(c.last.textContent,/Push-ups · 25 reps logged/);
  assert.equal(c.last.hidden,false);assert.match(c.total.textContent,/25 recorded reps/);
  assert.match(c.summary.evidence(),/Round 1: 25, —/);assert.ok(c.says.includes("25 logged"));
  assert.equal(c.select("time").textContent,"0:05");
  c.advance(5000);assert.equal(c.host.dataset.phase,"work");assert.equal(c.last.hidden,false);
});
test("a stalled rest prompt opens the microphone via watchdog without changing time",async()=>{
  const c=await setupVoiceFeedback({promptHangs:true});c.advance(5000);c.advance(2000);
  assert.equal(c.captures.length,1);assert.ok(c.canceled.includes("Rest. Reps?"));
  c.captures[0].result("14");assert.match(c.summary.evidence(),/Round 1: 14, —/);
  c.advance(23000);assert.equal(c.host.dataset.phase,"work");
});
test("late confirmation is visible and replayed after the next move call, not delaying work",async()=>{
  const c=await setupVoiceFeedback();c.advance(5000);c.advance(24700);
  c.captures[0].result("19");assert.match(c.last.textContent,/19 reps logged/);
  c.advance(300);assert.equal(c.host.dataset.phase,"work");assert.equal(c.select("time").textContent,"0:05");
  assert.ok(c.canceled.includes("19 logged"));assert.equal(c.last.hidden,false);
  c.advance(3200);
  assert.equal(c.says.filter(s=>s==="19 logged").length,2);
  assert.equal(c.host.dataset.phase,"work");assert.match(c.summary.evidence(),/Round 1: 19, —/);
});
test("unavailable local microphone is explicit; missing reps remain blank",async()=>{
  const c=await setupVoiceFeedback({supported:false});
  assert.match(c.setup.textContent,/recognition unavailable/);
  c.advance(5000);c.advance(3000);
  assert.equal(c.captures.length,0);assert.match(c.mic.textContent,/Enter your reps in the summary/);
  assert.equal(c.last.hidden,true);assert.match(c.summary.evidence(),/Round 1: —, —/);
});
test("an ambiguous single-shot result retries and accepts a later valid count",async()=>{
  const c=await setupVoiceFeedback();c.advance(5000);c.advance(1000);
  c.captures[0].result("twenty or thirty");c.captures[0].onend();
  assert.match(c.summary.evidence(),/Round 1: —, —/);
  c.advance(1000);assert.equal(c.captures.length,2);
  c.captures[1].result("21");
  assert.match(c.summary.evidence(),/Round 1: 21, —/);
  assert.match(c.last.textContent,/21 reps logged/);
});

test("the spoken countdown waits until the completed set was recorded",async()=>{
  const c=await setupVoiceFeedback();c.advance(5000);c.advance(1000);
  c.captures[0].result("12");
  c.advance(19000);assert.equal(c.select("time").textContent,"0:05");
  c.advance(4000);assert.deepEqual(c.says.filter(s=>/^[1-5]$/.test(s)),["5","4","3","2","1"]);
  c.advance(1000);assert.equal(c.host.dataset.phase,"work");assert.equal(c.select("time").textContent,"0:05");
  assert.match(c.summary.evidence(),/Round 1: 12, —/);
});
test("unresolved rep recognition keeps the final five seconds visual-only and never logs the countdown",async()=>{
  const c=await setupVoiceFeedback();c.advance(5000);c.advance(20000);
  assert.equal(c.select("time").textContent,"0:05");assert.equal(c.mic.textContent,"Listening until the break ends…");
  c.advance(4000);assert.equal(c.select("time").textContent,"0:01");
  assert.deepEqual(c.says.filter(s=>/^[1-5]$/.test(s)),[]);
  c.advance(1000);assert.equal(c.host.dataset.phase,"work");assert.match(c.summary.evidence(),/Round 1: —, —/);
});
test("unavailable microphone allows audible five-to-one with no recorded numbers",async()=>{
  const c=await setupVoiceFeedback({supported:false});c.advance(5000);c.advance(24000);
  assert.deepEqual(c.says.filter(s=>/^[1-5]$/.test(s)),["5","4","3","2","1"]);
  assert.equal(c.captures.length,0);assert.match(c.summary.evidence(),/Round 1: —, —/);
});
test("silent recognition retries keep the same status rather than flash",async()=>{
  const c=await setupVoiceFeedback();c.advance(5000);c.advance(1000);
  const status=c.mic.textContent;assert.equal(status,"Listening until the break ends…");
  c.captures[0].onerror({error:"no-speech"});assert.equal(c.mic.textContent,status);
  c.advance(300);assert.equal(c.captures.length,2);assert.equal(c.mic.textContent,status);
  c.captures[1].onend();c.advance(300);assert.equal(c.captures.length,3);assert.equal(c.mic.textContent,status);
});
