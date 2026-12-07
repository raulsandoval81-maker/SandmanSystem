import { athleteShadowHref, resolveAthleteShadowRoute } from "/assets/js/athlete-shadow-route.js";
import { canPreviewFirstSpartan, isUnstartedSpartan, loadFirstSpartanWorkout } from "/assets/js/spartan-first-session.js";
import { combatDashboardModel } from "/assets/js/lane-dashboard-state.js";
import { formatLaneReleaseAt } from "/assets/js/lane-release-schedule.js";
import { olderPillarAvailability, rankProgressCopy } from "/assets/js/athlete-cleanup-copy.js";
import { resolveSignedInSelfAthlete } from "/assets/js/athlete-dashboard-data.js";
import { resolveArsenalAccess, isArsenalAccessUnavailable } from "/athletes/arsenal/arsenal-access-retry.js?v=1";
import { loadHonorCardContext } from "/assets/js/athlete-honor-card-context.js?v=pillar-cards-1";
import { athleteArsenalPage, canonicalAthleteHref } from "/assets/js/athlete-journey-routes.js?v=presentation-1";
import {
  resolveF8RemoteAccess,
  resolveF8ShadowActs
} from "/assets/js/f8-strength-honor-access.js";

import { spartanAction } from "/assets/js/spartan-session-client.js";
import { spartanCardLabel, characterCardLabel } from "/assets/js/athlete-pillar-card-labels.js";

function fillOpenPillarSubtitle(card, loadLabel) {
  const subtitle = card?.querySelector(".lane-subtitle");
  if (!subtitle) return;
  // This is optional presentation and does not control any unlock or link.
  Promise.resolve().then(loadLabel).then(label => {
    if (label && card.getAttribute("aria-disabled") !== "true") subtitle.textContent = label;
  }).catch(() => {});
}

function pillarDetail(card, { progress = "", action = "" } = {}) {
  const stat = card?.querySelector(".pillar-progress");
  const cta = card?.querySelector(".pillar-action");
  if (stat) { stat.hidden = !progress; stat.textContent = progress; }
  if (cta) { cta.hidden = !action; cta.textContent = action ? `${action} ›` : ""; }
}

function keepPillarStatus(card, title, description, details) {
  if (!card) return;
  setLocked(card, title, description);
  card.classList.add("pillar-status-only");
  pillarDetail(card, details);
}

function setLocked(card, title, desc) {
  if (!card) return;

  card.classList.remove("pillar-status-only");
  pillarDetail(card);
  card.classList.add("locked");
  card.removeAttribute("href");
  card.setAttribute("aria-disabled", "true");
  const mark = card.querySelector(".lock-mark");
  if (mark) mark.hidden = !/Earn Stripe|unlocks at/.test(desc);

  const h2 = card.querySelector("h2");
  const p = card.querySelector("p");
  const discipline =
    card.querySelector("#combat-discipline");

  if (card.id === "combat-card" && discipline) {
    discipline.textContent =
      title === "Combat" ? "Combat" : title;
  } else if (h2) {
    h2.childNodes[0].textContent =
      title.replace(" 🔒", "");
  }

  if (p) p.textContent = desc;
}

function setOpen(card, title, desc, href) {
  if (!card) return;

  card.classList.remove("locked", "pillar-status-only");
  card.setAttribute("href", href);
  card.removeAttribute("aria-disabled");
  const mark = card.querySelector(".lock-mark");
  if (mark) mark.hidden = true;

  const h2 = card.querySelector("h2");
  const p = card.querySelector("p");
  const discipline =
    card.querySelector("#combat-discipline");

  if (card.id === "combat-card" && discipline) {
    discipline.textContent =
      title === "Combat" ? "Combat" : title;
  } else if (h2) {
    h2.childNodes[0].textContent =
      title.replace(" 🔒", "");
  }

  if (p) p.textContent = desc;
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

  if (
    raw.includes("submission") ||
    raw.includes("grappling")
  ) {
    return "submission-grappling";
  }

  if (
    raw === "mma" ||
    raw.includes("mixed martial")
  ) {
    return "mma";
  }

  if (raw.includes("wrest")) return "wrestling";
  if (raw.includes("box")) return "boxing";

  return raw;
}

