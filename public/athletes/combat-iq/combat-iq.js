import { createCombatIqRun, CombatIqRunError } from "/assets/js/combat-iq/engine.js";
import { loadCombatIqBank } from "/assets/js/combat-iq/question-bank.js";

const elements = {
  picker: document.querySelector("#modePicker"), game: document.querySelector("#game"), modeTitle: document.querySelector("#modeTitle"),
  xp: document.querySelector("#xpTotal"), timerGroup: document.querySelector("#timerGroup"), timer: document.querySelector("#timer"),
  panel: document.querySelector("#questionPanel"), meta: document.querySelector("#questionMeta"), question: document.querySelector("#questionText"),
  answers: document.querySelector("#answerOptions"), feedback: document.querySelector("#feedback"), next: document.querySelector("#nextQuestion"),
  summary: document.querySelector("#roundSummary"), error: document.querySelector("#loadError"),
};

let questions = [];
let run = null;
let timerId = null;

function modeName(mode) { return mode === "learn" ? "Learn" : "Corner Challenge"; }
function stopTimer() { if (timerId) window.clearInterval(timerId); timerId = null; }
function setTimer(snapshot) {
  if (snapshot.timeRemainingMs === null) return;
  const seconds = Math.ceil(snapshot.timeRemainingMs / 1000);
  elements.timer.textContent = `${seconds} second${seconds === 1 ? "" : "s"}`;
  if (snapshot.finished) showSummary(snapshot);
}

function start(mode) {
  stopTimer();
  run = createCombatIqRun({ mode, questions });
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
  elements.meta.textContent = `${question.division} · ${question.category} · Level ${question.difficulty}`;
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

try {
  const loaded = await loadCombatIqBank(undefined, { sport: "wrestling", audience: "Athlete IQ" });
  questions = [...loaded.questions];
  if (!questions.length) throw new Error("No published questions are available.");
} catch (error) {
  elements.picker.hidden = true; elements.error.textContent = `COMBAT_IQ could not load: ${error.message}`; elements.error.hidden = false;
}
