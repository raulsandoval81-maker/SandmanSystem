import {
  db,
  functions,
  httpsCallable,
  collection,
  getDocs,
  query,
  where
} from "/assets/js/firebase-init.js";

import {
  requireManagement,
  managementLoginUrl
} from "/management/shared/guards/management-guard.js";
import { paidInFullUiState } from "./paid-in-full-state.js";
import { lockedPrepaidMonths, prepaidCoverageDates } from "./prepaid-terms.js";
import { historicalPaymentSummary } from "/management/shared/services/historical-payment-summary.js";

const billingStatus =
  document.getElementById("billingStatus");

const billingQueue =
  document.getElementById("billingQueue");

const billingSearch =
  document.getElementById("billingSearch");

const refreshBilling =
  document.getElementById("refreshBilling");

const billingVisibleCount =
  document.getElementById(
    "billingVisibleCount"
  );

const countNeedsAction =
  document.getElementById(
    "countNeedsAction"
  );

const countWaiting =
  document.getElementById(
    "countWaiting"
  );

const countPaidReady =
  document.getElementById(
    "countPaidReady"
  );

const countClosed =
  document.getElementById(
    "countClosed"
  );

let managementContext = null;
let billingItems = [];
let activeView = "NEEDS_ACTION";

const recordPrepaidCashCall =
  httpsCallable(
    functions,
    "recordProposalPrepaidCash"
  );

const recordPriorPaymentCall =
  httpsCallable(
    functions,
    "recordProposalPriorPayment"
  );

const recordHistoricalCashDispositionCall =
  httpsCallable(functions, "recordHistoricalCashDisposition");
const executeHistoricalCashDispositionCall =
  httpsCallable(functions, "executeHistoricalCashDisposition");

const correctP000019HistoricalAllocationCall =
  httpsCallable(functions, "correctP000019HistoricalAllocation");

const createAutopaySetupCall =
  httpsCallable(
    functions,
    "createProposalAutopaySetup"
  );

const approveRenewalAutopayCall =
  httpsCallable(
    functions,
    "approveProposalRenewalAutopay"
  );

const clean = (value) =>
  String(value ?? "").trim();

const upper = (value) =>
  clean(value).toUpperCase();

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function priorPaymentFeeBalance(proposal) {
  const ledger = historicalPaymentSummary(proposal);
  if (ledger) return {
    feeCents: ledger.enrollmentFeeCents,
    paidCents: ledger.enrollmentPaidCents,
    remainingCents: ledger.enrollmentRemainingCents
  };
  // New proposals with no prior receipts still need a fee preview.
  if (Array.isArray(proposal?.priorPayments) && proposal.priorPayments.length) {
    return null; // malformed historic ledger: fail closed
  }
  const base = Number(proposal?.pricing?.enrollmentBase);
  if (!Number.isFinite(base) || base < 0) return null;
  const feeCents = Math.round(base * 100);
  return { feeCents, paidCents: 0, remainingCents: feeCents };
}

function refreshPriorPaymentFeePreview(dialog) {
  const target = dialog.querySelector("#priorPaymentFeePreview");
  const proposal = billingItems.find((item) =>
    item.proposalId === dialog.querySelector("#priorPaymentProposalId")?.value
  )?.proposal;
  const balance = priorPaymentFeeBalance(proposal);
  if (!target) return;
  if (!balance) {
    target.textContent = "Annual enrollment balance unavailable. Verify proposal pricing before recording.";
    return;
  }
  const amountText = dialog.querySelector("#priorPaymentAmount")?.value || "";
  const amount = amountText === "" ? NaN : Number(amountText);
  const full = dialog.querySelector("#priorPaymentEnrollmentFee")?.checked === true;
  const entered = dialog.querySelector("#priorPaymentEnrollmentAmount")?.value || "";
  const allocation = full ? balance.remainingCents : Math.round(Number(entered || 0) * 100);
  const valid = Number.isFinite(amount) && amount > 0 &&
    Number.isSafeInteger(allocation) && allocation >= 0 &&
    allocation <= Math.round(amount * 100) &&
    allocation <= balance.remainingCents;

  const rows = [
    ["Annual fee", balance.feeCents],
    ["Previously recorded", balance.paidCents],
    ["Currently owed", balance.remainingCents]
  ];
  if (valid) rows.push(["Applied from this payment", allocation]);
  target.innerHTML = `
    <strong class="billing-fee-preview-title">Annual Enrollment Fee Summary</strong>
    <ul class="billing-fee-preview-list">
      ${rows.map(([label, cents]) => `<li><span>${esc(label)}</span><strong>${esc(moneyFromCents(cents))}</strong></li>`).join("")}
    </ul>
    ${valid
      ? `<div class="billing-fee-preview-total">
           <strong>Remaining after payment</strong>
           <strong>${esc(moneyFromCents(balance.remainingCents - allocation))}</strong>
         </div>
         <small>After this UNRECORDED payment: preview only — payment has not been recorded.</small>`
      : `<small>Enter a valid payment and annual fee allocation to preview the remaining balance. No payment has been recorded.</small>`}
  `;
}

function setStatus(
  message = "",
  isError = false
) {
  billingStatus.textContent = message;

  billingStatus.classList.toggle(
    "is-error",
    isError
  );
}

function timestampMillis(value) {
  if (!value) return 0;

  if (
    typeof value?.toMillis === "function"
  ) {
    return value.toMillis();
  }

  const parsed =
    new Date(value).getTime();

  return Number.isFinite(parsed)
    ? parsed
    : 0;
}

function formatDate(value) {
  const millis =
    timestampMillis(value);

  if (!millis) return "—";

  return new Date(
    millis
  ).toLocaleString();
}

function moneyFromDollars(value) {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return "—";
  }

  return new Intl.NumberFormat(
    "en-US",
    {
      style: "currency",
      currency: "USD"
    }
  ).format(amount);
}

function moneyFromCents(value) {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return "—";
  }

  return moneyFromDollars(
    amount / 100
  );
}

function proposalName(proposal) {
  return (
    clean(
      proposal.prospect?.familyName
    ) ||
    clean(
      proposal.prospect
        ?.primaryContactName
    ) ||
    clean(
      proposal.athletes?.[0]?.name
    ) ||
    clean(proposal.proposalId) ||
    clean(proposal.id) ||
    "Proposal"
  );
}

function proposalAmount(proposal) {
  const candidates = [
    proposal.lockedSnapshot
      ?.pricing?.dueNow,

    proposal.pricing?.dueNow,

    proposal.pricing
      ?.dueAtEnrollment,

    proposal.dueNow,

    proposal.dueAtEnrollment,

    proposal.amountDue
  ];

  const found =
    candidates.find(
      (value) =>
        Number.isFinite(
          Number(value)
        )
    );

  return found === undefined
    ? "—"
    : moneyFromDollars(found);
}

function isClosedPass(message) {
  return [
    message.status,
    message.messageStatus,
    message.routingStage
  ].some(
    (value) =>
      upper(value) === "CLOSED"
  );
}

