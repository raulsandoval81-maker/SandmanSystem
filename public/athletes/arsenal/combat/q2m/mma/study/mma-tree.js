import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { adultStudy } from "/assets/js/adult-quest.js";
import { LADDER_Q2M } from "/assets/js/ladder.service.js";
import { canonicalAthleteHref } from "/assets/js/athlete-journey-routes.js";
import { escapeSkillTreeText as esc, rankHeading, progressPresentation } from "/assets/js/simplified-skill-tree-presentation.js";

const message = document.getElementById("skillTreeMessage");
const root = document.getElementById("mmaTree");

function renderRank(cards, index, current) {
  const tier = "T" + index;
  const heading = rankHeading(LADDER_Q2M[index].name, cards.length, tier, index === current, false, "mma");
  if (index > current) {
    return `<section class="rank-tree locked-rank" data-tier="${tier}">${heading}<p>Continue progressing to view this rank's skill titles.</p></section>`;
  }
  // The MMA Coach Cards have no verified assessment-family mapping.
  // Never match by title or ordinal. Keep duplicate IDs distinct by original path.
  const items = cards.map(card => `<li class="simple-skill" data-card-id="${esc(card.cardId)}" data-card-path="${esc(card.originalCardPath)}">
    <strong>${esc(card.skillTitle)}</strong>
    <span class="skill-progress exact-progress">${progressPresentation(card, new Map()).exactState}</span></li>`);
  const list = `<div class="skill-family"><ul>${items.join("")}</ul></div>`;
  if (index < current) return `<details class="rank-tree completed-rank" data-tier="${tier}"><summary aria-label="${esc(LADDER_Q2M[index].name)} skills">${heading}</summary>${list}</details>`;
  return `<section class="rank-tree current-rank" data-tier="${tier}">${heading}${list}</section>`;
}

async function load() {
  const { athlete, athleteId } = await resolveSignedInSelfAthlete();
  const requested = new URLSearchParams(location.search).get("id");
  const lane = athlete && adultStudy(athlete, athleteId);
  if (!lane || (requested && requested !== athleteId)) {
    message.textContent = "Unable to verify your MMA assignment and rank. Contact your coach.";
    return;
  }
  document.querySelector(".skilltree-back").href = canonicalAthleteHref("/athletes/arsenal/arsenal.html", athleteId, "mma");
  const response = await fetch("/assets/data/quest2mastery-mma-skill-tree.json", { cache: "no-cache" });
  if (!response.ok) throw new Error();
  const ranks = await response.json();
  if (ranks.length !== LADDER_Q2M.length) throw new Error();
  root.innerHTML = ranks.map((cards, i) => renderRank(cards, i, lane.index)).join("");
  root.hidden = false;
  message.hidden = true;
}

load().catch(() => { message.textContent = "MMA Skill Tree unavailable. Please try again."; });
