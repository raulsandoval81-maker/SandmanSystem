import { createCombatIqRun, CombatIqRunError } from "/assets/js/combat-iq/engine.js";
import { combatIqActiveDiscipline, combatIqAgeAccess, eligiblePacks } from "/assets/js/combat-iq/access-policy.js";
import { loadCombatIqBank, loadCombatIqCatalog } from "/assets/js/combat-iq/question-bank.js";
import { loadCombatIqProgress, recordCombatIqRound } from "/assets/js/combat-iq/progress.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";

import { athleteExperience } from "/assets/js/athlete-journey-routes.js";
import { disciplineLabel } from "/assets/js/discipline-policy.js";
import { IQ_DIFFICULTIES, IQ_NEW_MODES, foundationsDifficultyAccess,
  gradeFoundationsQualifier, iqOneLabel, planFoundationsRound, questionsForDifficulty,
  rankUnlockedIqTier, planRefCall, planStyleSwitch, createFoundationsSessionDraw } from "/assets/js/combat-iq/foundations-next.js";

import { matchDecisionsDifficultyAccess } from "/assets/js/combat-iq/match-decisions.mjs";
import { mountMatchDecisionsPanel } from "/assets/js/combat-iq/match-decisions-panel.mjs?v=mobile-polish-1";
import { loadMatchDecisionsBank } from "/assets/js/combat-iq/match-decisions-catalog.mjs";
import { foundationsStylePacks } from "/assets/js/combat-iq/foundations-style-packs.mjs";