function classifyProposal(
  proposal,
  intake
) {
  const status =
    upper(proposal.status);

  if (
    ![
      "DRAFT",
      "AWAITING_CLIENT_SIGNATURE",
      "READY_FOR_CHECKOUT",
      "CHECKOUT_CREATED",
      "PAYMENT_PENDING",
      "CASH_PREPAID_AUTOPAY_REQUIRED",
      "PAID",
      "VOID"
    ].includes(status)
  ) {
    return null;
  }

  const billingFollowUpStatus =
    upper(
      proposal.billingFollowUpStatus
    );

  if (status === "DRAFT") {
    const priorPayments =
      Array.isArray(
        proposal.priorPayments
      )
        ? proposal.priorPayments
        : [];

    if (!priorPayments.length) {
      return null;
    }

    return {
      view: "NEEDS_ACTION",
      state: "Proposal Draft",
      next:
        "Historical payment recorded. Finish the membership option and proposal."
    };
  }

  if (
    status ===
    "AWAITING_CLIENT_SIGNATURE"
  ) {
    const membershipChoiceActive =
      proposal
        .membershipChoiceRequest
        ?.active === true;

    const priorPayments =
      Array.isArray(
        proposal.priorPayments
      )
        ? proposal.priorPayments
        : [];

    if (membershipChoiceActive) {
      return {
        view: "NEEDS_ACTION",
        state: "Membership Choice Pending",
        next: "Waiting for the family to choose a membership option."
      };
    }

    return {
      view: "NEEDS_ACTION",
      state: "Client Review",
      next:
        priorPayments.length > 0
          ? "Family review remains pending."
          : "Record prior payment if applicable; family review remains pending."
    };
  }

  if (
    billingFollowUpStatus ===
    "RENEWAL_AUTOPAY_APPROVAL_REQUIRED"
  ) {
    return {
      view: "NEEDS_ACTION",
      state: "Membership Paid in Full",
      next: "Approve the post-coverage renewal/autopay arrangement"
    };
  }

  if (
    billingFollowUpStatus ===
    "AUTOPAY_SETUP_REQUIRED"
  ) {
    return {
      view: "NEEDS_ACTION",
      state: "Cash Prepaid",
      next: "Set up Stripe autopay"
    };
  }

  if (status === "VOID") {
    return {
      view: "CLOSED",
      state: "Void",
      next: "No action"
    };
  }

  if (
    status === "READY_FOR_CHECKOUT"
  ) {
    if (upper(proposal.prepaidReconciliation?.status) === "AWAITING_FAMILY_CONFIRMATION") {
      return {
        view: "NEEDS_ACTION",
        state: "Paid in Full Review",
        next: proposal.enrollmentConfirmation?.termsConfirmed === true &&
          proposal.enrollmentConfirmation?.confirmedAt
          ? "Verify the deposited payment and record the exact reconciliation"
          : "Waiting for family Review & Confirm"
      };
    }
    return {
      view: "NEEDS_ACTION",
      state: "Review & Confirm Ready",
      next: "Complete Review & Confirm"
    };
  }

  if (
    status ===
    "CASH_PREPAID_AUTOPAY_REQUIRED"
  ) {
    return {
      view: "NEEDS_ACTION",
      state: "Cash Prepaid",
      next: "Set up Stripe autopay"
    };
  }

  if (
    status === "CHECKOUT_CREATED" ||
    status === "PAYMENT_PENDING"
  ) {
    return {
      view: "WAITING",
      state: "Payment Pending",
      next: "Waiting for payment"
    };
  }

  const intakeStatus =
    upper(intake?.status);

  if (
    status === "PAID" &&
    intakeStatus === "APPROVED"
  ) {
    return {
      view: "CLOSED",
      state: "Paid / Activated",
      next: "Complete"
    };
  }

  return {
    view: "PAID_READY",
    state: "Paid",
    next:
      intakeStatus === "SUBMITTED"
        ? "Review enrollment"
        : "Start enrollment"
  };
}

function classifyPass(message) {
  if (
    upper(message.topic) !==
    "REQUEST-PASS"
  ) {
    return null;
  }

  if (isClosedPass(message)) {
    return {
      view: "CLOSED",
      state: "Pass Closed",
      next: "Complete"
    };
  }

  const payment =
    upper(
      message.passPaymentStatus
    );

  const attended =
    Boolean(
      message.passAttendanceConfirmedAt
    );

  const verified =
    Boolean(
      clean(
        message.stripePaymentIntentId
      )
    );

  if (
    payment === "PAID" &&
    attended &&
    verified
  ) {
    return {
      view: "PAID_READY",
      state: "Paid / Verified",
      next: "Ready to close"
    };
  }

  if (
    [
      "FAILED",
      "CANCELED",
      "CANCELLED",
      "EXPIRED"
    ].includes(payment)
  ) {
    return {
      view: "NEEDS_ACTION",
      state: "Payment Problem",
      next: "Review payment"
    };
  }

  if (
    attended &&
    payment !== "PAID"
  ) {
    return {
      view: "NEEDS_ACTION",
      state: "Attendance Confirmed",
      next: "Collect payment"
    };
  }

  if (
    payment === "PENDING"
  ) {
    return {
      view: "WAITING",
      state: "Payment Pending",
      next: "Waiting for payment"
    };
  }

  if (
    payment === "PAID" &&
    !attended
  ) {
    return {
      view: "WAITING",
      state: "Paid",
      next: "Waiting for attendance"
    };
  }

  return {
    view: "WAITING",
    state: "Pass Requested",
    next: "Waiting for attendance"
  };
}

async function loadLocationCollection(
  name
) {
  if (
    managementContext.isSystemAdmin
  ) {
    const snapshot =
      await getDocs(
        collection(db, name)
      );

    return snapshot.docs.map(
      (record) => ({
        id: record.id,
        ...record.data()
      })
    );
  }

  const locationIds =
    managementContext.scope
      .locationIds || [];

  const records =
    new Map();

  for (
    let index = 0;
    index < locationIds.length;
    index += 10
  ) {
    const chunk =
      locationIds.slice(
        index,
        index + 10
      );

    const snapshot =
      await getDocs(
        query(
          collection(db, name),
          where(
            "locationId",
            "in",
            chunk
          )
        )
      );

    for (
      const record of snapshot.docs
    ) {
      records.set(
        record.id,
        {
          id: record.id,
          ...record.data()
        }
      );
    }
  }

  return [
    ...records.values()
  ];
}

async function loadPassMessages() {
  if (
    managementContext.isSystemAdmin
  ) {
    const snapshot =
      await getDocs(
        collection(
          db,
          "general_messages"
        )
      );

    return snapshot.docs
      .map(
        (record) => ({
          id: record.id,
          ...record.data()
        })
      )
      .filter(
        (message) =>
          upper(message.topic) ===
          "REQUEST-PASS"
      );
  }

  const locationIds =
    managementContext.scope
      .locationIds || [];

  const uid =
    managementContext.user.uid;

  const messages =
    new Map();

  for (
    let index = 0;
    index < locationIds.length;
    index += 10
  ) {
    const chunk =
      locationIds.slice(
        index,
        index + 10
      );

    const assigned =
      await getDocs(
        query(
          collection(
            db,
            "general_messages"
          ),
          where(
            "locationId",
            "in",
            chunk
          ),
          where(
            "assignedManagerUid",
            "==",
            uid
          )
        )
      );

    const pending =
      await getDocs(
        query(
          collection(
            db,
            "general_messages"
          ),
          where(
            "locationId",
            "in",
            chunk
          ),
          where(
            "assignedManagerUid",
            "==",
            null
          ),
          where(
            "assignmentStatus",
            "==",
            "PENDING_MANAGEMENT"
          )
        )
      );

    for (
      const snapshot of [
        assigned,
        pending
      ]
    ) {
      for (
        const record of snapshot.docs
      ) {
        const data =
          record.data();

        if (
          upper(data.topic) !==
          "REQUEST-PASS"
        ) {
          continue;
        }

        messages.set(
          record.id,
          {
            id: record.id,
            ...data
          }
        );
      }
    }
  }

  return [
    ...messages.values()
  ];
}

function buildProposalItems(
  proposals,
  intakes
) {
  const intakeByProposal =
    new Map();

  for (const intake of intakes) {
    const proposalId =
      clean(intake.proposalId);

    if (!proposalId) continue;

    const existing =
      intakeByProposal.get(
        proposalId
      );

    if (
      !existing ||
      timestampMillis(
        intake.updatedAt ||
        intake.createdAt
      ) >
      timestampMillis(
        existing.updatedAt ||
        existing.createdAt
      )
    ) {
      intakeByProposal.set(
        proposalId,
        intake
      );
    }
  }

  return proposals
    .map((proposal) => {
      const proposalId =
        clean(
          proposal.proposalId ||
          proposal.id
        );

      const intake =
        intakeByProposal.get(
          proposalId
        );

      const classification =
        classifyProposal(
          proposal,
          intake
        );

      if (!classification) {
        return null;
      }

      const prepaidMembershipAthletes =
        (Array.isArray(proposal.lockedSnapshot?.athletes)
          ? proposal.lockedSnapshot.athletes
          : [])
          .filter((athlete) => clean(athlete?.plan || "standard") !== "fitness");

      return {
        id:
          `proposal:${proposalId}`,

        source:
          "Proposal",

        name:
          proposalName(proposal),

        location:
          clean(
            proposal.locationName ||
            proposal.locationId
          ) || "—",

        amount:
          upper(proposal.status) === "DRAFT" &&
          Array.isArray(proposal.priorPayments) &&
          proposal.priorPayments.length > 0
            ? "Recalculate in Proposal"
            : proposal
            .membershipChoiceRequest
            ?.active === true
            ? "Pending Selection"
            : proposal.cashPrepayment?.amountCents
              ? moneyFromCents(
                  proposal.cashPrepayment
                    .amountCents
                )
              : proposalAmount(proposal),

        proposalId,
        proposal,

        priorPayments:
          Array.isArray(
            proposal.priorPayments
          )
            ? proposal.priorPayments
            : [],

        canRecordPriorPayment:
          [
            "DRAFT",
            "AWAITING_CLIENT_SIGNATURE"
          ].includes(
            upper(proposal.status)
          ),

        canRecordCashDisposition:
          upper(proposal.status) === "DRAFT" &&
          Array.isArray(proposal.priorPayments) &&
          proposal.priorPayments.some(payment => Number(payment.unappliedMembershipAmountCents) > 0) &&
          proposal.historicalCashDisposition?.status !== "recorded",


        canPreparePrepaidCash:
          proposal.lockedSnapshot?.pricing?.paymentArrangement !== "prepaid_stripe" &&
          upper(proposal.status) === "READY_FOR_CHECKOUT" &&
          upper(proposal.prepaidReconciliation?.status) !== "AWAITING_FAMILY_CONFIRMATION" &&
          !proposal.cashPrepayment &&
          prepaidMembershipAthletes.length > 0 &&
          prepaidMembershipAthletes
            .every((athlete) => clean(athlete?.billingTerm)) &&
          lockedPrepaidMonths(proposal) !== null,

        canRecordPrepaidCash:
          proposal.lockedSnapshot?.pricing?.paymentArrangement !== "prepaid_stripe" &&
          upper(proposal.status) === "READY_FOR_CHECKOUT" &&
          upper(proposal.prepaidReconciliation?.status) === "AWAITING_FAMILY_CONFIRMATION" &&
          proposal.enrollmentConfirmation?.termsConfirmed === true &&
          Boolean(proposal.enrollmentConfirmation?.confirmedAt),

        canSetupAutopay:
          paidInFullUiState(proposal).canSetupAutopay &&
          clean(
            proposal.paymentMethod
          ) === "cash_prepaid" &&
          !clean(
            proposal.stripeSubscriptionId
          ),

        canApproveRenewalAutopay:
          !proposal.prepaidPayment &&
          paidInFullUiState(proposal).canApproveRenewal &&
          !clean(proposal.stripeSubscriptionId),

        state:
          classification.state,

        next:
          classification.next,

        view:
          classification.view,

        updatedAt:
          proposal.paidAt ||
          intake?.approvedAt ||
          intake?.updatedAt ||
          proposal.updatedAt ||
          proposal.createdAt,

        actionLabel:
          classification.view ===
            "PAID_READY"
            ? "Enrollment"
            : "Proposal",

        href:
          classification.view ===
            "PAID_READY"
            ? `/intake-management/?proposalId=${encodeURIComponent(proposalId)}`
            : `/connect/proposals/?proposalId=${encodeURIComponent(proposalId)}`
      };
    })
    .filter(Boolean);
}

