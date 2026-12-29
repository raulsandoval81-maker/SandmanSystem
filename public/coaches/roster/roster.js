import { getScopedCoachAthletes } from "/assets/js/scoped-coach-athletes.js";
import {
  db,
  doc,
  updateDoc,
  serverTimestamp
} from "/assets/js/firebase-init.js";

import {
  coachLoginUrl,
  requireCoach
} from "/assets/js/coach-guard.js";
import { renderDigitalBelt } from "/assets/js/digital-belt.js";
import { LADDER_F4, LADDER_F8, canonicalF8XpCap } from "/assets/js/ladder.service.js?v=2";

import {
  DISCIPLINE_LABELS,
  normalizeDisciplineId,
  disciplinesForJourney,
  disciplinesForLocationJourney
} from "/assets/js/discipline-policy.js";

const $ = (id) => document.getElementById(id);

// Roster membership is not the union of navigation selections and historical
// progression keys. Prefer the explicit enrollment list; preserve older single-
// discipline records and positively established secondary placements.
const RETIRED_DISCIPLINE_STATES = new Set([
  "archived", "cancelled", "canceled", "disabled", "dropped", "frozen",
  "inactive", "paused", "removed", "revoked", "suspended", "withdrawn",
  "pending", "expired", "former"
]);
function inactiveDiscipline(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return true;
  return record.active === false || record.enabled === false ||
    record.archived === true || record.deleted === true ||
    record.archivedAt != null || record.deletedAt != null || record.revokedAt != null ||
    [record.status, record.memberStatus, record.enrollmentStatus, record.rosterStatus, record.state]
      .some(v => RETIRED_DISCIPLINE_STATES.has(String(v ?? "").trim().toLowerCase()));
}
function confirmedLegacyPlacement(record, id) {
  if (inactiveDiscipline(record)) return false;
  const active = record.active === true || [record.status, record.memberStatus, record.enrollmentStatus, record.rosterStatus]
    .some(v => ["active", "current", "enrolled"].includes(String(v ?? "").trim().toLowerCase()));
  const placed = normalizeDisciplineId(record.discipline) === id &&
    !!String(record.locationId || "").trim() && record.createdAt != null;
  return active || placed;
}
function athleteDisciplineIds(data = {}) {
  const records = new Map();
  if (data.disciplines && typeof data.disciplines === "object" && !Array.isArray(data.disciplines)) {
    for (const [key, record] of Object.entries(data.disciplines)) {
      const id = normalizeDisciplineId(key);
      if (!records.has(id)) records.set(id, []);
      records.get(id).push(record);
    }
  }
  const explicit = Array.isArray(data.disciplineIds) ? data.disciplineIds
    : Array.isArray(data.disciplines) ? data.disciplines : null;
  const primary = normalizeDisciplineId(data.primaryDiscipline || data.discipline || data.art || data.sport || data.trackDiscipline || data.activeDiscipline);
  const candidates = explicit === null
    ? [primary, ...[...records].filter(([id, entries]) => entries.length === 1 && confirmedLegacyPlacement(entries[0], id)).map(([id]) => id)]
    : explicit;
  return [...new Set(candidates.map(normalizeDisciplineId).filter(id =>
    DISCIPLINE_LABELS[id] &&
    !(records.get(id) || []).some(record => inactiveDiscipline(record) ||
      (record.discipline && normalizeDisciplineId(record.discipline) !== id))
  ))];
}

function rosterSelectedDiscipline(data, filter) {
  const enrolled = athleteDisciplineIds(data);
  if (filter !== "all") return enrolled.includes(filter) ? filter : "";
  const selected = normalizeDisciplineId(data.activeDiscipline);
  const primary = normalizeDisciplineId(data.primaryDiscipline || data.discipline || data.art || data.sport);
  return [selected, primary].find(id => enrolled.includes(id)) || enrolled[0] || "";
}

function journeyPolicyId(filter = "all") {
  return {
    z2h: "road2champion",
    r2c: "road2champion",
    p2l: "path2legend",
    q2m: "quest2mastery"
  }[filter] || "";
}

