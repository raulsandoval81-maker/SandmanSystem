import { youthInstruction } from "/assets/js/youth-instruction.js";
import { requireCoach } from "/assets/js/coach-guard.js";
import { CURRICULUM_DISCIPLINES, curriculumLocations, chooseCurriculumLocation } from "/assets/js/curriculum-catalog.js";
import { SESSION_ROOMS } from "/coaches/execution/session-builder/session-entry-policy.js";

const root = document.querySelector("[data-r2c-coach-index]");

function renderPlacement(name, entries, placement, catalog) {
  const section = document.createElement("details");
  const extension = placement === "CHAMPION_EXTENDED_DEVELOPMENT";
  section.className = extension ? "placement-section placement-extension" : "placement-section";
  section.dataset.placement = placement;
  const heading = document.createElement("summary");
  heading.className = "placement-summary";
  catalog.tint(heading, placement);
  heading.textContent = extension
    ? `Coach reference · ${name} — ${entries.length} skills`
    : `${name} — ${entries.length} skills`;
  section.append(heading);

  const grid = document.createElement("div");
  grid.className = "placement-grid";
  for (const entry of entries) {
    const link = document.createElement("a");
    link.className = "placement-card";
    if (entry.originalCardPath !== "public" + entry.href) throw Error("Card URL mismatch");
    link.href = entry.href;
    link.innerHTML = `<strong></strong><span></span>`;
    link.querySelector("strong").textContent = entry.number + " · " + entry.skillTitle;
    link.querySelector("span").textContent = "Open Coach Card";
    link.title = `${name} · ${entry.skillTitle}`;
    grid.append(link);
  }
  section.append(grid);
  return section;
}

async function render() {
  if (!root) return;
  // Return to the list actually used. Direct visits keep the Youth fallback.
  const back = document.querySelector(".curriculum-back");
  if (back && document.referrer) {
    const from = new URL(document.referrer);
    if (from.origin === window.location.origin && /^\/coaches\/cards\/master\/(index\.html)?$/.test(from.pathname)) {
      back.href = "/coaches/cards/master/";
      back.textContent = "← Master Cards";
    }
  }
  const response = await fetch(root.dataset.manifest);
  if (!response.ok) throw new Error(`Placement manifest unavailable (${response.status})`);
  const manifest = await response.json();
  // Validate the historical manifest independently of instructional counts.
  for (const [placement, count] of Object.entries(manifest.approvedCounts)) {
    if (manifest.placements.filter(e => e.placement === placement).length !== count) throw Error("Historical count mismatch");
  }
  const actor = await requireCoach();
  const allowed = curriculumLocations(actor.scope.locationIds, SESSION_ROOMS.map(room => room.locationId), actor.isSystemAdmin);
  let remembered = "";
  try { remembered = sessionStorage.getItem("sandman_curriculum_location_v1") || localStorage.getItem("sandman_location_id") || ""; } catch {}
  const location = chooseCurriculumLocation(allowed, remembered);
  const sport = CURRICULUM_DISCIPLINES.find(d => d.manifest === root.dataset.manifest);
  const catalog = await youthInstruction({ view: "coach", location, discipline: sport.discipline }, manifest, root);
  const fragment = document.createDocumentFragment();
  for (const group of catalog.groups) {
    fragment.append(renderPlacement(group.name, group.entries, group.placement, catalog));
  }
  root.replaceChildren(fragment);
}

render().catch((error) => {
  console.error(error);
  if (root) root.textContent = "Approved placement index is temporarily unavailable.";
});
