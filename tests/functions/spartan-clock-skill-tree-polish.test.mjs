import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const lane = "public/athletes/lanes/f4-conditioning";
const script = readFileSync("public/assets/js/spartan-workout-clock.js", "utf8");
const mount = script.slice(script.indexOf("function mountSpartanClock"), script.length);
function setup(work = 45, rest = 15) {
  const nodes = new Map();
  const event = new Map();
  const sounds = [];
  const create = () => ({
    textContent: "", attrs: {}, dataset: {}, isConnected: true,
    style: { setProperty(k,v) { this[k]=v; } }, before() {}, after() {}, append() {}, remove() {},
    setAttribute(k,v){this.attrs[k]=v;}, removeAttribute(k){delete this.attrs[k];},
    showModal(){this.open=true;}, close(){this.open=false;},
    focus(){}, addEventListener(k,v){this[k]=v;},
  });
  let now=0, tick, nextTimer=0;
  const timers=new Map();
  const timeout=(fn,delay)=>{const id=++nextTimer;timers.set(id,{fn,at:now+delay});return id;};
  const host=create();
  host.querySelector=(k)=>{if(!nodes.has(k))nodes.set(k,create());return nodes.get(k);};
  const select=(name)=>host.querySelector("[data-clock-"+name+"]");
  const board=create();
  const body=create();
  body.classList=new Set();
  body.classList.remove=body.classList.delete.bind(body.classList);
  class Audio {
    currentTime=0; state="running";
    resume(){return Promise.resolve();}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect:()=>({}),disconnect(){}};}
    createOscillator(){return {frequency:{},connect:g=>g,start(){},stop(){},disconnect(){}};}
  }
  runInNewContext(mount + '\nmountSpartanClock(root, workout);', {
    root:{querySelector:()=>host}, workout:{rounds:2,interval:{workSec:work,restSec:rest},sequence:["Push-ups","Air Squats"]},
    document:{body,createComment:create,createElement:()=>board,addEventListener(){}},
    window:{addEventListener:(k,v)=>event.set(k,v),AudioContext:Audio,
      SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
      speechSynthesis:{cancel(){},speak:u=>{sounds.push(u.text);u.onend?.();}}},
    performance:{now:()=>now},setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{tick=undefined;},setTimeout:timeout,clearTimeout:id=>timers.delete(id),
  });
  return { host,board,sounds,select,phase:()=>host.dataset.phase,time:()=>select("time").textContent,
    advance(ms){const target=now+ms;while(now<target){now=Math.min(target,now+100);tick?.();for(const [id,t] of [...timers]) if(t.at<=now && timers.delete(id))t.fn();}} };
}
test("clock opens on start, uses the prescribed phases, and pauses on exit",()=>{
  const c=setup();
  assert.equal(c.phase(),"ready");
  c.advance(2000);
  assert.equal(c.time(),"0:45");
  c.select("sound").click();
  c.select("start").click();
  assert.equal(c.board.open,true);
  assert.equal(c.phase(),"work");
  assert.equal(c.host.style["--spartan-progress"],"0%");
  c.advance(10000);
  const first = parseFloat(c.host.style["--spartan-progress"]);
  c.advance(15000);
  assert.ok(parseFloat(c.host.style["--spartan-progress"]) > first);
  assert.equal(c.time(),"0:20");
  c.advance(20000);
  assert.equal(c.phase(),"rest");
  assert.equal(c.host.style["--spartan-progress"],"0%");
  assert.equal(c.time(),"0:15");
  assert.equal(c.select("next").textContent,"Next: Air Squats");
  assert.deepEqual(c.sounds,[]);
  c.select("settings").click();
  assert.equal(c.select("settings").attrs["aria-expanded"],"true");
  c.select("exit").click();
  c.advance(15000);
  assert.equal(c.board.open,false);
  assert.equal(c.phase(),"paused");
  assert.equal(c.time(),"0:15");
  c.select("start").click();
  c.advance(15000);
  assert.equal(c.select("move").textContent,"Air Squats");
  c.advance(165000);
  assert.equal(c.phase(),"complete");
  c.select("reset").click();
  assert.equal(c.phase(),"ready");
  assert.equal(c.board.open,false);
});
test("sound is optional, cues announce moves, and zero-rest has no false break",()=>{
  const c=setup(45,0);
  c.select("start").click();
  c.advance(499);
  assert.deepEqual(c.sounds,[]);
  c.advance(1);
  assert.deepEqual(c.sounds,["Work"]);
  c.advance(500);
  assert.deepEqual(c.sounds,["Work","Push-ups"]);
  c.advance(45000);
  assert.equal(c.phase(),"work");
  assert.deepEqual(c.sounds,["Work","Push-ups","Halfway","Work","Air Squats"]);
  c.advance(134500);
  assert.equal(c.phase(),"complete");
  assert.equal(c.sounds.at(-1),"Workout complete");
});
test("all six supported simplified skill trees load the shared athlete navigation",()=>{
  for(const track of ["p2l","z2h"]) for(const discipline of ["wrestling","boxing","kickboxing"]) {
    const path="public/athletes/arsenal/combat/"+track+"/"+discipline+"/study/skilltree.html";
    const html=readFileSync(path,"utf8");
    assert.match(html,/athlete-ui\.css/);
    assert.match(html,/athlete-nav\.js/);
    assert.match(html,/class="skilltree-back" href="\/athletes\/arsenal\/">/);
    assert.equal((html.match(/athlete-nav\.js/g)||[]).length,1);
  }
});

test("pause and stop cancel delayed movement cues without changing workout time",()=>{
  const c=setup();
  c.select("start").click(); c.advance(500);
  assert.deepEqual(c.sounds,["Work"]);
  c.select("start").click(); c.advance(1500);
  assert.equal(c.phase(),"paused"); assert.equal(c.time(),"0:45");
  assert.deepEqual(c.sounds,["Work"]);
  c.select("reset").click(); c.advance(1000);
  assert.equal(c.phase(),"ready");assert.deepEqual(c.sounds,["Work"]);
});

test("halfway and five-to-one rest cues use the exact scheduled clock",()=>{
  const c=setup(45,15);c.select("start").click();
  c.advance(22400);assert.ok(!c.sounds.includes("Halfway"));
  c.advance(100);assert.equal(c.sounds.at(-1),"Halfway");
  c.advance(22500);assert.equal(c.phase(),"rest");assert.equal(c.time(),"0:15");
  c.advance(10000);assert.equal(c.time(),"0:05");assert.equal(c.sounds.at(-1),"5");
  for(const n of [4,3,2,1]){c.advance(1000);assert.equal(c.sounds.at(-1),String(n));}
  c.advance(1000);assert.equal(c.phase(),"work");assert.equal(c.time(),"0:45");
  assert.equal(c.sounds.filter(s=>s==="Halfway").length,1);
  assert.deepEqual(c.sounds.filter(s=>/^[1-5]$/.test(s)),["5","4","3","2","1"]);
});
test("pause/resume cannot repeat an already spoken countdown second",()=>{
  const c=setup(10,10);c.select("start").click();c.advance(15000);
  assert.equal(c.sounds.at(-1),"5");c.select("start").click();
  c.advance(3000);assert.equal(c.phase(),"paused");
  c.select("start").click();c.advance(1000);
  assert.deepEqual(c.sounds.filter(s=>/^[1-5]$/.test(s)),["5","4"]);
});
