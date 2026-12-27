import { buildShadowTrainingPlan } from "/lab/timer-engine/engine/shadow-sequence-builder.js";
import { ShadowTrainingEngine } from "/lab/timer-engine/engine/shadow-training-engine.js";
import { resolveCombatTrainingPreset, resolveCombatTrainingPresetFromSearch } from "/lab/timer-engine/engine/combat-training-preset-resolver.js?v=coach-pass-1";

const byId = id => document.getElementById(id);
const ui = {
  status: byId("status"), round: byId("roundLabel"), purpose: byId("roundPurpose"),
  action: byId("currentAction"), clock: byId("clock"), cue: byId("coachingCue"),
  next: byId("nextAction"), start: byId("startBtn"), pause: byId("pauseBtn"),
  stop: byId("stopBtn"), completion: byId("completionMessage"), settings: byId("settings"),
  gear: byId("gearBtn"), close: byId("closeSettings"), voice: byId("voiceToggle"),
  volume: byId("volume"), dots: [...document.querySelectorAll(".round-dot")]
};

const assigned = document.body.dataset;
const hasVerifiedLaunch = assigned.shadowAthlete === "true";
if (hasVerifiedLaunch && !(assigned.assignedSport && assigned.assignedJourney && assigned.assignedTier)) {
  throw new Error("Assigned Shadow Trainer session not verified");
}
const preset = hasVerifiedLaunch ? resolveCombatTrainingPreset({
  discipline: assigned.assignedSport, journey: assigned.assignedJourney, tier: assigned.assignedTier
}) : resolveCombatTrainingPresetFromSearch(window.location.search);
const plan = buildShadowTrainingPlan(preset);
const warriorWrestling = preset.discipline === "wrestling" && preset.journey === "path2legend" && preset.tier === "t1";
document.title = `${preset.label} Training`;
document.querySelector(".training-header h1").textContent = preset.label;
// First presentation pass only. The plan, timer, rank and launch policy are unchanged.
const polished = ["wrestling", "boxing", "muay-thai", "mma"].includes(preset.discipline);
const brief = byId("sessionBrief");
const finish = byId("shadowFinish");
const stage = document.querySelector(".training-stage");
let completedRounds = 0;
let lastPhaseAnnouncement = "";
let displayedClockDuration = 0;
if (polished) {
  document.body.dataset.shadowPolish = "true";
  document.querySelector(".shadow-now").hidden = false;
  document.querySelector(".next-action span").textContent = "Up next";
  stage.removeAttribute("aria-live");
  byId("briefDuration").textContent = formatTime(
    plan.prerollDuration + plan.rounds.reduce((sum, round) => sum + round.roundDuration, 0)
      + plan.rounds.length * plan.restDuration
  );
  byId("briefRounds").textContent = plan.rounds.length;
  byId("briefRecovery").textContent = formatTime(plan.restDuration);
  byId("briefFocus").textContent = [...new Set(
    plan.rounds.slice(0, plan.authoredRoundCount).map(round => round.purpose)
  )].join(" · ");
}
let cueGeneration = 0;
let sequenceTimer;
let lastAnnouncement = "";
let audioContext;

// iOS requires audio activation inside the button gesture, not a later timer tick.
const needsSpeechGesture = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function activateAudio() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context && (!audioContext || audioContext.state === "closed")) audioContext = new Context();
    if (audioContext && audioContext.state !== "running") {
      audioContext.resume().catch(() => {});
    }
  } catch (_) { /* Visual timing remains available. */ }
  if (ui.voice.checked) {
    try { window.speechSynthesis?.resume(); } catch (_) {}
  }
}
function closeAudio() {
  const context = audioContext;
  audioContext = undefined;
  try { if (context && context.state !== "closed") context.close().catch(() => {}); } catch (_) {}
}

function formatTime(seconds) {
  const value = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function cancelCues() {
  cueGeneration += 1;
  clearTimeout(sequenceTimer);
  try { window.speechSynthesis?.cancel(); } catch (_) {}
}

function speak(text, generation = cueGeneration) {
  if (!ui.voice.checked || !text || generation !== cueGeneration || !("speechSynthesis" in window)) return;
  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    utterance.volume = Number(ui.volume.value || .9);
    window.speechSynthesis.speak(utterance);
  } catch (_) { /* Spoken coaching is optional. */ }
}

