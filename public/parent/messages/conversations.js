import {
  functions,
  httpsCallable,
  requireRealUser,
} from "/assets/js/firebase-init-para.js";
import { getParentRoster } from "/assets/js/parent-attention.js";
import { publishAttention } from "/assets/js/member-attention-badges.js";
import { renderMessageInbox, isArchivedMessage, messageTime } from "/assets/js/person-first-messages.js";

const params = new URLSearchParams(location.search);
const view = document.body.dataset.view || "parent";
const root = document.querySelector("#coachConversationList");
const status = document.querySelector("#coachConversationStatus");
const email = "contactsandmancombat@gmail.com";
const call = async (action, data = {}) =>
  (await httpsCallable(functions, "quickMessages")({ action, ...data })).data;
const el = (tag, label = "", cls = "") =>
  Object.assign(document.createElement(tag), {
    textContent: label,
    className: cls,
  });
function link(label, href) {
  return Object.assign(el("a", label), { href });
}
function threadHref(id) {
  const url = new URL(location.href);
  url.searchParams.set("thread", id);
  return url.href;
}
function go(id) {
  location.assign(threadHref(id));
}
function guard(fn) {
  return async (event) => {
    event?.preventDefault();
    const button = event?.submitter || event?.currentTarget;
    if (button) button.disabled = true;
    status.textContent = "";
    try {
      await fn();
    } catch (e) {
      status.textContent = e.message || "Please try again.";
      status.scrollIntoView();
    } finally {
      if (button) button.disabled = false;
    }
  };
}
function button(label, fn) {
  return Object.assign(el("button", label), {
    type: "button",
    onclick: guard(fn),
  });
}
function compose(fields, submit) {
  const form = el("form"),
    body = el("textarea"),
    count = el("small", "0 / 500");
  const note = el(
    "p",
    "Quick Messages are for brief training questions. Avoid sensitive details. For emergencies, contact local emergency services.",
  );
  Object.assign(body, {
    required: true,
    maxLength: 500,
    placeholder: "Write a quick message…",
    rows: 3,
  });
  body.setAttribute("aria-label", "Message");
  body.oninput = () => (count.textContent = body.value.length + " / 500");
  form.append(note, ...fields, body, count, el("button", "Send message"));
  form.onsubmit = guard(() => submit(body.value));
  if (!fields.length) form.className = "message-detail-composer";
  root.append(form);
}
const labels = {
  teen: "Teen · Guardian visible",
  parent: "Private · Parent & Coach",
  adult: "Adult · Coach",
};
// Presentation only: the server supplies authorized history in chronological order.
// It reports unread state per thread, not per-message. On an unread open,
// show all older messages so an unseen message can never be folded away.
function renderMessageHistory(target, thread) {
  const messages = thread.messages;
  const stream = el("div", "", "message-stream");
  const split = Math.max(0, messages.length - 10);
  const bubble = (m) => {
    const node = el("article", "", "bubble" + (m.from === thread.role ? " mine" : ""));
    const sender = m.from === thread.role ? "You" : ({coach:"Coach",parent:"Parent",athlete:"Athlete",management:"Management"})[m.from] || "Message";
    node.append(
      el("small", sender + (messageTime(m.at) ? " · " + messageTime(m.at) : "")),
      el("div", m.body),
    );
    return node;
  };
  if (split) {
    const history = el("details", "", "message-history");
    history.open = thread.unread === true;
    const count = split + (split === 1 ? " earlier message" : " earlier messages");
    const summary = el("summary", "View History · " + count);
    const rows = el("div", "", "message-history-rows");
    for (const m of messages.slice(0, split)) rows.append(bubble(m));
    history.append(summary, rows);
    stream.append(history);
  }
  for (const m of messages.slice(split)) stream.append(bubble(m));
  target.append(stream);
}

