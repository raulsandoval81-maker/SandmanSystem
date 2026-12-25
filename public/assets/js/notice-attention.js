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
// Per-document cache of authorized unread IDs only. Never store post bodies or
// receipts in browser storage. Switching identity, role or athlete changes the key.
let summary, inFlight;
function publishSummary() {
  if (summary) publishAttention("bulletin", summary.ids.size);
}
export async function loadNotices(role, athleteId, options = {}) {
  const user = await requireRealUser();
  if (!user) return [];
  const key = JSON.stringify([user.uid, role, athleteId]);
  if (options.countOnly && summary?.key === key && Date.now() < summary.until) {
    publishSummary();
    return [];
  }
  if (options.countOnly && inFlight?.key === key) {
    await inFlight.promise;
    return [];
  }
  const version = ++revision;
  const fetchPages = async () => {
    await pending;
    const items = [],
      ids = new Set(),
      older = [];
    const { root, renderOlder, ...query } = options;
    let first = true;
    let after = null;
    do {
      // Only fetch older post bodies on request. A cold count uses projected
      // metadata so the badge still includes every authorized unread notice.
      const metadataOnly = !first && !query.countOnly;
      const { data } = await bulletin({
        role,
        athleteId: athleteId || null,
        ...query,
        countOnly: !!query.countOnly || metadataOnly,
        includePins: metadataOnly && !query.archiveOnly,
        includeUnread: metadataOnly && !query.archiveOnly && role === "athlete" && !!query.includeUnread,
        after,
      });
      if (metadataOnly) older.push(after);
      first = false;
      for (const id of data.unreadIds ||
        data.items.filter((n) => n.unread).map((n) => n.id))
        ids.add(id);
      items.push(...data.items);
      after = data.next;
    } while (after);
    if (version === revision) {
      if (root && renderOlder) {
        root.parentElement.querySelector("[data-older-posts]")?.remove();
        if (older.length) {
          const more = document.createElement("button");
          more.type = "button";
          more.dataset.olderPosts = "";
          more.textContent = "Load older posts";
          more.className = "btn";
          root.after(more);
          more.onclick = async () => {
            more.disabled = true;
            try {
              const { data } = await bulletin({
                role,
                athleteId: athleteId || null,
                ...query,
                after: older[0],
              });
              const loaded = new Set(items.map((n) => n.id));
              items.push(...data.items.filter((n) => !loaded.has(n.id)));
              older.shift();
              renderOlder(items);
              if (!older.length) more.remove();
            } catch {
              more.textContent = "Retry loading older posts";
            } finally {
              more.disabled = false;
            }
          };
        }
      }
      summary = { key, ids, until: Date.now() + 60000 };
      publishSummary();
    }
    return items;
  };
  const promise = fetchPages();
  inFlight = { key, promise };
  try {
    return await promise;
  } finally {
    if (inFlight?.promise === promise) inFlight = undefined;
  }
}

export function noticeCard(item, body, {expanded=false} = {}) {
  return `<details ${expanded?'open data-explicit-read="true"':''} data-notice="${esc(item.id)}" style="padding:14px;border:1px solid #364968;border-radius:12px;margin-bottom:10px">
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
    let readButton;
    const markRead = () => {
      if (!row.open || !item.unread) return;
      item.unread = false;
      flag.hidden = true;
      if(readButton) readButton.hidden=true;
      ++revision;
      const refresh = () => {
        if (summary) {
          if (item.unread) summary.ids.add(item.id);
          else summary.ids.delete(item.id);
          publishSummary();
        } else
          publishAttention("bulletin", items.filter((n) => n.unread).length);
      };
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
          if(readButton)readButton.hidden=false;
          flag.textContent = "Read not saved · Reopen to retry · ";
          refresh();
        }
      });
    };
    if(row.dataset.explicitRead){
      readButton=document.createElement("button");readButton.type="button";readButton.className="btn";readButton.textContent="Mark as read";row.append(readButton);
      readButton.addEventListener("click",markRead);
    }else row.addEventListener("toggle",markRead);
  }
}

export async function refreshCommunications(role, athleteId, {messages=true} = {}) {
  if (!(await requireRealUser())) return;
  const tasks=[loadNotices(role, athleteId, { countOnly: true })];
  if(messages)tasks.push(httpsCallable(
      functions,
      "quickMessages",
    )({ action: "list", unreadOnly: true }).then(({ data }) => {
      publishAttention(
        "messages",
        data.threads.filter((t) => t.role === role && t.unread).length,
      );
    }));
  else publishAttention("messages",0);
  await Promise.allSettled(tasks);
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
  let previous;
  const stop = onSnapshot(
    doc(db, "memberAttention", user.uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache) return;
      const { noticeRevision = 0, noticeId } = snapshot.data() || {};
      if (previous !== undefined) {
        if (noticeRevision === previous + 1 && noticeId && summary) {
          summary.ids.delete(noticeId);
          publishSummary();
        } else if (noticeRevision !== previous) summary = undefined;
        void refresh();
      }
      previous = noticeRevision;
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

// Coalesce menu toggles. Signal listeners and page restores bypass this guard.
export function drawerRefresh(refresh) {
  let loaded = false,
    loading;
  return (force = false) => {
    if (!force && (loading || loaded)) return loading;
    loaded = true;
    const request = Promise.resolve().then(refresh);
    loading = request;
    return request
      .catch((error) => {
        loaded = false;
        throw error;
      })
      .finally(() => {
        if (loading === request) loading = undefined;
      });
  };
}
