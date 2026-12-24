import {
  db,
  doc,
  onSnapshot,
  functions,
  httpsCallable,
  requireRealUser,
} from "./firebase-init-para.js";
import { publishAttention } from "./member-attention-badges.js";
import { esc } from "/communications/shared/announcements-ui.js";

const bulletin = httpsCallable(functions, "bulletin");
let revision = 0,
  pending = Promise.resolve();
export async function loadNotices(role, athleteId, options = {}) {
  const version = ++revision;
  await pending;
  const { data } = await bulletin({
    role,
    athleteId: athleteId || null,
    ...options,
  });
  if (version === revision) publishAttention("bulletin", data.unreadCount);
  return data.items;
}

export function noticeCard(item, body) {
  return `<details data-notice="${esc(item.id)}" style="padding:14px;border:1px solid #364968;border-radius:12px;margin-bottom:10px">
    <summary style="cursor:pointer;font-weight:750;overflow-wrap:anywhere">
      ${item.pinned ? "★ Important · " : ""}${esc(item.title || item.sub || "Announcement")}
    </summary>${body}</details>`;
}

export function bindNotices(root, items, role, athleteId) {
  const records = new Map(items.map((item) => [item.id, item]));
  for (const row of root.querySelectorAll("details[data-notice]")) {
    const item = records.get(row.dataset.notice);
    if (!item?.unread) continue;
    const flag = document.createElement("span");
    flag.textContent = "● Unread · ";
    flag.style.color = "#edc458";
    row.querySelector("summary").prepend(flag);
    row.addEventListener("toggle", () => {
      if (!row.open || !item.unread) return;
      item.unread = false;
      flag.hidden = true;
      ++revision;
      const refresh = () =>
        publishAttention("bulletin", items.filter((n) => n.unread).length);
      refresh();
      pending = pending.then(async () => {
        try {
          await bulletin({
            role,
            athleteId: athleteId || null,
            readId: item.id,
            countOnly: true,
          });
          notifyRead();
        } catch {
          item.unread = true;
          flag.hidden = false;
          flag.textContent = "Read not saved · Reopen to retry · ";
          refresh();
        }
      });
    });
  }
}

export async function refreshCommunications(role, athleteId) {
  if (!(await requireRealUser())) return;
  await Promise.allSettled([
    loadNotices(role, athleteId, { countOnly: true }),
    httpsCallable(
      functions,
      "quickMessages",
    )({ action: "list" }).then(({ data }) => {
      publishAttention(
        "messages",
        data.threads.filter((t) => t.role === role && t.unread).length,
      );
    }),
  ]);
}
export function notifyRead() {
  try {
    localStorage.setItem("sandman-read-changed", String(Date.now()));
  } catch {}
}
export function refreshOnReturn(refresh) {
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) refresh();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === "sandman-read-changed") refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
}

// A single user-owned signal avoids listening to entire thread and notice collections.
export async function watchAttention(refresh) {
  const user = await requireRealUser();
  if (!user) return;
  let initial = true;
  const stop = onSnapshot(
    doc(db, "memberAttention", user.uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache) return;
      if (!initial) void refresh();
      initial = false;
    },
    () => {},
  ); // Drawer opens and page restores also fetch a fresh count.
  window.addEventListener(
    "pagehide",
    (event) => {
      if (!event.persisted) stop();
    },
    { once: true },
  );
}
