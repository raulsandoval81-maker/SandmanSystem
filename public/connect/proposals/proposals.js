import {
  db,
  doc,
  getDoc,
  collection,
  getDocs,
  query,
  where,
  functions,
  httpsCallable
} from "/assets/js/firebase-init.js";

import {
  requireManagement
} from "/management/shared/guards/management-guard.js";
import { historicalPaymentSummary } from "/management/shared/services/historical-payment-summary.js";

/* ==================================================
   Route Context
   ================================================== */

const params =
  new URLSearchParams(window.location.search);

const appointmentId =
  params.get("appointmentId") || "";

let proposalId =
  params.get("proposalId") || "";

const preparedEnrollmentTokens =
  new Map();
  
/* ==================================================
   Existing Appointment Context Elements
   ================================================== */

const appointmentContext =
  document.getElementById(
    "appointmentContext"
  );

const appointmentContextStatus =
  document.getElementById(
    "appointmentContextStatus"
  );

const appointmentContextDetails =
  document.getElementById(
    "appointmentContextDetails"
  );

const openProspectBuilderBtn =
  document.getElementById(
    "openProspectBuilderBtn"
  );

/* ==================================================
   General Helpers
   ================================================== */

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function displayValue(value) {
  return (
    value === undefined ||
    value === null ||
    value === ""
  )
    ? "—"
    : value;
}

function money(value) {
  const amount =
    Number(value || 0);

  return new Intl.NumberFormat(
    "en-US",
    {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0
    }
  ).format(
    Number.isFinite(amount)
      ? amount
      : 0
  );
}

function timestampToMillis(value) {
  if (!value) {
    return 0;
  }

  if (
    typeof value.toMillis ===
    "function"
  ) {
    return value.toMillis();
  }

  if (
    typeof value.toDate ===
    "function"
  ) {
    return value
      .toDate()
      .getTime();
  }

  const date =
    new Date(value);

  return Number.isFinite(
    date.getTime()
  )
    ? date.getTime()
    : 0;
}

function formatTimestamp(value) {
  const millis =
    timestampToMillis(value);

  if (!millis) {
    return "—";
  }

  return new Date(
    millis
  ).toLocaleString(
    [],
    {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }
  );
}

function formatDate(value = "") {
  if (!value) {
    return "—";
  }

  const date =
    new Date(`${value}T12:00:00`);

  return Number.isFinite(
    date.getTime()
  )
    ? date.toLocaleDateString()
    : value;
}

/* ==================================================
   Labels
   ================================================== */

function labelForLocation(value = "") {
  const labels = {
    lompoc:
      "Lompoc",

    solvang:
      "Solvang",

    either:
      "Either Location"
  };

  return (
    labels[value] ||
    value ||
    "—"
  );
}

function labelForProgram(value = "") {
  const labels = {
    "zero2hero-wrestling":
      "Road2Champion Wrestling",

    "zero2hero-boxing":
      "Road2Champion Boxing",

    "zero2hero-muay-thai":
      "Road2Champion Muay Thai",

    "path2legend-wrestling":
      "Path2Legend Wrestling",

    "path2legend-boxing":
      "Path2Legend Boxing",

    "path2legend-muay-thai":
      "Path2Legend Muay Thai",

    "quest2mastery-mma":
      "Quest2Mastery MMA",

    "quest2mastery-submission-grappling":
      "Quest2Mastery Submission Grappling",

    fitness:
      "Everyday Fitness"
  };

  return (
    labels[value] ||
    value ||
    "—"
  );
}

function labelForJourney(value = "") {
  const labels = {
    zero2hero:
      "Road2Champion",

    path2legend:
      "Path2Legend",

    quest2mastery:
      "Quest2Mastery",

    fitness:
      "Everyday Fitness",

    "everyday-fitness":
      "Everyday Fitness"
  };

  return (
    labels[value] ||
    value ||
    "—"
  );
}

function labelForPrimaryGoal(value = "") {
  const labels = {
    confidence:
      "Build Confidence",

    "self-defense":
      "Learn Self-Defense",

    selfdefense:
      "Learn Self-Defense",

    competition:
      "Competition",

    fitness:
      "Fitness & Health",

    character:
      "Character & Discipline",

    discipline:
      "Character & Discipline",

    exploring:
      "Just Exploring",

    health:
      "Health",

    "weight-loss":
      "Weight Loss",

    weightloss:
      "Weight Loss"
  };

  return (
    labels[value] ||
    value ||
    "—"
  );
}

function labelForStartingPath(value = "") {
  const labels = {
    new:
      "New Athlete",

    assessment:
      "Placement Assessment"
  };

  return (
    labels[value] ||
    value ||
    "—"
  );
}

function labelForStatus(value = "") {
  const labels = {
    BUILDING:
      "Building",

    DRAFT:
      "Draft",

    REVIEW:
      "Needs Review",

    AWAITING_CLIENT_SIGNATURE:
      "Awaiting Client Signature",

    CLIENT_CHANGES_REQUESTED:
      "Client Changes Requested",

    CLIENT_SIGNED:
      "Client Signed",

    APPROVED:
      "Approved",

    LOCKED:
      "Locked",

    READY_FOR_CHECKOUT:
      "Checkout Ready",

    CHECKOUT_CREATED:
      "Checkout Created",
    PARTIALLY_PAID:
      "Seasonal Installments Pending",
    PAYMENT_FAILED:
      "Seasonal Payment Failed",

    PAYMENT_PENDING:
      "Payment Pending",

    PAID:
      "Paid",

    VOID:
      "Void"
  };

  return (
    labels[value] ||
    value ||
    "Unknown"
  );
}

/* ==================================================
   Review & Approve DOM
   ================================================== */

function ensureProposalQueue() {
  let queue =
    document.getElementById(
      "proposalQueue"
    );

  if (queue) {
    return queue;
  }

  queue =
    document.createElement(
      "section"
    );

  queue.id =
    "proposalQueue";

  queue.className =
    "proposal-queue";

  const existingContext =
    appointmentContext;

  if (
    existingContext &&
    existingContext.parentNode
  ) {
    existingContext.parentNode.insertBefore(
      queue,
      existingContext
    );
  } else {
    const main =
      document.querySelector("main") ||
      document.querySelector(".page") ||
      document.body;

    main.appendChild(
      queue
    );
  }

  return queue;
}

