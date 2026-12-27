import { CADENCE_MODES, ShadowCadenceCaller } from "./engine/shadow-cadence-caller.js";
import { resolveCombatTrainingPreset } from "./engine/combat-training-preset-resolver.js";
import { buildShadowTrainingPlan } from "./engine/shadow-sequence-builder.js";
import { ShadowTrainingEngine } from "./engine/shadow-training-engine.js";
const byId = id => document.getElementById(id);
const pace = byId("pace"), voice = byId("voice"), status = byId("status");
const descriptions = [
  "Longer gaps between spoken commands.",
  "Steady, moderate gaps between commands.",
  "Shorter gaps for faster reactions.",
  "The caller changes the gaps from round to round. It never announces speed instructions."
];
const plan = buildShadowTrainingPlan(resolveCombatTrainingPreset({discipline:"wrestling",journey:"path2legend",tier:"t1"}));
let active = false, sample = false, lastKey = "";
let silentTimer = null;
const caller = new ShadowCadenceCaller({
  available: () => !document.hidden,
  cancelSpeech: () => {
    clearTimeout(silentTimer); silentTimer = null;
    try { window.speechSynthesis?.cancel(); } catch (_) {}
  },
  speak(command, done) {
    byId("command").textContent = command;
    if (!voice.checked || !("speechSynthesis" in window)) {
      silentTimer = setTimeout(done, 600);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(command);
    utterance.rate = 1;
    utterance.onend = done;
    utterance.onerror = done;
    window.speechSynthesis.speak(utterance);
  }
});
function lock(running) {
  active = running;
  pace.disabled = running; voice.disabled = running;
  byId("sample").disabled = running; byId("start").disabled = running; byId("stop").disabled = !running;
}
function fmt(seconds) { return String(Math.floor(Math.max(0,Math.ceil(seconds))/60)).padStart(2,"0")+":"+String(Math.max(0,Math.ceil(seconds))%60).padStart(2,"0"); }
function ordinary(commands) {
  caller.cancel();
  byId("command").textContent = commands.join(" · ");
  if (voice.checked && !document.hidden && "speechSynthesis" in window) {
    const utterance = new SpeechSynthesisUtterance(commands.join(". "));
    utterance.rate=1;
    window.speechSynthesis.speak(utterance);
  }
}
const engine = new ShadowTrainingEngine(plan, { onChange(view) {
  if (sample || !active) return;
  byId("phase").textContent = "Round " + view.roundNumber + " · " + view.state;
  byId("clock").textContent = fmt(view.remaining);
  byId("action").textContent = view.round.purpose + " · " + view.action.label;
  if (view.reason==="tick") return;
  const key=[view.reason,view.roundIndex,view.action.actionId,view.bottomCountdown].join(":");
  if(key===lastKey) return;
  lastKey=key;
  if (["work-started","round-started","action-started"].includes(view.reason)) {
    caller.start({mode:Number(pace.value),roundIndex:view.roundIndex,commands:view.spokenCommands,windowMs:view.action.duration*1000});
  } else if (["bottom-cue-started","bottom-countdown","bottom-action-started","transition-started"].includes(view.reason)) {
    ordinary(view.spokenCommands);
  } else if (view.reason==="rest-started") {
    ordinary([view.recovery.spokenCommand]);
  } else if(view.reason==="short-time") ordinary(["Short time"]);
  else if(view.reason==="completed" || view.reason==="stopped") {
    caller.cancel(); lock(false);
    status.textContent = view.reason==="completed"?"Preview complete. Nothing saved.":"Preview stopped. Nothing saved.";
  }
}});
pace.addEventListener("change",()=>{
  byId("description").textContent=descriptions[Number(pace.value)-1];
});
byId("sample").addEventListener("click",()=>{
  caller.reset(); sample=true; lock(true);
  const sequence=plan.rounds[2].actions.slice(0,3).flatMap(a=>a.spokenCommands);
  status.textContent=CADENCE_MODES[Number(pace.value)-1].label+" sample. Stop whenever you are ready.";
  byId("phase").textContent="Individual command sample";
  caller.start({mode:Number(pace.value),roundIndex:0,commands:sequence,windowMs:24000,onComplete:()=>{
    clearTimeout(sampleDeadline); sample=false;lock(false);
    status.textContent="Sample complete. Select another pace to compare.";
  }});
  sampleDeadline=setTimeout(()=>stop(),24000);
});
let sampleDeadline;
byId("start").addEventListener("click",()=>{
  caller.reset(); lastKey=""; sample=false;lock(true);
  status.textContent="Previewing 10 existing Warrior rounds. No progress is recorded.";
  byId("command").textContent="Get ready";
  engine.start();
});
function stop(){
  clearTimeout(sampleDeadline); sample=false;
  caller.reset(); engine.stop(); lock(false);
  status.textContent="Preview stopped. Nothing saved.";
  byId("command").textContent="Ready";
}
byId("stop").addEventListener("click",stop);
document.addEventListener("visibilitychange",()=>{if(document.hidden && active)stop();});
window.addEventListener("pagehide",stop);
