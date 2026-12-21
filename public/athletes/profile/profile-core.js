import { latestPositiveAward } from "/assets/js/athlete-cleanup-copy.js";
import {
  functions,
  httpsCallable
} from "/assets/js/firebase-init.js";
import {
  disciplineLabel,
  normalizeDisciplineId
} from "/assets/js/discipline-policy.js";

const getAthleteProfileFeedCall =
  httpsCallable(functions, "getAthleteProfileFeed");

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDate(value) {
  if (!value) return "—";

  const date =
    new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toLocaleDateString()
    : "—";
}

async function getFeed(athleteId) {
  const result =
    await getAthleteProfileFeedCall({
      athleteId
    });

  return result.data || {};
}

function renderAchievementItem(item = {}) {
  return `
    <div class="achievement-row">
      <strong>${esc(item.label || "Achievement")}</strong>
      <p>${esc(item.message || item.title || item.note || "")}</p>
      <small>${esc(formatDate(item.createdAt))}</small>
    </div>
  `;
}

function activityLaneLabel(item = {}) {
  const kind = String(
    item.kind || ""
  ).toUpperCase();

  const lane = String(
    item.lane ||
    item.meta?.lane ||
    ""
  ).toLowerCase();

  if (
    kind.includes("STRENGTH") ||
    lane === "strength"
  ) {
    return "Strength";
  }

  if (
    kind.includes("HONOR") ||
    lane === "honor"
  ) {
    return "Honor";
  }

  const rawDiscipline = String(
    item.discipline ||
    item.primaryDiscipline ||
    item.sport ||
    item.art ||
    item.meta?.discipline ||
    item.meta?.primaryDiscipline ||
    item.meta?.sport ||
    item.meta?.art ||
    item.meta?.program ||
    item.meta?.track ||
    ""
  ).toLowerCase();

  const canonicalDiscipline =
    normalizeDisciplineId(rawDiscipline);

  if (
    canonicalDiscipline === "muay-thai" ||
    rawDiscipline.includes("kickbox")
  ) {
    return disciplineLabel(canonicalDiscipline);
  }

  if (rawDiscipline.includes("wrest")) {
    return "Wrestling";
  }

  if (
    rawDiscipline.includes("mma") ||
    rawDiscipline.includes("mixed martial")
  ) {
    return "MMA";
  }

  if (rawDiscipline.includes("box")) {
    return "Boxing";
  }

  if (
    rawDiscipline.includes("submission") ||
    rawDiscipline.includes("grappling")
  ) {
    return "Submission Grappling";
  }

  // Legacy records may not contain discipline metadata.
  return "Combat";
}

function renderActivityItem(item = {}) {
const amount =
  Number(
    item.amount ??
    item.delta ??
    item.xp ??
    0
  );

  const sign =
    amount > 0 ? "+" : "";

  const laneLabel =
    activityLaneLabel(item);

  return `
    <div class="activity-row">
      <strong>${esc(laneLabel)} ${esc(sign)}${esc(amount)} XP</strong>
      <p>${esc(item.label || item.note || item.kind || "XP Earned")}</p>
      <small>${esc(formatDate(item.createdAt))}</small>
    </div>
  `;
}

function previewText(id, text) {
  const preview = document.getElementById(id);
  if (preview) preview.textContent = text;
}

export async function renderAthleteAchievements({
  athleteId,
  targetId = "achievementFeed",
  max = 5,
}) {
  const target =
    document.getElementById(targetId);

  if (!target || !athleteId) return;

  target.innerHTML =
    `<p class="muted">Loading achievements...</p>`;

  try {
    const data =
      await getFeed(athleteId);

    const items = (data.achievements || []).slice(0, max);
    const latest = (data.achievements || []).find(item => item.type !== "COACH_NOTE");
    previewText("latestAchievement", latest
      ? [latest.label || "Achievement", latest.message || latest.title || latest.note].filter(Boolean).join(" · ")
      : "No achievements yet");

    if (!items.length) {
      target.innerHTML =
        `<p class="muted">No achievements yet.</p>`;
      return;
    }

    const collapsedCount = 1;

    target.innerHTML = `
      <div class="achievement-list">
        ${items.map((item, index) => `
          <div
            class="achievement-feed-item"
            data-achievement-item
            ${index >= collapsedCount ? "hidden" : ""}
          >
            ${renderAchievementItem(item)}
          </div>
        `).join("")}
      </div>

    `;

    const details = target.closest("details");

    const sync = () => {
      const expanded = !!details?.open;

      target
        .querySelectorAll("[data-achievement-item]")
        .forEach((item, index) => {
          item.hidden = !expanded && index >= collapsedCount;
        });
    };

    details?.addEventListener("toggle", sync);
    sync();
  } catch (err) {
    console.error(
      "[athlete-achievements] failed:",
      err
    );

    target.innerHTML =
      `<p class="muted">Achievements unavailable.</p>`;
    previewText("latestAchievement", "Achievements unavailable");
  }
}

export async function renderAthleteActivity({
  athleteId,
  targetId = "activityFeed",
  max = 5,
  lifetimeXp,
}) {
  const target =
    document.getElementById(targetId);

  if (!target || !athleteId) return;

  const stats = document.getElementById("profile-xp-summary");
  const lifetime = stats?.querySelector("[data-lifetime-xp]");
  const last = stats?.querySelector("[data-last-award]");
  if (lifetime && lifetimeXp !== undefined && lifetimeXp !== null && lifetimeXp !== "" &&
      Number.isFinite(Number(lifetimeXp)) && Number(lifetimeXp) >= 0) {
    lifetime.textContent = `Lifetime XP: ${Number(lifetimeXp).toLocaleString()}`;
    stats.hidden = false;
  }
  target.innerHTML = `<p class="muted">Loading activity...</p>`;

  try {
    const data =
      await getFeed(athleteId);

    const award = latestPositiveAward(data.activity);
    if (last && award) {
      last.textContent = `Last recorded award: +${award.amount} ${activityLaneLabel(award)} XP · ${formatDate(award.createdAt)}`;
      stats.hidden = false;
    }

    const items = (data.activity || []).slice(0, max);
    const latest = items[0];
    const amount = latest && Number(latest.amount ?? latest.delta ?? latest.xp ?? 0);
    previewText("latestActivity", latest
      ? `${activityLaneLabel(latest)} ${Number.isFinite(amount) && amount > 0 ? "+" : ""}${Number.isFinite(amount) ? amount + " XP" : "activity"}`
      : "No activity yet");

    if (!items.length) {
      target.innerHTML =
        `<p class="muted">No activity yet.</p>`;
      return;
    }

    const collapsedCount = 1;

    target.innerHTML = `
      <div class="activity-list">
        ${items.map((item, index) => `
          <div
            class="activity-feed-item"
            data-activity-item
            ${index >= collapsedCount ? "hidden" : ""}
          >
            ${renderActivityItem(item)}
          </div>
        `).join("")}
      </div>

    `;

    const details = target.closest("details");

    const sync = () => {
      const expanded = !!details?.open;

      target
        .querySelectorAll("[data-activity-item]")
        .forEach((item, index) => {
          item.hidden = !expanded && index >= collapsedCount;
        });
    };

    details?.addEventListener("toggle", sync);
    sync();
  } catch (err) {
    console.error(
      "[athlete-activity] failed:",
      err
    );

    target.innerHTML =
      `<p class="muted">Activity unavailable.</p>`;
    previewText("latestActivity", "Activity unavailable");
  }
}