function proposalQueueStyles() {
  if (
    document.getElementById(
      "proposalQueueStyles"
    )
  ) {
    return;
  }

  const style =
    document.createElement(
      "style"
    );

  style.id =
    "proposalQueueStyles";

  style.textContent = `
    .proposal-queue{
      display:grid;
      gap:28px;
      margin-top:24px;
      color:var(--management-text);
    }

    .proposal-queue-header{
      display:flex;
      justify-content:space-between;
      gap:20px;
      align-items:flex-start;
      flex-wrap:wrap;
    }

    .proposal-queue-header h2{
      margin:0;
      color:var(--management-text);
    }

    .proposal-queue-header p{
      margin:6px 0 0;
      color:var(--management-muted);
      line-height:1.5;
    }

    .proposal-queue-counts{
      display:grid;
      grid-template-columns:
        repeat(4,minmax(118px,1fr));
      gap:10px;
      width:min(100%,620px);
    }

    .proposal-count{
      display:grid;
      gap:3px;
      min-height:66px;
      padding:11px 13px;
      border:1px solid var(--management-border);
      border-radius:12px;
      background:var(--management-surface);
      color:var(--management-text);
    }

    .proposal-count strong{
      font-size:1.22rem;
      line-height:1;
    }

    .proposal-count small{
      color:var(--management-muted);
      font-size:.68rem;
      font-weight:850;
      letter-spacing:.045em;
      line-height:1.25;
      text-transform:uppercase;
    }

    .proposal-count--attention{
      border-color:#dcc77f;
      background:var(--management-gold-soft);
    }

    .proposal-count--ready{
      border-color:#a9d0b7;
      background:var(--management-success-soft);
    }

    .proposal-group{
      display:grid;
      gap:14px;
      padding-top:4px;
    }

    .proposal-group.is-empty{
      gap:9px;
      opacity:.82;
    }

    .proposal-group.is-empty .proposal-empty{
      padding:10px 12px;
      border-style:solid;
      border-color:var(--management-border);
      background:transparent;
      font-size:.82rem;
    }

    .proposal-group[data-group="REVIEW_APPROVE"]:not(.is-empty){
      padding:16px;
      border:1px solid #dcc77f;
      border-radius:16px;
      background:var(--management-gold-soft);
    }

    .proposal-group[data-group="CHECKOUT_ENROLLMENT"]:not(.is-empty){
      padding:16px;
      border:1px solid var(--management-border);
      border-radius:16px;
      background:var(--management-surface-soft);
    }

    .proposal-group[data-group="CLOSED"]{
      padding:14px 16px;
      border:1px solid var(--management-border);
      border-radius:16px;
      background:var(--management-surface-soft);
    }

    .proposal-group[data-group="CLOSED"] > summary{
      cursor:pointer;
      list-style:none;
      align-items:center;
      border-bottom:0;
      padding-bottom:0;
    }

    .proposal-group[data-group="CLOSED"] > summary::-webkit-details-marker{
      display:none;
    }

    .proposal-group[data-group="CLOSED"] > summary::after{
      content:"Expand";
      font-size:.75rem;
      font-weight:800;
      color:var(--management-muted);
    }

    .proposal-group[data-group="CLOSED"][open] > summary::after{
      content:"Collapse";
    }

    .proposal-group[data-group="CLOSED"][open] > summary{
      padding-bottom:10px;
      margin-bottom:12px;
      border-bottom:1px solid var(--management-border);
    }

    .proposal-group[data-group="CLOSED"] > summary:focus-visible{
      outline:2px solid var(--management-gold);
      outline-offset:3px;
    }

    .proposal-group-head{
      display:flex;
      justify-content:space-between;
      gap:16px;
      align-items:end;
      padding-bottom:10px;
      border-bottom:
        1px solid var(--management-border);
    }

    .proposal-group-head h3{
      margin:0;
      color:var(--management-text);
      font-size:1.05rem;
    }

    .proposal-group-head span{
      display:block;
      margin-top:4px;
      color:var(--management-muted);
      font-size:.82rem;
      line-height:1.4;
    }

    .proposal-group-head > strong{
      color:var(--management-text);
      font-size:1rem;
    }

    .proposal-list{
      display:grid;
      gap:12px;
    }

    .proposal-card{
      display:grid;
      gap:16px;
      padding:18px;
      border:
        1px solid var(--management-border);
      border-radius:16px;
      background:var(--management-surface);
      color:var(--management-text);
      box-shadow:
        0 8px 22px rgba(40,32,15,.045);
    }

    .proposal-card-top{
      display:flex;
      justify-content:space-between;
      gap:14px;
      align-items:flex-start;
      flex-wrap:wrap;
    }

    .proposal-card-id{
      display:block;
      margin-bottom:5px;
      color:var(--management-muted);
      font-size:.74rem;
      font-weight:850;
      letter-spacing:.08em;
      text-transform:uppercase;
    }

    .proposal-card h4{
      margin:0;
      color:var(--management-text);
      font-size:1.15rem;
    }

    .proposal-status{
      display:inline-flex;
      align-items:center;
      min-height:30px;
      padding:6px 10px;
      border:1px solid var(--management-border-strong);
      border-radius:999px;
      background:var(--management-neutral-soft);
      color:var(--management-neutral);
      font-size:.72rem;
      font-weight:900;
      letter-spacing:.04em;
      text-transform:uppercase;
    }

    .proposal-card[data-status="PAID"]{
      border-color:#a9d0b7;
      box-shadow:
        0 10px 26px rgba(40,32,15,.07);
    }

    .proposal-card[data-status="PAID"]
      .proposal-status{
      border-color:#a9d0b7;
      background:var(--management-success-soft);
      color:var(--management-success);
    }

    .proposal-card[data-status="PAID"]
      .proposal-open-btn{
      min-height:46px;
      padding-inline:20px;
    }

    .proposal-card[data-status="APPROVED"]
      .proposal-status,
    .proposal-card[data-status="READY_FOR_CHECKOUT"]
      .proposal-status,
    .proposal-card[data-status="CHECKOUT_CREATED"]
      .proposal-status{
      border-color:#dcc77f;
      background:var(--management-gold-soft);
      color:#59440b;
    }

    .proposal-card[data-status="REVIEW"]
      .proposal-status{
      border-color:#dcc77f;
      background:#fff8df;
      color:var(--management-warning);
    }

    .proposal-card[data-status="LOCKED"]
      .proposal-status,
    .proposal-card[data-status="VOID"]
      .proposal-status{
      border-color:var(--management-border);
      background:var(--management-neutral-soft);
      color:var(--management-neutral);
    }

    .proposal-athletes{
      display:grid;
      gap:5px;
      padding:11px 12px;
      border-radius:11px;
      background:var(--management-surface-soft);
      color:var(--management-text);
      font-size:.88rem;
      line-height:1.45;
    }

    .proposal-stage-strip{
      display:grid;
      grid-template-columns:
        minmax(180px,.7fr)
        minmax(260px,1.3fr);
      gap:10px;
      padding:12px;
      border:1px solid var(--management-border-strong);
      border-radius:12px;
      background:var(--management-surface);
    }

    .proposal-stage-strip > div{
      min-width:0;
    }

    .proposal-stage-strip small{
      display:block;
      margin-bottom:5px;
      color:var(--management-muted);
      font-size:.68rem;
      font-weight:850;
      letter-spacing:.05em;
      text-transform:uppercase;
    }

    .proposal-stage-strip strong{
      display:block;
      color:var(--management-text);
      line-height:1.35;
      overflow-wrap:anywhere;
    }

    .proposal-card-grid{
      display:grid;
      grid-template-columns:
        repeat(4,minmax(0,1fr));
      gap:10px;
    }

    .proposal-card-grid div{
      min-width:0;
      padding:11px 12px;
      border:
        1px solid var(--management-border);
      border-radius:11px;
      background:var(--management-surface-soft);
    }

    .proposal-card-grid small{
      display:block;
      margin-bottom:5px;
      color:var(--management-muted);
      font-size:.68rem;
      font-weight:850;
      letter-spacing:.05em;
      text-transform:uppercase;
    }

    .proposal-card-grid strong{
      display:block;
      color:var(--management-text);
      line-height:1.35;
      overflow-wrap:anywhere;
    }

    .management-rules-panel{
      margin:0 0 24px;
      border:1px solid var(--management-border);
      border-radius:14px;
      background:var(--management-surface);
      overflow:hidden;
    }

    .management-rules-panel > summary{
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:12px;
      padding:15px 17px;
      cursor:pointer;
      font-weight:900;
      list-style:none;
    }

    .management-rules-panel > summary::-webkit-details-marker{
      display:none;
    }

    .management-rules-body{
      display:grid;
      grid-template-columns:repeat(2,minmax(0,1fr));
      gap:16px;
      padding:0 17px 17px;
      border-top:1px solid var(--management-border);
    }

    .management-rules-body .management-page-guide__section{
      padding-top:16px;
    }

    .management-rules-body ul{
      margin:8px 0 0;
      padding-left:20px;
    }

    .management-rules-body p{
      margin:8px 0 0;
      color:var(--management-muted);
      line-height:1.5;
    }

    .proposal-card-actions{
      display:flex;
      gap:10px;
      align-items:center;
      flex-wrap:wrap;
    }

    /* Compact proposal presentation; action bindings and status rules are unchanged. */
    .proposal-card{gap:10px;padding:14px}
    .proposal-card-id{margin:4px 0 0;overflow-wrap:anywhere}
    .proposal-stage-strip{padding:10px;gap:8px}
    .proposal-card-grid{gap:8px}
    .proposal-card-grid div{padding:8px 10px}
    .proposal-alternative{flex:1 1 100%;min-width:0;border:1px solid var(--management-border);border-radius:10px;padding:8px 11px;color:var(--management-text);background:var(--management-surface-soft)}
    .proposal-alternative > summary{cursor:pointer;font-weight:750;font-size:.83rem}
    .proposal-alternative[open] > summary{margin-bottom:8px}
    .proposal-alternative .proposal-open-btn{max-width:100%;white-space:normal;text-align:center}
    .proposal-alternative ul{margin:8px 0;padding-inline-start:20px}
    @media(max-width:640px){
      .proposal-card-actions > .proposal-open-btn{flex:1 1 100%;box-sizing:border-box}
      .proposal-card{padding:11px}
    }

    .proposal-delete-test-btn{
      margin-left:auto;
      border-color:var(--management-border-strong);
      background:transparent;
      color:var(--management-muted);
    }

    .proposal-delete-test-btn:hover,
    .proposal-delete-test-btn:focus-visible{
      border-color:var(--management-danger);
      background:var(--management-danger-soft);
      color:var(--management-danger);
    }

    .proposal-open-btn{
      display:inline-flex;
      align-items:center;
      justify-content:center;
      min-height:42px;
      padding:10px 15px;
      border:1px solid var(--management-gold);
      border-radius:10px;
      background:var(--management-gold);
      color:#172033;
      font-weight:850;
      font:inherit;
      cursor:pointer;
      text-decoration:none;
    }

    .proposal-open-btn:hover,
    .proposal-open-btn:focus-visible{
      border-color:#95620a;
      background:#95620a;
      color:#fffdf8;
    }

    .proposal-empty{
      padding:16px;
      border:
        1px dashed var(--management-border-strong);
      border-radius:14px;
      background:var(--management-surface-soft);
      color:var(--management-muted);
    }

    .proposal-error{
      padding:16px;
      border:1px solid #e2aaa6;
      border-radius:14px;
      background:var(--management-danger-soft);
      color:var(--management-danger);
    }

    @media(max-width:900px){
      .management-rules-body{
        grid-template-columns:1fr;
      }


      .proposal-stage-strip{
        grid-template-columns:1fr;
      }

      .proposal-queue-counts{
        width:100%;
        grid-template-columns:
          repeat(2,minmax(0,1fr));
      }

      .proposal-card-grid{
        grid-template-columns:
          repeat(2,minmax(0,1fr));
      }
    }

    @media(max-width:520px){
      .proposal-queue{
        gap:24px;
      }

      .proposal-queue-counts{
        grid-template-columns:
          repeat(2,minmax(0,1fr));
      }

      .proposal-count{
        min-height:48px;
        white-space:normal;
        text-align:center;
      }

      .proposal-card{
        padding:15px;
      }

      .proposal-card-grid{
        grid-template-columns:1fr;
      }

      .proposal-open-btn{
        width:100%;
      }
    }
  `;

  document.head.appendChild(
    style
  );
}

