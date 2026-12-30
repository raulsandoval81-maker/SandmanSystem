import { auth, functions, httpsCallable } from "/assets/js/firebase-init.js";

const byId = (id) => document.getElementById(id);
const status = byId("status");
const report = byId("report");
const invoke = httpsCallable(functions, "safetyReports");
const fallback =
  "No internal reviewer confirmed. Use the external reporting options above.";
let revision = 0;

function clearPrivateData() {
  revision++;
  if (report) {
    report.reset();
    byId("details").value = "";
    report.hidden = true;
  } else {
    byId("cases").replaceChildren();
    byId("name").textContent = "";
    byId("body").textContent = "";
    byId("case").hidden = true;
    byId("more").hidden = true;
  }
  status.textContent = "";
}
window.addEventListener("pagehide", clearPrivateData);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});

function setupReport(call) {
  const site = byId("site"),
    subject = byId("subject"),
    conflict = byId("conflict");
  const details = byId("details"),
    send = byId("send");
  let approved;
  function reset() {
    approved = null;
    byId("compose").hidden = true;
    details.value = "";
    details.disabled = send.disabled = true;
    status.textContent = "";
    return ++revision;
  }
  report.reset();
  reset();
  report.hidden = false;
  site.onchange = async () => {
    const version = reset();
    subject.disabled = true;
    subject.replaceChildren(new Option("Choose a person", ""));
    if (!site.value) return;
    try {
      const { people } = await call({
        action: "directory",
        location: site.value,
      });
      if (version !== revision) return;
      for (const person of people)
        subject.add(new Option(person.label, person.id));
      subject.disabled = false;
    } catch {
      if (version === revision) status.textContent = fallback;
    }
  };
  subject.onchange = conflict.onchange = async () => {
    const version = reset();
    if (!site.value || !subject.value) return;
    const selection = {
      location: site.value,
      subjectId: subject.value,
      conflict: conflict.checked,
    };
    try {
      const { label, role, reviewId, recipientId } = await call({
        action: "preview",
        ...selection,
      });
      if (version !== revision) return;
      approved = { ...selection, role, reviewId, recipientId };
      byId("recipient").textContent =
        "Recipient · " +
        label +
        " (" +
        (role === "admin" ? "Admin" : "Management") +
        ")";
      details.disabled = send.disabled = false;
      byId("compose").hidden = false;
    } catch {
      if (version === revision) status.textContent = fallback;
    }
  };
  report.onsubmit = async (event) => {
    event.preventDefault();
    if (!approved || send.disabled || !details.value.trim()) return;
    const version = revision;
    site.disabled =
      subject.disabled =
      conflict.disabled =
      details.disabled =
      send.disabled =
        true;
    try {
      await call({ action: "submit", ...approved, body: details.value });
      if (version !== revision) return;
      clearPrivateData();
      status.textContent =
        "Safety report submitted to the designated reviewer.";
    } catch {
      if (version !== revision) return;
      reset();
      site.disabled = subject.disabled = conflict.disabled = false;
      subject.value = "";
      status.textContent =
        "Submission could not be confirmed. Use the external reporting options above.";
    }
  };
}

function setupReview(call) {
  const cases = byId("cases"),
    more = byId("more");
  function close() {
    revision++;
    byId("name").textContent = byId("body").textContent = "";
    byId("case").hidden = true;
    cases.hidden = false;
  }
  byId("close").onclick = close;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) close();
  });
  async function open(id) {
    close();
    const version = revision;
    try {
      const data = await call({ action: "open", id });
      if (version !== revision || document.hidden) return;
      status.textContent = "";
      byId("name").textContent = data.subject + " · " + data.location;
      byId("body").textContent = data.body;
      byId("case").hidden = false;
      cases.hidden = true;
      byId("close").focus();
    } catch {
      if (version === revision) status.textContent = "Report unavailable.";
    }
  }
  async function list(after) {
    const version = revision;
    more.hidden = true;
    try {
      const page = await call({ action: "assigned", after });
      if (version !== revision) return;
      for (const row of page.cases) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "history";
        btn.textContent =
          "Open report · " + new Date(row.createdAt).toLocaleString();
        btn.onclick = () => open(row.id);
        cases.append(btn);
      }
      status.textContent = cases.childElementCount
        ? ""
        : "No accessible reports on this page.";
      more.hidden = !page.next;
      more.onclick = () => list(page.next);
    } catch {
      if (version === revision)
        status.textContent = "Assigned reports unavailable.";
    }
  }
  list();
}

await auth.authStateReady();
const user = auth.currentUser;
if (user && !user.isAnonymous) {
  auth.onAuthStateChanged((current) => {
    if (current?.uid !== user.uid) clearPrivateData();
  });
  const call = async (payload) => {
    if (auth.currentUser?.uid !== user.uid) throw Error("Session changed");
    return (await invoke(payload)).data;
  };
  if (report) setupReport(call);
  else setupReview(call);
}

// Optional display controls are independent of the original data workflow.
if (location.pathname === "/communications/safety-review.html") {
  import("/management/shared/management-shell-frame.js").catch(() => console.warn("Display settings unavailable"));
}
