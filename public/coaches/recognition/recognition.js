const ENDPOINT = "/testRecognitionQueue";

const QUEUES = [
  { key: "stripeAwards", id: "stripeCount", label: "Stripe Awards", href: "/coaches/progression/", action: "Open Progression" },
  { key: "certificates", id: "certificateCount", label: "Certificates", href: "/coaches/ceremonies/certificates/queue.html", action: "Open Certificate Queue" },
  { key: "testing", id: "testingCount", label: "Testing", href: "/coaches/testing/", action: "Open Testing" },
  { key: "promotions", id: "promotionCount", label: "Promotions", href: "/coaches/progression/queue.html", action: "Open Testing Follow-Through" },
  { key: "ceremonies", id: "ceremonyCount", label: "Ceremonies", href: "/coaches/ceremonies/", action: "Open Ceremonies" }
];

const STAGES = {
  STRIPE_PROGRESS: "Stripe progression",
  TEST_ELIGIBLE: "Eligible to test",
  TEST_SCHEDULED: "Test scheduled",
  TESTING: "Test in progress",
  TEMPLE: "Readiness building",
  PROMOTION: "Promotion",
  CEREMONY: "Ceremony"
};

async function getCoachAuthorizationHeader() {
  const { requireCoach } = await import("/assets/js/coach-guard.js");
  const { user } = await requireCoach();
  const token = await user.getIdToken(true);
  return `Bearer ${token}`;
}

function appendText(parent, tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  parent.appendChild(el);
  return el;
}

function displayValue(value) {
  return typeof value === "string" || typeof value === "number" ? String(value) : "—";
}

function queueItems(data, key) {
  const entries = data.queue?.[key];
  // Prefer the current stage-driven contract. Only accept older top-level
  // counts if the corresponding queue is actually present and agrees.
  const counts = data.system ?? data;
  const count = counts[key];
  if (!Array.isArray(entries) || !Number.isSafeInteger(count) ||
      count < 0 || count !== entries.length ||
      entries.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
    return null;
  }
  return entries;
}

function renderQueue(data) {
  const queue = document.getElementById("queue");
  const status = document.getElementById("queueStatus");
  queue.replaceChildren();
  let unavailable = 0;

  for (const group of QUEUES) {
    const items = queueItems(data, group.key);
    const countEl = document.getElementById(group.id);
    countEl.textContent = items === null ? "—" : String(items.length);

    const section = document.createElement("section");
    appendText(section, "h3", group.label);
    const link = appendText(section, "a", group.action);
    link.href = group.href;

    if (items === null) {
      unavailable++;
      appendText(section, "p", "Queue unavailable. Open its workflow to review.");
    } else if (!items.length) {
      appendText(section, "p", "No items returned in this queue.");
    } else {
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "queue-item";
        const name = item.athleteName || item.athleteUid || "Athlete";
        appendText(row, "strong", displayValue(name));
        if (Object.hasOwn(STAGES, item.stage)) appendText(row, "p", STAGES[item.stage]);
        const tier = item.decision?.tier;
        const stripe = item.decision?.stripe;
        if (tier != null || stripe != null) {
          appendText(row, "p", `Tier ${displayValue(tier)} · Stripe ${displayValue(stripe)}`);
        }
        if (item.ceremonyEligible === false) {
          appendText(row, "div", "Legacy recognition only", "legacy-note");
        }
        section.appendChild(row);
      }
    }
    queue.appendChild(section);
  }
  status.textContent = unavailable
    ? "Some recognition queues could not be verified. Open their existing workflows."
    : "Recognition queues loaded. Use the owning workflows for any action.";
}

async function loadQueue() {
  const queue = document.getElementById("queue");
  const status = document.getElementById("queueStatus");
  try {
    const authorization = await getCoachAuthorizationHeader();
    const res = await fetch(ENDPOINT, {
      method: "GET",
      headers: { Authorization: authorization },
      cache: "no-store"
    });
    if (!res.ok) throw new Error("Recognition request failed");
    const data = await res.json();
    if (data?.ok !== true || !data.queue || typeof data.queue !== "object") {
      throw new Error("Invalid recognition response");
    }
    renderQueue(data);
  } catch {
    for (const group of QUEUES) document.getElementById(group.id).textContent = "—";
    queue.replaceChildren();
    status.textContent = "Recognition queues could not be loaded. Refresh to try again.";
  } finally {
    queue.setAttribute("aria-busy", "false");
  }
}

loadQueue();