/* ==================================================
   Proposal Data Helpers
   ================================================== */

function getFamilyName(proposal) {
  return (
    proposal.prospect?.familyName ||
    proposal.prospect?.primaryContactName ||
    "Unnamed Family"
  );
}

function getCoachName(proposal) {
  return (
    proposal.coach?.name ||
    "—"
  );
}

function getMonthlyBalance(proposal) {
  const pricing =
    proposal.pricing || {};

  if (pricing.billingType === "seasonal_one_time") return 0;
  return Number(
    pricing.monthlyBalance ??
    pricing.monthlyTotal ??
    pricing.monthly ??
    0
  );
}

function getDueNow(proposal) {
  const pricing =
    proposal.pricing || {};

  if (pricing.billingType === "seasonal_one_time") {
    const ledger = Array.isArray(proposal.seasonalPaymentLedger)
      ? proposal.seasonalPaymentLedger
      : pricing.installments || [];
    const next = ledger.find((entry) => entry.status !== "paid");
    return Number(next?.amountCents || 0) / 100;
  }
  return Number(
    pricing.dueNow ??
    pricing.enrollmentBalance ??
    pricing.enrollmentTotal ??
    0
  );
}

function athleteSummaryHtml(
  proposal
) {
  const athletes =
    Array.isArray(
      proposal.athletes
    )
      ? proposal.athletes
      : [];

  if (!athletes.length) {
    return `
      <span>
        No athletes attached
      </span>
    `;
  }

  return athletes
    .map((athlete) => {
      const name =
        athlete.name ||
        "Athlete";

      const journey =
        labelForJourney(
          athlete.journey
        );

      const planLabels = {
        standard:
          "Combat",

        combo:
          "Combat + Fitness",

        fitness:
          "Everyday Fitness"
      };

      const plan =
        planLabels[
          athlete.plan
        ] ||
        athlete.plan ||
        "Membership";

      return `
        <span>
          <strong>${esc(name)}</strong>
          ·
          ${esc(journey)}
          ·
          ${esc(plan)}
        </span>
      `;
    })
    .join("");
}

function actionLabel(
  status
) {
  switch (status) {
    case "REVIEW":
      return "Issue Client Review";

    case "AWAITING_CLIENT_SIGNATURE":
      return "Reissue Client Review";

    case "CLIENT_CHANGES_REQUESTED":
      return "Return to Builder";

    case "CLIENT_SIGNED":
      return "Approve Proposal";

    case "BUILDING":
    case "DRAFT":
      return "Continue Draft";

    case "READY_FOR_CHECKOUT":
      return "Review & Confirm";

    case "CHECKOUT_CREATED":
      return "Resume Review / Payment";

    case "APPROVED":
      return "Open Approved Proposal";

    case "LOCKED":
      return "Open Locked Proposal";

    case "PAID":
      return "Continue to Enrollment";

    default:
      return "Open Proposal";
  }
}

function proposalAction(status = "") {
  return ({
    REVIEW: "issue-client-review",
    AWAITING_CLIENT_SIGNATURE: "issue-client-review",
    CLIENT_CHANGES_REQUESTED: "return-to-draft",
    CLIENT_SIGNED: "approve-proposal"
  })[status] || "";
}

function proposalActionHtml(status, id, proposal = {}) {
  if (status === "BUILDING" || status === "DRAFT") {
    return `<a class="proposal-open-btn" href="/connect/admissions/calculator/?proposalId=${encodeURIComponent(id)}">Continue Draft</a>`;
  }

  if (status === "PAID") {
    return `<a class="proposal-open-btn" href="/intake-management/?proposalId=${encodeURIComponent(id)}">Continue to Enrollment</a>`;
  }

  if (status === "REVIEW") {
    return `
      <button class="proposal-open-btn" type="button" data-proposal-action="open-client-review" data-proposal-id="${esc(id)}">Open In-Person Review</button>
      <button class="proposal-open-btn" type="button" data-proposal-action="email-client-review" data-proposal-id="${esc(id)}">Send Remote Review</button>
      <details class="proposal-alternative"><summary>Alternative delivery</summary><button class="proposal-open-btn" type="button" data-proposal-action="copy-client-review" data-proposal-id="${esc(id)}">Copy Secure Link — Alternative Delivery</button></details>
    `;
  }

  if (status === "AWAITING_CLIENT_SIGNATURE") {
    return `
      ${hasActiveMembershipChoice(proposal) ? `<button class="proposal-open-btn" type="button" data-proposal-action="record-membership-choice" data-proposal-id="${esc(id)}">Record Membership Choice</button>` : ""}
      <button class="proposal-open-btn" type="button" data-proposal-action="send-membership-options" data-proposal-id="${esc(id)}">
        ${hasActiveMembershipChoice(proposal) ? "Resend Membership Options" : "Send Membership Options"}
      </button>

      ${hasActiveMembershipChoice(proposal) ? "" : `
      <button class="proposal-open-btn" type="button" data-proposal-action="open-client-review" data-proposal-id="${esc(id)}">Open In-Person Review</button>
      <button class="proposal-open-btn" type="button" data-proposal-action="email-client-review" data-proposal-id="${esc(id)}">Send Remote Review</button>
      

      `}

      <details class="proposal-alternative"><summary>More options</summary>
      ${hasActiveMembershipChoice(proposal) ? "" : `<button class="proposal-open-btn" type="button" data-proposal-action="copy-client-review" data-proposal-id="${esc(id)}">Copy Secure Link — Alternative Delivery</button>`}
      <button class="proposal-open-btn" type="button" data-proposal-action="record-manual-signature" data-proposal-id="${esc(id)}">
        Record Manual Signature · Safeguard
      </button>
      </details>
    `;
  }

  if (
    status === "READY_FOR_CHECKOUT" ||
    status === "CHECKOUT_CREATED" ||
    status === "PARTIALLY_PAID" ||
    status === "PAYMENT_FAILED"
  ) {
    return `
      <button class="proposal-open-btn" type="button" data-proposal-action="preview-enrollment-verification" data-proposal-id="${esc(id)}">
        Open In-Person Approval
      </button>

      

      <button class="proposal-open-btn" type="button" data-proposal-action="email-enrollment-verification" data-proposal-id="${esc(id)}">
        Send Approval Email
      </button>

      

      <details class="proposal-action-note proposal-alternative"><summary>More options &amp; delivery guide</summary>
      <button class="proposal-open-btn" type="button" data-proposal-action="copy-enrollment-verification" data-proposal-id="${esc(id)}">
        Copy Alternative Secure Link
      </button>
      <button class="proposal-open-btn" type="button" data-proposal-action="correct-proposal" data-proposal-id="${esc(id)}">
        Management: Edit Proposal
      </button>
        <ul>
          <li><strong>In Person:</strong> Opens the secure Review & Confirm page for the guardian to approve with staff present.</li>
          <li><strong>Email:</strong> Sends the same secure Review & Confirm page to the guardian remotely.</li>
          <li><strong>Alternative Secure Link:</strong> Copies the secure link for a manual handoff.</li>
        </ul>
      </details>
    `;
  }

  const action = proposalAction(status);

  if (!action) {
    return `<span class="proposal-action-note">No action available for this status.</span>`;
  }

  return `<button class="proposal-open-btn" type="button" data-proposal-action="${esc(action)}" data-proposal-id="${esc(id)}">${esc(actionLabel(status))}</button>`;
}


/**
 * Preview is read-only: neither an enrollment token nor an email is issued
 * until the staff member explicitly selects Send Approval Email.
 * A courtesy note never changes the signed proposal or its payment route.
 */
