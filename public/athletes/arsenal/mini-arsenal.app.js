import { resolveF8RemoteAccess } from "/assets/js/f8-strength-honor-access.js";
import { athleteShadowHref, resolveAthleteShadowRoute } from "/assets/js/athlete-shadow-route.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { athleteExperience, canonicalAthleteHref } from "/assets/js/athlete-journey-routes.js?v=presentation-1";

const $ = (id) => document.getElementById(id);

const homeBtn = $("homeBtn");
const athleteLabel = $("athleteLabel");
const panelEyebrow = $("panelEyebrow");
const panelTitle = $("panelTitle");
const panelText = $("panelText");
const badgeWall = $("badgeWall");
const badgePanel = $("badgePanel");
const accessStatus = $("youthArsenalStatus");
let remoteAccess = null;

const params =
  new URLSearchParams(window.location.search);

// Only the trusted identity resolver can populate this value.
let athleteId = "";

let athlete = null;
let activeDiscipline = "wrestling";

/* =========================
   HELPERS
========================= */

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeDiscipline(value = "") {
  const raw = String(value || "")
    .trim()
    .toLowerCase();

  if (
    raw.includes("muay thai") ||
    raw.includes("muay-thai") ||
    raw.includes("muaythai") ||
    raw.includes("kickbox")
  ) {
    return "muay-thai";
  }

  if (raw.includes("wrest")) {
    return "wrestling";
  }

  if (raw.includes("box")) {
    return "boxing";
  }

  if (
    raw === "mma" ||
    raw.includes("mixed martial")
  ) {
    return "mma";
  }

  if (
    raw.includes("submission") ||
    raw.includes("grappling")
  ) {
    return "submission-grappling";
  }

  return raw;
}

function disciplineLabel(value = "") {
  const labels = {
    wrestling: "Wrestling",
    "muay-thai": "Muay Thai",
    boxing: "Boxing",
    mma: "MMA",
    "submission-grappling":
      "Submission Grappling"
  };

  const normalized =
    normalizeDiscipline(value);

  return (
    labels[normalized] ||
    normalized
      .split("-")
      .filter(Boolean)
      .map((part) =>
        part.charAt(0).toUpperCase() +
        part.slice(1)
      )
      .join(" ") ||
    "Combat"
  );
}

function disciplineIdsOf(data = {}) {
  return Array.from(
    new Set(
      [
        ...(Array.isArray(data.disciplineIds)
          ? data.disciplineIds
          : []),

        ...Object.keys(
          data.disciplines || {}
        ),

        data.activeDiscipline,
        data.primaryDiscipline,
        data.discipline,
        data.art,
        data.sport
      ]
        .map(normalizeDiscipline)
        .filter(Boolean)
    )
  );
}

function resolveActiveDiscipline(
  data = {},
  requested = ""
) {
  const allowed =
    disciplineIdsOf(data);

  const wanted =
    normalizeDiscipline(requested);

  if (
    wanted &&
    allowed.includes(wanted)
  ) {
    return wanted;
  }

  const preferred =
    normalizeDiscipline(
      data.activeDiscipline ||
      data.primaryDiscipline ||
      data.discipline ||
      data.art ||
      data.sport ||
      ""
    );

  if (
    preferred &&
    allowed.includes(preferred)
  ) {
    return preferred;
  }

  return allowed[0] || "wrestling";
}