// Keep cadence local to the Warrior wrestling first pass. Preserve other sport cues.
function speakCommands(commands, generation) {
  if (!warriorWrestling || commands.length < 2) { commands.forEach(command => speak(command, generation)); return; }
  const next = index => {
    if (generation !== cueGeneration || index >= commands.length || !ui.voice.checked ||
        document.hidden || !("speechSynthesis" in window)) return;
    try {
      const utterance = new SpeechSynthesisUtterance(commands[index]);
      utterance.rate = 1; utterance.volume = Number(ui.volume.value || .9);
      let ended = false;
      const advance = () => {
        if (ended || generation !== cueGeneration) return;
        ended = true;
        sequenceTimer = setTimeout(() => next(index + 1), 500);
      };
      utterance.onend = advance; utterance.onerror = advance;
      window.speechSynthesis.speak(utterance);
    } catch (_) { /* The timer and visual movements continue independently. */ }
  };
  sequenceTimer = setTimeout(() => next(0), 500);
}

function signal(generation = cueGeneration) {
  if (generation !== cueGeneration) return;
  try {
    const context = audioContext;
    if (!context || context.state !== "running") return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.frequency.value = 880; gain.gain.value = .1;
    oscillator.start(); oscillator.stop(context.currentTime + .12);
    oscillator.addEventListener("ended", () => {
      oscillator.disconnect(); gain.disconnect();
    }, { once: true });
  } catch (_) { /* Timing never depends on audio support. */ }
}

function announce(view) {
  const key = `${view.reason}:${view.state}:${view.roundIndex}:${view.action.actionId}:${view.bottomCountdown ?? ""}`;
  if (key === lastAnnouncement || view.reason === "tick") return;
  lastAnnouncement = key;
  if (warriorWrestling) cancelCues();
  const generation = cueGeneration;
  if (["work-started", "round-started", "action-started"].includes(view.reason)) {
    signal(generation); speakCommands(view.spokenCommands, generation);
  } else if (["bottom-cue-started", "bottom-countdown"].includes(view.reason)) {
    view.spokenCommands.forEach(command => speak(command, generation));
  } else if (view.reason === "bottom-action-started") {
    signal(generation);
    view.spokenCommands.forEach(command => speak(command, generation));
  } else if (view.reason === "transition-started") {
    view.spokenCommands.forEach(command => speak(command, generation));
  } else if (view.reason === "rest-started") {
    signal(generation); speak(view.recovery.spokenCommand, generation);
  } else if (view.reason === "short-time") {
    speak("Short time", generation);
  } else if (view.reason === "completed") {
    signal(generation); speak("Training complete", generation);
  }
}

const labels = {
  idle: "READY", preparing: "PREPARE", working: "WORK", transitioning: "TRANSITION",
  resting: "REST", paused: "PAUSED", completed: "COMPLETE", stopped: "STOPPED"
};

