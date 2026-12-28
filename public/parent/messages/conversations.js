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
// Bind only application-owned copy. Message bodies, names and subjects never enter this map.
const translations = new Map([
  ["Message Coach","Enviar mensaje al entrenador"], ["Conversation","Conversación"],
  ["Send a quick note to your coach and review their replies.","Envía una nota breve a tu entrenador y consulta sus respuestas."],
  ["Conversation history","Historial de conversaciones"], ["No conversations yet.","Aún no hay conversaciones."],
  ["New Conversation","Nueva conversación"], ["Parent–Coach","Padres y entrenador"],
  ["Private conversations","Conversaciones privadas"], ["Athlete–Coach","Deportista y entrenador"],
  ["Read-only guardian view","Vista del tutor de solo lectura"], ["Teen conversations","Conversaciones de adolescentes"],
  ["Unread","Sin leer"], ["open","abierta"], ["resolved","resuelta"], ["closed","cerrada"], ["email","correo electrónico"],
  ["Teen · Guardian visible","Adolescente · Visible para el tutor"], ["Private · Parent & Coach","Privada · Padres y entrenador"],
  ["Adult · Coach","Adulto · Entrenador"], ["← Conversations","← Conversaciones"],
  ["Management CC is active for new messages.","La copia a Gestión está activa para los mensajes nuevos."],
  ["Continue by email","Continuar por correo electrónico"], ["Resolved","Resuelto"],
  ["Write a new email. History is never attached.","Escriba un correo nuevo. Nunca se adjunta el historial."],
  ["Send message","Enviar mensaje"], ["Message","Mensaje"], ["Subject","Asunto"], ["Athlete","Deportista"],
  ["Write a quick message…","Escriba un mensaje breve…"],
  ["Quick Messages are for brief training questions. Avoid sensitive details. For emergencies, contact local emergency services.",
   "Los mensajes rápidos son para consultas breves sobre entrenamiento. Evite incluir datos confidenciales. En caso de emergencia, contacte a los servicios de emergencia locales."],
  ["Message your assigned coach directly.","Envía un mensaje directo a tu entrenador asignado."],
  ["Your guardian sees every message and receives notifications. One new request per day. The limit resets at midnight at your academy.",
   "Tu tutor ve todos los mensajes y recibe notificaciones. Se permite una nueva solicitud al día. El límite se restablece a medianoche según la hora de tu academia."],
  ["Ask your guardian to contact your coach. Direct messaging requires an eligible, verified account.",
   "Pide a tu tutor que contacte a tu entrenador. Los mensajes directos requieren una cuenta verificada que cumpla los requisitos."],
  ["Show","Mostrar"], ["Hide","Ocultar"], ["Loading conversations…","Cargando conversaciones…"],
  ["Sign in to open conversations.","Inicie sesión para abrir las conversaciones."], ["Please try again.","Vuelva a intentarlo."]
]);
let locale = "en";
const bindings = [];
function bindCopy(node, property = "textContent") {
  const source = node[property];
  if (view !== "management" && translations.has(source)) {
    const render = () => { node[property] = locale === "es" ? translations.get(source) : source; };
    bindings.push(render);
    render();
  }
  return node;
}
function applyDisplay() {
  const page = document.querySelector("main.quick");
  const language = localStorage.getItem("sandman-language") || localStorage.getItem("lang");
  locale = ["es","sp"].includes(language) ? "es" : "en";
  page.lang = locale;
  const theme = localStorage.getItem("sandman-theme");
  if (theme) page.dataset.quickTheme = ["light","day"].includes(theme) ? "day" : "night";
  bindings.forEach(render => render());
  const toggle = page.querySelector(".overview-toggle");
  if (toggle) toggle.textContent = toggle.getAttribute("aria-expanded") === "true"
    ? (locale === "es" ? "Ocultar" : "Hide") : (locale === "es" ? "Mostrar" : "Show");
}
if (view !== "management" && document.querySelector("main.quick")) {
  document.querySelectorAll("main.quick > h1,.athlete-message-heading :is(h1,p)").forEach(node => bindCopy(node));
  document.addEventListener("athlete:display-language", applyDisplay);
  document.addEventListener("coach:display-language", applyDisplay);
  window.addEventListener("parent:language-change", applyDisplay);
  window.addEventListener("parent:theme-change", applyDisplay);
  new MutationObserver(applyDisplay).observe(document.documentElement, {attributes:true,attributeFilter:["data-athlete-theme","data-theme"]});
  applyDisplay();
}

