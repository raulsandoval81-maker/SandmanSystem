import {
  loadNotices,
  bindNotices,
  noticeCard,
  refreshOnReturn,
} from "/assets/js/notice-attention.js";
import { esc, sortPinnedThenNewest } from "./announcements-ui.js";
import {
  disciplineLabel,
  normalizeDisciplineId,
  journeyLabel,
} from "/assets/js/discipline-policy.js";

export function audience(n) {
  return [
    n.scope === "discipline"
      ? disciplineLabel(n.discipline)
      : "All disciplines",
    n.journey && n.journey !== "all" ? journeyLabel(n.journey) : "",
    { parents: "Parents", athletes: "Athletes", all: "Families & athletes" }[
      n.audienceType || "all"
    ],
    n.locationId,
  ]
    .filter(Boolean)
    .join(" · ");
}
function paper(n, expanded, controls, role) {
  const sport =
    n.scope === "discipline" ? normalizeDisciplineId(n.discipline) : "";
  const general =
    !sport &&
    (!n.journey || n.journey === "all") &&
    (!n.audienceType || n.audienceType === "all") &&
    !n.athleteId &&
    !n.athleteUid;
  const date = new Date(n.createdAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const lane =
    role === "athlete" && n.kind === "lane" && n.athleteId
      ? '<a href="/athletes/lanes/' +
        (String(n.lane).toLowerCase() === "honor" ? "honor" : "strength") +
        "/?id=" +
        encodeURIComponent(n.athleteId) +
        "&amp;n=" +
        (Number(n.sessionN || n.n) || "") +
        '">Open assignment</a>'
      : "";
  const body = "<p>" + esc(n.message || n.sub || "") + "</p>" + lane;
  return (
    '<article class="paper" data-sport="' +
    esc(sport) +
    '" data-feature="' +
    (general || !!n.pinned) +
    '"><div class="band">' +
    esc(
      general
        ? "Academy notice"
        : sport
          ? disciplineLabel(sport)
          : n.category || "Notice",
    ) +
    '</div><div class="byline">' +
    esc(audience(n).split(" · ").slice(1).join(" · ")) +
    " · " +
    esc(date) +
    "</div>" +
    noticeCard(n, body, { expanded }) +
    (controls?.(n) || "") +
    "</article>"
  );
}
export async function board(role, athleteId = null, controls) {
  const root = document.getElementById("feed"),
    empty = document.getElementById("empty");
  const archiveOnly =
    location.pathname.endsWith("/archive.html") || location.hash === "#archive";
  const render = (items) => {
    const sorted = sortPinnedThenNewest(items);
    const recent = new Set(
      [...sorted]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 2)
        .map((n) => n.id),
    );
    const visible = sorted.filter(
      (n) => archiveOnly || n.pinned || n.unread || recent.has(n.id),
    );
    const history = sorted.filter((n) => !visible.includes(n));
    empty.style.display = sorted.length ? "none" : "block";
    empty.textContent = archiveOnly
      ? "No archived notices."
      : "No active notices.";
    root.innerHTML =
      visible.map((n) => paper(n, true, controls, role)).join("") +
      (history.length
        ? '<details class="older"><summary>Older read notices (' +
          history.length +
          ')</summary><div class="papers">' +
          history.map((n) => paper(n, false, controls, role)).join("") +
          "</div></details>"
        : "");
    bindNotices(root, sorted, role, athleteId);
  };
  const load = async () => {
    try {
      render(
        await loadNotices(role, athleteId, {
          root,
          renderOlder: render,
          activeOnly: true,
          archiveOnly,
          includeUnread: true,
        }),
      );
    } catch (error) {
      root.replaceChildren();
      empty.style.display = "block";
      empty.textContent = error?.message || "Bulletin temporarily unavailable.";
    }
  };
  refreshOnReturn(load);
  await load();
}

const archiveLink = document.querySelector(".archive-link");
if (archiveLink?.getAttribute("href") === "#archive") {
  if (location.hash === "#archive") {
    document.querySelector("main h1").textContent = "Bulletin archive";
    archiveLink.textContent = "Active Bulletin";
    archiveLink.href = "#active";
  }
  window.addEventListener("hashchange", () => location.reload());
}
