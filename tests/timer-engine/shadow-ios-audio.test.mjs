import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = path => readFileSync(path, "utf8");
const trainer = "public/athletes/shadow-trainer/";
const data = "public/lab/timer-engine/data/";
const enginePath = "public/lab/timer-engine/engine/";
const url = s => "data:text/javascript;base64," + Buffer.from(s).toString("base64");
const policy = url(source(data + "combat-training-policy.js"));
const library = url(source(data + "combat-discipline-library.js"));
const resolver = await import(url(source(enginePath + "combat-training-preset-resolver.js")
  .replace("/lab/timer-engine/data/combat-training-policy.js", policy)
  .replace(/\/lab\/timer-engine\/data\/combat-discipline-library\.js(?:\?[^"]*)?/, library)));
const {buildShadowTrainingPlan} = await import(url(source(enginePath + "shadow-sequence-builder.js")));
const {ShadowTrainingEngine} = await import(url(source(enginePath + "shadow-training-engine.js")));

function setup({mobile=true, muted=false, supported=true}={}) {
  const events=[]; const nodes=new Map(); const scheduled=new Map();
  let active=false, speechActivated=false, engine, now=0, timer=0;
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      checked:true, value:"0.9", hidden:false, textContent:"",
      classList:{toggle(){}}, style:{setProperty(){}}, focus(){}, removeAttribute(){},
      listeners:{}, addEventListener(event, handler){this.listeners[event]=handler}
    });
    return nodes.get(id);
  };
  node("voiceToggle").checked=!muted;
  const document = {
    body:{dataset:{shadowAthlete:"true",assignedSport:"wrestling",assignedJourney:"path2legend",assignedTier:"t1"}},
    getElementById:id=>id==="briefVoice"?null:node(id),
    querySelector:node, querySelectorAll:()=>Array.from({length:10},(_,i)=>node("dot"+i)),
    addEventListener(){}, hidden:false
  };
  const window = {location:{search:""}, addEventListener(event, handler){this[event]=handler}};
  if (supported) {
    window.webkitAudioContext=class {
      state="suspended"; currentTime=0; destination={};
      constructor(){assert.ok(active,"AudioContext must be constructed during a tap");events.push("context")}
      resume(){assert.ok(active,"AudioContext.resume must occur during a tap");this.state="running";events.push("resume");return Promise.resolve()}
      createOscillator(){assert.equal(this.state,"running");return {frequency:{},connect(){},disconnect(){},start(){events.push("beep")},stop(){},addEventListener(){}}}
      createGain(){return {gain:{},connect(){},disconnect(){}}}
      close(){this.state="closed";events.push("close");return Promise.resolve()}
    };
    window.speechSynthesis={
      cancel(){}, resume(){},
      speak(utterance){
        if(active)speechActivated=true;
        if(mobile&&!speechActivated)return;
        events.push("voice:"+utterance.text);
        utterance.onend?.();
      }
    };
  }
  class HarnessEngine extends ShadowTrainingEngine {
    constructor(plan, options){super(plan,{...options,now:()=>now});engine=this}
  }
  const script = source(trainer+"pilot-timer-v1.js").replace(/^import .*;$/gm,"");
  const sandbox = {document, window, navigator:{userAgent:mobile?"iPhone":"Desktop",maxTouchPoints:mobile?5:0},
    buildShadowTrainingPlan, ShadowTrainingEngine:HarnessEngine,...resolver,
    SpeechSynthesisUtterance:class {constructor(text){this.text=text}},
    setTimeout(fn){const id=++timer;scheduled.set(id,fn);return id},
    clearTimeout(id){scheduled.delete(id)}};
  vm.runInNewContext(script,sandbox);
  function click(id){active=true;try{node(id).listeners.click({target:node(id)})}finally{active=false}}
  function phase(){now=engine.deadline;engine.tick(engine.token);engine.clear()}
  function flush(){while(scheduled.size){let [id,fn]=scheduled.entries().next().value;scheduled.delete(id);fn()}}
  return {events,click,phase,flush,engine,window,document,node};
}
test("iPhone tap activates both audio systems before delayed action cues",()=>{
  const h=setup(); assert.deepEqual(h.events,[]);
  h.click("startBtn"); h.engine.clear();
  assert.deepEqual(h.events,["context","resume","voice:Get Ready"]);
  h.phase();h.flush();
  assert.ok(h.events.includes("beep"));
  assert.ok(h.events.some(e=>e.startsWith("voice:")&&e!=="voice:Get Ready"));
  h.phase();h.flush();h.phase();h.flush();
  assert.equal(h.events.filter(e=>e==="context").length,1);
  h.click("pauseBtn"); h.click("pauseBtn");h.engine.clear();
  h.click("stopBtn"); assert.equal(h.engine.state,"stopped");
  h.window.pagehide(); assert.ok(h.events.includes("close"));
});
test("mute preference and unsupported audio leave the workout available",()=>{
  const muted=setup({muted:true});muted.click("startBtn");muted.engine.clear();muted.phase();muted.flush();
  assert.ok(muted.events.includes("beep"));assert.ok(!muted.events.some(e=>e.startsWith("voice:")));
  muted.click("stopBtn");
  const unsupported=setup({supported:false});unsupported.click("startBtn");unsupported.engine.clear();unsupported.phase();unsupported.flush();
  assert.equal(unsupported.engine.state,"working");unsupported.click("stopBtn");
});
test("desktop retains existing command timing without an extra opening speech cue",()=>{
  const h=setup({mobile:false});h.click("startBtn");h.engine.clear();
  assert.deepEqual(h.events,["context","resume"]);
  h.phase();h.flush();assert.ok(h.events.includes("beep"));assert.ok(h.events.some(e=>e.startsWith("voice:")));
  h.click("stopBtn");
});
test("Shadow preview reserves safe area, fills available height and preserves immersive active shell",()=>{
  const css=source(trainer+"pilot-timer-v1.css");
  assert.match(css,/padding-top: calc\(var\(--athlete-header-height\) \+ env\(safe-area-inset-top, 0px\)\)/);
  assert.match(css,/\.athlete-shell-header \{\s*padding-top: env\(safe-area-inset-top/);
  assert.match(css,/\.athlete-shell-footer \{\s*margin-top: auto;\s*padding-bottom: calc\(24px \+ env\(safe-area-inset-bottom/);
  assert.match(css,/data-shadow-active="true"\]\[data-lesson-shell="combat"\] \{\s*padding-top: 0/);
  assert.match(source(trainer+"index.html"),/viewport-fit=cover/);
});
