import {
  auth,
  db,
  functions,
  httpsCallable,
  doc,
  getDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
} from "/assets/js/firebase-init.js";

import {
  canonicalPath2LegendRankName,
  LADDER_F4,
  LADDER_F8,
} from "/assets/js/ladder.service.js";

import { memberXpProgress } from "/assets/js/athlete-cleanup-copy.js";
import { renderDigitalBelt } from "/assets/js/digital-belt.js?v=combat-wordmark-1";
import { youthCurrentBeltClass } from "/assets/js/youth-current-belt.js";
import { parentGardenArt, gardenTrack } from "/assets/js/garden-rank-art.js";
import {
  formatCombatDisciplineLabel,
  normalizeParentDiscipline,
  resolveParentAthleteContext,
  resolveParentDisciplineXp
} from "/assets/js/parent-athlete-context.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";

const params = new URLSearchParams(window.location.search);
const urlAthleteUid =
  (params.get("id") || params.get("uid") || params.get("athleteUid") || "")
    .trim()
    .toUpperCase();

const $ = (id) => document.getElementById(id);

function esc(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function setHTML(id, value) {
  const el = $(id);
  if (el) el.innerHTML = value;
}

function wireParentTabs() {
  const athleteId =
    (params.get("id") || params.get("uid") || params.get("athleteUid") || "")
      .trim()
      .toUpperCase();

  if (!athleteId) return;

  document.querySelectorAll(".parent-tabs a, .parent-subtabs a").forEach((a) => {
    const href = a.getAttribute("href");
    if (!href) return;

    const url = new URL(href, window.location.origin);
    url.searchParams.set("id", athleteId);

    const discipline =
      params.get("discipline");

    if (discipline) {
      url.searchParams.set(
        "discipline",
        discipline
      );
    }

    a.setAttribute(
      "href",
      url.pathname + url.search
    );
  });
}

function getAthleteName(a = {}) {
  return a.publicName || a.fullName || a.displayName || a.name || a.athleteName || "Athlete";
}

function getVirtueTag(a = {}) {
  // Prefer already-issued tags from the authorized athlete, including the
  // legacy full-profile field. Never derive or assign a new tag here.
  for (const value of [a.mintVirtueTagDisplay, a.mintVirtueTag, a.mintTag, a.virtueName, a.virtue, a.virtueCode]) {
    if (typeof value !== "string" && !(typeof value === "number" && Number.isFinite(value))) continue;
    const label = String(value).trim();
    if (label && label !== "—") return label;
  }
  return "—";
}

function getTier(a = {}) {
  return a.rankName || a.tierName || a.tier || a.rank || "—";
}

function getInitial(name = "") {
  return String(name || "A").trim().charAt(0).toUpperCase() || "A";
}

function resolveLadder(a = {}) {
  const id = String(a.uid || a.uidCode || a.id || "").toUpperCase();
  const track = String(a.track || a.trackCode || "").trim().toLowerCase();
  const rank = String(a.rankName || a.tierName || a.tier || a.rank || "").trim().toLowerCase();

  if (
    id.startsWith("F8_") ||
    track.includes("foundry8") ||
    ["shadow", "recruit", "contender", "competitor", "warrior", "champion", "commander", "hero"].includes(rank)
  ) {
    return LADDER_F8;
  }

  return LADDER_F4;
}

function getTierNum(a = {}) {
  if (typeof a?.tierNum === "number") return a.tierNum;
  if (typeof a?.rankNum === "number") return a.rankNum;

  const raw = String(a.tier || a.rank || "").trim();
  const match = raw.match(/T(\d+)|R(\d+)|(\d+)/i);
  if (!match) return 0;

  return Number(match[1] || match[2] || match[3] || 0) || 0;
}

function findCurrentTier(ladder, tierName, a = {}) {
  const wanted = String(tierName || "").trim().toLowerCase();

  const direct = ladder.find((t) =>
    String(t.name || "").trim().toLowerCase() === wanted
  );

  if (direct) return direct;

  const tierNum = getTierNum(a);
  return ladder[tierNum] || ladder[0];
}
function getColorClass(a = {}, tierName = "", discipline = "") {

  const normalizedDiscipline = String(discipline || "").trim().toLowerCase();

  const journey = String(
    a.journey ||
    a.programTrack ||
    a.program ||
    a.track ||
    a.trackCode ||
    ""
  ).toLowerCase();

const colorMaps = {
    z2h: {
      Shadow: "belt-z2h-shadow",
      Prospect: "belt-z2h-recruit",
      Competitor: "belt-z2h-competitor",
      Contender: "belt-z2h-contender",
      Champion: "belt-z2h-hero",

      // Legacy aliases retained for older athlete records.
      Recruit: "belt-z2h-recruit",
      Warrior: "belt-z2h-warrior",
      Commander: "belt-z2h-commander",
      Hero: "belt-z2h-hero"
    },

    p2l: {
      Apprentice: "belt-p2l-apprentice",
      Warrior: "belt-p2l-warrior",
      Hero: "belt-p2l-champion",
      Champion: "belt-p2l-champion",
      Veteran: "belt-p2l-veteran",
      Legend: "belt-p2l-legend"
    },

    r2g: {
      Apprentice: "belt-r2g-apprentice",
      Warrior: "belt-r2g-warrior",
      Champion: "belt-r2g-champion",
      Veteran: "belt-r2g-veteran",
      Craftsman: "belt-r2g-craftsman"
    },

    q2m: {
      Apprentice: "belt-q2m-apprentice",
      Warrior: "belt-q2m-warrior",
      Champion: "belt-q2m-champion",
      Veteran: "belt-q2m-veteran",
      Master: "belt-q2m-master"
    }
  };

  let key = journey;

  if (
    key === "z2h" ||
    key.startsWith("zero2hero")
  ) {
    key = "z2h";
  } else if (
    key === "p2l" ||
    key.startsWith("path2legend")
  ) {
    key = "p2l";
  } else if (
    key === "r2g" ||
    key.startsWith("road2greatness")
  ) {
    key = "r2g";
  } else if (
    key === "q2m" ||
    key.startsWith("quest2mastery")
  ) {
    key = "q2m";
  } else if (!key) {
    key = resolveLadder(a) === LADDER_F8 ? "z2h" : "p2l";
  }

  if (
    key === "p2l" &&
    tierName === "Apprentice" &&
    ["boxing", "muay-thai", "muay thai", "kickboxing"].includes(normalizedDiscipline)
  ) {
    return "belt-p2l-apprentice-gray";
  }

  return colorMaps[key]?.[tierName] || "belt-p2l-apprentice";
}

function getParentCombatContext(a = {}) {
  const athleteUid =
    String(
      a.id ||
      a.uid ||
      a.uidCode ||
      urlAthleteUid ||
      ""
    )
      .trim()
      .toUpperCase();

  const requestedDiscipline =
    params.get("discipline") ||
    localStorage.getItem(
      `parent_active_discipline_${athleteUid}`
    );

  return resolveParentAthleteContext(a, {
    athleteUid,
    requestedDiscipline,
    fallbackDiscipline: "wrestling"
  });
}

function ensureParentDisciplineSelectorStyles() {
  if ($("parentDisciplineSelectorStyles")) return;

  const style = document.createElement("style");
  style.id = "parentDisciplineSelectorStyles";

  style.textContent = `
    .parent-discipline-wrap{
      margin:12px 0;
      padding:12px;
      border:1px solid rgba(255,255,255,.14);
      border-radius:14px;
      background:rgba(255,255,255,.045);
    }

    .parent-discipline-label{
      margin-bottom:8px;
      font-size:.76rem;
      font-weight:800;
      opacity:.7;
      text-transform:uppercase;
      letter-spacing:.06em;
    }

    .parent-discipline-selector{
      display:flex;
      flex-wrap:wrap;
      gap:8px;
    }

    .parent-discipline-btn{
      appearance:none;
      border:1px solid rgba(255,255,255,.18);
      border-radius:999px;
      padding:8px 14px;
      background:rgba(255,255,255,.06);
      color:inherit;
      font:inherit;
      font-size:.85rem;
      font-weight:800;
      cursor:pointer;
    }

    .parent-discipline-btn.is-active{
      background:#facc15;
      border-color:#facc15;
      color:#111;
    }
  `;

  document.head.appendChild(style);
}

function renderParentDisciplineSelector({
  athleteUid,
  disciplineIds,
  activeDiscipline,
}) {
  let wrap =
    $("combatDisciplineSelectorWrap");

  if (!disciplineIds.length) {
    if (wrap) wrap.hidden = true;
    return;
  }

  ensureParentDisciplineSelectorStyles();

  if (!wrap) {
    const rankBar = $("rankBar");
    if (!rankBar?.parentElement) return;

    wrap = document.createElement("div");
    wrap.id = "combatDisciplineSelectorWrap";
    wrap.className = "parent-discipline-wrap";

    rankBar.parentElement.insertBefore(
      wrap,
      rankBar
    );
  }

  wrap.hidden = false;

  wrap.innerHTML = `
    <div class="parent-discipline-label">
      <span class="en">Combat Discipline</span><span class="es">Disciplina de Combate</span>
    </div>

    <div
      id="combatDisciplineSelector"
      class="parent-discipline-selector"
      role="group"
      aria-label="Combat discipline"
    ></div>
  `;

  const selector =
    $("combatDisciplineSelector");

  disciplineIds.forEach((discipline) => {
    const button =
      document.createElement("button");

    button.type = "button";
    button.className =
      "parent-discipline-btn";

    button.textContent =
      formatCombatDisciplineLabel(discipline);

    const isActive =
      discipline === activeDiscipline;

    button.classList.toggle(
      "is-active",
      isActive
    );

    button.setAttribute(
      "aria-pressed",
      String(isActive)
    );

    button.addEventListener("click", () => {
      if (isActive) return;

      localStorage.setItem(
        `parent_active_discipline_${athleteUid}`,
        discipline
      );

      const url =
        new URL(window.location.href);

      url.searchParams.set(
        "discipline",
        discipline
      );

      window.location.href =
        url.pathname + url.search;
    });

    selector.appendChild(button);
  });
}

function showParentGarden(src = "") {
  const initial = $("athlete-avatar");
  const img = $("parentGardenImage");
  if (!initial || !img) return;
  initial.hidden = Boolean(src);
  img.hidden = !src;
  if (src) img.src = src;
  else img.removeAttribute("src");
}

function renderSummaryStripeBoxes(count, total, beltColorClass = "", youth = false) {
  const row = $("summary-stripe-boxes");
  if (!row) return;
  row.className = "summary-stripe-boxes";
  if (youth) row.classList.add("is-youth-stripe-summary");
  row.replaceChildren();
  if (!Number.isInteger(total) || total < 1 || total > 4) return;
  if (beltColorClass) row.classList.add(beltColorClass);

  for (let i = 0; i < total; i++) {
    const box = document.createElement("span");
    box.className = i < Math.floor(count) ? "summary-stripe-box is-earned" : "summary-stripe-box";
    row.append(box);
  }
}

function renderAthlete(a = {}) {
  const context = getParentCombatContext(a);
  const {
    athleteUid,
    disciplineIds,
    activeDiscipline,
    combat,
  } = context;

  renderParentDisciplineSelector({
    athleteUid,
    disciplineIds,
    activeDiscipline,
  });

  const name = getAthleteName(a);
  const virtueTag = getVirtueTag(a);

  const rawTeam =
    String(
      a.team ||
      a.teamName ||
      a.academy ||
      "Sandman Combat"
    ).trim();

  const teamName =
    rawTeam || "Sandman Combat";

  const summaryThird = teamName;

  const ladder = resolveLadder(combat);

  const storedTierName =
    combat.rankName ||
    combat.tierName ||
    getTier(combat);
  const tierName = canonicalPath2LegendRankName({ ...a, ...combat }, storedTierName) || storedTierName;

  const tier = findCurrentTier(
    ladder,
    tierName,
    combat
  );

  const xpNow = Math.max(
    0,
    resolveParentDisciplineXp(a, context)
  );

  // SCORING LAW:
  // Use the athlete's deployed tier cap first.
  // Fall back to the canonical ladder cap only when no athlete cap exists.
  // Percentage and stripe targets therefore adapt automatically when caps change.
const xpCap = Math.max(
  1,
  Number(
    tier?.cap ??
    combat.xpCap ??
    combat.cap ??
    combat.tierCap ??
    1
  )
);


const stripeMax =
  Math.max(
    1,
    Number(
      combat.stripesTotal ??
      tier?.stripes ??
      4
    )
  );

const stripeSize =
  Math.max(1, xpCap / stripeMax);

const calculatedStripes =
  Math.min(
    stripeMax,
    Math.floor(xpNow / stripeSize)
  );

const storedStripes = Number(
  combat.stripeCount ??
  combat.stripes
);
  const stripeCount = Number.isFinite(storedStripes)
    ? Math.max(0, Math.min(stripeMax, Math.max(storedStripes, calculatedStripes)))
    : calculatedStripes;

  const nextStripe = Math.min(stripeCount + 1, stripeMax);
  const progress = memberXpProgress(xpNow, xpCap, "nearest");

  setText("athlete-avatar", getInitial(name));
  setText("athlete-name", name);
  setText("athlete-tier", tierName);
  setText("athlete-tag", virtueTag);

  setText("summary-xp-percent", progress.percent == null ? "—" : `${progress.percent}%`);
  setText("summary-xp", progress.amount);
  setText("summary-stripe", `${stripeCount}/${stripeMax}`);
  setText("summary-grind", summaryThird);

  setText("athlete-tier-line", tierName);
  const gardenArt = parentGardenArt(a, context, tierName);
  showParentGarden(gardenArt);

  const isYouth = gardenTrack(a, combat, athleteUid) === "youth";
  const mappedColor = (isYouth && youthCurrentBeltClass(tierName, activeDiscipline))
    || getColorClass(combat, tierName, activeDiscipline);

  renderSummaryStripeBoxes(stripeCount, stripeMax, mappedColor, isYouth);
  setHTML(
    "rankBar",
    renderDigitalBelt({
      colorClass: mappedColor,
      stripes: stripeCount,
      size: "small",
      stackedCombatBrand: true
    })
  );

  setHTML(
    "milestone-xp",
    progress.remaining == null
      ? `<span class="en">Tier progress unavailable.</span><span class="es">Progreso del nivel no disponible.</span>`
      : progress.remaining > 0
        ? `<span class="en"><strong>${progress.remaining}% remaining</strong> to complete this tier's XP milestone.</span>
           <span class="es"><strong>Falta el ${progress.remaining}%</strong> para completar el objetivo de XP de este nivel.</span>`
        : `<span class="en">XP milestone complete. Coach review is separate.</span>
           <span class="es">Objetivo de XP completo. La revisión del coach es un paso aparte.</span>`
  );

  setHTML(
    "milestone-stripe",
    stripeCount < stripeMax
      ? `<span class="en">Next visible progress target: <strong>Stripe ${nextStripe}</strong></span>
         <span class="es">Próximo objetivo visible: <strong>Franja ${nextStripe}</strong></span>`
      : `<span class="en">All current stripes filled.</span>
         <span class="es">Todas las franjas actuales están completas.</span>`
  );

}

async function getAthleteByUid(athleteUid) {
  const athleteRef = doc(db, "athletes", athleteUid);
  const athleteSnap = await getDoc(athleteRef);

  console.log("[parent-my-athlete] athlete direct lookup:", athleteUid, athleteSnap.exists());

  if (!athleteSnap.exists()) return null;

  return {
    id: athleteSnap.id,
    data: athleteSnap.data() || {},
  };
}

function renderNoAccess() {
  showParentGarden();
  setText("athlete-avatar", "A");
  setText("athlete-name", "No Athlete Linked");
  setText("athlete-tier", "—");
  setText("athlete-tag", "—");

  setText("summary-xp-percent", "—");
  setText("summary-xp", "—");
  setText("summary-stripe", "—");
  setText("summary-grind", "—");

  setText("athlete-tier-line", "—");
  renderSummaryStripeBoxes(0, 0);

  setHTML("rankBar", "");

  setHTML("milestone-xp", `
    <span class="en">No athlete linked yet.</span>
    <span class="es">Todavía no hay un atleta vinculado.</span>
  `);

  setHTML("milestone-stripe", "");
}

function redirectToAuth() {
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.href = `/parent/auth.html?next=${next}`;
}

function renderAthleteSelector(
  athletes = [],
  selectedUid = ""
) {
  const wrap =
    $("athleteSelectorWrap");

  const selector =
    $("athleteSelector");

  if (!wrap || !selector) return;

  if (athletes.length <= 1) {
    wrap.hidden = true;
    return;
  }

  wrap.hidden = false;

  selector.innerHTML =
    athletes
      .map((a) => {
        const uid =
          a.id || a.uid || "";

        const name =
          a.publicName ||
          a.fullName ||
          uid;

        return `
          <option value="${esc(uid)}">
            ${esc(name)}
          </option>
        `;
      })
      .join("");

  selector.value =
    selectedUid;

  selector.onchange = () => {
    const nextUid =
      selector.value;

    localStorage.setItem(
      "parentSelectedAthleteUid",
      nextUid
    );

    const url =
      new URL(window.location.href);

url.searchParams.set("id", nextUid);
url.searchParams.set("uid", nextUid);
url.searchParams.set("athleteUid", nextUid);

    window.location.href =
      url.pathname + url.search;
  };
}
async function loadPageForUser(userUid) {
  console.log("CURRENT USER UID", userUid);

  try {
    const getMyAthlete =
      httpsCallable(functions, "getMyAthlete");

    const athleteResult =
      await getMyAthlete({});

    console.log(
      "ATHLETE RESULT",
      athleteResult.data
    );

    console.log(
  "ATHLETE COUNT",
  athleteResult.data?.athletes?.length
);

console.log(
  "ATHLETES",
  athleteResult.data?.athletes
);

    if (
      !athleteResult.data?.ok ||
      !athleteResult.data?.linked
    ) {
      renderNoAccess();
      document.body.classList.remove("auth-pending");
      document.body.classList.add("auth-ready");
      return;
    }

    const athletes =
      athleteResult.data?.athletes || [];

    if (!athletes.length) {
      renderNoAccess();
      document.body.classList.remove("auth-pending");
      document.body.classList.add("auth-ready");
      return;
    }

    let selectedUid =
      localStorage.getItem(
        "parentSelectedAthleteUid"
      );

    if (urlAthleteUid) {
      selectedUid = urlAthleteUid;

      localStorage.setItem(
        "parentSelectedAthleteUid",
        selectedUid
      );
    }

    let athlete =
      athletes.find((a) =>
        String(a.id || a.uid || "")
          .toUpperCase() ===
        String(selectedUid || "")
          .toUpperCase()
      );

    if (!athlete) {
      athlete = athletes[0];

      localStorage.setItem(
        "parentSelectedAthleteUid",
        athlete.id || athlete.uid
      );
    }

    const athleteUid =
      athlete.id || athlete.uid;

    renderAthleteSelector(
      athletes,
      athleteUid
    );

    // The callable may return a compact athlete summary.
    // Read the authorized full document so nested disciplines are available.
    try {
      const fullRecord =
        await getAthleteByUid(athleteUid);

      if (fullRecord?.data) {
        athlete = {
          ...athlete,
          ...fullRecord.data,
          id: athleteUid,
          uid:
            fullRecord.data.uid ||
            athlete.uid ||
            athleteUid,
        };
      }
    } catch (error) {
      console.error(
        "[parent-my-athlete] full athlete lookup skipped:",
        error
      );
    }

    console.log(
      "[parent-my-athlete] athlete loaded:",
      athleteUid,
      athlete
    );

    if (auth.currentUser?.uid !== userUid) return;
    renderAthlete(athlete);

    document.body.classList.remove("auth-pending");
    document.body.classList.add("auth-ready");
  } catch (err) {
    console.error(
      "[parent-my-athlete] load failed:",
      err
    );

    if (auth.currentUser?.uid !== userUid) return;
    renderNoAccess();
    setText("athlete-name", "—");
    setHTML("milestone-xp", `
      <span class="en">Failed to load page data. Please refresh.</span>
      <span class="es">No se pudieron cargar los datos. Actualice la página.</span>
    `);

    document.body.classList.remove("auth-pending");
    document.body.classList.add("auth-ready");
  }
}


document.addEventListener("DOMContentLoaded", () => {
  wireParentTabs();

  onAuthStateChanged(auth, async (user) => {
    showParentGarden();
    if (!user || !user.uid) {
      redirectToAuth();
      return;
    }

    console.log("[parent-my-athlete] signed-in uid:", user.uid);
    await loadPageForUser(user.uid);
  });
});