function athleteAllowsDiscipline(
  data = {},
  journeyFilter = "all",
  disciplineId = ""
) {
  const canonicalJourney =
    journeyPolicyId(journeyFilter);

  if (!canonicalJourney) return true;

  const locationId =
    data.locationId ||
    data.location?.locationId ||
    data.location?.id ||
    "";

  return disciplinesForLocationJourney(
    locationId,
    canonicalJourney
  ).includes(
    normalizeDisciplineId(disciplineId)
  );
}

function populateDisciplineFilter(
  athletes = [],
  journey = "all"
) {
  const select = $("disciplineFilter");
  if (!select) return "all";

  const previous =
    normalizeDisciplineId(select.value) || "all";

  const canonicalJourney =
    journeyPolicyId(journey);

  const allowed =
    canonicalJourney
      ? new Set(
          disciplinesForJourney(canonicalJourney)
        )
      : null;

  const ids = Array.from(
    new Set(
      athletes.flatMap(({ data }) => {
        const athleteIds =
          athleteDisciplineIds(data);

        return athleteIds.filter((id) =>
          athleteAllowsDiscipline(
            data,
            journey,
            id
          )
        );
      })
    )
  )
    .filter((id) => DISCIPLINE_LABELS[id])
    .filter((id) =>
      !allowed || allowed.has(id)
    )
    .sort((a, b) =>
      DISCIPLINE_LABELS[a]
        .localeCompare(DISCIPLINE_LABELS[b])
    );

  select.replaceChildren();

  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = "All Disciplines";
  select.appendChild(allOption);

  for (const id of ids) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = DISCIPLINE_LABELS[id];
    select.appendChild(option);
  }

  select.value =
    previous === "all" || ids.includes(previous)
      ? previous
      : "all";

  return select.value;
}

let currentList = [];

function trackBaseOf(id = "") {
  if (id.startsWith("F4_")) return "F4";
  if (id.startsWith("F8_")) return "F8";
  return "";
}

function journeyText(data = {}) {
  return String(
    data.journey ||
    data.program ||
    data.track ||
    data.trackCode ||
    data.ladderKey ||
    ""
  ).trim().toLowerCase();
}

function athleteTrackOf(id = "", data = {}) {
  const idTrack = trackBaseOf(id);
  if (idTrack) return idTrack;

  const journey = journeyText(data);
  if (
    journey.includes("z2h") ||
    journey.includes("zero2hero") ||
    journey.includes("foundry8") ||
    journey.includes("road2champion") ||
    journey.includes("road to champion") ||
    journey.includes("r2c")
  ) {
    return "F8";
  }

  return "F4";
}

function tierNumber(data = {}, track = "F4") {
  const source = track === "F8"
    ? (data.progressionTier ?? data.tier ?? data.tierNum ?? data.rankNum ?? 0)
    : (data.tier ?? data.tierNum ?? data.rankNum ?? 0);

  if (typeof source === "number") return source;
  const match = String(source).match(/T(\d+)/i);
  if (match) return Number(match[1]) || 0;
  return Number(String(source).replace(/[^\d]/g, "")) || 0;
}

function canonicalRankName(data = {}, track = "F4") {
  const ladder = track === "F8" ? LADDER_F8 : LADDER_F4;
  const storedRank = String(data.rankName || data.tierName || "").trim();
  const tierNum = tierNumber(data, track);
  const tier = ladder[tierNum];

  if (track === "F8" && (storedRank === "Hero" || tierNum === 4)) {
    return "Champion";
  }

  return tier?.name || tier?.rank || storedRank || (track === "F8" ? "Shadow" : "Apprentice");
}

function journeyKeyOf(id = "", data = {}) {
  if (athleteTrackOf(id, data) === "F8") return "z2h";
  const journey = journeyText(data);
  if (journey.includes("q2m") || journey.includes("quest") || journey.includes("mastery")) {
    return "q2m";
  }
  return "p2l";
}