async function previewEnrollmentApprovalEmail(selectedProposalId) {
  const snapshot = await getDoc(doc(db, "proposals", selectedProposalId));
  if (!snapshot.exists()) {
    throw new Error("This proposal is no longer available.");
  }
  const proposal = snapshot.data() || {};
  const prospect = proposal.prospect || {};
  const recipient = String(prospect.email || "").trim().toLowerCase();
  if (!recipient) {
    throw new Error("The proposal has no guardian email address.");
  }
  const recipientName = String(
    prospect.primaryContactName || prospect.familyName || "there"
  ).trim();
  const cashCheck = proposal.lockedSnapshot?.pricing?.paymentArrangement ===
    "prepaid_cash_check";
  const nextStep = cashCheck
    ? "After confirmation, Sandman Management verifies your existing cash/check payment. No new online payment is requested."
    : "After confirmation, continue to secure Stripe payment.";
  const subject = "Review & Confirm your Sandman Academy enrollment";

  const dialog = document.createElement("dialog");
  dialog.className = "proposal-approval-email-preview";
  dialog.setAttribute("aria-labelledby", "approvalEmailPreviewHeading");
  dialog.style.cssText =
    "width:min(92vw,660px);max-height:88vh;overflow:auto;padding:24px;border-radius:14px;border:1px solid #b7a680;color:#202020;background:#fff;box-shadow:0 20px 80px #0006;";
  dialog.innerHTML = [
    '<h2 id="approvalEmailPreviewHeading" style="margin:0 0 12px">Review approval email before sending</h2>',
    '<p style="margin:0 0 8px"><strong>To:</strong> <span data-email-to></span></p>',
    '<p style="margin:0 0 16px"><strong>Subject:</strong> <span data-email-subject></span></p>',
    '<p style="margin:0 0 8px"><strong>Locked payment route:</strong> <span data-email-route></span></p>',
    '<p style="margin:0 0 12px;font-size:.9em">The approved enrollment terms are inside the secure link. Only your optional courtesy note can be edited here.</p>',
    '<label for="approvalEmailPersonalNote" style="display:block;font-weight:700;margin-bottom:6px">Optional note to the family</label>',
    '<textarea id="approvalEmailPersonalNote" data-email-note maxlength="600" rows="4" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #aaa;border-radius:8px;resize:vertical" placeholder="Add a personal message (optional)"></textarea>',
    '<p style="font-size:.85em;margin:5px 0 12px"><span data-email-count>0</span>/600 characters. This cannot change billing or signed agreement terms.</p>',
    '<p style="font-weight:700;margin-bottom:6px">Email preview</p>',
    '<pre data-email-body style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:.9em;background:#f5f5f5;padding:14px;border-radius:8px"></pre>',
    '<p style="font-size:.85em">A unique secure Review & Confirm link is added only when you send. Cancel sends nothing.</p>',
    '<div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap">',
    '<button type="button" data-email-cancel style="padding:10px 16px">Cancel</button>',
    '<button type="button" data-email-send style="padding:10px 16px;font-weight:700">Send Approval Email</button>',
    '</div>'
  ].join("");
  dialog.querySelector("[data-email-to]").textContent = recipient;
  dialog.querySelector("[data-email-subject]").textContent = subject;
  dialog.querySelector("[data-email-route]").textContent = cashCheck
    ? "Existing Cash/Check Paid-in-Full — Management reconciliation; no online payment"
    : "Online payment according to the signed agreement";

  const noteInput = dialog.querySelector("[data-email-note]");
  const previewBody = dialog.querySelector("[data-email-body]");
  const counter = dialog.querySelector("[data-email-count]");
  const renderBody = () => {
    const note = noteInput.value.trim();
    counter.textContent = String(noteInput.value.length);
    previewBody.textContent = [
      "Hi " + recipientName + ",",
      "",
      "Your approved Sandman Academy proposal is ready for Review & Confirm.",
      "",
      "Please review and confirm the locked enrollment and billing details.",
      nextStep,
      ...(note ? ["", "Note from Sandman Academy:", note] : []),
      "",
      "[Secure Review & Confirm Enrollment link inserted when sent]",
      "",
      "Coach Sandoval",
      "Sandman Academy of Combat & Fitness™"
    ].join("\n");
  };
  noteInput.addEventListener("input", renderBody);
  renderBody();
  document.body.appendChild(dialog);

  return new Promise((resolve) => {
    let result = null;
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(result);
    }, { once: true });
    dialog.querySelector("[data-email-cancel]").addEventListener("click", () =>
      dialog.close("cancel")
    );
    dialog.querySelector("[data-email-send]").addEventListener("click", () => {
      result = { personalNote: noteInput.value.trim() };
      dialog.close("send");
    });
    dialog.showModal();
    noteInput.focus();
  });
}

