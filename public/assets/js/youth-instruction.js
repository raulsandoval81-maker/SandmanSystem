import { auth, functions, httpsCallable } from "./firebase-init.js";
import { CURRICULUM_DISCIPLINES, RANKS, safeCardPath } from "./curriculum-catalog.js";

const style = document.createElement("link");
style.rel = "stylesheet";
style.href = "/assets/css/youth-instruction.css";
document.head.append(style);

function node(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

// The deployed read-only projection owns access. Its old instructional rank and
// objective never replace V3 order or the teaching card.
export async function youthInstruction(payload, manifest, root) {
  if (!["admin", "coach"].includes(payload.view)) throw Error("Staff access required");
  const sport = CURRICULUM_DISCIPLINES.find(d => d.manifest && d.discipline === payload.discipline);
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!sport || !user || user.isAnonymous) throw Error("Sign in required");
  const read = httpsCallable(functions, "readYouthCurriculumPreview");
  let active = true;
  const check = () => {
    if (!active || user.uid !== auth.currentUser?.uid) throw Error("Session ended");
  };
  async function authorized(request) {
    const { data } = await read(request);
    check();
    if (data?.version !== "youth-curriculum-preview-v1" || !Array.isArray(data.cards)) throw Error("Invalid curriculum");
    return data.cards;
  }
  const [order, cards] = await Promise.all([
    fetch("/assets/data/youth-instruction-v3.json").then(r => r.json()),
    authorized(payload),
  ]);
  check();
  const allowed = new Set(cards.map(c => c.id));
  const source = new Map(manifest.placements.map(e => [e.cardId, e]));
  const available = new Map();
  const groups = [...RANKS.Z2H, "Champion Extended Development"].map((name, i) => {
    const placement = i === 5 ? "CHAMPION_EXTENDED_DEVELOPMENT" : "T" + i;
    const ids = order[sport.discipline][name];
    if (ids.length !== [17,20,23,25,29,7][i]) throw Error("Invalid lesson count");
    const entries = [];
    ids.forEach((id, index) => {
      const entry = source.get(id);
      source.delete(id);
      if (!entry) throw Error("Unknown or repeated lesson");
      if (!allowed.has(id)) throw Error("Incomplete staff access");
      const href = safeCardPath(sport, entry.originalCardPath.replace(/^public/, ""));
      if (!href) throw Error("Invalid lesson path");
      const lesson = { ...entry, href, title: entry.skillTitle, number: index + 1, name, placement };
      entries.push(lesson);
      available.set(id, lesson);
    });
    return { name, placement, entries, count: ids.length, reference: i === 5 };
  });
  if (source.size || available.size !== 121) throw Error("Incomplete catalog");
  const dialog = document.createElement("dialog");
  dialog.className = "youth-lesson";
  dialog.setAttribute("aria-label", "Road to Champion lesson");
  document.body.append(dialog);
  const invalidate = () => {
    active = false;
    dialog.close();
    dialog.remove();
    root.replaceChildren();
  };
  const unsubscribe = auth.onAuthStateChanged(current => {
    if (current?.uid !== user.uid) invalidate();
  });
  window.addEventListener("pagehide", invalidate, { once: true });
  const restore = e => { if (e.persisted) location.reload(); };
  window.addEventListener("pageshow", restore);

  function tint(element, placement) {
    element.dataset.youthRank = placement;
    element.dataset.sport = sport.discipline;
  }
  async function open(id) {
    const entry = available.get(id);
    if (!entry || !active) return;
    const close = node("button", "Close ×");
    close.onclick = () => dialog.close();
    const body = node("article", "Loading lesson…");
    body.className = "coach-card";
    dialog.replaceChildren(close, body);
    dialog.showModal();
    try {
      const details = await authorized({ ...payload, cardId: id });
      const card = details[0];
      if (details.length !== 1 || card.id !== id) throw Error();
      const response = await fetch(entry.href);
      if (!response.ok) throw Error();
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      check();
      const sourceCard = doc.querySelector(".coach-card");
      if (sourceCard?.querySelector("[data-add-card]")?.dataset.id !== id) throw Error();
      const band = node("strong", entry.name + "  ·  Lesson " + entry.number);
      tint(band, entry.placement);
      body.replaceChildren(band, node("small", "Road to Champion  /  Youth " + sport.label), node("h2", entry.title));
      // Rebuild the existing card template from text only, excluding execution controls.
      for (const part of sourceCard.children) {
        if (part.matches("h3,p") && !/^(Tier|Journey|Curriculum)\s*:/i.test(part.textContent.trim())) {
          body.append(node(part.localName, part.textContent.trim()));
        } else if (part.matches("ul,ol")) {
          const list = document.createElement(part.localName);
          for (const li of part.children) list.append(node("li", li.textContent.trim()));
          body.append(list);
        }
      }
      if (card.prerequisites.length) {
        body.append(node("h3", "Prior lessons"));
        for (const ref of card.prerequisites) {
          const prior = available.get(ref.id);
          if (prior) body.append(node("p", prior.name + " · " + prior.number + " · " + prior.title));
        }
      }
      if (card.family) body.append(node("small", (card.pending ? "Provisional family · " : "Skill family · ") + card.family.replaceAll("_", " ")));
      if (payload.view === "coach") {
        const link = node("a", "Open original Coach Card actions");
        link.href = entry.href;
        body.append(link);
      }
      dialog.scrollTop = 0;
    } catch {
      body.textContent = "Lesson unavailable.";
    }
  }
  return { groups, tint, open, dispose() {
    unsubscribe();
    active = false;
    dialog.remove();
    window.removeEventListener("pagehide", invalidate);
    window.removeEventListener("pageshow", restore);
  } };
}
