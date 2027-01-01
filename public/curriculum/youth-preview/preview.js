import { auth, functions, httpsCallable } from "/assets/js/firebase-init.js";

const params = new URLSearchParams(location.search);
const view = params.get("view");
const discipline = params.get("discipline");
const athleteId = params.get("athleteId");
const cardId = params.get("card");
const labels = new Map([["boxing", "Boxing"], ["wrestling", "Wrestling"], ["muay-thai", "Muay Thai"]]);
// Presentation metadata only. These labels never authorize or unlock lessons.
document.documentElement.dataset.previewView = ["admin", "coach", "athlete"].includes(view) ? view : "";
document.documentElement.dataset.previewDiscipline = labels.has(discipline) ? discipline : "";
const rankStyles = new Map([["Shadow", "shadow"], ["Prospect", "prospect"], ["Competitor", "competitor"], ["Contender", "contender"], ["Champion", "champion"], ["Champion Extended Development", "extended"]]);
try {
  const key = view === "athlete" ? "sandman-athlete-theme" : view === "coach" ? "coachHubTheme" : null;
  const saved = key && localStorage.getItem(key);
  if (saved === "night" || saved === "dark") document.documentElement.style.colorScheme = "dark";
  if (saved === "day" || saved === "light") document.documentElement.style.colorScheme = "light";
} catch {}
const content = document.querySelector("#content");
const status = document.querySelector("#status");
const back = document.querySelector("#back");
const title = document.querySelector("h1");

function linkToCard(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("card", id);
  else url.searchParams.delete("card");
  return url.href;
}
function node(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function list(cards) {
  const ul = document.createElement("ul");
  for (const card of cards) {
    const a = node("a", card.title);
    a.href = linkToCard(card.id);
    const li = document.createElement("li");
    li.append(a);
    ul.append(li);
  }
  return ul;
}
function field(label, value) {
  content.append(node("h2", label), node("p", value));
}
function clear() {
  content.replaceChildren();
  delete content.dataset.cardDetail;
  title.textContent = "Youth curriculum";
  status.textContent = "Preview unavailable.";
}
async function start() {
  if (!labels.has(discipline) || !["admin", "coach", "athlete"].includes(view)) throw Error();
  const payload = { view, discipline };
  if (cardId !== null) payload.cardId = cardId;
  const slug = discipline === "muay-thai" ? "kickboxing" : discipline;
  if (view === "athlete") {
    payload.athleteId = athleteId;
    back.href = "/athletes/arsenal/combat/z2h/" + slug + "/study/skilltree.html?id=" + encodeURIComponent(athleteId || "");
  } else if (view === "coach") {
    const { requireCoach } = await import("/assets/js/coach-guard.js");
    const { curriculumLocations, chooseCurriculumLocation } = await import("/assets/js/curriculum-catalog.js");
    const { SESSION_ROOMS } = await import("/coaches/execution/session-builder/session-entry-policy.js");
    const actor = await requireCoach();
    const allowed = curriculumLocations(actor.scope.locationIds, SESSION_ROOMS.map(room => room.locationId), actor.isSystemAdmin);
    let remembered = "";
    try { remembered = sessionStorage.getItem("sandman_curriculum_location_v1") || localStorage.getItem("sandman_location_id") || ""; } catch {}
    payload.location = chooseCurriculumLocation(allowed, remembered);
    back.href = "/coaches/cards/youth/";
  } else {
    const { requireAdmin } = await import("/assets/js/admin-guard.js");
    await requireAdmin();
    back.href = "/admin/curriculum/";
  }
  if (cardId !== null) back.href = linkToCard(null);
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw Error();
  auth.onAuthStateChanged(current => { if (current?.uid !== user.uid) clear(); });
  const { data } = await httpsCallable(functions, "readYouthCurriculumPreview")(payload);
  if (auth.currentUser?.uid !== user.uid || data?.version !== "youth-curriculum-preview-v1" || !Array.isArray(data.cards)) throw Error();
  title.textContent = labels.get(discipline);
  if (cardId !== null) {
    const card = data.cards[0];
    if (data.cards.length !== 1 || card.id !== cardId) throw Error();
    content.dataset.cardDetail = "true";
    title.textContent = card.title;
    status.textContent = labels.get(discipline) + " · " + card.rank;
    field("Learning objective", card.objective);
    if (card.prerequisites.length) content.append(node("h2", "Prior lessons"), list(card.prerequisites));
    if (card.family) field(card.pending ? "Suggested family · pending Coach review" : "Skill family", card.family.replaceAll("_", " "));
    if (card.competency) field("Assessment use", card.competency);
  } else {
    status.textContent = "Choose a rank to explore its lessons.";
    const groups = new Map();
    for (const card of data.cards) {
      if (!groups.has(card.rank)) groups.set(card.rank, []);
      groups.get(card.rank).push(card);
    }
    for (const [rank, cards] of groups) {
      const detail = document.createElement("details");
      detail.dataset.rank = rankStyles.get(rank) || "";
      const summary = node("summary", rank);
      summary.append(node("span", cards.length + " lessons"));
      detail.append(summary, list(cards));
      content.append(detail);
    }
    if (!groups.size) status.textContent = "No preview lessons available.";
  }
}
window.addEventListener("pagehide", clear);
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
start().catch(clear);
