import { createClassicRound, createCombatIqRun, CombatIqRunError } from "/assets/js/combat-iq/engine.js";
import { combatIqActiveDiscipline, combatIqAthleteAge, combatIqModeAccess, combatIqPackSupportsMode, eligiblePacks, IQ_TIERS } from "/assets/js/combat-iq/access-policy.js";
import { loadCombatIqBank, loadCombatIqCatalog } from "/assets/js/combat-iq/question-bank.js";
import { loadCombatIqProgress, recordCombatIqRound } from "/assets/js/combat-iq/progress.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";

import { athleteExperience } from "/assets/js/athlete-journey-routes.js";
import { disciplineLabel } from "/assets/js/discipline-policy.js";

const elements = {
  picker: document.querySelector("#modePicker"), pack: document.querySelector("#iqPack"), packDetails: document.querySelector("#iqPackDetails"),
  difficulty: document.querySelector("#iqDifficulty"), notice: document.querySelector("#iqModeNotice"), ladder: document.querySelector("#iqLadder"),
  game: document.querySelector("#game"), modeTitle: document.querySelector("#modeTitle"), xp: document.querySelector("#xpTotal"),
  timerGroup: document.querySelector("#timerGroup"), timer: document.querySelector("#timer"), panel: document.querySelector("#questionPanel"),
  meta: document.querySelector("#questionMeta"), question: document.querySelector("#questionText"), answers: document.querySelector("#answerOptions"),
  feedback: document.querySelector("#feedback"), next: document.querySelector("#nextQuestion"), summary: document.querySelector("#roundSummary"),
  qualifyingIntro: document.querySelector("#qualifyingIntro"), startQualifying: document.querySelector("#startQualifying"),
  cancelQualifying: document.querySelector("#cancelQualifying"), error: document.querySelector("#loadError"),
};

let athleteId = "";
let athleteAge = null;
let activeDiscipline = "";
let packs = [];
let selectedPack = null;
let questions = [];
let run = null;
let roundQuestions = [];
let progress = null;
let timerId = null;

function modeName(mode) {
  switch (mode) {
    case "learn": return "Learn";
    case "classic": return "Classic";
    case "qualifying": return "Qualifying Round";
    case "head-to-head": return "Head-to-Head";
    case "survival": return "Survival";
    case "corner-challenge": return "Test Your Might";
    case "ranked": return "Ranked";
    default: return "Unknown mode";
  }
}
function stopTimer() { if (timerId) window.clearInterval(timerId); timerId = null; }
function maxBaseXp(items) { return items.reduce((sum, question) => sum + Math.max(...question.answerOptions.map((option) => option.xp)), 0); }
function setTimer(snapshot) {
  if (snapshot.timeRemainingMs === null) return;
  elements.timer.textContent = `${Math.ceil(snapshot.timeRemainingMs / 1000)} seconds`;
  if (snapshot.finished) showSummary(snapshot);
}
function renderLadder() {
  elements.ladder.replaceChildren(...IQ_TIERS.slice(1).map((entry) => {
    const card = document.createElement("div");
    const mode = entry.modes[0];
    card.innerHTML = `<strong>IQ ${entry.tier} · ${modeName(mode)}</strong><span>Reserved · not available yet</span>`;
    return card;
  }));
}
function refreshPackDetails() {
  selectedPack = packs.find((pack) => pack.id === elements.pack.value) || packs[0] || null;
  if (!selectedPack) return;
  elements.packDetails.textContent = `${disciplineLabel(activeDiscipline)} · ${selectedPack.style} · ${selectedPack.ruleset} · ${selectedPack.edition} · ${selectedPack.division}`;
}
async function loadPack() {
  refreshPackDetails();
  if (!selectedPack) throw new Error("No reviewed rules pack is eligible for this athlete profile.");
  const loaded = await loadCombatIqBank(selectedPack.url, { sport: selectedPack.sport, audience: "Athlete IQ", age: athleteAge });
  questions = [...loaded.questions];
  document.querySelectorAll('[data-mode="learn"], [data-mode="classic"], [data-mode="qualifying"]').forEach((button) => {
    button.disabled = !combatIqPackSupportsMode(button.dataset.mode, questions.length);
  });
  const fullRounds = combatIqPackSupportsMode("classic", questions.length);
  elements.notice.hidden = fullRounds;
  elements.notice.textContent = fullRounds ? "" : questions.length
    ? "Learn is available. Classic and Qualifying Round need ten eligible questions."
    : "There are no eligible questions for this pack yet.";
}
function roundFor(mode) {
  const difficulty = elements.difficulty.value;
  if (mode === "learn") return [...questions].sort((a, b) => a.difficulty - b.difficulty || a.id.localeCompare(b.id));
  return [...createClassicRound(questions, { difficulty, size: 5, offset: mode === "qualifying" ? 5 : 0 })];
}
function start(mode, confirmed = false) {
  if (!selectedPack || !questions.length) return;
  if (!combatIqModeAccess(mode).available && mode !== "qualifying") {
    elements.notice.textContent = `${modeName(mode)} is reserved and not available yet.`; elements.notice.hidden = false; return;
  }
  if (!combatIqPackSupportsMode(mode, questions.length)) return;
  stopTimer();
  if (mode === "qualifying" && !confirmed) {
    elements.picker.hidden = true; elements.game.hidden = true; elements.qualifyingIntro.hidden = false;
    elements.startQualifying.focus();
    return;
  }
  elements.qualifyingIntro.hidden = true;
  roundQuestions = roundFor(mode);
  run = createCombatIqRun({ mode, questions: roundQuestions });
  elements.picker.hidden = true; elements.game.hidden = false; elements.panel.hidden = false; elements.summary.hidden = true;
  elements.modeTitle.textContent = modeName(mode); elements.timerGroup.hidden = mode !== "corner-challenge";
  renderQuestion();
  if (mode === "corner-challenge") timerId = window.setInterval(() => setTimer(run.snapshot()), 200);
  elements.game.scrollIntoView({ behavior: document.documentElement.dataset.athleteMotion === "reduced" ? "auto" : "smooth", block: "start" });
}
function renderQuestion() {
  const snapshot = run.snapshot();
  elements.xp.textContent = String(snapshot.totalXp); setTimer(snapshot);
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
    const source = document.createElement("small");
    const link = document.createElement("a"); link.href = question.source.url; link.target = "_blank"; link.rel = "noopener";
    link.textContent = `${question.source.organization} · ${question.rulesEdition} · ${question.source.locator}`;
    source.append("Source: ", link);
    const heading = document.createElement("strong"); heading.textContent = `${label}: +${result.xp} IQ XP${result.bonusXp ? ` · streak bonus +${result.bonusXp}` : ""}`;
    const explanation = document.createElement("span"); explanation.textContent = result.explanation;
    elements.feedback.replaceChildren(heading, explanation, source); elements.feedback.hidden = false;
    const snapshot = run.snapshot(); elements.xp.textContent = String(snapshot.totalXp);
    if (snapshot.finished) { window.setTimeout(() => showSummary(snapshot), 450); return; }
    if (snapshot.mode === "learn") elements.next.hidden = false; else window.setTimeout(renderQuestion, 550);
  } catch (error) {
    if (error instanceof CombatIqRunError && error.code === "late-answer") showSummary(run.snapshot());
    else { elements.feedback.textContent = error.message; elements.feedback.hidden = false; }
  }
}
function showSummary(snapshot = run.snapshot()) {
  stopTimer(); elements.panel.hidden = true; elements.summary.hidden = false;
  const qualifying = snapshot.mode === "qualifying";
  progress = recordCombatIqRound(localStorage, athleteId, progress, {
    packId: selectedPack.id, breakdown: snapshot.breakdown, qualifying, availableBaseXp: qualifying ? maxBaseXp(roundQuestions) : 0,
  });
  const saved = progress.packs[selectedPack.id];
  const qualificationCopy = qualifying
    ? `<p><strong>${saved.lastQualification.passed ? "Qualified" : "Not yet qualified"} · ${saved.lastQualification.percent}% base IQ XP</strong></p>` : "";
  elements.summary.innerHTML = `<h2>${modeName(snapshot.mode)} complete</h2><p><strong>${snapshot.totalXp} session IQ XP</strong></p>${qualificationCopy}<ul><li>${snapshot.breakdown.length} answered</li><li>${snapshot.answerXp} base answer XP · ${snapshot.bonusXp} streak bonus XP</li><li>${saved.reviewQueue.length} question${saved.reviewQueue.length === 1 ? "" : "s"} in this ruleset’s review queue</li></ul><button class="combat-iq-primary" type="button" data-replay>Replay ${modeName(snapshot.mode)}</button> <button class="combat-iq-primary" type="button" data-modes>Choose another mode</button>`;
  elements.summary.querySelector("[data-replay]").addEventListener("click", () => start(snapshot.mode));
  elements.summary.querySelector("[data-modes]").addEventListener("click", () => { elements.game.hidden = true; elements.picker.hidden = false; });
}