const elements = {
  picker: document.querySelector("#modePicker"), pack: document.querySelector("#iqPack"), packDetails: document.querySelector("#iqPackDetails"),
  packLabel: document.querySelector("#iqPackLabel"), requirement: document.querySelector("#qualifyingRequirement"),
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
let earnedTier = 0;
let styleQuestions = {};
let matchScenarios = [];
let packLoadId = 0;
let packLoading = false;
const matchHost = document.createElement("section");
matchHost.className = "combat-iq-game combat-iq-match";
matchHost.hidden = true;
elements.picker.after(matchHost);
function matchReady() {
  return !packLoading && !!selectedPack && matchDecisionsDifficultyAccess(matchScenarios, selectedPack.id, {rankTier:earnedTier}).beginner;
}
function startMatchDecisions() {
  if (!matchReady()) return;
  if (mountMatchDecisionsPanel(matchHost, {eligible:matchScenarios, packId:selectedPack.id, athleteId,
    rankTier:earnedTier, storage:localStorage}, {onBack:() => {
      matchHost.hidden = true;
      elements.picker.hidden = false;
      document.querySelector('[data-mode="rules-challenge"]').focus();
    }})) {
    elements.picker.hidden = true;
    matchHost.hidden = false;
    matchHost.scrollIntoView({ block: "start" });
    matchHost.querySelector("h2")?.focus({ preventScroll: true });
  }
}
const iqOneStyleLabel = {folkstyle: "Folkstyle", freestyle: "Freestyle", "greco-roman": "Greco-Roman"};
let runDifficulty = "beginner";
const sessionDraws = new Map();
const modeLabels = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" };

function modeName(mode) {
  switch (mode) {
    case "learn": return "Learn";
    case "classic": return "Classic";
    case "qualifying": return "Qualifying Round";
    case "rules-challenge": return iqOneLabel(activeDiscipline);
    case "head-to-head": return "Head-to-Head";
    case "survival": return "Survival";
    case "corner-challenge": return "Test Your Might";
    case "ranked": return "Ranked";
    default: return "Unknown mode";
  }
}
function stopTimer() { if (timerId) window.clearInterval(timerId); timerId = null; }
function setTimer(snapshot) {
  if (snapshot.timeRemainingMs === null) return;
  elements.timer.textContent = `${Math.ceil(snapshot.timeRemainingMs / 1000)} seconds`;
  if (snapshot.finished) showSummary(snapshot);
}
function renderLadder() {
  elements.ladder.replaceChildren(...IQ_NEW_MODES.slice(1).map((name, index) => {
    const tier = index + 1;
    const card = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = "IQ " + tier + " · " + (tier === 1 ? (matchReady() ? "Match Decisions" : iqOneLabel(activeDiscipline)) : name);
    const badge = document.createElement("span");
    badge.textContent = tier === 1 && earnedTier >= 1 && (matchReady() || rulesChallengeFor(elements.difficulty.value).length) ? "Available" :
      tier <= earnedTier ? "Rank earned · mode not available yet" : "Opens with rank promotion";
    card.append(title, badge);
    return card;
  }));
}
function refreshPackDetails() {
  selectedPack = packs.find((pack) => pack.id === elements.pack.value) || packs[0] || null;
  if (!selectedPack) return;
  elements.packDetails.textContent = `${disciplineLabel(activeDiscipline)} · ${selectedPack.style} · ${selectedPack.ruleset} · ${selectedPack.edition} · ${selectedPack.division}`;
}
function difficultyAccess() {
  return foundationsDifficultyAccess(questions, progress?.packs?.[selectedPack?.id]?.difficultyPasses);
}
function modePlan(difficulty, advanceClassic = false) {
  const key = selectedPack.id + ":" + difficulty;
  const prior = sessionDraws.get(key);
  if (!prior || (advanceClassic && prior.classicPlayed)) {
    const offset = Math.floor(Math.random() * Math.max(questions.length, 1));
    const plan = createFoundationsSessionDraw(questions, difficulty, { offset, previous: prior });
    sessionDraws.set(key, { ...plan, classicPlayed: false });
  }
  return sessionDraws.get(key);
}
function rulesChallengeFor(difficulty) {
  if (earnedTier < 1) return [];
  if (activeDiscipline === "wrestling") return selectedPack?.style === "folkstyle" ? planStyleSwitch({ ...styleQuestions, folkstyle: questions }, difficulty) : [];
  if (activeDiscipline === "boxing" || activeDiscipline === "muay-thai") return planRefCall(questions, difficulty);
  return [];
}
function refreshModes() {
  if (packLoading || !selectedPack) return;
  const access = difficultyAccess();
  for (const option of elements.difficulty.options) option.disabled = !access[option.value];
  if (!access[elements.difficulty.value]) elements.difficulty.value = "beginner";
  const difficulty = elements.difficulty.value;
  const plan = modePlan(difficulty);
  const learnCount = questionsForDifficulty(questions, difficulty).length;
  for (const button of document.querySelectorAll("[data-mode]")) {
    if (button.dataset.mode === "rules-challenge") {
      const canPlayMatch = matchReady();
      button.classList.toggle("combat-iq-mode-play", canPlayMatch);
      button.querySelector("strong").textContent = canPlayMatch ? "Play Match Decisions" : iqOneLabel(activeDiscipline);
      button.querySelector("span").textContent = canPlayMatch ? "Read the match and make the call." : "Rank unlock · rules scenarios.";
      button.hidden = earnedTier < 1;
      button.disabled = !matchReady() && !rulesChallengeFor(difficulty).length;
      continue;
    }
    button.disabled = button.dataset.mode === "learn" ? !learnCount : !plan[button.dataset.mode]?.length;
  }
  renderLadder();
  elements.notice.hidden = Boolean(plan.qualifying.length);
  elements.notice.textContent = learnCount
    ? "Qualifying opens once there are 20 reviewed test questions separate from Classic for this difficulty."
    : "There are no reviewed questions for this difficulty yet.";
}
async function loadPack({initial = false} = {}) {
  refreshPackDetails();
  if (!selectedPack) throw new Error("No reviewed rules pack is eligible for this athlete profile.");
  const pack = selectedPack;
  const generation = ++packLoadId;
  const grid = elements.picker.querySelector(".combat-iq-mode-grid");
  packLoading = true;
  questions = [];
  matchScenarios = [];
  elements.difficulty.disabled = true;
  grid?.setAttribute("aria-busy", "true");
  for (const button of elements.picker.querySelectorAll("[data-mode]")) button.disabled = true;
  elements.notice.textContent = "Loading rules pack…";
  elements.notice.hidden = false;
  try {
    const [loaded, decisions] = await Promise.all([
      loadCombatIqBank(pack.url, { sport: pack.sport, audience: "Athlete IQ", age: athleteAge, ownerAuthorizedFoundationsBankId:pack.id }),
      earnedTier >= 1 ? loadMatchDecisionsBank(pack.id, athleteAge).catch(() => []) : [],
    ]);
    if (generation !== packLoadId) return;
    questions = [...loaded.questions];
    matchScenarios = decisions;
  } catch (error) {
    if (generation !== packLoadId) return;
    if (initial) throw error;
    elements.notice.textContent = "Couldn’t load this rules pack. Choose another pack or reload to try again.";
    return;
  } finally {
    if (generation === packLoadId) {
      packLoading = false;
      grid?.removeAttribute("aria-busy");
    }
  }
  elements.difficulty.disabled = false;
  elements.difficulty.value = "beginner";
  refreshModes();
}
function roundFor(mode, difficulty) {
  if (mode === "rules-challenge") return rulesChallengeFor(difficulty);
  return mode === "learn" ? questionsForDifficulty(questions, difficulty) : modePlan(difficulty)[mode] || [];
}
function start(mode, confirmed = false) {
  if (mode === "rules-challenge" && matchReady()) return startMatchDecisions();
  if (packLoading || !selectedPack || !questions.length) return;
  const difficulty = elements.difficulty.value;
  if (!difficultyAccess()[difficulty] || !["learn", "classic", "qualifying", "rules-challenge"].includes(mode)) return;
  const items = mode === "classic" ? modePlan(difficulty, true).classic : roundFor(mode, difficulty);
  if (!items.length) return;
  stopTimer();
  if (mode === "qualifying" && !confirmed) {
    const next = IQ_DIFFICULTIES[IQ_DIFFICULTIES.indexOf(difficulty) + 1];
    elements.requirement.textContent = next && planFoundationsRound(questions, next).qualifying.length
      ? "Get 17 of 20 correct (85%) to unlock " + modeLabels[next] + "."
      : "Get 17 of 20 correct (85%) to pass " + modeLabels[difficulty] + ".";
    elements.picker.hidden = true; elements.game.hidden = true; elements.qualifyingIntro.hidden = false;
    elements.startQualifying.focus();
    return;
  }
  elements.qualifyingIntro.hidden = true;
  runDifficulty = difficulty;
  roundQuestions = items;
  run = createCombatIqRun({ mode, questions: roundQuestions });
  if (mode === "classic") modePlan(difficulty).classicPlayed = true;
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
  const style = iqOneStyleLabel[question.iqQuestionStyle];
  elements.meta.textContent = `${style ? style + " · " : ""}${question.division} · ${question.category} · Difficulty ${question.difficulty}/5`;
  elements.question.textContent = question.prompt;
  elements.feedback.hidden = true; elements.feedback.replaceChildren(); elements.next.hidden = true;
  elements.next.textContent = "Next question";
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
    const snapshot = run.snapshot(); elements.xp.textContent = String(snapshot.totalXp);
    const correctOption = snapshot.mode === "qualifying" ? question.answerOptions.find((option) => option.xp === 5) : null;
    const correctAnswer = correctOption ? document.createElement("span") : null;
    if (correctAnswer) correctAnswer.textContent = "Correct answer: " + correctOption.label;
    elements.feedback.replaceChildren(heading, ...(correctAnswer ? [correctAnswer] : []), explanation, source);
    elements.feedback.hidden = false;
    if (snapshot.mode === "qualifying") {
      elements.next.textContent = snapshot.finished ? "Continue to results" : "Continue";
      elements.next.hidden = false;
      return;
    }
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
  const next = IQ_DIFFICULTIES[IQ_DIFFICULTIES.indexOf(runDifficulty) + 1];
  const nextReady = Boolean(next && planFoundationsRound(questions, next).qualifying.length);
  const result = qualifying ? gradeFoundationsQualifier(roundQuestions, snapshot.breakdown, runDifficulty, nextReady) : null;
  if (snapshot.mode !== "rules-challenge") progress = recordCombatIqRound(localStorage, athleteId, progress, {
    packId: selectedPack.id, breakdown: snapshot.breakdown, qualifying, availableBaseXp: qualifying ? 100 : 0,
    verifiedDifficulty: result?.passed ? runDifficulty : null,
  });
  const saved = progress.packs[selectedPack.id] ?? { reviewQueue: [] };
  const qualificationCopy = result ? `<p><strong>${result.correct} of ${result.total} correct · ${result.percent}%</strong></p><p>${
    result.unlockDifficulty ? modeLabels[result.unlockDifficulty] + " unlocked." :
    result.passed ? modeLabels[runDifficulty] + " passed." : "Not yet passed. Review your misses and try again."}</p>` :
    ["classic", "rules-challenge"].includes(snapshot.mode) ? `<p><strong>${snapshot.breakdown.filter(({xp}) => xp === 5).length} of ${roundQuestions.length} correct</strong></p>` : "";
  elements.summary.innerHTML = `<h2>${modeName(snapshot.mode)} complete</h2><p><strong>${snapshot.totalXp} session IQ XP</strong></p>${qualificationCopy}<ul><li>${snapshot.breakdown.length} answered</li><li>${snapshot.answerXp} base answer XP · ${snapshot.bonusXp} streak bonus XP</li><li>${saved.reviewQueue.length} question${saved.reviewQueue.length === 1 ? "" : "s"} in this ruleset’s review queue</li></ul><button class="combat-iq-primary" type="button" data-replay>Replay ${modeName(snapshot.mode)}</button> <button class="combat-iq-primary" type="button" data-modes>Choose another mode</button>`;
  elements.summary.querySelector("[data-replay]").addEventListener("click", () => start(snapshot.mode));
  elements.summary.querySelector("[data-modes]").addEventListener("click", () => { elements.game.hidden = true; elements.picker.hidden = false; refreshModes(); });
}

elements.startQualifying.addEventListener("click", () => start("qualifying", true));
elements.cancelQualifying.addEventListener("click", () => {
  elements.qualifyingIntro.hidden = true; elements.picker.hidden = false;
  document.querySelector('[data-mode="qualifying"]').focus();
});
elements.next.addEventListener("click", () => {
  if (!run || elements.next.hidden) return;
  elements.next.hidden = true;
  renderQuestion();
});
document.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => start(button.dataset.mode)));
elements.pack.addEventListener("change", () => loadPack().catch(showError));
elements.difficulty.addEventListener("change", refreshModes);
class CombatIqAgeGateError extends Error {}
function showError(error) { elements.picker.hidden = true; elements.error.textContent = error instanceof CombatIqAgeGateError ? error.message : `COMBAT_IQ could not load: ${error.message}`; elements.error.hidden = false; }