function render(view) {
  document.body.dataset.trainingState = view.state;
  if (view.isShortTime) document.body.dataset.shortTime = "true";
  else delete document.body.dataset.shortTime;
  ui.status.textContent = labels[view.state];
  ui.round.textContent = `Round ${view.roundNumber} of ${view.roundCount}`;
  ui.purpose.textContent = view.round.purpose;
  let action = view.action.label;
  let cue = view.action.coachingCue;
  let next = view.action.nextAction;
  if (view.state === "preparing") { action = "Get Ready"; next = view.action.label; }
  if (view.state === "transitioning") {
    if (view.transitionKind === "bottom-lead-in") {
      action = String(view.bottomCountdown);
      cue = `${view.action.label} · ${view.round.commandPattern.executionCommand}`;
      next = view.action.label;
    } else {
      action = view.transitionCommand.label;
      cue = view.transitionCommand.coachingCue;
    }
  }
  if (view.state === "resting") {
    action = view.recovery.label; cue = view.recovery.coachingCue;
    next = plan.rounds[view.roundIndex + 1]?.actions[0]?.label || "Complete";
  }
  if (view.state === "completed") { action = "Training Complete"; cue = "Ten controlled rounds complete."; next = "Recover"; }
  if (view.state === "stopped") { action = "Session Stopped"; cue = "Start again when you are ready."; next = plan.rounds[0].actions[0].label; }
  ui.action.textContent = action; ui.cue.textContent = cue; ui.next.textContent = next;
  ui.clock.textContent = formatTime(view.remaining);
  // Presentation only: the displayed round/recovery countdown remains authoritative.
  if (view.state === "preparing") displayedClockDuration = plan.prerollDuration;
  else if (view.state === "working" || view.state === "transitioning") displayedClockDuration = view.round.roundDuration;
  else if (view.state === "resting") displayedClockDuration = plan.restDuration;
  else if (view.state !== "paused") displayedClockDuration = 0;
  const progress = view.state === "completed" ? 1 : displayedClockDuration > 0
    ? Math.max(0, Math.min(1, 1 - view.remaining / displayedClockDuration)) : 0;
  ui.clock.style.setProperty("--shadow-progress", `${progress * 100}%`);
  ui.completion.hidden = polished || view.state !== "completed";

  if (polished) {
    const fresh = view.state === "idle" || view.state === "preparing" && view.reason === "session-start";
    if (fresh) completedRounds = 0;
    if (view.state === "resting" || view.state === "completed") {
      completedRounds = Math.max(completedRounds, view.roundNumber);
    }
    const finished = view.state === "completed" || view.state === "stopped";
    brief.hidden = view.state !== "idle";
    finish.hidden = !finished;
    stage.hidden = view.state === "idle" || finished;
    // The clock updates visually without announcing every tick.
    const announcement = finished
      ? (view.state === "completed" ? "Training complete" : "Session ended") + ". " +
          completedRounds + " of " + view.roundCount + " rounds completed."
      : view.state === "idle" ? "" : labels[view.state] + " · Round " + view.roundNumber + " · " + action;
    if (lastPhaseAnnouncement !== announcement) {
      lastPhaseAnnouncement = announcement;
      byId("shadowPhaseAnnouncement").textContent = announcement;
    }
    if (finished) {
      byId("shadowFinishTitle").textContent = view.state === "completed" ? "Work done." : "Session ended.";
      byId("shadowRoundsDone").textContent = completedRounds + " / " + view.roundCount + " rounds completed";
    }
  }

  const active = ["preparing", "working", "transitioning", "resting", "paused"].includes(view.state);
  const previewActions = byId("shadowPreviewActions");
  if (hasVerifiedLaunch && previewActions) {
    document.body.dataset.shadowActive = String(active);
    document.querySelector(".training-header").hidden = active;
    previewActions.hidden = active;
    if (active) ui.settings.hidden = true;
  }
  const startHadFocus = document.activeElement === ui.start;
  ui.start.disabled = active;
  if (polished) {
    ui.start.hidden = active;
    ui.pause.hidden = !active;
    ui.stop.hidden = !active;
  }
  ui.start.textContent = ["completed", "stopped"].includes(view.state) ? "Start Again" : polished ? "Start session" : "Start";
  ui.pause.disabled = !active; ui.pause.textContent = view.state === "paused" ? "Resume" : "Pause";
  ui.stop.disabled = !active;
  if (active && startHadFocus) ui.pause.focus();
  ui.dots.forEach((dot, index) => {
    dot.classList.toggle("is-complete", index < view.roundIndex || view.state === "completed");
    dot.classList.toggle("is-current", index === view.roundIndex && view.state !== "completed");
  });
  announce(view);
}

const engine = new ShadowTrainingEngine(plan, { onChange: render });
byId("briefVoice")?.addEventListener("click", () => {
  if (!polished || engine.state !== "idle") return;
  const cue = plan.rounds[0].actions[0].spokenCommands[0] || plan.rounds[0].actions[0].label;
  if (!ui.voice.checked || Number(ui.volume.value) === 0) {
    byId("briefVoiceStatus").textContent = "Voice is muted. Example: " + cue;
  } else if (!("speechSynthesis" in window)) {
    byId("briefVoiceStatus").textContent = "Voice unavailable here. Example: " + cue;
  } else {
    cancelCues();
    speak(cue);
    byId("briefVoiceStatus").textContent = cue;
  }
});
byId("shadowOverview").addEventListener("click", () => {
  cancelCues();
  engine.reset();
  ui.start.focus();
});
ui.start.addEventListener("click", () => {
  cancelCues(); lastAnnouncement = "";
  activateAudio();
  engine.start();
  // The existing Get Ready phase is spoken directly in the iOS Start gesture.
  // Subsequent commands retain their authored timing and cadence.
  if (needsSpeechGesture) speak("Get Ready");
});
ui.pause.addEventListener("click", () => {
  cancelCues();
  if (engine.state === "paused") {
    activateAudio();
    engine.resume();
  } else engine.pause();
});
ui.stop.addEventListener("click", () => { cancelCues(); engine.stop(); });
ui.gear.addEventListener("click", () => { if (document.body.dataset.shadowActive !== "true") ui.settings.hidden = false; });
ui.close.addEventListener("click", () => { ui.settings.hidden = true; });
ui.settings.addEventListener("click", event => { if (event.target === ui.settings) ui.settings.hidden = true; });
document.addEventListener("visibilitychange", () => engine.handleVisibilityChange(document.hidden));
window.addEventListener("pagehide", () => { cancelCues(); engine.pause(); closeAudio(); });

