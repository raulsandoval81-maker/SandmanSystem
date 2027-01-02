// Presentation only. Use the existing authorized summary rows; never open a
// thread to make an inbox preview (opening changes read state).
export const isArchivedMessage = row => ["closed", "resolved", "email"].includes(row?.status);

const channelLabels = {
  parent: "Parent · Coach",
  teen: "Teen · Guardian visible",
  adult: "Adult · Coach",
};

export function messageTime(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
    " · " + date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function groupMessageThreads(rows = []) {
  const groups = new Map();
  for (const row of [...rows].sort((a,b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))) {
    if (typeof row.id !== "string" || !row.id) continue;
    // Group by the verified athlete context AND conversation mode, never
    // by display name. No histories or participants are merged.
    const athlete = String(row.athleteUid || row.id);
    const mode = String(row.mode || "");
    const role = String(row.role || "");
    const contact = role === "coach" && mode === "parent" ? String(row.contactId || "") : "";
    const key = JSON.stringify([role, mode, athlete, contact]);
    let group = groups.get(key);
    if (!group) {
      const name = String(row.athleteName || "Athlete");
      group = {key, name, title: role === "athlete" ? "Assigned Coach" : (contact && row.contactLabel ? row.contactLabel : name),
        context: (contact ? name + " · " : "") + (channelLabels[mode] || "Conversation") + (role === "management" ? " · Management CC" : ""),
        threads: [], unread: 0, updatedAt: row.updatedAt};
      groups.set(key,group);
    }
    group.threads.push(row);
    if (row.unread === true) group.unread++;
  }
  return [...groups.values()];
}

function element(tag, text = "", className = "") {
  return Object.assign(document.createElement(tag), {textContent:text,className});
}
function badge(count) {
  const dot=element("span",count > 1 ? String(count) : "", "message-unread-dot");
  dot.setAttribute("aria-label",count+" unread");
  return dot;
}
function initials(name) {
  return String(name || "?").trim().split(/\s+/).slice(0,2).map(word=>word[0] || "").join("").toUpperCase() || "?";
}
function statusOf(row) {
  if (row.status === "email") return "Moved to email";
  if (isArchivedMessage(row)) return "Closed";
  return "Active";
}

function groupHeading(group) {
  const heading=element("span","","message-person-heading");
  const avatar=element("span",initials(group.title),"message-avatar");
  avatar.setAttribute("aria-hidden","true");
  const labels=element("span","","message-person-labels");
  labels.append(element("strong",group.title),element("small",group.context));
  const tail=element("span","","message-person-tail");
  const day = new Date(Number(group.updatedAt));
  const today = new Date();
  const when = Number.isFinite(day.getTime()) && day.toDateString() === today.toDateString() ? day.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"}) : messageTime(group.updatedAt);
  tail.append(element("small",when));
  if (group.unread) tail.append(badge(group.unread));
  heading.append(avatar,labels,tail);
  return heading;
}
function topicLine(row) {
  const text=element("span","","message-topic-line");
  text.append(element("span",row.subject || "Conversation"),element("small",statusOf(row)));
  return text;
}
function topicLink(row, hrefFor) {
  const link=element("a","","message-topic-link");
  link.href=hrefFor(row.id);
  link.append(topicLine(row),element("small",messageTime(row.updatedAt)));
  if(row.unread)link.append(badge(1));
  return link;
}

export function renderMessageInbox(target, threads, hrefFor) {
  const previous = new Set([...target.querySelectorAll("details[data-message-group][open]")].map(e=>e.dataset.messageGroup));
  target.replaceChildren();
  const groups=groupMessageThreads(threads);
  for (const group of groups) {
    if (group.threads.length === 1) {
      const row=group.threads[0];
      const link=element("a","","message-person-row");
      link.href=hrefFor(row.id);
      link.append(groupHeading(group),topicLine(row));
      target.append(link);
      continue;
    }
    const details=element("details","","message-person-group");
    details.dataset.messageGroup=group.key;
    details.open=previous.has(group.key);
    const summary=element("summary","","message-person-row");
    summary.append(groupHeading(group),topicLine(group.threads[0]),element("span",group.threads.length+" topics","message-topic-count"));
    details.append(summary);
    const topics=element("div","","message-topic-list");
    for(const row of group.threads)topics.append(topicLink(row,hrefFor));
    details.append(topics);
    target.append(details);
  }
}