async function runProposalAction(button) {
  const proposalId = String(button?.dataset.proposalId || "").trim();
  const action = String(button?.dataset.proposalAction || "").trim();

  if (!proposalId || !action) return;

  button.disabled = true;
  const originalText = button.textContent;
  button.textContent = "Working…";

  try {
    if (action === "correct-proposal") {
      const reason = window.prompt(
        "Why is this proposal being corrected?",
        "Correct billing before payment."
      );

      if (
        !String(reason || "").trim() ||
        String(reason).trim().length < 8
      ) {
        button.disabled = false;
        button.textContent = originalText;
        return;
      }

      await httpsCallable(
        functions,
        "returnProposalToDraft"
      )({
        proposalId,
        reason: String(reason).trim(),
      });

      window.location.assign(
        `/connect/admissions/calculator/?proposalId=${encodeURIComponent(proposalId)}`
      );
      return;
    }

    if (action === "record-membership-choice") {
      const selected = window.prompt("Which issued option did the family choose? Enter 1 (month-to-month) or 2 (12-month recurring):", "2");
      if (selected === null) { button.disabled = false; button.textContent = originalText; return; }
      const optionId = selected.trim() === "1" ? "month_to_month" : selected.trim() === "2" ? "twelve_month" : "";
      if (!optionId) throw new Error("Select issued Option 1 or Option 2.");
      const evidence = window.prompt("Evidence: source, date and family response (for audit):", "Family email reply on October 8, 2026: Option 2.");
      if (evidence === null) { button.disabled = false; button.textContent = originalText; return; }
      if (String(evidence).trim().length < 12) throw new Error("Evidence note is required.");
      const confirmed = window.confirm("Record the family's issued membership choice? This preserves the audit and does NOT sign, charge or activate the proposal.");
      if (!confirmed) { button.disabled = false; button.textContent = originalText; return; }
      await httpsCallable(functions, "recordProposalMembershipChoice")({ proposalId, optionId, evidence: evidence.trim() });
      await loadProposalQueue();
      return;
    }

    if (action === "send-membership-options") {
      const option1Monthly = Number(
        window.prompt(
          "Month-to-month monthly rate:",
          "100"
        )
      );

      const option1Due = Number(
        window.prompt(
          "Month-to-month due now:",
          "70"
        )
      );

      const option2Monthly = Number(
        window.prompt(
          "12-month recurring monthly rate:",
          "80"
        )
      );

      const option2Due = Number(
        window.prompt(
          "12-month recurring due now:",
          "30"
        )
      );

      if (
        ![option1Monthly, option1Due, option2Monthly, option2Due]
          .every((value) => Number.isFinite(value) && value >= 0)
      ) {
        throw new Error(
          "Enter valid membership amounts."
        );
      }

      await httpsCallable(
        functions,
        "configureProposalMembershipChoice"
      )({
        proposalId,
        option1: {
          title: "Month-to-Month",
          monthlyCents:
            Math.round(option1Monthly * 100),
          dueNowCents:
            Math.round(option1Due * 100),
          paymentMethodLabel:
            "Cash or check",
          note:
            "September and October were previously paid at $80 per month."
        },
        option2: {
          title:
            "12-Month Recurring Membership",
          monthlyCents:
            Math.round(option2Monthly * 100),
          dueNowCents:
            Math.round(option2Due * 100),
          paymentMethodLabel:
            "Recurring digital billing",
          note:
            "September and October are fully satisfied at the recurring rate."
        },
        contextNote:
          "September and October have already been recorded as paid. Annual enrollment remains due."
      });

      const response = await httpsCallable(
        functions,
        "issueProposalClientReview"
      )({
        proposalId,
        delivery: "email"
      });

      if (!response.data?.reviewPath) {
        throw new Error(
          "Membership choice review link was not returned."
        );
      }

      window.alert(
        "Membership options sent through Sandman."
      );

      await loadProposalQueue();
      return;
    }

    if (["open-client-review", "email-client-review", "copy-client-review"].includes(action)) {
      // Reissuing replaces the previous secure link. Warn before invalidating it.
      const currentStatus = String(button.closest(".proposal-card")?.dataset.status || "");
      if (currentStatus === "AWAITING_CLIENT_SIGNATURE" &&
          !window.confirm("Issue a new secure client-review link? The previous link will no longer work.")) {
        button.disabled = false;
        button.textContent = originalText;
        return;
      }
      // All delivery options issue the same secure family-review token.
      // Only the remote path requests email from the backend.
      const remote = action === "email-client-review";
      const response = await httpsCallable(
        functions,
        "issueProposalClientReview"
      )({ proposalId, ...(remote ? { delivery: "email" } : {}) });

      const reviewPath = String(response.data?.reviewPath || "").trim();
      if (!reviewPath) {
        throw new Error("Client review link was not returned.");
      }

      if (remote) {
        const recipient = String(response.data?.recipient || "").trim();
        window.alert(recipient
          ? `Client review sent to ${recipient}.`
          : "Client review sent by email.");
        await loadProposalQueue();
        return;
      }

      const reviewUrl = new URL(reviewPath, window.location.origin).href;

      if (action === "open-client-review") {
        window.location.assign(reviewUrl);
        return;
      }

      // Clipboard access is browser-dependent; preserve a copyable fallback.
      try {
        await navigator.clipboard.writeText(reviewUrl);
        window.alert("Secure client-review link copied. Share only with the intended family. Sending it by another channel is not recorded as an email delivery.");
      } catch {
        window.prompt("Copy the secure family-review link for alternative delivery:", reviewUrl);
      }
      await loadProposalQueue();
      return;
    }

    if (action === "record-manual-signature") {
      const signerName =
        window.prompt(
          "Name shown on the signed paper form:"
        );

      if (!String(signerName || "").trim()) {
        button.disabled = false;
        button.textContent = originalText;
        return;
      }

      const signerChoice =
        window.prompt(
          "Signer relationship: type P for Parent/Guardian or A for Adult Athlete.",
          "P"
        );

      if (signerChoice === null) {
        button.disabled = false;
        button.textContent = originalText;
        return;
      }

      const normalizedChoice =
        String(signerChoice)
          .trim()
          .toUpperCase();

      const signerRole =
        normalizedChoice === "A"
          ? "adult_athlete"
          : normalizedChoice === "P"
            ? "parent_guardian"
            : "";

      if (!signerRole) {
        throw new Error(
          "Use P for Parent/Guardian or A for Adult Athlete."
        );
      }

      const confirmed =
        window.confirm(
          "Safeguard only: confirm that a signed paper/manual proposal acceptance is on file. This records proposal acceptance and moves the case to Review & Confirm. It does not replace the family’s Review & Confirm step or payment."
        );

      if (!confirmed) {
        button.disabled = false;
        button.textContent = originalText;
        return;
      }

      const response =
        await httpsCallable(
          functions,
          "recordManualProposalSignature"
        )({
          proposalId,
          signerName:
            String(signerName).trim(),
          signerRole,
        });

      if (
        response.data?.status !==
        "READY_FOR_CHECKOUT"
      ) {
        throw new Error(
          "Checkout-ready status was not returned."
        );
      }

      await loadProposalQueue();
      return;
    }

    if (action === "return-to-draft") {
      await httpsCallable(
        functions,
        "returnProposalToDraft"
      )({ proposalId });

      window.location.assign(
        `/connect/admissions/calculator/?proposalId=${encodeURIComponent(proposalId)}`
      );
      return;
    }

    if (action === "approve-proposal") {
      const approval = await httpsCallable(
        functions,
        "approveProposal"
      )({ proposalId });

      if (approval.data?.status !== "READY_FOR_CHECKOUT") {
        throw new Error(
          "Review & Confirm status was not returned."
        );
      }

      await loadProposalQueue();
      return;
    }

    if (
      action === "preview-enrollment-verification" ||
      action === "copy-enrollment-verification" ||
      action === "email-enrollment-verification"
    ) {
      const delivery =
        action === "email-enrollment-verification"
          ? "email"
          : "local";

      // Read-only email preview and editable courtesy note. Cancel makes no
      // callable request, issues no link, and sends no email.
      let personalNote = "";
      if (delivery === "email") {
        const reviewed = await previewEnrollmentApprovalEmail(proposalId);
        if (!reviewed) {
          button.disabled = false;
          button.textContent = originalText;
          return;
        }
        personalNote = reviewed.personalNote;
      }

      const preparedToken =
        preparedEnrollmentTokens.get(
          proposalId
        ) || "";

      const response =
        await httpsCallable(
          functions,
          "issueProposalEnrollmentHandoff"
        )({
          proposalId,
          delivery,

          existingEnrollmentToken:
            delivery === "email"
              ? preparedToken
              : undefined,
          ...(delivery === "email" ? { personalNote } : {}),
        });

      const enrollmentPath =
        response.data?.enrollmentPath;

      if (!enrollmentPath) {
        throw new Error(
          "Review & Confirm link was not returned."
        );
      }

      const enrollmentUrl =
        new URL(
          enrollmentPath,
          window.location.origin
        ).href;

      const issuedToken =
        new URL(
          enrollmentUrl
        ).searchParams.get(
          "token"
        ) || "";

      if (issuedToken) {
        preparedEnrollmentTokens.set(
          proposalId,
          issuedToken
        );
      }

      if (
        action ===
        "preview-enrollment-verification"
      ) {
        window.open(
          enrollmentUrl,
          "_blank",
          "noopener"
        );

        button.disabled = false;
        button.textContent =
          originalText;

        return;
      }

      if (
        action ===
        "copy-enrollment-verification"
      ) {
        try {
          await navigator.clipboard.writeText(
            enrollmentUrl
          );

          window.alert(
            "Secure Review & Confirm link copied."
          );
        } catch {
          window.prompt(
            "Copy secure Review & Confirm link:",
            enrollmentUrl
          );
        }

        button.disabled = false;
        button.textContent =
          originalText;

        return;
      }

      window.alert(
        `Review & Confirm link sent to ${response.data?.recipient || "the family"}.`
      );

      await loadProposalQueue();
      return;
    }
  } catch (error) {
    console.error("[proposals] action failed:", error);
    window.alert(error?.message || "Unable to complete the proposal action.");
    button.disabled = false;
    button.textContent = originalText;
  }
}

function hasActiveMembershipChoice(
  proposal = {}
) {
  return (
    proposal.status ===
      "AWAITING_CLIENT_SIGNATURE" &&
    proposal
      .membershipChoiceRequest
      ?.active === true
  );
}

function proposalStageInfo(
  status = "",
  proposal = {}
) {
  if (
    hasActiveMembershipChoice(
      proposal
    )
  ) {
    return {
      stage:
        "Membership Choice",
      next:
        "Waiting for the family to choose a membership option."
    };
  }

  switch (status) {
    case "REVIEW":
      return { stage: "Client Review", next: "Issue the client review and await family response." };
    case "AWAITING_CLIENT_SIGNATURE":
      return { stage: "Client Review", next: "Family reviews and signs the proposal." };
    case "CLIENT_CHANGES_REQUESTED":
      return { stage: "Proposal Correction", next: "Return to Prospect Builder and correct the offer." };
    case "CLIENT_SIGNED":
      return { stage: "Management Approval", next:
        proposal.lockedSnapshot?.pricing?.paymentArrangement === "prepaid_cash_check"
          ? "Approve the accepted cash/check proposal for family Review & Confirm; no Stripe checkout."
          : "Approve the accepted proposal for checkout." };
    case "BUILDING":
    case "DRAFT":
      return { stage: "Proposal Builder", next: "Complete the proposal and issue it to the family." };
    case "READY_FOR_CHECKOUT":
    case "CHECKOUT_CREATED":
    case "PARTIALLY_PAID":
    case "PAYMENT_FAILED":
      return { stage: "Review & Confirm", next:
        proposal.lockedSnapshot?.pricing?.paymentArrangement === "prepaid_cash_check"
          ? "Family confirms the locked enrollment, then Management reconciles the existing cash/check payment. No Stripe checkout."
          : "Family confirms the locked enrollment, then continues to Stripe." };
    case "PAID":
      return { stage: "Management Enrollment", next: "Issue the secure Intake handoff." };
    default:
      return { stage: "Management Review", next: "Open the proposal and determine the next approved step." };
  }
}

const edgeCaseAudits = new Map();