async function detail(id) {
  const back = new URL(location.href);
  back.searchParams.delete("thread");
  root.append(
    link(
      "← Conversations",
      view === "coach" ? "/communications/coach/hub.html" : back.href,
    ),
  );
  const t = await call("open", { id });
  if (t.unread)
    import("/assets/js/notice-attention.js").then((m) => m.notifyRead());
  call("list",{unreadOnly:true})
    .then(({ threads }) =>
      publishAttention(
        "messages",
        threads.filter((row) => row.role === view && row.unread).length,
      ),
    )
    .catch(() => {});
  const threadHeader = el("div", "", "message-thread-header");
  const person = view === "athlete" ? "Assigned Coach" : (view === "coach" && t.mode === "parent" && t.contactLabel ? t.contactLabel : (t.athleteName || "Athlete"));
  const avatar = el("span", person.trim().split(/\s+/).slice(0,2).map(word=>word[0] || "").join("").toUpperCase(), "message-avatar");
  avatar.setAttribute("aria-hidden","true");
  const identity = el("div");
  identity.append(el("h2",person),el("p",t.subject || "Conversation"),el("small",(view === "coach" && t.contactLabel ? (t.athleteName || "Athlete") + " · " : "") + (labels[t.mode] || "Conversation")));
  threadHeader.append(avatar,identity);
  root.append(threadHeader);
  if (t.cc) root.append(el("p", "Management CC is active for new messages."));
  if (t.mode === "teen")
    root.append(
      el(
        "p",
        view === "parent" && t.role === "parent"
          ? "Guardian view only. You can read this Athlete–Coach conversation and receive updates for each message."
          : "Your guardian can read this conversation and receives an update for each message.",
      ),
    );
  renderMessageHistory(root, t);
  if (["resolved", "closed", "email"].includes(t.status)) {
    root.append(
      el("h3", view === "coach" ? (t.status === "email" ? "Archived · Moved to email" : "Archived · Closed") : (t.status === "email" ? "Continue by email" : "Resolved")),
    );
    if (view !== "coach" && t.status === "email")
      root.append(
        link(email, "mailto:" + email),
        el("p", "Write a new email. History is never attached."),
      );
    return;
  }
  if (t.count >= t.promptAt)
    root.append(
      el(
        "aside",
        view === "coach" ? "Longer conversation. You can reply, extend it or continue by email." : "Longer conversation? Your coach can extend Quick Messages, resolve the topic or suggest email. You can still reply.",
        "message-long-thread",
      ),
    );
  if (t.role !== "management" && !(t.role === "parent" && t.mode === "teen"))
    compose([], async (body) => {
      await call("send", { id, body });
      go(id);
    });
  if (t.role === "coach") {
    const controls = el("div", "", "controls");
    const secondary = view === "coach" ? el("details", "", "comms-conversation-options") : null;
    const secondaryActions = secondary ? el("div", "", "controls") : controls;
    if (secondary) secondary.append(el("summary", "More options"), secondaryActions);
    for (const [action, name] of [
      ["resolve", view === "coach" ? "Close & archive" : "Resolve"],
      ["extend", "Extend by 10"],
      ["email", view === "coach" ? "Move to email & archive" : "Move to email"],
    ]) {
      (action === "extend" ? secondaryActions : controls).append(
        button(name, async () => {
          await call(action, { id });
          go(id);
        }),
      );
    }
    if (!t.cc)
      secondaryActions.append(
        button("CC Management", async () => {
          const managerUid = prompt(
            "Authorized Management user ID. Only future messages will be visible.",
          );
          if (managerUid) {
            await call("cc", { id, managerUid });
            go(id);
          }
        }),
      );
    if (view === "coach") {
      controls.append(el("small", "Closing or moving to email ends this conversation and preserves its history. No email is sent automatically."), secondary);
    }
    root.append(controls);
  }
}
async function list() {
  const { threads } = await call("list");
  const rows = threads
    .filter((t) => t.role === view)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  publishAttention("messages", rows.filter((t) => t.unread).length);
  const roster = view === "parent" ? await getParentRoster() : null;
  if (["parent", "athlete"].includes(view)) {
    const select = el("select"),
      subject = el("input");
    select.setAttribute("aria-label", "Athlete");
    Object.assign(subject, {
      placeholder: "Subject",
      maxLength: 100,
      required: true,
    });
    subject.setAttribute("aria-label", "Subject");
    let mode = "parent";
    if (view === "parent") {
      const { athletes } = roster;
      for (const a of athletes)
        select.add(new Option(a.fullName || a.publicName || a.id, a.id));
      if (params.has("id")) select.value = params.get("id");
    } else {
      const options = await call("eligibility");
      if (options.athleteId) {
        mode = options.mode;
        select.add(new Option(options.name, options.athleteId));
        root.append(
          el(
            "p",
            mode === "teen"
              ? "Your guardian sees every message and receives notifications. One new request per day. The limit resets at midnight at your academy."
              : "Message your assigned coach directly.",
          ),
        );
      } else
        root.append(
          el(
            "p",
            "Ask your guardian to contact your coach. Direct messaging requires an eligible, verified account.",
          ),
        );
    }
    if (select.length) {
      root.append(el("h2", "New Conversation"));
      compose([select, subject], async (body) =>
        go(
          (
            await call("create", {
              athleteId: select.value,
              subject: subject.value,
              body,
              mode,
            })
          ).id,
        ),
      );
    }
  }
  // Only the Parent page separates the private composer from guardian history.
  let privatePanel;
  if (view === "parent") {
    privatePanel = el("div", "", "private-panel");
    const composer = root.querySelector("form");
    if (composer) {
      const draft = el("details", "", "draft");
      draft.open = params.has("id");
      draft.append(el("summary","New Conversation"),composer);
      root.querySelector("h2").replaceWith(draft);
    }
    privatePanel.append(el("h2","Parent–Coach"),el("small","Private conversations"),...root.childNodes);
    root.append(privatePanel);
  }
  for (const teen of view === "parent" ? [false, true] : [false]) {
    let history = privatePanel || root;
    if (!privatePanel) root.append(el("h2", "Conversation history"));
    if (teen) {
      const panel = el("div", "", "guardian-panel");
      panel.append(el("h2","Athlete–Coach"), el("small","Read-only guardian view"));
      root.append(panel);
      history = el("div","","guardian-history");
      history.id = "guardian-history";
      const toggle = el("button","Hide","overview-toggle");
      toggle.type = "button";
      toggle.setAttribute("aria-controls",history.id);
      toggle.setAttribute("aria-expanded","true");
      toggle.onclick = () => {
        history.hidden = !history.hidden;
        toggle.textContent = history.hidden ? "Show" : "Hide";
        toggle.setAttribute("aria-expanded", String(!history.hidden));
      };
      const heading = el("div","","overview-heading");
      heading.append(el("h3","Teen conversations"), toggle);
      const { athletes } = roster;
      for (const a of athletes.filter((a) => a.age >= 14 && a.age < 18)) {
        const controls = el("div", "", "permission");
        const name = a.fullName || a.publicName || a.id;
        const change = (enabled) => async () => {
          if (
            enabled &&
            !confirm(
              "Allow " +
                name +
                " to message their assigned coach? You can read the thread and will receive an update for every message. A verified guardian email is required.",
            )
          )
            return;
          await call("consent", { athleteId: a.id, enabled });
          location.reload();
        };
        // The API exposes consent actions, not a reliable current state.
        const permission = el("select");
        permission.setAttribute("aria-label", "Messaging permission for " + name);
        permission.add(new Option("Messaging permission…",""));
        permission.add(new Option("Allow messaging","allow"));
        permission.add(new Option("Revoke messaging","revoke"));
        permission.onchange = guard(async () => {
          const action = permission.value;
          permission.value = "";
          if (action === "allow") await change(true)();
          if (action === "revoke" && confirm("Revoke messaging permission for " + name + "?")) await change(false)();
        });
        controls.append(el("strong",name),permission);
        panel.append(controls);
      }
      panel.append(heading,history);
    }
    const group = rows.filter(
      (t) => view !== "parent" || (t.mode === "teen") === teen,
    );
    if (!group.length) history.append(el("p", "No conversations yet."));
    const active = group.filter(row => !isArchivedMessage(row));
    if (active.length) {
      const inbox = el("div","","message-inbox");
      renderMessageInbox(inbox, active, threadHref);
      history.append(inbox);
    } else if (group.length) history.append(el("p","No active conversations."));
    const archived = group.filter(isArchivedMessage);
    if (archived.length) {
      const archive = el("details","","message-archive");
      const unread = archived.filter(row=>row.unread === true).length;
      archive.open = unread > 0;
      archive.append(el("summary","Archive · " + archived.length + (unread ? " · " + unread + " unread" : "")));
      const inbox = el("div","","message-inbox");
      renderMessageInbox(inbox, archived, threadHref);
      archive.append(inbox);
      history.append(archive);
    }
  }
}
guard(async () => {
  if (!(await requireRealUser())) throw Error("Sign in to open conversations.");
  const id =
    params.get("thread") || (view === "coach" && params.get("athleteUid"));
  if (id) await detail(id);
  else await list();
})();