function matchesJourneyFilter(filter = "all", id = "", data = {}) {
  if (filter === "all") return true;
  const journey = journeyText(data);

  if (filter === "z2h") return athleteTrackOf(id, data) === "F8";
  if (filter === "p2l") {
    return journey.includes("p2l") ||
      journey.includes("path2legend") ||
      journey.includes("path to legend") ||
      journey.includes("foundry4") ||
      id.startsWith("F4_");
  }
  if (filter === "q2m") {
    return journey.includes("q2m") || journey.includes("quest") || journey.includes("mastery");
  }
  if (filter === "r2g") return journey.includes("r2g") || journey.includes("road");
  return true;
}

function displayRankName(id = "", data = {}) {
  const journeyKey = journeyKeyOf(id, data);
  const tierNum = tierNumber(data, journeyKey === "z2h" ? "F8" : "F4");
  const storedRank = String(data.rankName || data.tierName || "").trim();
  const hasTierIdentity = data.progressionTier != null ||
    data.tier != null ||
    data.tierNum != null ||
    data.rankNum != null;
  const displayLadders = {
    z2h: ["Shadow", "Prospect", "Competitor", "Contender", "Champion"],
    p2l: ["Apprentice", "Warrior", "Hero", "Veteran", "Legend"],
    q2m: ["Apprentice", "Warrior", "Hero", "Veteran", "Master"]
  };

  if (journeyKey === "q2m" && hasTierIdentity && storedRank &&
      storedRank.toLowerCase() !== displayLadders.q2m[tierNum]?.toLowerCase()) {
    return storedRank + " (Coach review)";
  }
  if (!hasTierIdentity && storedRank) {
    if (journeyKey === "z2h" && storedRank === "Hero") return "Champion";
    if (journeyKey === "p2l" && storedRank === "Champion") return "Hero";
    if (journeyKey === "q2m" && !displayLadders.q2m.includes(storedRank)) return storedRank + " (Coach review)";
    return storedRank;
  }

  return displayLadders[journeyKey]?.[tierNum] || canonicalRankName(
    data,
    journeyKey === "z2h" ? "F8" : "F4"
  );
}

function xpCapForAthlete(data = {}, track = "F4") {
  if (track === "F8") return canonicalF8XpCap(data);
  const ladder = track === "F8" ? LADDER_F8 : LADDER_F4;
  const rankName = canonicalRankName(data, track);
  const tier = ladder[tierNumber(data, track)] ||
    ladder.find((item) => item.name === rankName || item.rank === rankName) ||
    ladder[0];

  return Number(
    tier?.cap ??
    data.xpCap ??
    data.cap ??
    data.tierCap ??
    (track === "F8" ? 800 : 1000)
  );
}

function rosterStatusOf(a = {}) {
  return String(a.rosterStatus || "current");
}

function isArchiveView() {
  return !!window.__rosterArchiveView;
}

function athleteName(data = {}, id = "") {
  return data.publicName || data.fullName || data.name || id;
}

function profileUrlForAthlete(id, data = {}) {
  const profileType = String(data.profileType || "").toLowerCase();

  if (profileType === "mini") {
    return `/athletes/profile/mini-profile.html?id=${encodeURIComponent(id)}`;
  }

  if (profileType === "adult") {
    return `/athletes/profile/adult-profile.html?id=${encodeURIComponent(id)}`;
  }

  return `/athletes/profile/athlete-profile.html?id=${encodeURIComponent(id)}`;
}

function dateFromFirestore(raw) {
  if (!raw) return null;
  if (raw.toDate) return raw.toDate();
  return new Date(raw);
}

function daysSince(raw) {
  const date = dateFromFirestore(raw);
  if (!date || Number.isNaN(date.getTime())) return null;
  return Math.floor((Date.now() - date.getTime()) / 86400000);
}

function lastSeenText(data = {}) {
  const days = daysSince(data.lastAttendanceAt);

  if (days === null) return "No attendance logged";
  if (days <= 0) return "Today";
  if (days === 1) return "1 day ago";

  return `${days} days ago`;
}