// Mark application copy at its source, never subjects, names or message bodies.
function interfaceLabel(node) {
  if (view === "management") node.dataset.ccLabel = "";
  return bindCopy(node);
}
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
      if (locale === "es") status.textContent = translations.get(status.textContent) || status.textContent;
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
  bindCopy(body, "placeholder");
  bindCopy(body, "ariaLabel");
  form.append(bindCopy(note), ...fields, body, count, bindCopy(el("button", "Send message")));
  form.onsubmit = guard(() => submit(body.value));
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
  const split = Math.max(0, messages.length - 10);
  const bubble = (m) => {
    const node = el("article", "", "bubble" + (m.from === thread.role ? " mine" : ""));
    node.append(
      el("small", m.from + "  ·  " + new Date(m.at).toLocaleString()),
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
    target.append(history);
  }
  for (const m of messages.slice(split)) target.append(bubble(m));
}

async function detail(id) {
  const back = new URL(location.href);
  back.searchParams.delete("thread");
  root.append(
    interfaceLabel(link(
      "← Conversations",
      view === "coach" ? "/communications/coach/hub.html" : back.href,
    )),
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
  const identity = el("small", t.athleteName + "  /  ");
  identity.append(interfaceLabel(el("span", labels[t.mode])));
  root.append(
    identity,
    el("h2", t.subject),
  );
  if (t.cc) root.append(interfaceLabel(el("p", "Management CC is active for new messages.")));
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
      interfaceLabel(el("h3", t.status === "email" ? "Continue by email" : "Resolved")),
    );
    if (t.status === "email")
      root.append(
        link(email, "mailto:" + email),
        interfaceLabel(el("p", "Write a new email. History is never attached.")),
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
    bindCopy(subject, "placeholder");
    bindCopy(subject, "ariaLabel");
    bindCopy(select, "ariaLabel");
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
          bindCopy(el(
            "p",
            mode === "teen"
              ? "Your guardian sees every message and receives notifications. One new request per day. The limit resets at midnight at your academy."
              : "Message your assigned coach directly.",
          )),
        );
      } else
        root.append(
          bindCopy(el(
            "p",
            "Ask your guardian to contact your coach. Direct messaging requires an eligible, verified account.",
          )),
        );
    }
    if (select.length) {
      root.append(bindCopy(el("h2", "New Conversation")));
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
      draft.append(bindCopy(el("summary","New Conversation")),composer);
      root.querySelector("h2").replaceWith(draft);
    }
    privatePanel.append(bindCopy(el("h2","Parent–Coach")),bindCopy(el("small","Private conversations")),...root.childNodes);
    root.append(privatePanel);
  }
  for (const teen of view === "parent" ? [false, true] : [false]) {
    let history = privatePanel || root;
    if (!privatePanel) root.append(interfaceLabel(el("h2", "Conversation history")));
    if (teen) {
      const panel = el("div", "", "guardian-panel");
      panel.append(bindCopy(el("h2","Athlete–Coach")), bindCopy(el("small","Read-only guardian view")));
      root.append(panel);
      history = el("div","","guardian-history");
      history.id = "guardian-history";
      const toggle = el("button","Hide","overview-toggle");
      toggle.type = "button";
      toggle.setAttribute("aria-controls",history.id);
      toggle.setAttribute("aria-expanded","true");
      if (locale === "es") toggle.textContent = "Ocultar";
      toggle.onclick = () => {
        history.hidden = !history.hidden;
        toggle.textContent = history.hidden ? (locale === "es" ? "Mostrar" : "Show") : (locale === "es" ? "Ocultar" : "Hide");
        toggle.setAttribute("aria-expanded", String(!history.hidden));
      };
      const heading = el("div","","overview-heading");
      heading.append(bindCopy(el("h3","Teen conversations")), toggle);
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
    if (!group.length) history.append(interfaceLabel(el("p", "No conversations yet.")));
    for (const t of group) {
      const row = button("", () => go(t.id));
      row.className = "history";
      const meta = el("small");
      if (t.unread) meta.append("● ", interfaceLabel(el("span","Unread")), "   ·   ");
      meta.append(t.athleteName + "   /   ", interfaceLabel(el("span", t.status)));
      row.append(meta, el("strong", t.subject));
      history.append(row);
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

// Optional display controls are independent of the original data workflow.
if (location.pathname === "/management/hub/messages.html") {
  import("/management/shared/management-shell-frame.js").catch(() => console.warn("Display settings unavailable"));
}
