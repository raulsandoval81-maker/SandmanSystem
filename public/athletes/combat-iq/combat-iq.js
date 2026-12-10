import { createCombatIqRun, CombatIqRunError } from "/assets/js/combat-iq/engine.js";
import { loadCombatIqBank } from "/assets/js/combat-iq/question-bank.js";

import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { combatIqAthleteAge, IQ_LEVELS, IQ_TIMED_STRIPE, selectIqRun, wrestlingIqStripe } from "/assets/js/combat-iq/access-policy.js";

const elements = {
  level: document.querySelector("#iqLevel"), levelStatus: document.querySelector("#iqLevelStatus"),
  notice: document.querySelector("#iqModeNotice"), timedStatus: document.querySelector("#iqTimedStatus"),
  learn: document.querySelector('[data-mode="learn"]'),
  timed: document.querySelector('[data-mode="corner-challenge"]'),
  picker: document.querySelector("#modePicker"), game: document.querySelector("#game"), modeTitle: document.querySelector("#modeTitle"),
  xp: document.querySelector("#xpTotal"), timerGroup: document.querySelector("#timerGroup"), timer: document.querySelector("#timer"),
  panel: document.querySelector("#questionPanel"), meta: document.querySelector("#questionMeta"), question: document.querySelector("#questionText"),
  answers: document.querySelector("#answerOptions"), feedback: document.querySelector("#feedback"), next: document.querySelector("#nextQuestion"),
  summary: document.querySelector("#roundSummary"), error: document.querySelector("#loadError"),
};

let questions = [];
let run = null;
let stripe = 0;
let level = 0;
let ready = false;
let timerId = null;

function modeName(mode) { return mode === "learn" ? "Learn" : "Corner Challenge"; }
function stopTimer() { if (timerId) window.clearInterval(timerId); timerId = null; }
function setTimer(snapshot) {
  if (snapshot.timeRemainingMs === null) return;
  const seconds = Math.ceil(snapshot.timeRemainingMs / 1000);
  elements.timer.textContent = `${seconds} second${seconds === 1 ? "" : "s"}`;
  if (snapshot.finished) showSummary(snapshot);
}

function refreshPicker() {
  const learn = selectIqRun({ mode: "learn", level, stripe, questions });
  const timed = selectIqRun({ mode: "corner-challenge", level, stripe, questions });
  elements.learn.disabled = Boolean(learn.reason);
  elements.timed.disabled = Boolean(timed.reason);
  elements.levelStatus.textContent = learn.reason
    ? `Level ${level} is unlocked, but there’s no published question pack for your age at this level yet.`
    : `Level ${level} · ${learn.questions.length} questions · replay any time.`;
  elements.timedStatus.textContent = stripe < IQ_TIMED_STRIPE
    ? "Corner Challenge · 60 seconds · Earn Wrestling Stripe 3 to unlock."
    : timed.reason ? "Corner Challenge · Unlocked. No published question pack for your age yet."
      : "Corner Challenge · 60 seconds across your unlocked question packs.";
}

function start(mode) {
  if (!ready) return;
  const selected = selectIqRun({ mode, level, stripe, questions });
  if (selected.reason) {
    elements.notice.textContent = selected.reason === "timed-locked"
      ? "Test Your Might unlocks at Wrestling Stripe 3."
      : "This mode isn’t available with your current question packs.";
    elements.notice.hidden = false;
    return;
  }
  elements.notice.hidden = true;
  stopTimer();
  run = createCombatIqRun({ mode, questions: selected.questions });
  elements.picker.hidden = true; elements.game.hidden = false; elements.panel.hidden = false; elements.summary.hidden = true;
  elements.modeTitle.textContent = modeName(mode); elements.timerGroup.hidden = mode === "learn";
  renderQuestion();
  if (mode === "corner-challenge") timerId = window.setInterval(() => setTimer(run.snapshot()), 200);
  elements.game.scrollIntoView({ behavior: document.documentElement.dataset.athleteMotion === "reduced" ? "auto" : "smooth", block: "start" });
}