function buildPassItems(messages) {
  return messages
    .map((message) => {
      const classification =
        classifyPass(message);

      if (!classification) {
        return null;
      }

      const name =
        clean(message.contactName) ||
        clean(message.parentName) ||
        clean(message.athleteName) ||
        clean(message.email) ||
        "Pass Request";

      return {
        id:
          `pass:${message.id}`,

        source:
          "Day Pass",

        name,

        location:
          clean(
            message.locationName ||
            message.locationId
          ) || "—",

        amount:
          Number.isFinite(
            Number(
              message.passAmountCents
            )
          )
            ? moneyFromCents(
                message.passAmountCents
              )
            : "—",

        state:
          classification.state,

        next:
          classification.next,

        view:
          classification.view,

        updatedAt:
          message.closedAt ||
          message.passPaidAt ||
          message.passAttendanceConfirmedAt ||
          message.updatedAt ||
          message.createdAt,

        actionLabel:
          "Inbox",

        href:
          "/management/inbox/"
      };
    })
    .filter(Boolean);
}

function updateCounts() {
  const count =
    (view) =>
      billingItems.filter(
        (item) =>
          item.view === view
      ).length;

  countNeedsAction.textContent =
    count("NEEDS_ACTION");

  countWaiting.textContent =
    count("WAITING");

  countPaidReady.textContent =
    count("PAID_READY");

  countClosed.textContent =
    count("CLOSED");
}

function visibleItems() {
  const search =
    clean(
      billingSearch.value
    ).toLowerCase();

  return billingItems
    .filter(
      (item) =>
        item.view === activeView
    )
    .filter((item) => {
      if (!search) {
        return true;
      }

      return [
        item.proposalId,
        item.name,
        item.source,
        item.location,
        item.amount,
        item.state,
        item.next
      ]
        .join(" ")
        .toLowerCase()
        .includes(search);
    })
    .sort(
      (a, b) =>
        timestampMillis(
          b.updatedAt
        ) -
        timestampMillis(
          a.updatedAt
        )
    );
}


function formatPriorPaymentPeriod(value = "") {
  const match =
    clean(value).match(
      /^(\d{4})-(\d{2})$/
    );

  if (!match) {
    return value || "—";
  }

  const date =
    new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      1
    );

  return date.toLocaleDateString(
    [],
    {
      month: "long",
      year: "numeric"
    }
  );
}

