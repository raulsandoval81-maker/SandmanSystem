import { CURRICULUM_DISCIPLINES, RANKS } from "/assets/js/curriculum-catalog.js";

export async function presentLesson(source) {
  const card = source.closest(".coach-card");
  const sport = CURRICULUM_DISCIPLINES.find(d => d.journey === "Z2H" && location.pathname.startsWith(d.href));
  if (!sport) return;

  const heading = card.querySelector("h2");
  const title = heading.textContent.trim().replace(/^Skill\s*\d+\s*[—–:-]\s*/i, "");
  heading.textContent = title;
  document.title = title + " · Youth " + sport.label;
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
  label.textContent = "Road to Champion · Youth " + sport.label;
  const placement = document.createElement("span");
  placement.textContent = "Rank unavailable";
  heading.before(header);
  header.append(label, heading, placement);

  const response = await fetch("/assets/data/youth-instruction-v3.json");
  if (!response.ok) return;
  const groups = (await response.json())[sport.discipline];
  for (const rank of [...RANKS.Z2H, "Champion Extended Development"]) {
    const number = groups[rank].indexOf(source.dataset.id) + 1;
    if (!number) continue;
    const tier = RANKS.Z2H.indexOf(rank);
    header.dataset.rank = rank;
    header.dataset.sport = sport.discipline;
    placement.textContent = rank + (tier < 0 ? " · Optional" : " · Tier " + tier) + " · Lesson " + number;
    return;
  }
}
