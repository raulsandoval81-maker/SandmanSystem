import { rankHeading } from "/assets/js/simplified-skill-tree-presentation.js";
import { db, doc, functions, getDoc, httpsCallable, ensureSignedIn } from "/assets/js/firebase-init.js";
import {
  canViewPlacement, familyLabel, familyProgressById, groupPlacements,
  progressPresentation, resolveSkillTreeTiers,
} from "/assets/js/youth-simplified-skill-tree-policy.js";

const esc = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function renderSkill(entry, familyProgress) {
  const progress = progressPresentation(entry, familyProgress);
  return `<li class="simple-skill" data-card-id="${esc(entry.cardId)}"><strong>${esc(entry.skillTitle)}</strong><span class="skill-progress exact-progress">${esc(progress.exactState)}</span>${progress.relatedState ? `<span class="skill-progress family-progress">${esc(progress.relatedState)}</span>` : ""}</li>`;
}

async function referenceGroups(placements, athlete, discipline) {
  // Only the original placement can grant a reference. Display ranks are not gates.
  const historical = groupPlacements(placements).map(group => ({
    ...group,
    total: group.skills.length,
    skills: canViewPlacement(group.placement, athlete.progressionTier, athlete.curriculumTier) ? group.skills : [],
  }));
  const visible = new Map(historical.flatMap(group => group.skills.map(entry => [entry.cardId, entry])));
  try {
    const response = await fetch("/assets/data/youth-instruction-v3.json", { cache: "no-cache" });
    if (!response.ok) throw Error("Missing reference order");
    const order = (await response.json())[discipline];
    const remaining = new Set(placements.map(entry => entry.cardId));
    const groups = historical.map(({ name, placement }, i) => {
      const ids = order[name];
      if (!Array.isArray(ids) || ids.length !== [17, 20, 23, 25, 29, 7][i]) throw Error("Invalid rank size");
      const skills = [];
      for (const id of ids) {
        if (!remaining.delete(id)) throw Error("Unknown or repeated reference");
        if (visible.has(id)) skills.push(visible.get(id));
      }
      return { name, placement, total: ids.length, skills };
    });
    if (remaining.size) throw Error("Incomplete reference order");
    return groups;
  } catch (error) {
    console.warn("Using historical skill order", error);
    return historical;
  }
}

function renderRank(group, athlete, familyProgress, discipline) {
  const extension = group.placement === "CHAMPION_EXTENDED_DEVELOPMENT";
  const current = group.placement === athlete.progressionTier;
  const heading = rankHeading(extension ? "Champion · Extended Development" : group.name, group.total, group.placement, current, true, discipline);
  if (!group.skills.length) return `<section class="rank-tree locked-rank" data-placement="${esc(group.placement)}">${heading}<p>${extension ? "Continue refining your skills with guidance from your coach." : "Continue progressing to view this rank's skill titles."}</p></section>`;
  // Merge adjacent families only. Regrouping distant entries would reorder the list.
  const families = [];
  for (const entry of group.skills) {
    if (!families.length || families.at(-1).familyId !== entry.familyId) {
      families.push({ familyId: entry.familyId, skills: [] });
    }
    families.at(-1).skills.push(entry);
  }
  const count = group.skills.length < group.total ? `<p>${group.skills.length} available at your current level</p>` : "";
  const sections = count + families.map(({ familyId, skills }) => `<div class="skill-family"><h3>${esc(familyLabel(familyId))}</h3><ul>${skills.map((entry) => renderSkill(entry, familyProgress)).join("")}</ul></div>`).join("");
  if (!current && !extension && canViewPlacement(group.placement, athlete.progressionTier, athlete.curriculumTier)) return `<details class="rank-tree completed-rank" data-placement="${esc(group.placement)}"><summary aria-label="${esc(group.name)} skills">${heading}</summary>${sections}</details>`;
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
  const groups = await referenceGroups(manifest.placements, athlete, config.evidenceDiscipline);
  tree.innerHTML = groups.map((group) => renderRank(group, athlete, familyProgress, config.evidenceDiscipline)).join("");
  const preview = document.createElement("a");
  const query = new URLSearchParams({ view: "athlete", discipline: config.evidenceDiscipline, athleteId });
  preview.href = "/curriculum/youth-preview/?" + query;
  preview.textContent = "Preview curriculum";
  tree.prepend(preview);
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