elements.startQualifying.addEventListener("click", () => start("qualifying", true));
elements.cancelQualifying.addEventListener("click", () => {
  elements.qualifyingIntro.hidden = true; elements.picker.hidden = false;
  document.querySelector('[data-mode="qualifying"]').focus();
});
elements.next.addEventListener("click", renderQuestion);
document.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => start(button.dataset.mode)));
elements.pack.addEventListener("change", () => loadPack().catch(showError));
function showError(error) { elements.picker.hidden = true; elements.error.textContent = `COMBAT_IQ could not load: ${error.message}`; elements.error.hidden = false; }

try {
  const self = await resolveSignedInSelfAthlete();
  if (!self.athlete || !self.athleteId) throw new Error("Sign in with your Athlete account to play.");
  athleteId = self.athleteId; athleteAge = combatIqAthleteAge(self.athlete);
  const experience = athleteExperience(self.athlete, athleteId);
  document.body.classList.toggle("f4-athlete", experience === "full");
  if (athleteAge === null) throw new Error("Your athlete profile needs a valid age before rules packs can be selected.");
  let profileSelection = "";
  try { profileSelection = localStorage.getItem(`sandman_active_discipline_${athleteId}`) || ""; } catch { /* Use the profile default. */ }
  activeDiscipline = combatIqActiveDiscipline(self.athlete, profileSelection);
  if (!activeDiscipline) throw new Error("No active discipline is set. Check your Athlete Profile.");
  packs = [...eligiblePacks(await loadCombatIqCatalog(), { ...self.athlete, age: athleteAge,
    experience }, profileSelection)];
  if (!packs.length) throw new Error(`No reviewed rules pack is eligible for ${disciplineLabel(activeDiscipline)} at this athlete’s age. To switch sports, use your Athlete Profile.`);
  elements.pack.replaceChildren(...packs.map((pack) => {
    const option = document.createElement("option"); option.value = pack.id; option.textContent = `${pack.label} · ${pack.division}`; return option;
  }));
  progress = loadCombatIqProgress(localStorage, athleteId); renderLadder(); await loadPack(); elements.picker.hidden = false;
  const requestedMode = new URLSearchParams(location.search).get("mode");
  if (["learn", "classic", "qualifying"].includes(requestedMode)) start(requestedMode);
} catch (error) { showError(error); }