function renderQuestion() {
  const snapshot = run.snapshot();
  elements.xp.textContent = String(snapshot.totalXp);
  setTimer(snapshot);
  if (snapshot.finished || !snapshot.currentQuestion) { showSummary(snapshot); return; }
  const question = snapshot.currentQuestion;
  elements.meta.textContent = `${question.division} · ${question.category} · Difficulty ${question.difficulty}/5`;
  elements.question.textContent = question.prompt;
  elements.feedback.hidden = true; elements.feedback.replaceChildren(); elements.next.hidden = true;
  elements.answers.replaceChildren(...question.answerOptions.map((option) => {
    const button = document.createElement("button"); button.type = "button"; button.textContent = option.label;
    button.addEventListener("click", () => answer(question, option.id)); return button;
  }));
}

function answer(question, optionId) {
  try {
    const result = run.answer(question.id, optionId);
    elements.answers.querySelectorAll("button").forEach((button) => { button.disabled = true; });
    const label = result.xp === 5 ? "Optimal" : result.xp === 3 ? "Acceptable" : "Incorrect";
    elements.feedback.innerHTML = `<strong>${label}: +${result.xp} IQ XP${result.bonusXp ? ` · streak bonus +${result.bonusXp}` : ""}</strong><span></span>`;
    elements.feedback.querySelector("span").textContent = result.explanation;
    elements.feedback.hidden = false;
    const snapshot = run.snapshot(); elements.xp.textContent = String(snapshot.totalXp);
    if (snapshot.finished) { window.setTimeout(() => showSummary(snapshot), 450); return; }
    if (snapshot.mode === "learn") elements.next.hidden = false;
    else window.setTimeout(renderQuestion, 550);
  } catch (error) {
    if (error instanceof CombatIqRunError && error.code === "late-answer") showSummary(run.snapshot());
    else { elements.feedback.textContent = error.message; elements.feedback.hidden = false; }
  }
}

function showSummary(snapshot = run.snapshot()) {
  stopTimer(); elements.panel.hidden = true; elements.summary.hidden = false;
  const optimal = snapshot.breakdown.filter((item) => item.xp === 5).length;
  const acceptable = snapshot.breakdown.filter((item) => item.xp === 3).length;
  const incorrect = snapshot.breakdown.filter((item) => item.xp === 0).length;
  elements.summary.innerHTML = `<h2>${snapshot.mode === "corner-challenge" ? "Round complete" : "Learning set complete"}</h2><p><strong>${snapshot.totalXp} session IQ XP</strong></p><ul><li>${snapshot.breakdown.length} answered</li><li>${optimal} optimal · ${acceptable} acceptable · ${incorrect} incorrect</li><li>${snapshot.answerXp} answer XP · ${snapshot.bonusXp} streak bonus XP</li></ul><button class="combat-iq-primary" type="button" data-replay>Replay ${modeName(snapshot.mode)}</button> <button class="combat-iq-primary" type="button" data-modes>Choose another mode</button>`;
  elements.summary.querySelector("[data-replay]").addEventListener("click", () => start(snapshot.mode));
  elements.summary.querySelector("[data-modes]").addEventListener("click", () => { elements.game.hidden = true; elements.picker.hidden = false; elements.picker.scrollIntoView({ block: "start" }); });
}

elements.next.addEventListener("click", renderQuestion);
document.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => start(button.dataset.mode)));

elements.level.addEventListener("change", () => {
  const selected = Number(elements.level.value);
  if (!IQ_LEVELS.includes(selected) || selected > stripe) return;
  level = selected;
  refreshPicker();
});

try {
  const { athlete } = await resolveSignedInSelfAthlete();
  if (!athlete) throw new Error("Sign in with your Athlete account to play.");
  stripe = wrestlingIqStripe(athlete);
  const age = combatIqAthleteAge(athlete);
  if (age !== null) {
    const loaded = await loadCombatIqBank(undefined, { sport: "wrestling", audience: "Athlete IQ", age });
    questions = [...loaded.questions];
  }
  elements.level.replaceChildren(...IQ_LEVELS.map((n) => {
    const option = document.createElement("option");
    option.value = String(n);
    option.disabled = n > stripe;
    option.textContent = n > stripe ? `Level ${n} · Wrestling Stripe ${n} required` : `Level ${n}`;
    return option;
  }));
  ready = true;
  refreshPicker();
  elements.picker.hidden = false;
  const requestedMode = new URLSearchParams(location.search).get("mode");
  if (requestedMode === "corner-challenge" || requestedMode === "learn") start(requestedMode);
} catch (error) {
  elements.picker.hidden = true; elements.error.textContent = `COMBAT_IQ could not load: ${error.message}`; elements.error.hidden = false;
}