try {
  const self = await resolveSignedInSelfAthlete();
  if (!self.athlete || !self.athleteId) throw new Error("Sign in with your Athlete account to play.");
  const ageAccess = combatIqAgeAccess(self.athlete);
  athleteId = self.athleteId; athleteAge = ageAccess.age;
  const experience = athleteExperience(self.athlete, athleteId);
  document.body.classList.toggle("f4-athlete", experience === "full");
  document.body.classList.remove("combat-iq-profile-pending");
  if (experience === "mini") {
    const quote = document.querySelector(".combat-iq-hero blockquote");
    if (quote) quote.textContent = "To be the best, learn the rules. Then be the best at them.";
  }
  if (!ageAccess.allowed) throw new CombatIqAgeGateError(athleteAge === null
    ? "Ask your coach to confirm your age before opening Combat IQ."
    : "Combat IQ opens at age 9. Learn the rules with your coach on the mat for now.");
  let profileSelection = "";
  try { profileSelection = localStorage.getItem(`sandman_active_discipline_${athleteId}`) || ""; } catch { /* Use the profile default. */ }
  activeDiscipline = combatIqActiveDiscipline(self.athlete, profileSelection);
  if (!activeDiscipline) throw new Error("No active discipline is set. Check your Athlete Profile.");
  packs = [...eligiblePacks(await loadCombatIqCatalog(), { ...self.athlete, age: athleteAge,
    experience }, profileSelection)];
  earnedTier = rankUnlockedIqTier(self.athlete, activeDiscipline, experience);
  const readyStylePackIds = [];
  if (activeDiscipline === "wrestling") {
    await Promise.all(["freestyle", "greco-roman"].map(async (style) => {
      const approved = packs.find((pack) => pack.iqOneStyle === style && pack.sanctioningBody === "USA Wrestling");
      if (!approved) return;
      try {
        const bank = await loadCombatIqBank(approved.url, { sport: "wrestling", audience: "Athlete IQ", age: athleteAge, ownerAuthorizedFoundationsBankId:approved.id });
        if (earnedTier >= 1) styleQuestions[style] = bank.questions;
        if (planFoundationsRound(bank.questions, "beginner").qualifying.length === 20) readyStylePackIds.push(approved.id);
      } catch { /* A missing alternate pack must not block Foundations. */ }
    }));
  }
  if (activeDiscipline === "wrestling") {
    const eligibleWrestling = packs;
    packs = foundationsStylePacks(eligibleWrestling, {age:athleteAge, activeDiscipline, readyPackIds:readyStylePackIds});
    elements.pack.hidden = packs.length <= 1;
    elements.packLabel.hidden = packs.length <= 1;
    if (!packs.length && athleteAge >= 14) throw new Error("California High School Folkstyle is still in review.");
  }
  if (!packs.length) throw new Error(`No reviewed rules pack is eligible for ${disciplineLabel(activeDiscipline)} at this athlete’s age. To switch sports, use your Athlete Profile.`);
  elements.pack.replaceChildren(...packs.map((pack) => {
    const option = document.createElement("option"); option.value = pack.id; option.textContent = `${pack.label} · ${pack.division}`; return option;
  }));
  progress = loadCombatIqProgress(localStorage, athleteId); renderLadder(); await loadPack({initial: true}); elements.picker.hidden = false;
  const requestedMode = new URLSearchParams(location.search).get("mode");
  if (["learn", "classic", "qualifying", "rules-challenge"].includes(requestedMode)) start(requestedMode);
} catch (error) { showError(error); }
