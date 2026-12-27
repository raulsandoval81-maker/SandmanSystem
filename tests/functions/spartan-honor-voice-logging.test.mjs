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
    start(){this.started=true;}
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
async function setupClock({supported=true,voice=true,rest=5}={}) {
  const c=setupNodes(), host=c.node(), nodes=new Map(), writes=[];
  host.querySelector=k=>{if(!nodes.has(k))nodes.set(k,c.node());return nodes.get(k);};
  const select=name=>host.querySelector("[data-clock-"+name+"]");
  const post=c.node();
  Object.assign(c.context,{root:{querySelector:k=>k==="[data-spartan-clock]"?host:post},workout:{rounds:1,interval:{workSec:4,restSec:rest},sequence:["Push-ups","Squats"]},
    opts:{editable:true,preferenceKey:"test"},mountWorkoutResults:()=>({log(index,count){writes.push([index,count]);return true;},focus(){}}),repCount,
    localStorage:{getItem:()=>voice?"on":"off"},});
  if(!supported)delete c.context.window.SpeechRecognition;
  runInNewContext(mount+"\nmountSpartanClock(root,workout,opts)",c.context);
  select("start").click(); await Promise.resolve();await Promise.resolve();
  const panel=c.made.find(n=>n.className==="spartan-rep-panel");
  return {...c,host,select,panel,input:panel.children[0],listen:panel.children[1],confirm:panel.children[2],skip:panel.children[3],writes};
}
test("Spartan holds at every rest with no forced continuation; reviews voice then resumes full rest",async()=>{
  const c=await setupClock(); c.advance(4000);
  assert.equal(c.panel.hidden,false);assert.equal(c.select("state-label").textContent,"Log reps");assert.equal(c.select("time").textContent,"0:05");
  c.advance(20000);assert.equal(c.captures.length,1);assert.equal(c.captures[0].aborted,undefined);
  c.captures[0].result("twenty five");assert.equal(c.input.value,"25");assert.deepEqual(c.writes,[]);
  c.advance(45000);assert.equal(c.select("time").textContent,"0:05");assert.equal(c.panel.hidden,false);
  c.input.value="26";c.confirm.click();assert.deepEqual(c.writes,[[0,26]]);assert.equal(c.panel.hidden,true);
  c.advance(5000);assert.equal(c.select("move").textContent,"Squats");
  c.advance(4000);assert.equal(c.panel.hidden,false);c.advance(60000);assert.equal(c.panel.hidden,false);
  c.skip.click();assert.deepEqual(c.writes,[[0,26]]);assert.equal(c.panel.hidden,true);
});
test("Spartan unsupported local voice stays manual and exit never starts the next set",async()=>{
  const c=await setupClock({supported:false,rest:2});c.advance(4000);assert.equal(c.panel.hidden,false);
  c.select("settings").click(); c.select("exit").click();assert.equal(c.panel.hidden,true);c.advance(30000);
  c.select("start").click();assert.equal(c.panel.hidden,false);
  c.listen.click();assert.equal(c.input.focused,true);
  c.input.value="zero";c.confirm.click();assert.deepEqual(c.writes,[[0,0]]);
  c.advance(2000);assert.equal(c.select("move").textContent,"Squats");
});
test("Spartan voice off leaves workout timing unchanged",async()=>{
  const c=await setupClock({voice:false});c.advance(4000);assert.equal(c.panel.hidden,true);
  c.advance(5000);assert.equal(c.select("move").textContent,"Squats");
  c.advance(4000);assert.equal(c.host.dataset.phase,"complete");assert.equal(c.panel.hidden,true);assert.deepEqual(c.writes,[]);
});
test("zero-rest workouts keep their continuous interval and prompt only at finish",async()=>{
  const c=await setupClock({rest:0});c.advance(4000);assert.equal(c.panel.hidden,true);
  c.advance(4000);assert.equal(c.panel.hidden,false);
  c.input.value="20"; c.confirm.click();assert.deepEqual(c.writes,[[1,20]]);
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