function edgeCaseReviewHtml(proposal, id) {
  const payments = proposal.priorPayments;
  const status = String(proposal.status || "").trim().toUpperCase();
  const validId = /^P-\d{6}$/.test(id);
  const unsignedUncharged = !proposal.clientReview?.tokenHash &&
    !proposal.clientAcceptance && !proposal.lockedSnapshot &&
    !proposal.pendingCheckoutSessionId && !proposal.stripeCheckoutSessionId &&
    !proposal.stripeSubscriptionId && !proposal.stripePaymentIntentId &&
    !proposal.cashPrepayment;
  const historicalReceipts = Array.isArray(payments) && payments.length > 0 &&
    payments.some(payment => Number(payment?.enrollmentFeeAmountCents) > 0 &&
      Array.isArray(payment?.periods) && payment.periods.length > 0);
  const appointmentId = proposal.prospect?.appointmentId;
  // Conversion is not a ledger edit. Allow REVIEW to start the separately
  // verified handoff; the server checks the original certification in full.
  const conversionUrl = validId && appointmentId && historicalReceipts &&
    unsignedUncharged && ["DRAFT", "REVIEW"].includes(status) &&
    proposal.historicalCashDisposition?.status !== "recorded"
    ? "/connect/admissions/calculator/?" + new URLSearchParams({
        appointmentId, conversionSourceProposalId: id,
      }) : "";
  let blocked = "";
  if (!validId) {
    blocked = "Corrections require a valid proposal ID.";
  } else if (status !== "DRAFT" || !unsignedUncharged ||
      proposal.historicalCashDisposition?.status === "recorded") {
    blocked = "Corrections require an unsigned, uncharged Draft without a recorded cash disposition.";
  } else if (!Array.isArray(payments) || !payments.length) {
    blocked = "Corrections require an existing manually recorded Cash/Check receipt. Record verified payment history through the normal Cash/Check workflow first.";
  } else if (payments.length > 24 || payments.some(payment =>
    !["cash", "check"].includes(String(payment?.paymentMethod || "").trim().toLowerCase()) ||
    payment?.stripePaymentIntentId || payment?.stripeCheckoutSessionId || payment?.stripeChargeId
  )) {
    blocked = "Corrections require 1–24 existing manually recorded Cash/Check receipts.";
  }
  const auditId = edgeCaseAudits.get(id);
  const terms = (Array.isArray(proposal.athletes) ? proposal.athletes : [])
    .map(athlete => athlete?.billingTerm).filter(Boolean);
  const formatAmount = value => value == null ? "Unavailable" : money(value);
  const url = "/management/manual-edge-case-proposal/?" +
    new URLSearchParams({ proposalId: id, embedded: "1" });
  return `
    ${auditId ? `<p role="status">Edge Case adjustment saved. Audit reference: ${esc(auditId)}</p>` : ""}
    <details class="proposal-edge-case">
      <summary>Management Actions · Edge Case Review</summary>
      <p>Current proposal: ${esc([...new Set(terms)].join(", ") || "Agreement term unavailable")} ·
        ${esc(formatAmount(proposal.pricing?.monthlyBalance))} monthly ·
        ${esc(formatAmount(proposal.pricing?.enrollmentBase))} enrollment fee before credits</p>
      ${conversionUrl ? `<a class="proposal-open-btn" href="${esc(conversionUrl)}">Start Linked Paid-in-Full Agreement</a>` : ""}
      ${blocked ? `<p>${esc(blocked)}</p>` : `
        <iframe title="Edge Case Review for ${esc(id)}" data-edge-case-url="${esc(url)}"
          data-edge-case-proposal="${esc(id)}" style="width:100%;height:min(78vh,760px);border:0"></iframe>
      `}
    </details>
  `;
}

async function handleEdgeCaseSaved(event) {
  if (event.origin !== window.location.origin || event.data?.type !== "sandman:edge-case-saved") return;
  const { proposalId: savedId, auditId } = event.data;
  if (typeof auditId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(auditId)) return;

  const frame = Array.from(document.querySelectorAll("iframe[data-edge-case-proposal]"))
    .find(item => item.contentWindow === event.source && item.dataset.edgeCaseProposal === savedId);
  if (!frame || edgeCaseAudits.get(savedId) === auditId) return;
  edgeCaseAudits.set(savedId, auditId);
  await loadProposalQueue(savedId);
}

window.addEventListener("message", handleEdgeCaseSaved);

function proposalCardHtml(
  proposal,
  {
    canDeleteTestProposal = false
  } = {}
) {
  const id =
    proposal.proposalId ||
    proposal.id;

  const status =
    proposal.status ||
    "UNKNOWN";

  const familyName =
    getFamilyName(
      proposal
    );

  const coachName =
    getCoachName(
      proposal
    );

  const monthly =
    getMonthlyBalance(
      proposal
    );

  const dueNow =
    getDueNow(
      proposal
    );
  const historicalLedger = historicalPaymentSummary(proposal);

  const stageInfo =
    proposalStageInfo(
      status,
      proposal
    );

  const membershipChoiceActive =
    hasActiveMembershipChoice(
      proposal
    );

  const displayStatus =
    membershipChoiceActive
      ? "Membership Choice Pending"
      : labelForStatus(status);

  const membershipOptions =
    membershipChoiceActive &&
    Array.isArray(
      proposal
        .membershipChoiceRequest
        ?.options
    )
      ? proposal
          .membershipChoiceRequest
          .options
      : [];

  const option1 =
    membershipOptions[0] || null;

  const option2 =
    membershipOptions[1] || null;

  const updated =
    proposal.updatedAt ||
    proposal.createdAt;

  return `
    <article
      class="proposal-card"
      data-proposal-id="${esc(id)}"
      data-status="${esc(status)}"
      data-membership-choice-active="${hasActiveMembershipChoice(proposal) ? "true" : "false"}"
    >
      <div class="proposal-card-top">
        <div>
          <h4>
            ${esc(familyName)}
          </h4>
          <span class="proposal-card-id">
            ${esc(id)}
          </span>
        </div>

        <span class="proposal-status">
          ${esc(
            displayStatus
          )}
        </span>
      </div>

      <div class="proposal-athletes">
        ${athleteSummaryHtml(
          proposal
        )}
      </div>

      <div class="proposal-stage-strip">
        <div>
          <small>Current Stage</small>
          <strong>${esc(stageInfo.stage)}</strong>
        </div>
        <div>
          <small>Next Step</small>
          <strong>${esc(stageInfo.next)}</strong>
        </div>
      </div>

      <div class="proposal-card-grid">
        ${membershipChoiceActive
          ? `
            <div>
              <small>
                ${esc(
                  option1?.title ||
                  "Option 1"
                )}
              </small>

              <strong>
                ${option1
                  ? `${money(
                      Number(
                        option1.monthlyCents ||
                        0
                      ) / 100
                    )}/month · ${money(
                      Number(
                        option1.dueNowCents ||
                        0
                      ) / 100
                    )} due now`
                  : "Pending"
                }
              </strong>
            </div>

            <div>
              <small>
                ${esc(
                  option2?.title ||
                  "Option 2"
                )}
              </small>

              <strong>
                ${option2
                  ? `${money(
                      Number(
                        option2.monthlyCents ||
                        0
                      ) / 100
                    )}/month · ${money(
                      Number(
                        option2.dueNowCents ||
                        0
                      ) / 100
                    )} due now`
                  : "Pending"
                }
              </strong>
            </div>
          `
          : `
            <div>
              <small>
                ${proposal.pricing?.billingType === "seasonal_one_time" ? "Billing" : "Monthly"}
              </small>

              <strong>
                ${proposal.pricing?.billingType === "seasonal_one_time" ? "One-time installments" : money(monthly)}
              </strong>
            </div>

            <div>
              <small>
                ${historicalLedger ? "Original proposal amount (not reconciled)" : "Due Now"}
              </small>

              <strong>
                ${money(dueNow)}
              </strong>
            </div>
          `
        }

        ${historicalLedger ? `
        <div>
          <small>Historical payments received</small>
          <strong>${money(historicalLedger.totalReceivedCents / 100)}</strong>
        </div>
        <div>
          <small>Annual enrollment remaining (ledger)</small>
          <strong>${money(historicalLedger.enrollmentRemainingCents / 100)}</strong>
        </div>
        <div>
          <small>Reconciled checkout</small>
          <strong>Requires verified Review & Confirm terms</strong>
        </div>
        ` : ""}

        <div>
          <small>
            Coach
          </small>

          <strong>
            ${esc(coachName)}
          </strong>
        </div>

        <div>
          <small>
            Last Updated
          </small>

          <strong>
            ${esc(
              formatTimestamp(
                updated
              )
            )}
          </strong>
        </div>
      </div>

      <div class="proposal-card-actions">
        ${proposalActionHtml(
          status,
          id,
          proposal
        )}

        ${
          canDeleteTestProposal &&
          String(status || "").toUpperCase() !== "PAID"
            ? `
              <details class="proposal-alternative"><summary>Test record actions</summary>
              <button
                class="proposal-open-btn proposal-delete-test-btn"
                type="button"
                data-delete-test-proposal
                data-proposal-id="${esc(id)}"
                data-family-name="${esc(familyName)}"
              >
                Delete Test Proposal
              </button></details>
            `
            : ""
        }
      </div>
      ${edgeCaseReviewHtml(proposal, id)}
    </article>
  `;
}

/* ==================================================
   Review & Approve Grouping
   ================================================== */