function getTempoStatus(data = {}, track = "F4") {
  const xp = Number(data.xp || 0);
  const cap = xpCapForAthlete(data, track);
  const pct = Math.round((xp / (cap || 1)) * 100);
  const testingState = String(data.testing?.state || "").toUpperCase();

  if (testingState === "PROMOTED") return "promoted";
  if (testingState === "COOLDOWN") return "cooldown";
  if (testingState === "FREEZE" || testingState === "FROZEN") return "freeze";
  if (testingState === "TEMPLE") return "in-temple";
  if (xp >= cap) return "eligible";
  if (pct >= 90 && xp < cap) return "temple-watch";

  return "";
}

function tempoChipHtml(data = {}, track = "F4") {
  const status = getTempoStatus(data, track);

  if (status === "promoted") {
    return `<span class="status-chip status-chip--promoted">Promoted</span>`;
  }

  if (status === "cooldown") {
    return `<span class="status-chip status-chip--cooldown">Cooldown</span>`;
  }

  if (status === "freeze") {
    return `<span class="status-chip status-chip--freeze">Freeze</span>`;
  }

  if (status === "in-temple") {
    return `<span class="status-chip status-chip--tempo">In Temple</span>`;
  }

  if (status === "temple-watch") {
    return `<span class="status-chip status-chip--watch">Temple Watch</span>`;
  }

  if (status === "eligible") {
    return `<span class="status-chip status-chip--eligible">Eligible</span>`;
  }

  return "";
}

async function archiveAthlete(uid) {
  await updateDoc(doc(db, "athletes", uid), {
    rosterStatus: "archived",
    updatedAt: serverTimestamp()
  });
}

async function restoreAthlete(uid) {
  await updateDoc(doc(db, "athletes", uid), {
    rosterStatus: "current",
    updatedAt: serverTimestamp()
  });
}

