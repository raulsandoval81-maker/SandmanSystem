import { youthInstruction } from "./youth-instruction.js";
import { rankHeading } from "/assets/js/simplified-skill-tree-presentation.js";
import { db, doc, functions, getDoc, httpsCallable, ensureSignedIn } from "/assets/js/firebase-init.js";
import {
  canViewPlacement, familyProgressById,
  progressPresentation, resolveSkillTreeTiers,
} from "/assets/js/youth-simplified-skill-tree-policy.js";

const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function renderSkill(entry, familyProgress) {
  const progress = progressPresentation(entry, familyProgress);
  return `<li class="simple-skill" data-card-id="${esc(entry.cardId)}"><button data-lesson="${esc(entry.cardId)}">${entry.number} · ${esc(entry.skillTitle)}</button><span class="skill-progress exact-progress">${esc(progress.exactState)}</span>${progress.relatedState ? `<span class="skill-progress family-progress">${esc(progress.relatedState)}</span>` : ""}</li>`;
}

function renderRank(group, athlete, familyProgress, discipline) {
  const unlocked = canViewPlacement(group.placement, athlete.progressionTier, athlete.curriculumTier);
  const extension = group.placement === "CHAMPION_EXTENDED_DEVELOPMENT";
  const current = group.placement === athlete.progressionTier;
  const heading = rankHeading(extension ? "Champion · Extended Development" : group.name, group.count, group.placement, current, true, discipline);
  if (!group.entries.length) return `<section class="rank-tree locked-rank" data-placement="${esc(group.placement)}">${heading}<p>${extension ? "Continue refining your skills with guidance from your coach." : "Continue progressing to view this rank's skill titles."}</p></section>`;
  // Keep previously accessible lessons discoverable even when taught later.
  const sections = `<div class="skill-family">${group.entries.length < group.count ? "<p>Showing lessons available at your current access level.</p>" : ""}<ul>${group.entries.map(entry => renderSkill(entry, familyProgress)).join("")}</ul></div>`;
  if (unlocked && !current && !extension) return `<details class="rank-tree completed-rank" data-placement="${esc(group.placement)}"><summary aria-label="${esc(group.name)} skills">${heading}</summary>${sections}</details>`;
  return `<section class="rank-tree${current ? " current-rank" : ""}" data-placement="${esc(group.placement)}">${heading}${extension ? '<p class="coach-directed">Continue refining your skills with guidance from your coach.</p>' : ""}${sections}</section>`;
}

export async function loadYouthSimplifiedSkillTree(config) {
  const tree = document.getElementById(config.treeElementId || "youthSkillTree");
  const message = document.getElementById(config.messageElementId || "skillTreeMessage");
  const params = new URLSearchParams(window.location.search);
  const athleteId = String(params.get("id") || params.get("athleteId") || "").trim().toUpperCase();
  if (!athleteId) throw new Error("Missing athlete id");
  if (athleteId.startsWith("F4_")) {
    window.location.replace(`${config.f4Redirect}?id=${encodeURIComponent(athleteId)}`);
    return;
  }
  await ensureSignedIn();
  const [athleteSnap, manifestResponse] = await Promise.all([getDoc(doc(db, "athletes", athleteId)), fetch(config.manifestUrl, { cache: "no-cache" })]);
  if (!athleteSnap.exists()) throw new Error("Athlete not found");
  if (!manifestResponse.ok) throw new Error("Skill tree curriculum unavailable");
  const manifest = await manifestResponse.json();
  if (manifest.version !== config.expectedVersion || manifest.placements?.length !== 121) throw new Error("Skill tree curriculum version mismatch");
  const data = athleteSnap.data() || {};
  const athlete = resolveSkillTreeTiers(data, config.progressKeys, config.allowLegacyRootFallback);
  let familyProgress = new Map();
  try {
    const result = await httpsCallable(functions, "getAthleteSkillsSummary")({ athleteId, discipline: config.evidenceDiscipline });
    familyProgress = familyProgressById(result.data?.skills);
  } catch (error) {
    console.warn(`${config.label} family progress unavailable`, error);
  }
  const discipline = config.evidenceDiscipline;
  const catalog = await youthInstruction({ view: "athlete", athleteId, discipline }, manifest, tree);
  tree.innerHTML = catalog.groups.map(group => renderRank(group, athlete, familyProgress, discipline)).join("");
  for (const section of tree.querySelectorAll("[data-placement]")) catalog.tint(section, section.dataset.placement);
  tree.addEventListener("click", event => {
    const lesson = event.target.closest("[data-lesson]");
    if (lesson) catalog.open(lesson.dataset.lesson);
  });
  tree.hidden = false;
  message.hidden = true;
}

export function startYouthSimplifiedSkillTree(config) {
  loadYouthSimplifiedSkillTree(config).catch((error) => {
    console.error(`${config.label} skill tree unavailable`, error);
    const message = document.getElementById(config.messageElementId || "skillTreeMessage");
    if (message) message.textContent = error.message || "Unable to load the skill tree.";
  });
}