const proposalGroups = [
  {
    key:
      "REVIEW_APPROVE",

    title:
      "Needs Action",

    description:
      "Family proposals waiting for review, changes, signature, or approval."
  },

  {
    key:
      "CHECKOUT_ENROLLMENT",

    title:
      "Checkout & Enrollment",

    description:
      "Approved checkout, payment, and paid-family enrollment handoff."
  },

  {
    key:
      "DRAFT",

    title:
      "Drafts",

    description:
      "Working proposals that have not yet been submitted."
  },

  {
    key:
      "CLOSED",

    title:
      "Closed",

    description:
      "Completed paid, void, and retired proposals retained for history."
  }
];

function proposalGroupKey(
  proposal
) {
  const status =
    proposal.status || "";

  if (["BUILDING", "DRAFT"].includes(status)) return "DRAFT";

  if ([
    "REVIEW",
    "AWAITING_CLIENT_SIGNATURE",
    "CLIENT_CHANGES_REQUESTED",
    "CLIENT_SIGNED"
  ].includes(status)) return "REVIEW_APPROVE";

  if (status === "PAID") return "CLOSED";

  if ([
    "READY_FOR_CHECKOUT",
    "CHECKOUT_CREATED",
    "PARTIALLY_PAID",
    "PAYMENT_FAILED"
  ].includes(status)) return "CHECKOUT_ENROLLMENT";

  return "CLOSED";
}

/* ==================================================
   Load Review & Approve
   ================================================== */

async function loadProposalQueue(selectedProposalId = proposalId) {
  proposalQueueStyles();

  const queue =
    ensureProposalQueue();

  queue.innerHTML = `
    <div class="proposal-queue-header">
      <div>
        <h2>
          Proposal Workflow
        </h2>

        <p>
          See what needs attention now and move each family
          to its next approved step.
        </p>
      </div>

      <div
        id="proposalQueueCounts"
        class="proposal-queue-counts"
      >
        Loading…
      </div>
    </div>

    <div id="proposalQueueBody">
      Loading proposals…
    </div>
  `;

  if (appointmentContext) {
    appointmentContext.hidden =
      true;
  }

  const context =
    await requireManagement();

  let proposalDocs = [];

  if (context.isSystemAdmin) {
    const snapshot =
      await getDocs(
        collection(
          db,
          "proposals"
        )
      );

    proposalDocs =
      snapshot.docs;
  } else {
    const locationIds =
      Array.isArray(
        context.scope?.locationIds
      )
        ? context.scope.locationIds
            .map((value) =>
              String(value || "").trim()
            )
            .filter(Boolean)
        : [];

    if (locationIds.length) {
      const chunks = [];

      for (
        let index = 0;
        index < locationIds.length;
        index += 10
      ) {
        chunks.push(
          locationIds.slice(
            index,
            index + 10
          )
        );
      }

      const snapshots =
        await Promise.all(
          chunks.map(
            (locationChunk) =>
              getDocs(
                query(
                  collection(
                    db,
                    "proposals"
                  ),
                  where(
                    "locationId",
                    "in",
                    locationChunk
                  )
                )
              )
          )
        );

      const byId =
        new Map();

      for (const snapshot of snapshots) {
        for (const proposalDoc of snapshot.docs) {
          byId.set(
            proposalDoc.id,
            proposalDoc
          );
        }
      }

      proposalDocs =
        Array.from(
          byId.values()
        );
    }
  }

  const proposals =
    proposalDocs
      .map((snapshotDoc) => ({
        id:
          snapshotDoc.id,

        ...snapshotDoc.data()
      }))
      .sort(
        (a, b) =>
          timestampToMillis(
            b.updatedAt ||
            b.createdAt
          ) -
          timestampToMillis(
            a.updatedAt ||
            a.createdAt
          )
      );

  const counts =
    {
      REVIEW_APPROVE: 0,
      DRAFT: 0,
      CHECKOUT_ENROLLMENT: 0,
      CLOSED: 0
    };

  proposals.forEach(
    (proposal) => {
      counts[
        proposalGroupKey(
          proposal
        )
      ] += 1;
    }
  );

  const countsEl =
    document.getElementById(
      "proposalQueueCounts"
    );

  if (countsEl) {
    countsEl.innerHTML = `
      <span class="proposal-count">
        <strong>${proposals.length - counts.CLOSED}</strong>
        <small>Active Records</small>
      </span>

      <span class="proposal-count proposal-count--attention">
        <strong>${counts.REVIEW_APPROVE}</strong>
        <small>Needs Review</small>
      </span>

      <span class="proposal-count">
        <strong>${counts.DRAFT}</strong>
        <small>Drafts</small>
      </span>

      <span class="proposal-count proposal-count--ready">
        <strong>${counts.CHECKOUT_ENROLLMENT}</strong>
        <small>Checkout Pending</small>
      </span>
    `;
  }

  const body =
    document.getElementById(
      "proposalQueueBody"
    );

  if (!body) {
    return;
  }

  if (!proposals.length) {
    body.innerHTML = `
      <div class="proposal-empty">
        No proposals have been created yet.
      </div>
    `;

    return;
  }

  body.innerHTML =
    proposalGroups
      .map((group) => {
        const records =
          proposals.filter(
            (proposal) =>
              proposalGroupKey(
                proposal
              ) === group.key
          );

        const isClosed = group.key === "CLOSED";
        const groupTag = isClosed ? "details" : "section";
        const headTag = isClosed ? "summary" : "div";

        return `
          <${groupTag}
            class="proposal-group${records.length ? "" : " is-empty"}"
            data-group="${esc(group.key)}"
          >
            <${headTag} class="proposal-group-head">
              <div>
                <h3>
                  ${esc(group.title)}
                </h3>

                <span>
                  ${esc(
                    group.description
                  )}
                </span>
              </div>

              <strong>
                ${records.length}
              </strong>
            </${headTag}>

            <div class="proposal-list">
              ${
                records.length
                  ? records
                      .map(
                        (proposal) =>
                          proposalCardHtml(
                            proposal,
                            {
                              canDeleteTestProposal:
                                context.isSystemAdmin
                            }
                          )
                      )
                      .join("")
                  : `
                    <div class="proposal-empty">
                      No proposals in this stage.
                    </div>
                  `
              }
            </div>
          </${groupTag}>
        `;
      })
      .join("");

  body.querySelectorAll("iframe[data-edge-case-url]").forEach(frame => {
    const details = frame.closest("details");
    details.addEventListener("toggle", () => {
      if (details.open && !frame.hasAttribute("src")) frame.src = frame.dataset.edgeCaseUrl;
    });
  });

  // Open the same proposal selected in Billing or Enrollment Flow.
  // This is navigation only; permissions and workflow actions remain unchanged.
  if (selectedProposalId) {
    const selectedCard = Array.from(body.querySelectorAll(".proposal-card"))
      .find(card => card.dataset.proposalId === selectedProposalId);
    if (selectedCard) {
      const group = selectedCard.closest("details.proposal-group");
      if (group) group.open = true;
      selectedCard.scrollIntoView({ block: "center" });
      selectedCard.setAttribute("tabindex", "-1");
      selectedCard.focus({ preventScroll: true });
    }
  }

  body.querySelectorAll("[data-proposal-action]")
    .forEach((button) => {
      button.addEventListener("click", () => runProposalAction(button));
    });

  body.querySelectorAll("[data-delete-test-proposal]")
    .forEach((button) => {
      button.addEventListener(
        "click",
        async () => {
          const proposalId =
            String(
              button.dataset.proposalId || ""
            ).trim();

          const familyName =
            String(
              button.dataset.familyName ||
              "Unnamed Family"
            ).trim();

          if (!proposalId) {
            return;
          }

          const confirmed =
            window.confirm(
              `Permanently delete this test proposal?\n\n${proposalId}\n${familyName}\n\nThis cannot be undone.`
            );

          if (!confirmed) {
            return;
          }

          button.disabled = true;

          const originalText =
            button.textContent;

          button.textContent =
            "Deleting…";

          try {
            await httpsCallable(
              functions,
              "deleteTestProposal"
            )({
              proposalId
            });

            await loadProposalQueue();
          } catch (error) {
            console.error(
              "[proposals] delete test proposal failed:",
              error
            );

            window.alert(
              error?.message ||
              "Unable to delete the proposal."
            );

            button.disabled = false;
            button.textContent =
              originalText;
          }
        }
      );
    });
}

/* ==================================================
   Appointment Handoff
   ================================================== */