async function loadRoster() {
  const rowsEl = $("rows");
  const countMeta = $("countMeta");
  const archiveBtn = $("toggleArchiveView");
  const journeyFilter = $("journeyFilter")?.value || "all";

  if (!rowsEl) return;

  const wantedStatus = isArchiveView() ? "archived" : "current";

  rowsEl.innerHTML = `
    <tr>
      <td colspan="4" class="muted">Loading…</td>
    </tr>
  `;

  if (archiveBtn) {
    archiveBtn.textContent = isArchiveView() ? "Current" : "Archived";
  }

  const snap = await getScopedCoachAthletes({ max: 500 });

  const journeyList = snap.docs
    .map((d) => ({
      id: d.id,
      data: d.data() || {}
    }))
    .filter((x) => rosterStatusOf(x.data) === wantedStatus)
    .filter((x) =>
      matchesJourneyFilter(
        journeyFilter,
        x.id,
        x.data
      )
    );

  const disciplineFilter =
    populateDisciplineFilter(
      journeyList,
      journeyFilter
    );

  currentList = journeyList
    .filter((x) => {
      if (disciplineFilter === "all") return true;

      return (
        athleteDisciplineIds(x.data)
          .includes(disciplineFilter) &&
        athleteAllowsDiscipline(
          x.data,
          journeyFilter,
          disciplineFilter
        )
      );
    })
    .sort((a, b) =>
      athleteName(a.data, a.id)
        .localeCompare(athleteName(b.data, b.id))
    );

  if (countMeta) {
    countMeta.textContent = `${wantedStatus} · ${currentList.length} athletes`;
  }

  rowsEl.innerHTML = currentList.length
    ? currentList.map(({ id, data }) => `
      <tr>
        <td data-label="Athlete">
          <div class="name-col">
            <div>
              <div class="name-line">
                ${athleteName(data, id)}
                ${!isArchiveView() ? tempoChipHtml(data, athleteTrackOf(id, data)) : ""}
              </div>

              <div class="roster-actions" style="margin-top:6px;">
<a
  class="pill"
  href="/coaches/athletes/athlete.html?id=${encodeURIComponent(id)}"
>
  Track
</a>
<a
  class="pill"
  href="${profileUrlForAthlete(id, data)}"
>
  Athlete View
</a>
                ${
                  !isArchiveView()
                    ? (() => {
                        const canonicalSkillDiscipline = rosterSelectedDiscipline(data, disciplineFilter);

                        return ["wrestling", "boxing", "muay-thai"].includes(
                          canonicalSkillDiscipline
                        )
                          ? `<a class="pill" href="/coaches/skill-check/?id=${encodeURIComponent(id)}&discipline=${encodeURIComponent(canonicalSkillDiscipline)}">Skill Check</a>`
                          : "";
                      })()
                    : ""
                }
                ${
                  isArchiveView()
                    ? `<button class="pill" type="button" data-restore="${id}">Restore</button>`
                    : `<button class="pill" type="button" data-archive="${id}">Archive</button>`
                }
              </div>
            </div>
          </div>
        </td>

        <td data-label="Tier / Rank">
          ${displayRankName(id, data)}
        </td>

        <td data-label="XP">
          <div class="belt-stack">
            <div id="rankBar-${id}" class="mini-belt-slot"></div>
            <div id="stripeText-${id}" class="xp-sub"></div>
          </div>
        </td>

        <td data-label="Last Seen">
          <div class="xp-sub">
            ${lastSeenText(data)}
          </div>
        </td>
      </tr>
    `).join("")
    : `
      <tr>
        <td colspan="4" class="muted">No athletes found.</td>
      </tr>
    `;

  document.querySelectorAll("[data-archive]").forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.archive;
      if (!uid) return;

      const ok = window.confirm(`Archive ${uid}?`);
      if (!ok) return;

      try {
        await archiveAthlete(uid);
        await safeLoadRoster();
      } catch (err) {
        console.error("[roster] archive failed", err);
        alert("Could not archive athlete.");
      }
    };
  });

  document.querySelectorAll("[data-restore]").forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.restore;
      if (!uid) return;

      const ok = window.confirm(`Restore ${uid}?`);
      if (!ok) return;

      try {
        await restoreAthlete(uid);
        await safeLoadRoster();
      } catch (err) {
        console.error("[roster] restore failed", err);
        alert("Could not restore athlete.");
      }
    };
  });

  for (const { id, data } of currentList) {
    // Identity stays on the root athlete document.
    // Combat progression comes from the selected discipline.
    const selectedDiscipline = rosterSelectedDiscipline(data, disciplineFilter);

    const combat =
      data.disciplines?.[selectedDiscipline] ||
      (
        selectedDiscipline === "muay-thai"
          ? data.disciplines?.kickboxing
          : null
      ) ||
      data;

    const athleteTrack = athleteTrackOf(id, data);

    const ladder =
      athleteTrack === "F8"
        ? LADDER_F8
        : LADDER_F4;

    const tierNum = tierNumber(data, athleteTrack);

    const tier =
      ladder[tierNum] ||
      ladder.find((item) =>
        item.name === data.rankName ||
        item.rank === data.rankName
      ) ||
      ladder[0];

    const rankName = displayRankName(id, data);

    const xpNow = Number(
      data.xp ??
      data.currentTierXP ??
      0
    );

    const xpCap = Number(
      tier?.cap ??
      data.xpCap ??
      data.cap ??
      data.tierCap ??
      (athleteTrack === "F8"
        ? 800
        : 1000)
    );

    const stripeMax = Number(
      tier?.stripes ??
      4
    );

    const storedStripes = Number(
      data.stripeCount ??
      data.stripes ??
      0
    );

    const calculatedStripes =
      athleteTrack === "F8" &&
      Array.isArray(tier?.stripeThresholds)
        ? tier.stripeThresholds.filter(
            (threshold) => xpNow >= Number(threshold)
          ).length
        : (
            xpNow >= xpCap
              ? stripeMax
              : Math.floor(
                  (xpNow / Math.max(1, xpCap)) *
                  stripeMax
                )
          );

    const finalStripes = Math.max(
      0,
      Math.min(
        stripeMax,
        Math.max(
          storedStripes,
          calculatedStripes
        )
      )
    );

    const colorMaps = {
      z2h: {
        Shadow: "belt-z2h-shadow",
        Prospect: "belt-z2h-recruit",
        Competitor: "belt-z2h-competitor",
        Contender: "belt-z2h-contender",
        Champion: "belt-z2h-hero",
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

      q2m: {
        Apprentice: "belt-q2m-apprentice",
        Warrior: "belt-q2m-warrior",
        Hero: "belt-q2m-champion",
        Champion: "belt-q2m-champion",
        Veteran: "belt-q2m-veteran",
        Master: "belt-q2m-master",
        Mastery: "belt-q2m-master"
      }
    };

    const rawJourney = String(
      combat.journey ||
      data.journey ||
      data.program ||
      data.track ||
      data.trackCode ||
      ""
    ).toLowerCase();

const journeyKey =
  id.startsWith("F8_") ||
  rawJourney.includes("z2h") ||
  rawJourney.includes("zero2hero") ||
  rawJourney.includes("foundry8")
    ? "z2h"
    : rawJourney.includes("q2m") ||
      rawJourney.includes("mastery")
      ? "q2m"
      : "p2l";

const beltFamily =
  journeyKey === "z2h"
    ? "z2h"
    : journeyKey === "q2m"
      ? "q2m"
      : "p2l";

let colorClass =
  colorMaps[beltFamily]?.[rankName];

if (
  beltFamily === "p2l" &&
  rankName === "Apprentice"
) {
  colorClass =
    selectedDiscipline === "boxing"
      ? "belt-p2l-apprentice-gray"
      : "belt-p2l-apprentice";
}

colorClass =
  colorClass ||
  (
    beltFamily === "z2h"
      ? "belt-z2h-shadow"
      : beltFamily === "q2m"
        ? "belt-q2m-apprentice"
        : selectedDiscipline === "boxing"
          ? "belt-p2l-apprentice-gray"
          : "belt-p2l-apprentice"
  );

    const beltEl =
      document.getElementById(
        `rankBar-${id}`
      );

    if (beltEl) {
      beltEl.innerHTML = renderDigitalBelt({
        colorClass,
        stripes: finalStripes,
        size: "small"
      });
    }

    const textEl =
      document.getElementById(
        `stripeText-${id}`
      );

    if (textEl) {
      const xpPercent = Math.min(
        100,
        Math.round(
          (xpNow / Math.max(1, xpCap)) *
          100
        )
      );

      textEl.textContent =
        `${xpNow} / ${xpCap} XP · ` +
        `${xpPercent}% · ` +
        `Stripes: ${finalStripes} / ${stripeMax}`;
    }
  }
}

