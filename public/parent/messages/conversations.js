import {
  functions,
  httpsCallable,
  requireRealUser,
} from "/assets/js/firebase-init-para.js";
import { getParentRoster } from "/assets/js/parent-attention.js";
import { publishAttention } from "/assets/js/member-attention-badges.js";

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
function go(id) {
  const url = new URL(location.href);
  url.searchParams.set("thread", id);
  location.assign(url);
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
  root.append(form);
}
const labels = {
  teen: "Teen · Guardian visible",
  parent: "Private · Parent & Coach",
  adult: "Adult · Coach",
};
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
  root.append(
    el("small", t.athleteName + "  /  " + labels[t.mode]),
    el("h2", t.subject),
  );
  if (t.cc) root.append(el("p", "Management CC is active for new messages."));
  if (t.mode === "teen")
    root.append(
      el(
        "p",
        "Your guardian can read this conversation and receives an update for each message.",
      ),
    );
  for (const m of t.messages) {
    const bubble = el(
      "article",
      "",
      "bubble" + (m.from === t.role ? " mine" : ""),
    );
    bubble.append(
      el("small", m.from + "  ·  " + new Date(m.at).toLocaleString()),
      el("div", m.body),
    );
    root.append(bubble);
  }
  if (["resolved", "closed", "email"].includes(t.status)) {
    root.append(
      el("h3", t.status === "email" ? "Continue by email" : "Resolved"),
    );
    if (t.status === "email")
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
        "Longer conversation? Your coach can extend Quick Messages, resolve the topic or suggest email. You can still reply.",
      ),
    );
  if (t.role === "coach") {
    const controls = el("div", "", "controls");
    for (const [action, name] of [
      ["resolve", "Resolve"],
      ["extend", "Extend by 10"],
      ["email", "Move to email"],
    ]) {
      controls.append(
        button(name, async () => {
          await call(action, { id });
          go(id);
        }),
      );
    }
    if (!t.cc)
      controls.append(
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
    root.append(controls);
  }
  if (t.role !== "management" && !(t.role === "parent" && t.mode === "teen"))
    compose([], async (body) => {
      await call("send", { id, body });
      go(id);
    });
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
  for (const teen of view === "parent" ? [false, true] : [false]) {
    root.append(el("h2", teen ? "Teen conversations" : "Conversation history"));
    if (teen) {
      root.append(
        el(
          "p",
          "Guardian view only. Private Parent–Coach history stays separate.",
        ),
      );
      const { athletes } = roster;
      for (const a of athletes.filter((a) => a.age >= 14 && a.age < 18)) {
        const controls = el("div", "", "controls");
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
        controls.append(
          button("Allow for " + name, change(true)),
          button("Revoke for " + name, change(false)),
        );
        root.append(controls);
      }
    }
    const group = rows.filter(
      (t) => view !== "parent" || (t.mode === "teen") === teen,
    );
    if (!group.length) root.append(el("p", "No conversations yet."));
    for (const t of group) {
      const row = button("", () => go(t.id));
      row.className = "history";
      row.append(
        el(
          "small",
          (t.unread ? "● Unread   ·   " : "") +
            t.athleteName +
            "   /   " +
            t.status,
        ),
        el("strong", t.subject),
      );
      root.append(row);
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