function buildTalkingPoints(
  appointment
) {
  const athleteName =
    appointment.athleteName ||
    appointment.participantName ||
    "the athlete";

  const primaryGoal =
    labelForPrimaryGoal(
      appointment.primaryGoal
    );

  const programInterest =
    labelForProgram(
      appointment.programInterest
    );

  const recommendedJourney =
    labelForJourney(
      appointment.recommendedJourney
    );

  const recommendedDiscipline =
    appointment.recommendedDiscipline ||
    "No discipline selected yet";

  const startingPath =
    labelForStartingPath(
      appointment.recommendedStartingPath ||
      appointment.admissionsPath
    );

  const coachAssessment =
    appointment.coachAssessment ||
    "No coach assessment has been recorded yet.";

  const nextStep =
    appointment.enrollmentDecision ===
      "ready-to-enroll"
      ? "Work through program and billing options, select the best fit, and finalize the proposal."
      : appointment.enrollmentDecision ===
        "follow-up"
        ? "Prepare options for follow-up and address the family's remaining questions."
        : appointment.enrollmentDecision ===
          "undecided"
          ? "Clarify concerns and compare the most suitable program and billing options."
          : "Review the appointment outcome before advancing the proposal.";

  return `
    <div>
      <h3>
        Meeting Talking Points
      </h3>

      <p>
        <strong>
          Why they came in:
        </strong>

        ${esc(
          primaryGoal !== "—"
            ? primaryGoal
            : programInterest
        )}
      </p>

      <p>
        <strong>
          Current interest:
        </strong>

        ${esc(
          programInterest
        )}
      </p>

      <p>
        <strong>
          Coach recommendation:
        </strong>

        ${esc(
          recommendedJourney
        )}
        ·
        ${esc(
          recommendedDiscipline
        )}
      </p>

      <p>
        <strong>
          Starting path:
        </strong>

        ${esc(
          startingPath
        )}
      </p>

      <p>
        <strong>
          Coach observation:
        </strong>

        ${esc(
          coachAssessment
        )}
      </p>

      <p>
        <strong>
          Conversation focus:
        </strong>

        Help ${esc(
          athleteName
        )} and the family compare
        the available options and
        identify the best fit.
      </p>

      <p>
        <strong>
          Recommended next step:
        </strong>

        ${esc(
          nextStep
        )}
      </p>
    </div>
  `;
}

async function loadAppointmentContext() {
  if (!appointmentId) {
    return;
  }

  const queue =
    document.getElementById(
      "proposalQueue"
    );

  if (queue) {
    queue.hidden =
      true;
  }

  if (
    openProspectBuilderBtn
  ) {
    openProspectBuilderBtn.hidden = false;

    openProspectBuilderBtn.href =
      "/connect/admissions/calculator/" +
      `?appointmentId=${encodeURIComponent(
        appointmentId
      )}`;
  }

  const snapshot =
    await getDoc(
      doc(
        db,
        "admissions_appointments",
        appointmentId
      )
    );

  if (!snapshot.exists()) {
    throw new Error(
      "The appointment handoff could not be found."
    );
  }

  const appointment = {
    id:
      snapshot.id,

    ...snapshot.data()
  };

  const athleteName =
    appointment.athleteName ||
    appointment.participantName ||
    "—";

  const parentName =
    appointment.registrantRole ===
      "adult-athlete"
      ? "Adult athlete"
      : appointment.parentName ||
        "—";

  const programInterest =
    labelForProgram(
      appointment.programInterest
    );

  const recommendedJourney =
    labelForJourney(
      appointment.recommendedJourney
    );

  const recommendedDiscipline =
    displayValue(
      appointment.recommendedDiscipline
    );

  const startingPath =
    labelForStartingPath(
      appointment.recommendedStartingPath ||
      appointment.admissionsPath
    );

  const primaryGoal =
    labelForPrimaryGoal(
      appointment.primaryGoal
    );

  const appointmentLocation =
    labelForLocation(
      appointment.appointmentLocation ||
      appointment.preferredLocation
    );

  const coachName =
    displayValue(
      appointment.appointmentCoach
    );

  const appointmentDate =
    formatDate(
      appointment.appointmentDate
    );

  const coachAssessment =
    displayValue(
      appointment.coachAssessment
    );

  const appointmentNotes =
    displayValue(
      appointment.appointmentNotes
    );

  const leadNotes =
    displayValue(
      appointment.leadNotes
    );

  const hasPrivateNotes =
    Boolean(
      String(
        appointment.privateAdmissionsNotes ||
        ""
      ).trim()
    );

  if (
    appointmentContextDetails
  ) {
    appointmentContextDetails.innerHTML = `
      <div>
        <h3>
          Family and Athlete
        </h3>

        <p>
          <strong>
            Athlete:
          </strong>

          ${esc(
            athleteName
          )}
        </p>

        <p>
          <strong>
            Parent / Guardian:
          </strong>

          ${esc(
            parentName
          )}
        </p>

        <p>
          <strong>
            Age:
          </strong>

          ${esc(
            displayValue(
              appointment.athleteAge
            )
          )}
        </p>

        <p>
          <strong>
            Phone:
          </strong>

          ${esc(
            displayValue(
              appointment.phone
            )
          )}
        </p>

        <p>
          <strong>
            Email:
          </strong>

          ${esc(
            displayValue(
              appointment.email
            )
          )}
        </p>

        <p>
          <strong>
            Athlete T-Shirt Size:
          </strong>

          ${esc(
            displayValue(
              appointment.shirtSize
            )
          )}
        </p>
      </div>

      <div>
        <h3>
          Appointment Context
        </h3>

        <p>
          <strong>
            Program Interest:
          </strong>

          ${esc(
            programInterest
          )}
        </p>

        <p>
          <strong>
            Primary Goal:
          </strong>

          ${esc(
            primaryGoal
          )}
        </p>

        <p>
          <strong>
            Starting Path:
          </strong>

          ${esc(
            startingPath
          )}
        </p>

        <p>
          <strong>
            Academy:
          </strong>

          ${esc(
            appointmentLocation
          )}
        </p>

        <p>
          <strong>
            Appointment Date:
          </strong>

          ${esc(
            appointmentDate
          )}
        </p>

        <p>
          <strong>
            Coach:
          </strong>

          ${esc(
            coachName
          )}
        </p>
      </div>

      <div>
        <h3>
          Coach Recommendation
        </h3>

        <p>
          <strong>
            Recommended Journey:
          </strong>

          ${esc(
            recommendedJourney
          )}
        </p>

        <p>
          <strong>
            Recommended Discipline:
          </strong>

          ${esc(
            recommendedDiscipline
          )}
        </p>

        <p>
          <strong>
            Coach Assessment:
          </strong>

          ${esc(
            coachAssessment
          )}
        </p>

        <p>
          <strong>
            Appointment Notes:
          </strong>

          ${esc(
            appointmentNotes
          )}
        </p>

        <p>
          <strong>
            Original Family Notes:
          </strong>

          ${esc(
            leadNotes
          )}
        </p>

        <p>
          <strong>
            Private Admissions Notes:
          </strong>

          ${
            hasPrivateNotes
              ? "Available to authorized staff"
              : "None recorded"
          }
        </p>
      </div>

      ${buildTalkingPoints(
        appointment
      )}
    `;
  }

  if (
    appointmentContextStatus
  ) {
    appointmentContextStatus.textContent =
      `Appointment handoff loaded: ${appointment.id}`;
  }

  if (
    appointmentContext
  ) {
    appointmentContext.hidden =
      false;
  }
}

/* ==================================================
   Optional proposalId redirect
   ================================================== */

/* ==================================================
   Start
   ================================================== */

try {
  // Proposal work belongs to Management.
  // The shared guard also supplies location scope.
  await requireManagement();

  if (appointmentId) {
    await loadAppointmentContext();
  } else {
    await loadProposalQueue();
  }
} catch (error) {
  console.error(
    "[proposals] failed:",
    error
  );

  if (
    appointmentId
  ) {
    if (
      appointmentContextStatus
    ) {
      appointmentContextStatus.textContent =
        error?.message ||
        "Unable to load appointment context.";
    }

    if (
      appointmentContext
    ) {
      appointmentContext.hidden =
        false;
    }
  } else {
    proposalQueueStyles();

    const queue =
      ensureProposalQueue();

    queue.innerHTML = `
      <div class="proposal-error">
        <strong>
          Unable to load proposals.
        </strong>

        <p>
          ${esc(
            error?.message ||
            "Review & Approve could not be loaded."
          )}
        </p>
      </div>
    `;
  }
}
/* Review & Approve header alignment */
document.addEventListener("DOMContentLoaded", () => {
  const style = document.createElement("style");

  style.textContent = `
    .proposal-queue-header{
      display:grid !important;
      grid-template-columns:1fr !important;
      gap:16px !important;
      align-items:start !important;
    }

    .proposal-queue-counts{
      width:100% !important;
      display:grid !important;
      grid-template-columns:
        repeat(4,minmax(0,1fr)) !important;
      gap:10px !important;
    }

    .proposal-count{
      min-height:58px !important;
      display:flex !important;
      align-items:center !important;
      justify-content:center !important;
      text-align:center !important;
      border-radius:12px !important;
      background:var(--management-surface-soft) !important;
    }

    @media(max-width:700px){
      .proposal-queue-counts{
        grid-template-columns:
          repeat(2,minmax(0,1fr)) !important;
      }
    }
  `;

  document.head.appendChild(style);
});