function renderEmpty(message) {
  if (!badgeWall) return;
  if (accessStatus) { accessStatus.hidden = false; accessStatus.textContent = message; }
  if (badgePanel) badgePanel.hidden = false;

  badgeWall.innerHTML = `
    <div class="empty-state">
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

function normalizeBadgeLabel(
  item,
  fallback = "Earned Badge"
) {
  if (typeof item === "string") {
    return item;
  }

  if (
    !item ||
    typeof item !== "object"
  ) {
    return fallback;
  }

  return (
    item.title ||
    item.label ||
    item.name ||
    item.badgeName ||
    fallback
  );
}

function renderBadges(
  items,
  emptyMessage = "No badges to show yet."
) {
  if (!badgeWall) return;

  if (
    !Array.isArray(items) ||
    !items.length
  ) {
    renderEmpty(emptyMessage);
    return;
  }

  if (badgePanel) badgePanel.hidden = false;
  if (accessStatus) accessStatus.hidden = true;
  badgeWall.innerHTML =
    items
      .slice(0, 24)
      .map((item, index) => {
        const label =
          normalizeBadgeLabel(
            item,
            `Earned Badge ${index + 1}`
          );

        return `
          <div class="badge-chip">
            ${escapeHtml(label)}
          </div>
        `;
      })
      .join("");
}

/* =========================
   PANELS
========================= */

function getYouthCombatRoute(
  discipline = ""
) {
  const normalized =
    normalizeDiscipline(discipline);

  const routes = {
    wrestling:
      "/athletes/arsenal/combat/z2h/wrestling/index.html",

    "muay-thai":
      "/athletes/arsenal/combat/z2h/kickboxing/index.html",

    /*
      Foundry 8 Boxing remains a future pathway.
      Do not route athletes into an active Boxing Arsenal yet.
    */
    boxing: null,

    mma: null,

    "submission-grappling": null
  };

  return routes[normalized] || null;
}

function showCombatPanel() {
  if (
    !panelEyebrow ||
    !panelTitle ||
    !panelText
  ) {
    return;
  }

  const label =
    disciplineLabel(activeDiscipline);

  panelEyebrow.textContent =
    "Combat Arsenal";

  panelTitle.textContent =
    label;

  panelText.textContent =
    `${label} skills, tools, and development resources.`;

  renderEmpty(
    `Open the ${label} Combat Arsenal to continue.`
  );
}

function openCombat() {
  if (!athleteId || !remoteAccess) return;

  const route =
    getYouthCombatRoute(
      activeDiscipline
    );

  if (!route) {
    console.warn(
      "Youth Combat Arsenal unavailable:",
      {
        athleteId,
        activeDiscipline
      }
    );

    renderEmpty(
      `${disciplineLabel(activeDiscipline)} is not available yet.`
    );

    return;
  }

  const trainer = resolveAthleteShadowRoute({ athleteId, athlete }, activeDiscipline);
  if (trainer?.journey === "road2champion" && resolveF8RemoteAccess(athlete).combat) {
    window.location.href = athleteShadowHref(trainer);
    return;
  }
  const query =
    new URLSearchParams();

  query.set("id", athleteId);
  query.set(
    "discipline",
    activeDiscipline
  );

  window.location.href =
    `${route}?${query.toString()}`;
}

function showStrengthActs() {
  if (
    !panelEyebrow ||
    !panelTitle ||
    !panelText
  ) {
    return;
  }

  panelEyebrow.textContent =
    "Acts of Strength";

  panelTitle.textContent =
    "Acts of Strength";

  panelText.textContent =
    "Coach-recognized moments of effort, toughness, and discipline.";

  const items =
    athlete?.actsOfStrength || [];

  renderBadges(
    items,
    "No Acts of Strength badges earned yet."
  );
}

function showHonorActs() {
  if (
    !panelEyebrow ||
    !panelTitle ||
    !panelText
  ) {
    return;
  }

  panelEyebrow.textContent =
    "Acts of Honor";

  panelTitle.textContent =
    "Acts of Honor";

  panelText.textContent =
    "Coach-recognized moments of respect, character, and leadership.";

  const items =
    athlete?.actsOfHonor || [];

  renderBadges(
    items,
    "No Acts of Honor badges earned yet."
  );
}

function openStrength() {
  if (!athleteId || !remoteAccess) return;
  if (remoteAccess.strength) {
    window.location.href = canonicalAthleteHref("/athletes/arsenal/strength/", athleteId, activeDiscipline);
    return;
  }
  showStrengthActs();
}
function openHonor() {
  if (!athleteId || !remoteAccess) return;
  if (remoteAccess.honor) {
    window.location.href = canonicalAthleteHref("/athletes/arsenal/honor/", athleteId, activeDiscipline);
    return;
  }
  showHonorActs();
}
function wireCards() {
  $("viewStrengthActs")?.addEventListener("click", showStrengthActs);
  $("viewHonorActs")?.addEventListener("click", showHonorActs);
  $("combatCard")
    ?.addEventListener(
      "click",
      openCombat
    );

  $("strengthCard")
    ?.addEventListener(
      "click",
      openStrength
    );

  $("honorCard")
    ?.addEventListener(
      "click",
      openHonor
    );
}

/* =========================
   LOAD
========================= */

async function loadAthlete() {
  // Resolve the authenticated owner first. Never read or display an Athlete
  // record using an unverified URL parameter or browser-storage value.
  try {
    const resolved = await resolveSignedInSelfAthlete();
    if (!resolved.athleteId || !resolved.athlete) {
      renderEmpty("Athlete access unavailable.");
      return;
    }
    athleteId = resolved.athleteId;
    athlete = resolved.athlete;

    const requestedId = String(
      params.get("id") || params.get("athleteId") || params.get("uid") || ""
    ).trim();
    if (requestedId !== athleteId) {
      window.location.replace(canonicalAthleteHref(
        "/athletes/arsenal/mini-arsenal.html", athleteId,
        String(params.get("discipline") || "").trim()
      ));
      return;
    }

    const experience = athleteExperience(athlete, athleteId);
    if (experience === "full") {
      window.location.replace(canonicalAthleteHref("/athletes/arsenal/arsenal.html", athleteId, params.get("discipline") || ""));
      return;
    }
    if (experience !== "mini") {
      renderEmpty("Unable to determine athlete journey.");
      return;
    }

    const requestedDiscipline =
      params.get("discipline") ||
      localStorage.getItem(
        `sandman_active_discipline_${athleteId}`
      ) ||
      "";

    activeDiscipline =
      resolveActiveDiscipline(
        athlete,
        requestedDiscipline
      );

    localStorage.setItem(
      "currentAthleteId",
      athleteId
    );

    localStorage.setItem(
      `sandman_active_discipline_${athleteId}`,
      activeDiscipline
    );

    const displayName =
      athlete.displayName ||
      athlete.athleteName ||
      athlete.publicName ||
      athlete.name ||
      athlete.fullName ||
      athleteId;

    if (athleteLabel) {
      athleteLabel.textContent =
        displayName;
    }

    if (homeBtn) {
      homeBtn.href =
        `/athletes/hub/mini-hub.html` +
        `?id=${encodeURIComponent(athleteId)}` +
        `&discipline=${encodeURIComponent(activeDiscipline)}`;
    }

    // Existing server-side gates remain authoritative. This page does not
    // create assignments or change eligibility, award records, or XP.
    remoteAccess = resolveF8RemoteAccess(athlete);
    const trainer = resolveAthleteShadowRoute({ athleteId, athlete }, activeDiscipline);
    const route = getYouthCombatRoute(activeDiscipline);
    const label = disciplineLabel(activeDiscipline);
    const openTrainer = trainer?.journey === "road2champion" && remoteAccess.combat;
    const cardState = (name, status, action, enabled) => {
      const card = $(name + "Card");
      $(name + "Status").textContent = status;
      $(name + "Action").textContent = action;
      card.disabled = !enabled;
    };
    cardState("combat", label + " · Road to Champion", openTrainer ? "Open Combat →" : route ? "Open Combat →" : "Unavailable", Boolean(route));
    cardState("strength", remoteAccess.strength ? "Spartan Training" : "Coach-led Acts of Strength",
      remoteAccess.strength ? "Open Strength →" : "View Acts →", true);
    cardState("honor", remoteAccess.honor ? "Character Development" : "Coach-led Acts of Honor",
      remoteAccess.honor ? "Open Honor →" : "View Acts →", true);
    $("recognitionHistory").hidden = !([athlete.actsOfStrength, athlete.actsOfHonor].some(items => Array.isArray(items) && items.length));
    if (accessStatus) accessStatus.hidden = true;
    if (badgePanel) badgePanel.hidden = true;

  } catch (err) {
    console.error(
      "mini-arsenal load failed:",
      err
    );

    renderEmpty("Could not load athlete.");
  }
}

wireCards();
await loadAthlete();