function disciplineLabel(value = "") {
  const labels = {
    wrestling: "Wrestling",
    boxing: "Boxing",
    "muay-thai": "Muay Thai",
    mma: "MMA",
    "submission-grappling": "Submission Grappling"
  };

  const normalized = normalizeDiscipline(value);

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

function disciplineIdsOf(athlete = {}) {
  return Array.from(
    new Set(
      [
        ...(Array.isArray(athlete.disciplineIds)
          ? athlete.disciplineIds
          : []),

        ...Object.keys(
          athlete.disciplines || {}
        ),

        athlete.activeDiscipline,
        athlete.primaryDiscipline,
        athlete.discipline,
        athlete.art,
        athlete.sport
      ]
        .map(normalizeDiscipline)
        .filter(Boolean)
    )
  );
}

function resolveActiveDiscipline(
  athlete = {},
  requested = ""
) {
  const allowed = disciplineIdsOf(athlete);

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
      athlete.activeDiscipline ||
      athlete.primaryDiscipline ||
      athlete.discipline ||
      athlete.art ||
      athlete.sport ||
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

function combatForDiscipline(
  athlete = {},
  discipline = ""
) {
  const normalized =
    normalizeDiscipline(discipline);

  return athlete.disciplines?.[normalized] || athlete;
}

function getStripeCount(combat = {}) {
  return Number(
    combat.stripeCount ??
    combat.stripesEarned ??
    combat.stripes ??
    0
  );
}

function getTrackCode(
  athleteId,
  athlete = {},
  combat = {}
) {
  const raw = String(
    combat.trackCode ??
    combat.track ??
    combat.programTrack ??
    combat.journey ??
    athlete.trackCode ??
    athlete.track ??
    athlete.programTrack ??
    athlete.journey ??
    ""
  )
    .trim()
    .toUpperCase();

  if (
    String(athleteId).toUpperCase().startsWith("F8_") ||
    raw.includes("F8") ||
    raw.includes("FOUNDRY8") ||
    raw.includes("ZERO2HERO") ||
    raw.includes("Z2H")
  ) {
    return "F8";
  }

  if (
    String(athleteId).toUpperCase().startsWith("F4_") ||
    raw.includes("F4") ||
    raw.includes("FOUNDRY4") ||
    raw.includes("PATH2LEGEND") ||
    raw.includes("P2L")
  ) {
    return "F4";
  }

  return "";
}

function isRoad2Champion(
  athlete = {},
  combat = {}
) {
  const raw = String(
    combat.programTrack ??
    combat.journey ??
    combat.track ??
    athlete.programTrack ??
    athlete.journey ??
    athlete.track ??
    ""
  )
    .trim()
    .toUpperCase();

  return (
    raw.includes("ROAD2CHAMPION") ||
    raw === "R2C"
  );
}

function isF8Athlete(
  athleteId,
  athlete = {},
  combat = {}
) {
  return (
    getTrackCode(
      athleteId,
      athlete,
      combat
    ) === "F8"
  );
}

function wireNavigation(
  athleteId,
  discipline
) {
  const encodedId =
    encodeURIComponent(athleteId);

  const encodedDiscipline =
    encodeURIComponent(discipline);

  const homeLink =
    document.getElementById("homeLink");

  if (homeLink) {
    homeLink.href =
      `/athletes/hub/full-hub.html` +
      `?id=${encodedId}` +
      `&discipline=${encodedDiscipline}`;
  }

  const bulletinLink =
    document.getElementById("bulletinLink");

  if (bulletinLink) {
    bulletinLink.href =
      `/athletes/bulletin/index.html` +
      `?id=${encodedId}` +
      `&discipline=${encodedDiscipline}`;
  }

  const leaderboardLink =
    document.getElementById("leaderboardLink");

  if (leaderboardLink) {
    leaderboardLink.href =
      `/athletes/leaderboard/` +
      `?id=${encodedId}` +
      `&discipline=${encodedDiscipline}`;
  }
}

async function loadUnlocks() {
  const combatCard =
    document.getElementById("combat-card");

  const strengthCard =
    document.getElementById("strength-card");

  const honorCard =
    document.getElementById("honor-card");

  const params =
    new URLSearchParams(
      window.location.search
    );

  // Query parameters are hints for canonical navigation, never identity
  // or authorization. Resolve the signed-in Athlete before any record use.
  const requestedId = String(
    params.get("athleteId") ||
    params.get("id") ||
    params.get("uid") ||
    ""
  ).trim();

  setLocked(
    combatCard,
    "Combat",
    "Loading combat access..."
  );

  setLocked(
    strengthCard,
    "Strength 🔒",
    "Loading Strength access..."
  );

  setLocked(
    honorCard,
    "Honor 🔒",
    "Loading Honor access..."
  );

  const status = document.getElementById("arsenal-access-status");
  const message = document.getElementById("arsenal-access-message");
  const retry = document.getElementById("arsenal-access-retry");
  let resolved;
  try {
    resolved = await resolveArsenalAccess(resolveSignedInSelfAthlete, { onRetry() {
      if (status) status.hidden = false;
      if (message) message.textContent = "Reconnecting to verify athlete access…";
    } });
  } catch (error) {
    console.error("[Full Arsenal] checked access failed:", error?.code || "runtime-error");
    const temporary = isArsenalAccessUnavailable(error);
    const text = temporary ? "Athlete access is temporarily unavailable." : "Unable to verify athlete access.";
    if (status) status.hidden = false;
    if (message) message.textContent = text;
    if (retry && temporary) {
      retry.hidden = false;
      retry.addEventListener("click", () => window.location.reload(), { once: true });
    }
    setLocked(combatCard, "Combat unavailable", text);
    setLocked(strengthCard, "Strength 🔒", text);
    setLocked(honorCard, "Honor 🔒", text);
    return;
  }
  if (!resolved.athleteId || !resolved.athlete) {
    const text = "Unable to verify athlete access.";
    if (status) status.hidden = false;
    if (message) message.textContent = text;
    setLocked(combatCard, "Combat unavailable", text);
    setLocked(strengthCard, "Strength 🔒", text);
    setLocked(honorCard, "Honor 🔒", text);
    return;
  }
  if (status) status.hidden = true;

  try {
    const athleteId = resolved.athleteId;
    const athlete = resolved.athlete;
    const page = athleteArsenalPage(athlete, athleteId);
    if (page !== "/athletes/arsenal/arsenal.html") {
      if (page === "/athletes/arsenal/mini-arsenal.html") {
        window.location.replace(canonicalAthleteHref(page, athleteId, params.get("discipline") || ""));
      } else {
        setLocked(combatCard, "Combat unavailable", "Unable to determine the authorized Arsenal.");
      }
      return;
    }
    if (requestedId !== athleteId) {
      window.location.replace(canonicalAthleteHref(
        page, athleteId, String(params.get("discipline") || "").trim()
      ));
      return;
    }

    const urlDiscipline =
      normalizeDiscipline(
        params.get("discipline") || ""
      );

    const storedDiscipline =
      normalizeDiscipline(
        localStorage.getItem(
          `sandman_active_discipline_${athleteId}`
        ) || ""
      );

    const athleteDisciplines =
      disciplineIdsOf(athlete);

    const preferredDiscipline =
      normalizeDiscipline(
        athlete.activeDiscipline ||
        athlete.primaryDiscipline ||
        athlete.discipline ||
        athlete.art ||
        athlete.sport ||
        ""
      );

    let activeDiscipline = "";

    /*
      Routing priority:

      1. A single registered discipline is authoritative.
      2. An explicit URL discipline is allowed when registered.
      3. The athlete's preferred discipline.
      4. Stored browser choice for multi-discipline athletes.
      5. First registered discipline.
    */
    if (athleteDisciplines.length === 1) {
      activeDiscipline =
        athleteDisciplines[0];
    } else if (
      urlDiscipline &&
      athleteDisciplines.includes(urlDiscipline)
    ) {
      activeDiscipline =
        urlDiscipline;
    } else if (
      preferredDiscipline &&
      athleteDisciplines.includes(
        preferredDiscipline
      )
    ) {
      activeDiscipline =
        preferredDiscipline;
    } else if (
      storedDiscipline &&
      athleteDisciplines.includes(
        storedDiscipline
      )
    ) {
      activeDiscipline =
        storedDiscipline;
    } else {
      activeDiscipline =
        athleteDisciplines[0] ||
        "wrestling";
    }

    console.log(
      "Arsenal discipline resolved:",
      {
        athleteId,
        urlDiscipline,
        storedDiscipline,
        preferredDiscipline,
        athleteDisciplines,
        activeDiscipline
      }
    );

    const combat =
      combatForDiscipline(
        athlete,
        activeDiscipline
      );

    const disciplineState =
      String(
        combat.state ||
        combat.status ||
        ""
      ).toLowerCase();

    if (
      athlete.active === false ||
      athlete.rosterStatus === "suspended" ||
      disciplineState === "suspended"
    ) {
      document.body.innerHTML = `
        <main
          style="
            min-height:100vh;
            display:grid;
            place-items:center;
            padding:30px;
            background:#050505;
            color:white;
            font-family:system-ui;
          "
        >
          <section
            style="
              max-width:520px;
              text-align:center;
              border:1px solid rgba(255,255,255,.18);
              border-radius:18px;
              padding:28px;
              background:#111;
            "
          >
            <h1 style="margin:0 0 10px;">
              Account Suspended
            </h1>

            <p
              style="
                margin:0;
                color:#bbb;
                line-height:1.5;
              "
            >
              This athlete account is currently unavailable.
              Please contact your coach regarding account status.
            </p>
          </section>
        </main>
      `;

      return;
    }

    localStorage.setItem(
      "currentAthleteId",
      athleteId
    );

    localStorage.setItem(
      `sandman_active_discipline_${athleteId}`,
      activeDiscipline
    );

    wireNavigation(
      athleteId,
      activeDiscipline
    );

    const stripe =
      getStripeCount(combat);

    const isR2C =
      isRoad2Champion(
        athlete,
        combat
      );

    const isF8 =
      isF8Athlete(
        athleteId,
        athlete,
        combat
      );

    const olderAccess = olderPillarAvailability(athlete, combat);

    /*
      New teen/adult / F4
      Strength: Stripe 1
      Honor: Stripe 2

      Legacy teen/adult / F4
      Strength: Stripe 2
      Honor: Stripe 3
    */

    const { strengthRequired, honorRequired } = olderAccess;

    const r2cShadowAccess =
      isR2C
        ? resolveF8ShadowActs(athlete)
        : null;

    const f8RemoteAccess =
      isF8
        ? resolveF8RemoteAccess(athlete)
        : null;

    const strengthUnlocked = isR2C
      ? (
          athlete.unlocks?.strength === true ||
          r2cShadowAccess.strength
        )
      : isF8
        ? f8RemoteAccess.strength
        : olderAccess.strength;

    const honorUnlocked = isR2C
      ? (
          athlete.unlocks?.honor === true ||
          r2cShadowAccess.honor
        )
      : isF8
        ? f8RemoteAccess.honor
        : olderAccess.honor;

    const disciplineName =
      disciplineLabel(
        activeDiscipline
      );

    const encodedId =
      encodeURIComponent(athleteId);

    const encodedDiscipline =
      encodeURIComponent(
        activeDiscipline
      );

    const trainer = resolveAthleteShadowRoute(resolved, activeDiscipline);
    setOpen(
      combatCard,
      disciplineName,
      `Stripe ${Math.max(1, stripe + 1)} · Current lane`,
      (trainer?.journey === "path2legend" && athleteShadowHref(trainer)) ||
      `/athletes/arsenal/combat/` +
      `?id=${encodedId}` +
      `&discipline=${encodedDiscipline}`
    );

    const directWork = athleteId.startsWith("F4_") && !isR2C && !isF8;
    if (directWork) {
      const rank = combatDashboardModel(athlete, activeDiscipline);
      const progress = rankProgressCopy(rank.xp, rank.cap).status;
      const percent = /^(\d+%) to next rank$/.exec(progress)?.[1];
      const rankProgress = rank.rank === "Current rank" ? progress :
        percent ? `${percent} of ${rank.rank} rank` : [rank.rank, progress].filter(Boolean).join(" · ");
      pillarDetail(combatCard, {
        progress: rankProgress,
        action: "Open Combat",
      });
    }

    if (strengthUnlocked && directWork) {
      keepPillarStatus(strengthCard, "Strength", "Checking your Spartan session…");
      spartanAction("load", { athleteId }).then(async state => {
        const label = spartanCardLabel(state);
        const subtitle = strengthCard.querySelector(".lane-subtitle");
        if (state?.complete) {
          keepPillarStatus(strengthCard, "Strength", "Spartan Levels 1–3 complete.", { progress: "100% complete" });
        } else if (isUnstartedSpartan(state) && canPreviewFirstSpartan(athleteId, athlete, activeDiscipline)) {
          const workout = await loadFirstSpartanWorkout();
          subtitle.textContent = "Spartan 1";
          setOpen(strengthCard, "Strength", `Session 1 · ${workout.title}`,
            `/athletes/lanes/f4-conditioning/?spartan=preview&discipline=${encodedDiscipline}`);
          pillarDetail(strengthCard, { progress: "0% of this level complete", action: "Continue Session 1" });
        } else if (label !== "Spartan" && state?.session?.track === "f4") {
          subtitle.textContent = `Spartan ${state.level}`;
          const progress = `${Math.floor((state.nextSessionN - 1 - (state.level - 1) * 40) * 100 / 40)}% of this level complete`;
          const mission = `Session ${state.nextSessionN} · Conditioning`;
          if (["assigned", "needs_revision"].includes(state.session.status)) {
            setOpen(strengthCard, "Strength", mission, "/athletes/lanes/f4-conditioning/?spartan=assigned");
            pillarDetail(strengthCard, { progress, action: `Continue Session ${state.nextSessionN}` });
          } else {
            keepPillarStatus(strengthCard, "Strength", state.session.status === "submitted" ? `${mission} · Awaiting coach review` : `${mission} · No session ready`, { progress });
          }
        } else {
          keepPillarStatus(strengthCard, "Strength", "Waiting for a Spartan assignment.");
        }
      }).catch(() => keepPillarStatus(strengthCard, "Strength", "Couldn’t load Spartan. Reload to try again."));
    } else if (strengthUnlocked) {
      setOpen(
        strengthCard,
        "Strength",
        "Shared Strength and Conditioning Track",
        `/athletes/arsenal/strength/` +
        `?id=${encodedId}`
      );
      fillOpenPillarSubtitle(strengthCard, async () => spartanCardLabel(await spartanAction("load", { athleteId })));
    } else {
      setLocked(
        strengthCard,
        "Strength 🔒",
        isR2C
          ? "Earn Stripe 2 to unlock Strength."
          : isF8
            ? "Remote Strength unlocks at Prospect Stripe 1."
            : `Earn Stripe ${strengthRequired} in ${disciplineName}, or ask Coach about shared Strength access.`
      );
    }

    if (honorUnlocked && directWork) {
      keepPillarStatus(honorCard, "Honor", "Checking your Character session…");
      loadHonorCardContext({ athleteId, athlete, includeProgress: true }).then(context => {
        const subtitle = honorCard.querySelector(".lane-subtitle");
        const label = characterCardLabel(context);
        subtitle.textContent = label.split(" · ")[0];
        const progress = Number.isInteger(context?.completionPercent) ? `${context.completionPercent}% of this segment complete` : "";
        const mission = label.split(" · ").slice(1).reverse().join(" · ");
        const releaseTime = context?.nextReleaseAt ? formatLaneReleaseAt(context.nextReleaseAt) : "";
        if (context?.missionN && ["active", "incomplete", "revision"].includes(context.status)) {
          setOpen(honorCard, "Honor", mission, "/athletes/lanes/honor/");
          pillarDetail(honorCard, { progress, action: `Continue Session ${context.missionN}` });
        } else {
          const summary = context?.status === "pending" ? "Awaiting coach review." :
            (context?.status === "waiting" && releaseTime) ? `Next release: ${releaseTime}` :
            context?.completionPercent === 100 ? "Character segment complete." : "No Character session ready.";
          keepPillarStatus(honorCard, "Honor", [mission, summary].filter(Boolean).join(" · "), { progress });
        }
      }).catch(() => keepPillarStatus(honorCard, "Honor", "Couldn’t load Character. Reload to try again."));
    } else if (honorUnlocked) {
      setOpen(
        honorCard,
        "Honor",
        "Shared Honor Development Track",
        `/athletes/arsenal/honor/` +
        `?id=${encodedId}`
      );
      fillOpenPillarSubtitle(honorCard, async () => characterCardLabel(await loadHonorCardContext({ athleteId, athlete })));
    } else {
      setLocked(
        honorCard,
        "Honor 🔒",
        isR2C
          ? "Earn Stripe 3 to unlock Honor."
          : isF8
            ? "Remote Honor unlocks at Prospect Stripe 1."
            : `Earn Stripe ${honorRequired} in ${disciplineName}, or ask Coach about shared Honor access.`
      );
    }

    const panel =
      document.getElementById(
        "arsenalModePanel"
      );

    const inner =
      document.getElementById(
        "modePanelInner"
      );

    if (panel) panel.hidden = true;
    if (inner) inner.innerHTML = "";

  } catch (err) {
    console.error(
      "Failed to load Arsenal:",
      err
    );

    const text = "Unable to load Arsenal cards.";
    if (status) status.hidden = false;
    if (message) message.textContent = text;
    setLocked(combatCard, "Combat unavailable", text);
    setLocked(strengthCard, "Strength 🔒", text);
    setLocked(honorCard, "Honor 🔒", text);

    const panel =
      document.getElementById(
        "arsenalModePanel"
      );

    const inner =
      document.getElementById(
        "modePanelInner"
      );

    if (panel) panel.hidden = true;
    if (inner) inner.innerHTML = "";
  }
}

await loadUnlocks();