function priorPaymentSummaryHtml(item) {
  const payments =
    Array.isArray(item.priorPayments)
      ? item.priorPayments
      : [];

  if (!payments.length) {
    return "";
  }

  return `
    <div class="billing-prior-payments">
      <small>Prior payments recorded</small>

      <div class="billing-prior-payment-list">
        ${payments
          .map((payment) => {
            const periods =
              Array.isArray(payment.periods)
                ? payment.periods
                : [];
            const requestedPeriods = Array.isArray(payment.requestedPeriods)
              ? payment.requestedPeriods
              : periods;

            const first =
              requestedPeriods[0] || "";

            const last =
              requestedPeriods[
                requestedPeriods.length - 1
              ] || first;

            const periodLabel =
              first && last && first !== last
                ? `${formatPriorPaymentPeriod(first)} – ${formatPriorPaymentPeriod(last)}`
                : formatPriorPaymentPeriod(first);

            const method =
              clean(payment.paymentMethod)
                .toLowerCase() === "check"
                ? "Check"
                : "Cash";

            const amount =
              moneyFromCents(
                payment.amountCents
              );

            const hasAllocation =
              Number.isInteger(Number(payment.enrollmentFeeAmountCents));
            const enrollment = hasAllocation
              ? `${moneyFromCents(payment.enrollmentFeeAmountCents)} to annual enrollment · ${moneyFromCents(payment.membershipAmountCents)} to membership`
              : payment.enrollmentFeeIncluded
                ? "Annual enrollment fully included"
                : "Enrollment not included";
            const partialMembership = Array.isArray(payment.membershipPeriodAllocations)
              ? payment.membershipPeriodAllocations
                .filter((entry) => entry.fullyPaid !== true && Number(entry.paidCents) > 0)
                .map((entry) => `${formatPriorPaymentPeriod(entry.period)} partial ${moneyFromCents(entry.totalPaidCents)} of ${moneyFromCents(entry.requiredCents)}`)
                .join(" · ")
              : "";

            return `
              <div class="billing-prior-payment-item">
                <strong>
                  ${esc(periodLabel)} ·
                  ${esc(method)} ·
                  ${esc(amount)}
                </strong>

                <span>
                  ${esc(enrollment)}
                </span>
                ${partialMembership ? `<span>${esc(partialMembership)}</span>` : ""}
              </div>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function historicalCashReviewMessage(review, plan) {
  if (!review || typeof review !== "object") {
    return "Prior payment recorded. Proposal stage was not changed.";
  }
  const fullyPaid = Array.isArray(review.fullyPaidPeriods)
    ? review.fullyPaidPeriods.map(formatPriorPaymentPeriod).join(", ")
    : "";
  const partial = Array.isArray(review.partiallyPaidPeriods)
    ? review.partiallyPaidPeriods.map(formatPriorPaymentPeriod).join(", ")
    : "";
  const problems = Array.isArray(review.issues) ? review.issues : [];
  const lines = [
    "Prior payment recorded. Proposal stage was not changed.",
    fullyPaid ? `Paid months: ${fullyPaid}.` : "No fully paid months confirmed.",
    partial ? `Partially paid months: ${partial}.` : "",
    `Annual enrollment still due: ${moneyFromCents(review.enrollmentRemainingCents)}.`,
    `Unapplied membership cash: ${moneyFromCents(review.unappliedMembershipCents)}.`,
    problems.length ? `Review required: ${problems.join(" ")}` : "",
    plan?.chargeDate
      ? `Proposed Stripe date: ${plan.chargeDate}. Membership for that month already paid: ${moneyFromCents(plan.periodAlreadyPaidCents)}. Remaining before credit decision: ${moneyFromCents(plan.periodOutstandingCents)}. Combined with unpaid enrollment: ${moneyFromCents(plan.totalOutstandingBeforeUnappliedDecisionCents)}.`
      : "No validated next Stripe date is available from proposal pricing.",
    Array.isArray(plan?.blockers) && plan.blockers.length
      ? `Checkout blockers: ${plan.blockers.join(" ")}`
      : "",
    "Historical cash does not authorize Stripe checkout. Management reconciliation and client Review & Confirm are still required."
  ];
  return lines.filter(Boolean).join(" ");
}

function paidInFullSummaryHtml(item) {
  const payment = item.proposal?.cashPrepayment || item.proposal?.prepaidPayment;
  const uiState = paidInFullUiState(item.proposal);
  if (!uiState.isPaidInFull) return "";
  const feeBalance = uiState.feeOutstandingCents;
  return `
    <div class="billing-prior-payments">
      <small>Membership Paid in Full</small>
      <div class="billing-prior-payment-list">
        <div class="billing-prior-payment-item">
          <strong>${esc(moneyFromCents(payment.membershipAmountCents))} membership · ${esc(clean(payment.paymentMethod).toUpperCase())}</strong>
          <span>Received ${esc(formatDate(payment.paymentDate))} · paid through ${esc(formatDate(payment.membershipPaidThroughDate))}</span>
          <span>Annual enrollment fee outstanding: ${esc(moneyFromCents(feeBalance))}</span>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const items =
    visibleItems();

  billingVisibleCount.textContent =
    `${items.length} ${
      items.length === 1
        ? "record"
        : "records"
    }`;

  if (!items.length) {
    billingQueue.innerHTML = `
      <div class="billing-empty">
        No billing records in this view.
      </div>
    `;

    return;
  }

  billingQueue.innerHTML =
    items
      .map(
        (item) => `
          <article class="billing-row">

            <div class="billing-person">
              <span class="billing-type">
                ${esc(item.source)}
              </span>

              <strong>
                ${esc(item.name)}
              </strong>

              <small>
                ${esc(item.location)}
              </small>
            </div>

            <div class="billing-cell">
              <small>Amount</small>
              <strong>
                ${esc(item.amount)}
              </strong>
            </div>

            <div class="billing-cell">
              <small>Status</small>
              <strong class="billing-state">
                ${esc(item.state)}
              </strong>
            </div>

            <div class="billing-cell">
              <small>Next</small>
              <strong>
                ${esc(item.next)}
              </strong>
            </div>

            <div class="billing-cell">
              <small>Updated</small>
              <strong>
                ${esc(
                  formatDate(
                    item.updatedAt
                  )
                )}
              </strong>
            </div>

            ${priorPaymentSummaryHtml(item)}
            ${item.priorPayments.length && priorPaymentFeeBalance(item.proposal)
              ? `<div class="billing-prior-payments"><small>Annual enrollment balance</small>
                 <strong>${esc(moneyFromCents(priorPaymentFeeBalance(item.proposal).remainingCents))} still owed</strong></div>`
              : ""}
            ${paidInFullSummaryHtml(item)}

            <div class="billing-actions">
              ${item.proposalId === "P-000019" &&
                upper(item.proposal?.status) === "DRAFT" &&
                item.priorPayments.length === 2 &&
                !item.proposal?.historicalPaymentCorrection
                ? `<button class="billing-action" type="button"
                     data-correct-p000019="P-000019">
                     Correct existing September/October allocations
                   </button>`
                : ""}
              ${item.canRecordPriorPayment
                ? `
                  <button
                    class="billing-action billing-prior-payment-action"
                    type="button"
                    data-prior-payment-proposal-id="${esc(item.proposalId)}"
                    data-prior-payment-name="${esc(item.name)}"
                  >
                    Record prior payment
                  </button>
                `
                : ""
              }

              ${item.canRecordCashDisposition
                ? `
                  <button class="billing-action" type="button"
                    data-cash-disposition-proposal-id="${esc(item.proposalId)}"
                    data-cash-disposition-name="${esc(item.name)}">
                    Review unapplied cash
                  </button>
                `
                : ""
              }

              ${item.canRecordPrepaidCash
                ? `
                  <button
                    class="billing-action billing-cash-action"
                    type="button"
                    data-cash-proposal-id="${esc(item.proposalId)}"
                    data-cash-name="${esc(item.name)}"
                  >
                    Record Paid in Full
                  </button>
                `
                : ""
              }

              ${item.canPreparePrepaidCash
                ? `
                  <button
                    class="billing-action billing-cash-action"
                    type="button"
                    data-prepare-prepaid-proposal-id="${esc(item.proposalId)}"
                  >
                    Prepare Paid in Full Review
                  </button>
                `
                : ""
              }

              ${item.proposal?.paymentMethod === "cash_prepaid" &&
                upper(item.proposal?.status) === "PAID"
                ? `
                  <a class="billing-action"
                    href="/intake-management/?proposalId=${encodeURIComponent(item.proposalId)}">
                    2C — Send Receipt + Intake Email →
                  </a>
                `
                : ""
              }

              ${item.canSetupAutopay
                ? `
                  <button
                    class="billing-action billing-autopay-action"
                    type="button"
                    data-autopay-proposal-id="${esc(item.proposalId)}"
                  >
                    Create autopay setup link
                  </button>
                `
                : ""
              }

              ${item.canApproveRenewalAutopay
                ? `
                  <button
                    class="billing-action billing-autopay-action"
                    type="button"
                    data-approve-renewal-proposal-id="${esc(item.proposalId)}"
                  >
                    Approve renewal autopay
                  </button>
                `
                : ""
              }

              <a
                class="billing-action"
                href="${esc(item.href)}"
              >
                ${esc(item.actionLabel)} →
              </a>
            </div>

          </article>
        `
      )
      .join("");
}


function priorPaymentPeriods(
  startValue,
  endValue
) {
  const matchStart =
    clean(startValue).match(
      /^(\d{4})-(\d{2})$/
    );

  const matchEnd =
    clean(endValue).match(
      /^(\d{4})-(\d{2})$/
    );

  if (!matchStart || !matchEnd) {
    return [];
  }

  const start =
    new Date(
      Number(matchStart[1]),
      Number(matchStart[2]) - 1,
      1
    );

  const end =
    new Date(
      Number(matchEnd[1]),
      Number(matchEnd[2]) - 1,
      1
    );

  if (
    end.getTime() <
    start.getTime()
  ) {
    return [];
  }

  const periods = [];
  const cursor =
    new Date(start);

  while (
    cursor.getTime() <=
    end.getTime() &&
    periods.length < 12
  ) {
    periods.push(
      `${cursor.getFullYear()}-${String(
        cursor.getMonth() + 1
      ).padStart(2, "0")}`
    );

    cursor.setMonth(
      cursor.getMonth() + 1
    );
  }

  return periods;
}

function ensurePriorPaymentDialog() {
  let dialog =
    document.getElementById(
      "priorPaymentDialog"
    );

  if (dialog) return dialog;

  dialog =
    document.createElement(
      "dialog"
    );

  dialog.id =
    "priorPaymentDialog";

  dialog.className =
    "billing-cash-dialog";

  dialog.innerHTML = `
    <form
      id="priorPaymentForm"
      class="billing-cash-form"
      method="dialog"
    >
      <div class="billing-cash-head">
        <div>
          <p class="eyebrow">
            Management · Billing
          </p>
          <h2>
            Record prior payment
          </h2>
          <p id="priorPaymentFamily"></p>
        </div>

        <button
          class="billing-cash-close"
          type="button"
          aria-label="Close"
        >
          ×
        </button>
      </div>

      <input
        id="priorPaymentProposalId"
        type="hidden"
      >

      <div class="billing-cash-grid">
        <label>
          <span>Amount received</span>
          <input
            id="priorPaymentAmount"
            type="number"
            min="0.01"
            step="0.01"
            inputmode="decimal"
            required
          >
        </label>

        <label>
          <span>Payment method</span>
          <select id="priorPaymentMethod">
            <option value="cash">Cash</option>
            <option value="check">Check</option>
          </select>
        </label>

        <label>
          <span>First month covered</span>
          <input
            id="priorPaymentStartMonth"
            type="month"
            required
          >
        </label>

        <label>
          <span>Last month covered</span>
          <input
            id="priorPaymentEndMonth"
            type="month"
            required
          >
        </label>

        <label class="billing-cash-check">
          <input
            id="priorPaymentEnrollmentFee"
            type="checkbox"
          >
          <span>
            Entire remaining annual enrollment fee was included
          </span>
        </label>

        <label>
          <span>Annual enrollment fee portion</span>
          <input
            id="priorPaymentEnrollmentAmount"
            type="number"
            min="0"
            step="0.01"
            inputmode="decimal"
            placeholder="0.00"
          >
        </label>
      </div>

      <div id="priorPaymentFeePreview" class="billing-cash-warning billing-fee-preview" role="status" aria-live="polite"></div>

      <label class="billing-cash-note">
        <span>Management note</span>
        <textarea
          id="priorPaymentNote"
          rows="3"
          placeholder="Example: September and October dues paid before digital billing transition."
        ></textarea>
      </label>

      <p class="billing-cash-warning">
        This creates a billing audit record only. It does not mark the proposal paid, change the proposal stage, or replace Review &amp; Confirm.
      </p>

      <div class="billing-cash-footer">
        <button
          class="button button-secondary"
          type="button"
          data-prior-payment-cancel
        >
          Cancel
        </button>

        <button
          id="priorPaymentSubmit"
          class="button"
          type="submit"
        >
          Record payment
        </button>
      </div>

      <p
        id="priorPaymentStatus"
        class="billing-status"
        aria-live="polite"
      ></p>
    </form>
  `;

  document.body.appendChild(
    dialog
  );

  const close = () => {
    dialog.close();
  };

  dialog
    .querySelector(
      ".billing-cash-close"
    )
    ?.addEventListener(
      "click",
      close
    );

  dialog
    .querySelector(
      "[data-prior-payment-cancel]"
    )
    ?.addEventListener(
      "click",
      close
    );

  dialog
    .querySelector("#priorPaymentEnrollmentFee")
    ?.addEventListener("change", (event) => {
      const amount = dialog.querySelector("#priorPaymentEnrollmentAmount");
      if (!amount) return;
      amount.disabled = event.target.checked === true;
      if (event.target.checked === true) amount.value = "";
    });
  for (const id of ["priorPaymentAmount", "priorPaymentEnrollmentAmount", "priorPaymentEnrollmentFee"]) {
    dialog.querySelector("#" + id)?.addEventListener("input", () => refreshPriorPaymentFeePreview(dialog));
    dialog.querySelector("#" + id)?.addEventListener("change", () => refreshPriorPaymentFeePreview(dialog));
  }

  dialog
    .querySelector(
      "#priorPaymentForm"
    )
    ?.addEventListener(
      "submit",
      async (event) => {
        event.preventDefault();

        const status =
          document.getElementById(
            "priorPaymentStatus"
          );

        const submit =
          document.getElementById(
            "priorPaymentSubmit"
          );

        const proposalId =
          clean(
            document.getElementById(
              "priorPaymentProposalId"
            )?.value
          );

        const amount =
          Number(
            document.getElementById(
              "priorPaymentAmount"
            )?.value
          );

        const paymentMethod =
          clean(
            document.getElementById(
              "priorPaymentMethod"
            )?.value
          );

        const periods =
          priorPaymentPeriods(
            document.getElementById(
              "priorPaymentStartMonth"
            )?.value,
            document.getElementById(
              "priorPaymentEndMonth"
            )?.value
          );

        const enrollmentFeeIncluded =
          document.getElementById(
            "priorPaymentEnrollmentFee"
          )?.checked === true;

        const enrollmentFeeAmount = Number(
          document.getElementById("priorPaymentEnrollmentAmount")?.value || 0
        );

        const note =
          clean(
            document.getElementById(
              "priorPaymentNote"
            )?.value
          );

        if (
          !proposalId ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          !periods.length
        ) {
          if (status) {
            status.textContent =
              "Complete the amount and month range.";
          }
          return;
        }

        if (submit) {
          submit.disabled = true;
          submit.textContent =
            "Recording…";
        }

        if (status) {
          status.textContent =
            "Recording prior payment…";
        }

        let paymentRecorded = false;
        try {
          const recorded = await recordPriorPaymentCall({
            proposalId,
            amountCents:
              Math.round(amount * 100),
            paymentMethod,
            periods,
            enrollmentFeeIncluded,
            enrollmentFeeAmountCents:
              enrollmentFeeIncluded
                ? undefined
                : Math.round(enrollmentFeeAmount * 100),
            note
          });

          // The callable succeeded: never let a stale dialog submit
          // the same payment a second time, even if the refresh fails.
          paymentRecorded = true;
          const outcome = historicalCashReviewMessage(
            recorded?.data?.historicalCashReview,
            recorded?.data?.historicalCashPaymentPlan
          );
          if (status) status.textContent = outcome;

          const refreshed = await loadBilling();
          if (refreshed) {
            // Clear the old proposed payment before showing the NEW
            // recorded balance. No stale "UNRECORDED" $10 preview.
            dialog.querySelector("#priorPaymentAmount").value = "";
            dialog.querySelector("#priorPaymentStartMonth").value = "";
            dialog.querySelector("#priorPaymentEndMonth").value = "";
            dialog.querySelector("#priorPaymentEnrollmentAmount").value = "";
            dialog.querySelector("#priorPaymentEnrollmentFee").checked = false;
            dialog.querySelector("#priorPaymentEnrollmentAmount").disabled = false;
            refreshPriorPaymentFeePreview(dialog);
          } else {
            const preview = dialog.querySelector("#priorPaymentFeePreview");
            if (preview) {
              preview.textContent =
                "Payment recording succeeded, but the latest balance could not be loaded. Close this window and refresh Billing before taking another action.";
            }
            if (status) status.textContent =
              outcome + " Billing refresh failed. Do not record the payment again.";
          }
          // Keep the reconciliation result visible until Management closes
          // the dialog. Recording a new payment requires reopening it.
        } catch (error) {
          console.error("[billing] prior payment failed:", error);
          if (status) {
            status.textContent = paymentRecorded
              ? "Payment was recorded, but Billing could not refresh. Do not submit again; close the window and refresh."
              : error?.message || "Unable to record prior payment.";
          }
          if (paymentRecorded) {
            const preview = dialog.querySelector("#priorPaymentFeePreview");
            if (preview) preview.textContent =
              "Balance not refreshed. Payment may already be recorded. Do not submit again.";
          }
        } finally {
          if (submit) {
            submit.disabled = paymentRecorded;
            submit.textContent = paymentRecorded
              ? "Payment recorded"
              : "Record payment";
          }
        }
      }
    );

  return dialog;
}

function openPriorPaymentDialog(
  proposalId,
  name
) {
  const dialog =
    ensurePriorPaymentDialog();

  document.getElementById(
    "priorPaymentProposalId"
  ).value = proposalId;

  document.getElementById(
    "priorPaymentFamily"
  ).textContent = name;

  document.getElementById(
    "priorPaymentAmount"
  ).value = "";

  document.getElementById(
    "priorPaymentMethod"
  ).value = "cash";

  document.getElementById(
    "priorPaymentStartMonth"
  ).value = "";

  document.getElementById(
    "priorPaymentEndMonth"
  ).value = "";

  document.getElementById(
    "priorPaymentEnrollmentFee"
  ).checked = false;

  const enrollmentAmount = document.getElementById(
    "priorPaymentEnrollmentAmount"
  );
  enrollmentAmount.value = "";
  enrollmentAmount.disabled = false;

  document.getElementById(
    "priorPaymentNote"
  ).value = "";

  document.getElementById(
    "priorPaymentStatus"
  ).textContent = "";

  const submit = dialog.querySelector("#priorPaymentSubmit");
  submit.disabled = false;
  submit.textContent = "Record payment";

  refreshPriorPaymentFeePreview(dialog);
  dialog.showModal();
}


function ensureCashDialog() {
  let dialog =
    document.getElementById(
      "prepaidCashDialog"
    );

  if (dialog) return dialog;

  dialog =
    document.createElement(
      "dialog"
    );

  dialog.id =
    "prepaidCashDialog";

  dialog.className =
    "billing-cash-dialog";

  dialog.innerHTML = `
    <form
      id="prepaidCashForm"
      class="billing-cash-form"
      method="dialog"
    >
      <div class="billing-cash-head">
        <div>
          <p class="eyebrow">
            Management · Billing
          </p>
          <h2>
            Record membership Paid in Full
          </h2>
          <p id="prepaidCashFamily"></p>
        </div>

        <button
          class="billing-cash-close"
          type="button"
          aria-label="Close"
        >
          ×
        </button>
      </div>

      <input
        id="prepaidCashProposalId"
        type="hidden"
      >

      <div class="billing-cash-grid">
        <label>
          <span>Payment received</span>
          <input
            id="prepaidCashAmount"
            type="number"
            min="0.01"
            step="0.01"
            inputmode="decimal"
            required
          >
        </label>

        <label>
          <span>Payment method</span>
          <select id="prepaidCashMethod" required>
            <option value="cash">Cash</option>
            <option value="check">Check</option>
          </select>
        </label>

        <label>
          <span>Verified check/deposit or cash-receipt reference</span>
          <input id="prepaidCashEvidenceReference" type="text" minlength="8" maxlength="160"
            autocomplete="off" required
            placeholder="Reference from original payment evidence">
          <small>Use the original check/deposit transaction or issued cash receipt identifier. Never use a proposal number or an unverified description.</small>
        </label>

        <label>
          <span id="prepaidCashMembershipLabel">Locked-term membership allocation</span>
          <input
            id="prepaidCashMembershipAmount"
            type="number"
            min="0.01"
            step="0.01"
            required
          >
        </label>

        <label>
          <span>Payment date</span>
          <input
            id="prepaidCashPaymentDate"
            type="date"
            required
          >
        </label>

        <label><span>Membership begins</span><input id="prepaidCashStartDate" type="date" required></label>
        <label><span>Membership paid through</span><input id="prepaidCashPaidThrough" type="date" required></label>
        <label><span>Earliest Stripe renewal date</span><input id="prepaidCashNextBilling" type="date" required></label>
      </div>

      <fieldset class="billing-cash-note">
        <legend>Annual enrollment fee included by athlete</legend>
        <div id="prepaidCashEnrollmentAthletes"></div>
        <small>Enrollment-fee balances remain separate from membership Paid in Full.</small>
      </fieldset>

      <fieldset id="prepaidHistoricalAttributionFieldset" class="billing-cash-note" hidden>
        <legend>Attribute historical annual-fee payments</legend>
        <div id="prepaidHistoricalAttributions"></div>
        <small>Required for multi-athlete proposals. This records attribution without changing the original payment.</small>
      </fieldset>

      <label class="billing-cash-note">
        <span>Previous agreement proposal ID (optional)</span>
        <input id="prepaidCashConversionSource" type="text" maxlength="80"
          placeholder="P-000000 — previous month-to-month agreement">
        <small>For conversions, link the verified previous agreement. Existing payments remain separate; the new accepted agreement must include the enrollment-fee credit.</small>
      </label>

      <label class="billing-cash-note">
        <span>Management note</span>
        <textarea
          id="prepaidCashNote"
          rows="3"
          placeholder="Optional note about what the cash covers."
        ></textarea>
      </label>

      <p class="billing-cash-warning">
        This records a reconciled <span id="prepaidCashTermDisplay">6- or 12-month</span> cash/check payment. Stripe renewal remains blocked until Management separately approves the post-coverage arrangement.
      </p>

      <div class="billing-cash-footer">
        <button
          class="button button-secondary"
          type="button"
          data-cash-cancel
        >
          Cancel
        </button>

        <button
          id="prepaidCashSubmit"
          class="button"
          type="submit"
        >
          Record cash
        </button>
      </div>

      <p
        id="prepaidCashStatus"
        class="billing-status"
        aria-live="polite"
      ></p>
    </form>
  `;

  document.body.appendChild(
    dialog
  );

  const close = () => {
    dialog.close();
  };

  dialog
    .querySelector(
      ".billing-cash-close"
    )
    ?.addEventListener(
      "click",
      close
    );

  dialog
    .querySelector(
      "[data-cash-cancel]"
    )
    ?.addEventListener(
      "click",
      close
    );

  dialog
    .querySelector(
      "#prepaidCashForm"
    )
    ?.addEventListener(
      "submit",
      async (event) => {
        event.preventDefault();

        const status =
          document.getElementById(
            "prepaidCashStatus"
          );

        const submit =
          document.getElementById(
            "prepaidCashSubmit"
          );

        const proposalId =
          clean(
            document.getElementById(
              "prepaidCashProposalId"
            )?.value
          );

        const amount =
          Number(
            document.getElementById(
              "prepaidCashAmount"
            )?.value
          );

        const membershipAmount = Number(
          document.getElementById("prepaidCashMembershipAmount")?.value
        );
        const paymentMethod = clean(
          document.getElementById("prepaidCashMethod")?.value
        );
        const paymentDate = clean(
          document.getElementById("prepaidCashPaymentDate")?.value
        );
        const paymentEvidenceReference = clean(
          document.getElementById("prepaidCashEvidenceReference")?.value
        );
        const membershipStartDate = clean(
          document.getElementById("prepaidCashStartDate")?.value
        );
        const membershipPaidThroughDate = clean(
          document.getElementById("prepaidCashPaidThrough")?.value
        );

        const nextBillingDate =
          clean(
            document.getElementById(
              "prepaidCashNextBilling"
            )?.value
          );

        const enrollmentFeeIncludedAthleteIndexes = [
          ...document.querySelectorAll("[data-prepaid-enrollment-athlete]:checked")
        ].map((input) => Number(input.dataset.prepaidEnrollmentAthlete));
        const enrollmentFeeAllocations = enrollmentFeeIncludedAthleteIndexes.map(
          (athleteIndex) => ({
            athleteIndex,
            amountCents: Math.round(
              Number(document.querySelector(
                `[data-prepaid-enrollment-amount="${athleteIndex}"]`
              )?.value || 0) * 100
            ),
          })
        );
        const historicalEnrollmentFeeAttributions = [
          ...document.querySelectorAll("[data-historical-enrollment-attribution]")
        ].flatMap((input) => {
          const amountCents = Math.round(Number(input.value || 0) * 100);
          if (amountCents <= 0) return [];
          return [{
            sourcePaymentReference: input.dataset.sourcePaymentReference,
            athleteIndex: Number(input.dataset.athleteIndex),
            amountCents,
          }];
        });

        const note =
          clean(
            document.getElementById(
              "prepaidCashNote"
            )?.value
          );
        const conversionSourceProposalId =
          clean(document.getElementById("prepaidCashConversionSource")?.value);

        if (
          !proposalId ||
          !Number.isFinite(amount) ||
          amount <= 0 ||
          !Number.isFinite(membershipAmount) ||
          membershipAmount <= 0 ||
          !paymentMethod ||
          paymentEvidenceReference.length < 8 ||
          !paymentDate ||
          !membershipStartDate ||
          !membershipPaidThroughDate ||
          !nextBillingDate
        ) {
          if (status) {
            status.textContent =
              "Complete the exact payment allocation and all coverage dates.";
            status.classList.add(
              "is-error"
            );
          }

          return;
        }

        submit.disabled = true;

        if (status) {
          status.textContent =
            "Recording prepaid cash…";
          status.classList.remove(
            "is-error"
          );
        }

        try {
          await recordPrepaidCashCall({
            proposalId,
            amountCents:
              Math.round(
                amount * 100
              ),
            membershipAmountCents:
              Math.round(membershipAmount * 100),
            paymentMethod,
            paymentEvidenceReference,
            paymentDate,
            membershipStartDate,
            membershipPaidThroughDate,
            enrollmentFeeIncludedAthleteIndexes,
            enrollmentFeeAllocations,
            historicalEnrollmentFeeAttributions,
            nextBillingDate,
            note,
            ...(conversionSourceProposalId ? { conversionSourceProposalId } : {}),
          });

          if (status) {
            status.textContent =
              "Membership Paid in Full recorded. Renewal autopay still requires separate approval.";
          }

          await loadBilling();

          window.setTimeout(
            () => dialog.close(),
            450
          );
        } catch (error) {
          console.error(
            "[billing] prepaid cash failed:",
            error
          );

          if (status) {
            status.textContent =
              error?.message ||
              "Unable to record prepaid cash.";
            status.classList.add(
              "is-error"
            );
          }
        } finally {
          submit.disabled = false;
        }
      }
    );

  return dialog;
}

function openCashDialog(
  proposalId,
  familyName
) {
  const dialog =
    ensureCashDialog();

  document.getElementById(
    "prepaidCashProposalId"
  ).value = proposalId;

  document.getElementById(
    "prepaidCashFamily"
  ).textContent =
    familyName || proposalId;

  document.getElementById(
    "prepaidCashAmount"
  ).value = "";

  const item = billingItems.find((entry) => entry.proposalId === proposalId);
  const proposal = item?.proposal || {};
  const monthsCovered = lockedPrepaidMonths(proposal);
  if (!monthsCovered) {
    throw new Error("A single locked 6- or 12-month Combat agreement is required.");
  }
  document.getElementById("prepaidCashMembershipLabel").textContent =
    `${monthsCovered}-month membership allocation`;
  document.getElementById("prepaidCashTermDisplay").textContent =
    `${monthsCovered}-month`;
  const membershipAmount = Math.max(
    0,
    Number(proposal.lockedSnapshot?.pricing?.monthlyBalance || 0) * monthsCovered
  );
  document.getElementById("prepaidCashMembershipAmount").value =
    membershipAmount ? membershipAmount.toFixed(2) : "";
  document.getElementById("prepaidCashMethod").value = "cash";

  // Historical cash/check payments must use the actual received date.
  // Never silently substitute today: that would misstate the audit record.
  const startDate = clean(
    proposal.agreement?.membershipStartDate ||
    proposal.pricing?.membershipStartDate
  );
  document.getElementById("prepaidCashPaymentDate").value = "";
  document.getElementById("prepaidCashEvidenceReference").value = "";
  document.getElementById("prepaidCashStartDate").value = startDate;

  const coverage = prepaidCoverageDates(startDate, monthsCovered);
  document.getElementById("prepaidCashPaidThrough").value =
    coverage?.paidThroughDate || "";
  document.getElementById("prepaidCashNextBilling").value =
    coverage?.nextBillingDate || "";

  const athletes = Array.isArray(proposal.athletes)
    ? proposal.athletes
      .map((athlete, index) => ({ athlete, index: index + 1 }))
      .filter(({ athlete }) => clean(athlete.plan || "standard") !== "fitness")
    : [];
  const feeTotal = Math.max(0, Number(proposal.pricing?.enrollmentBase || 0));
  const feePerAthlete = athletes.length ? feeTotal / athletes.length : 0;
  document.getElementById("prepaidCashEnrollmentAthletes").innerHTML = athletes
    .map(({ athlete, index }) => `
      <label class="billing-cash-check">
        <input type="checkbox" data-prepaid-enrollment-athlete="${index}" data-fee-amount="${feePerAthlete}">
        <span>${esc(athlete.name || `Athlete ${index}`)}</span>
        <input type="number" min="0" max="${feePerAthlete}" step="0.01" value="${feePerAthlete.toFixed(2)}" data-prepaid-enrollment-amount="${index}" aria-label="Annual enrollment fee amount for ${esc(athlete.name || `Athlete ${index}`)}">
      </label>
    `)
    .join("");

  const signedTerms = proposal.lockedSnapshot?.pricing?.prepaidTerms;
  if (proposal.lockedSnapshot?.pricing?.paymentArrangement === "prepaid_cash_check" && signedTerms) {
    document.getElementById("prepaidCashAmount").value = (signedTerms.amountCents / 100).toFixed(2);
    for (const allocation of signedTerms.annualEnrollmentFee.selections) {
      const checkbox = document.querySelector(`[data-prepaid-enrollment-athlete="${allocation.athleteIndex}"]`);
      const amount = document.querySelector(`[data-prepaid-enrollment-amount="${allocation.athleteIndex}"]`);
      if (checkbox) checkbox.checked = allocation.amountCents > 0;
      if (amount) amount.value = (allocation.amountCents / 100).toFixed(2);
    }
  }
  const priorPayments = Array.isArray(proposal.priorPayments)
    ? proposal.priorPayments
    : [];
  const historicalFeeSources = priorPayments.flatMap((payment, paymentIndex) => {
    const explicit = Number(payment.enrollmentFeeAmountCents);
    const amountCents = Number.isInteger(explicit) && explicit >= 0
      ? Math.min(explicit, Math.round(feeTotal * 100))
      : payment.enrollmentFeeIncluded === true
        ? Math.round(feeTotal * 100)
        : 0;
    if (amountCents <= 0) return [];
    return [{
      sourcePaymentReference: clean(payment.paymentId) || `priorPayments/${paymentIndex}`,
      amountCents,
      paymentIndex,
    }];
  });
  const recordedHistoricalFeeCents = historicalFeeSources.reduce(
    (total, source) => total + source.amountCents,
    0
  );
  const pricingPreviouslyPaidCents = Math.round(
    Math.max(0, Number(proposal.pricing?.enrollmentPreviouslyPaidAmount || 0)) * 100
  );
  if (pricingPreviouslyPaidCents > recordedHistoricalFeeCents) {
    historicalFeeSources.push({
      sourcePaymentReference: "pricing/enrollmentPreviouslyPaidAmount",
      amountCents: pricingPreviouslyPaidCents - recordedHistoricalFeeCents,
      paymentIndex: priorPayments.length,
    });
  }
  const attributionFieldset = document.getElementById(
    "prepaidHistoricalAttributionFieldset"
  );
  const attributionContainer = document.getElementById(
    "prepaidHistoricalAttributions"
  );
  attributionFieldset.hidden = !(athletes.length > 1 && historicalFeeSources.length);
  attributionContainer.innerHTML = historicalFeeSources.map((source) => `
    <div class="billing-prior-payment-item">
      <strong>Historical payment ${source.paymentIndex + 1} · ${esc(moneyFromCents(source.amountCents))} annual fee</strong>
      ${athletes.map(({ athlete, index }) => `
        <label class="billing-cash-check">
          <span>${esc(athlete.name || `Athlete ${index}`)}</span>
          <input
            type="number"
            min="0"
            max="${(source.amountCents / 100).toFixed(2)}"
            step="0.01"
            value="0.00"
            data-historical-enrollment-attribution
            data-source-payment-reference="${esc(source.sourcePaymentReference)}"
            data-athlete-index="${index}"
            aria-label="Historical annual fee from payment ${source.paymentIndex + 1} for ${esc(athlete.name || `Athlete ${index}`)}"
          >
        </label>
      `).join("")}
    </div>
  `).join("");

  document.getElementById(
    "prepaidCashNote"
  ).value = "";
  document.getElementById("prepaidCashConversionSource").value =
    clean(proposal.conversionSourceProposalId || proposal.pricing?.conversionSourceProposalId);

  const status =
    document.getElementById(
      "prepaidCashStatus"
    );

  status.textContent = "";
  status.classList.remove(
    "is-error"
  );

  dialog.showModal();
}

billingQueue.addEventListener(
  "click",
  async (event) => {
    const preparePrepaidButton = event.target.closest(
      "[data-prepare-prepaid-proposal-id]"
    );
    if (preparePrepaidButton) {
      const proposalId = clean(
        preparePrepaidButton.dataset.preparePrepaidProposalId
      );
      if (!proposalId) return;
      if (!window.confirm(
        "Prepare this accepted 6- or 12-month proposal for family Review & Confirm before Management records the previously received paid-in-full payment?"
      )) return;
      preparePrepaidButton.disabled = true;
      try {
        await recordPrepaidCashCall({ proposalId, mode: "prepare" });
        setStatus("Paid-in-full Review & Confirm route prepared. No payment was recorded and no Stripe Checkout was created.");
        await loadBilling();
      } catch (error) {
        setStatus(error?.message || "Unable to prepare paid-in-full reconciliation.", true);
      } finally {
        preparePrepaidButton.disabled = false;
      }
      return;
    }

    const approvalButton = event.target.closest(
      "[data-approve-renewal-proposal-id]"
    );
    if (approvalButton) {
      const proposalId = clean(
        approvalButton.dataset.approveRenewalProposalId
      );
      if (!proposalId) return;
      if (!window.confirm(
        "Approve Stripe autopay only after the recorded paid-through date?"
      )) return;
      approvalButton.disabled = true;
      try {
        await approveRenewalAutopayCall({ proposalId, approved: true });
        setStatus("Renewal autopay approved. The no-charge setup link can now be created.");
        await loadBilling();
      } catch (error) {
        setStatus(error?.message || "Unable to approve renewal autopay.", true);
      } finally {
        approvalButton.disabled = false;
      }
      return;
    }

    const cashButton =
      event.target.closest(
        "[data-cash-proposal-id]"
      );

    if (cashButton) {
      openCashDialog(
        clean(
          cashButton.dataset
            .cashProposalId
        ),
        clean(
          cashButton.dataset
            .cashName
        )
      );
      return;
    }

    const autopayButton =
      event.target.closest(
        "[data-autopay-proposal-id]"
      );

    if (!autopayButton) return;

    const proposalId =
      clean(
        autopayButton.dataset
          .autopayProposalId
      );

    if (!proposalId) return;

    const originalText =
      autopayButton.textContent;

    autopayButton.disabled = true;
    autopayButton.textContent =
      "Creating link…";

    try {
      const response =
        await createAutopaySetupCall({
          proposalId,
        });

      if (
        response.data?.alreadyComplete ||
        response.data?.reconciled ||
        response.data?.status ===
          "AUTOPAY_READY"
      ) {
        setStatus(
          "Stripe autopay is already set up for this enrollment."
        );
        await loadBilling();
        return;
      }

      const setupUrl =
        clean(
          response.data?.setupUrl
        );

      if (!setupUrl) {
        throw new Error(
          "Stripe did not return an autopay setup link."
        );
      }

      try {
        await navigator.clipboard.writeText(
          setupUrl
        );
      } catch {
        // The prompt below remains the reliable handoff.
      }

      window.prompt(
        "Autopay setup link (copied when browser permission allows):",
        setupUrl
      );

      setStatus(
        "Autopay setup link is ready. No charge is made when the family saves their card."
      );
    } catch (error) {
      console.error(
        "[billing] autopay setup failed:",
        error
      );

      setStatus(
        error?.message ||
          "Unable to create the Stripe autopay setup link.",
        true
      );
    } finally {
      autopayButton.disabled = false;
      autopayButton.textContent =
        originalText;
    }
  }
);

function ensureCashDispositionDialog() {
  let dialog = document.getElementById("cashDispositionDialog");
  if (dialog) return dialog;
  dialog = document.createElement("dialog");
  dialog.id = "cashDispositionDialog";
  dialog.className = "billing-cash-dialog";
  dialog.innerHTML = `
    <form id="cashDispositionForm" class="billing-cash-form">
      <div class="billing-cash-head">
        <div><p class="eyebrow">Management · Billing</p>
          <h2>Review unapplied historical cash</h2>
          <p id="cashDispositionFamily"></p></div>
        <button type="button" class="billing-cash-close" aria-label="Close">×</button>
      </div>
      <p>Record the accounting decision first. A future credit or completed cash refund may then be posted with an execution reference before family review.</p>
      <input type="hidden" id="cashDispositionProposalId">
      <div class="billing-cash-grid">
        <label><span>Unapplied cash</span>
          <input id="cashDispositionAmount" type="text" readonly></label>
        <label><span>Decision</span>
          <select id="cashDispositionKind" required>
            <option value="hold_unapplied">Hold as unapplied cash</option>
            <option value="future_month_credit_pending">Propose future membership credit (not yet applied)</option>
            <option value="refund_pending">Refund requires follow-up (not yet executed)</option>
          </select></label>
        <label><span>Target membership month (future-credit proposal only)</span>
          <input id="cashDispositionTarget" type="month"></label>
      </div>
      <label><span>Reason and accounting decision</span>
        <textarea id="cashDispositionReason" required minlength="10" maxlength="500"
          placeholder="Explain the chosen treatment of this cash."></textarea></label>
      <label><input id="cashDispositionExecute" type="checkbox"> Execute this credit or confirm this completed refund now</label>
      <label><span>Credit posting / completed refund reference</span>
        <input id="cashDispositionExecutionReference" type="text" maxlength="200" placeholder="Ledger entry, refund receipt, or accounting reference"></label>
      <p id="cashDispositionStatus" role="status" aria-live="polite"></p>
      <button id="cashDispositionSubmit" type="submit">Record decision (no Stripe charge)</button>
    </form>`;
  document.body.appendChild(dialog);
  dialog.querySelector(".billing-cash-close").addEventListener("click", () => dialog.close());
  dialog.querySelector("#cashDispositionForm").addEventListener("submit", async event => {
    event.preventDefault();
    const submit = dialog.querySelector("#cashDispositionSubmit");
    const status = dialog.querySelector("#cashDispositionStatus");
    const kind = dialog.querySelector("#cashDispositionKind").value;
    const targetPeriod = dialog.querySelector("#cashDispositionTarget").value;
    submit.disabled = true;
    status.textContent = "Recording Management decision…";
    try {
      const proposalId = dialog.querySelector("#cashDispositionProposalId").value;
      await recordHistoricalCashDispositionCall({
        proposalId,
        amountCents: Number(dialog.dataset.amountCents),
        kind,
        targetPeriod: kind === "future_month_credit_pending" ? targetPeriod : null,
        reason: dialog.querySelector("#cashDispositionReason").value.trim()
      });
      if (kind !== "hold_unapplied" && dialog.querySelector("#cashDispositionExecute").checked) {
        await executeHistoricalCashDispositionCall({
          proposalId, confirmed: true,
          executionReference: dialog.querySelector("#cashDispositionExecutionReference").value.trim(),
        });
        status.textContent = kind === "future_month_credit_pending"
          ? "Future membership credit posted. Family review must authorize the resulting first Stripe date."
          : "Completed cash refund recorded with evidence. Family review must authorize future Stripe billing.";
      } else {
        status.textContent = "Disposition recorded for audit. No credit, refund, or Stripe charge was executed.";
      }
      await loadBilling();
    } catch (error) {
      status.textContent = error?.message || "Unable to record disposition.";
    } finally {
      submit.disabled = false;
    }
  });
  return dialog;
}

function openCashDispositionDialog(proposalId, name) {
  const item = billingItems.find(item =>
    item.proposalId === proposalId && item.canRecordCashDisposition);
  if (!item) return;
  const amountCents = item.priorPayments.reduce((sum, payment) =>
    sum + (Number(payment.unappliedMembershipAmountCents) || 0), 0);
  const dialog = ensureCashDispositionDialog();
  dialog.dataset.amountCents = String(amountCents);
  dialog.querySelector("#cashDispositionProposalId").value = proposalId;
  dialog.querySelector("#cashDispositionFamily").textContent = name;
  dialog.querySelector("#cashDispositionAmount").value = moneyFromCents(amountCents);
  dialog.querySelector("#cashDispositionKind").value = "hold_unapplied";
  dialog.querySelector("#cashDispositionTarget").value = "";
  dialog.querySelector("#cashDispositionReason").value = "";
  dialog.querySelector("#cashDispositionExecute").checked = false;
  dialog.querySelector("#cashDispositionExecutionReference").value = "";
  dialog.querySelector("#cashDispositionStatus").textContent = "";
  dialog.showModal();
}

billingQueue?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-correct-p000019]");
  if (!button) return;
  if (!window.confirm(
    "Correct EXISTING $200 cash receipts for P-000019? September: $100 membership. October: $80 membership + $20 enrollment. Enrollment remaining: $10. No new payment or charge will be created."
  )) return;
  button.disabled = true;
  try {
    const result = await correctP000019HistoricalAllocationCall({
      proposalId: "P-000019",
      confirmTotalReceivedCents: 20000,
      confirmEnrollmentRemainingCents: 1000,
    });
    const data = result.data || {};
    if (!data.ok || data.totalReceivedCents !== 20000 ||
        data.enrollmentRemainingCents !== 1000) {
      throw new Error("Correction response did not match the approved $200/$10 totals.");
    }
    await loadBilling();
    setStatus("Existing receipts corrected and audited. $200 received; $20 enrollment paid; $10 remains. Verify the displayed ledger.");
  } catch (error) {
    setStatus(error?.message || "Unable to correct allocation. No new payment should be recorded.", true);
    button.disabled = false;
  }
});

billingQueue?.addEventListener("click", event => {
  const button = event.target.closest("[data-cash-disposition-proposal-id]");
  if (!button) return;
  openCashDispositionDialog(
    clean(button.dataset.cashDispositionProposalId),
    clean(button.dataset.cashDispositionName)
  );
});

billingQueue?.addEventListener(
  "click",
  (event) => {
    const button =
      event.target.closest(
        "[data-prior-payment-proposal-id]"
      );

    if (!button) return;

    openPriorPaymentDialog(
      clean(
        button.dataset
          .priorPaymentProposalId
      ),
      clean(
        button.dataset
          .priorPaymentName
      )
    );
  }
);


async function loadBilling() {
  refreshBilling.disabled = true;

  setStatus(
    "Loading billing activity…"
  );

  try {
    managementContext =
      await requireManagement();

    const [
      proposals,
      intakes,
      passMessages
    ] =
      await Promise.all([
        loadLocationCollection(
          "proposals"
        ),

        loadLocationCollection(
          "intakes"
        ),

        loadPassMessages()
      ]);

    billingItems = [
      ...buildProposalItems(
        proposals,
        intakes
      ),

      ...buildPassItems(
        passMessages
      )
    ];

    // Preserve a selected proposal across Management handoffs.
    const requestedProposalId = clean(
      new URLSearchParams(window.location.search).get("proposalId")
    );
    const requestedItem = requestedProposalId
      ? billingItems.find(item => item.proposalId === requestedProposalId)
      : null;
    if (requestedItem) {
      activeView = requestedItem.view;
      billingSearch.value = requestedProposalId;
      document.querySelectorAll("[data-view]").forEach(button => {
        button.classList.toggle("is-active", button.dataset.view === activeView);
      });
    }

    updateCounts();
    render();

    setStatus(
      `${billingItems.length} billing records loaded.`
    );
    return true;
  } catch (error) {
    console.error(
      "[billing] load failed:",
      error
    );

    billingItems = [];

    updateCounts();
    render();

    setStatus(
      "Unable to load Billing. Check Management access and Firestore permissions.",
      true
    );

    return false;
  } finally {
    refreshBilling.disabled = false;
  }
}

for (
  const button of document.querySelectorAll(
    "[data-view]"
  )
) {
  button.addEventListener(
    "click",
    () => {
      activeView =
        button.dataset.view;

      for (
        const item of document.querySelectorAll(
          "[data-view]"
        )
      ) {
        item.classList.toggle(
          "is-active",
          item === button
        );
      }

      render();
    }
  );
}

billingSearch.addEventListener(
  "input",
  render
);

refreshBilling.addEventListener(
  "click",
  () => {
    void loadBilling();
  }
);

try {
  await loadBilling();
} catch (error) {
  console.error(error);

  window.location.href =
    managementLoginUrl();
}