function showLoadFailure(error) {
  console.error("[roster] load failed", error);
  const rowsEl = $("rows");
  const countMeta = $("countMeta");
  if (countMeta) countMeta.textContent = "Roster unavailable";
  if (rowsEl) {
    rowsEl.innerHTML = `
      <tr>
        <td colspan="4" class="roster-error">Could not load the roster. Check your connection and try again.</td>
      </tr>
    `;
  }
}

async function safeLoadRoster() {
  try {
    await loadRoster();
  } catch (error) {
    showLoadFailure(error);
  }
}

async function initializeRoster() {
  const status = $("rosterStatus");
  const protectedContent = document.querySelector("[data-roster-protected]");

  try {
    await requireCoach();
    if (protectedContent) protectedContent.hidden = false;
    if (status) status.hidden = true;
    await safeLoadRoster();
  } catch (error) {
    console.error("[roster] Coach access denied", error);
    if (protectedContent) protectedContent.hidden = true;
    if (status) {
      status.classList.add("is-error");
      status.replaceChildren();
      const message = document.createElement("span");
      message.textContent = "Coach access is required to view the roster. ";
      const link = document.createElement("a");
      link.href = coachLoginUrl();
      link.textContent = "Sign in as Coach";
      status.append(message, link);
    }
  }
}

initializeRoster();

$("journeyFilter")?.addEventListener("change", safeLoadRoster);

$("toggleArchiveView")?.addEventListener("click", () => {
  window.__rosterArchiveView = !window.__rosterArchiveView;
  safeLoadRoster();
});

$("disciplineFilter")?.addEventListener("change", safeLoadRoster);
