import { CURRICULUM_DISCIPLINES, CURRICULUM_JOURNEYS, RANKS } from "/assets/js/curriculum-catalog.js";

export async function presentLesson(source) {
  const card = source.closest(".coach-card");
  const sport = CURRICULUM_DISCIPLINES.find(d => location.pathname.startsWith(d.href));
  if (!sport) return;
  const journey = CURRICULUM_JOURNEYS.find(j => j.key === sport.journey);
  const original = location.pathname.slice(sport.href.length).match(/^t([0-4])\/skill-(\d+)-/);
  if (!journey || (sport.journey !== "Z2H" && !original)) return;

  const heading = card.querySelector("h2");
  const title = heading.textContent.trim().replace(/^Skill\s*\d*\s*[—–:-]\s*/i, "");
  heading.textContent = title;
  document.title = title + " · " + journey.age + " " + sport.label;
  for (const line of card.querySelectorAll(":scope > p")) {
    if (/^(Journey|Tier|Curriculum)\s*:/i.test(line.textContent.trim())) line.hidden = true;
  }

  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = "/coaches/cards/youth/working-card.css";
  document.head.append(sheet);
  const theme = localStorage.getItem("coachHubTheme");
  document.documentElement.dataset.theme = ["night", "dark"].includes(theme) ? "night" : "day";
  document.body.classList.add("youth-working-card");

  const header = document.createElement("header");
  const label = document.createElement("div");
  label.textContent = journey.label + " · " + journey.age + " " + sport.label;
  const placement = document.createElement("span");
  placement.textContent = "Rank unavailable";
  heading.before(header);
  header.append(label, heading, placement);

  // Decorative belt only. No changes to earned ranks or stripes.
  function showRank(rank) {
    header.dataset.rank = rank;
    header.dataset.sport = sport.discipline;
    const mark = document.createElement("span");
    mark.className = "coach-rank-belt";
    mark.setAttribute("aria-hidden", "true");
    header.prepend(mark);
  }

  // Teen and Adult URLs already carry the original tier and lesson number.
  if (sport.journey !== "Z2H") {
    const tier = Number(original[1]);
    const rank = RANKS[sport.journey][tier];
    showRank(rank);
    placement.textContent = rank + " · Tier " + tier + " · Lesson " + Number(original[2]);
    return;
  }

  const response = await fetch("/assets/data/youth-instruction-v3.json");
  if (!response.ok) return;
  const groups = (await response.json())[sport.discipline];
  for (const rank of [...RANKS.Z2H, "Champion Extended Development"]) {
    const number = groups[rank].indexOf(source.dataset.id) + 1;
    if (!number) continue;
    const tier = RANKS.Z2H.indexOf(rank);
    showRank(rank);
    placement.textContent = rank + (tier < 0 ? " · Optional" : " · Tier " + tier) + " · Lesson " + number;
    return;
  }
}
