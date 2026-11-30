import { runtimeEnvironment } from "/assets/js/runtime-environment.js";
import "./auto-checkout.js";

import {
  functions,
  httpsCallable, ensureSignedIn
} from "/assets/js/firebase-init.js";

const params =
  new URLSearchParams(
    window.location.search
  );

const proposalId =
  String(
    params.get("proposalId") || ""
  ).trim();

const token =
  String(
    params.get("token") || ""
  ).trim();

const $ = (id) =>
  document.getElementById(id);

function esc(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function money(value) {
  const amount =
    Math.max(
      0,
      Number(value) || 0
    );

  const hasCents =
    Math.round(amount * 100) % 100 !== 0;

  return amount.toLocaleString(
    "en-US",
    {
      style: "currency",
      currency: "USD",
      minimumFractionDigits:
        hasCents ? 2 : 0,
      maximumFractionDigits: 2
    }
  );
}

function formatDate(value = "") {
  if (!value) return "—";

  const date =
    new Date(
      `${value}T12:00:00`
    );

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return String(value);
  }

  return date.toLocaleDateString(
    "en-US",
    {
      month: "long",
      day: "numeric",
      year: "numeric"
    }
  );
}

function normalize(value = "") {
  return String(value)
    .trim()
    .toLowerCase();
}

function labelJourney(value = "") {
  const key =
    normalize(value)
      .replaceAll("-", "")
      .replaceAll("_", "");

  const labels = {
    zero2hero:
      "Road2Champion",

    road2champion:
      "Road2Champion",

    path2legend:
      "Path2Legend",

    quest2mastery:
      "Quest2Mastery",

    fitness:
      "Fitness"
  };

  return (
    labels[key] ||
    String(value) ||
    "—"
  );
}

function labelPlan(value = "") {
  const labels = {
    standard:
      "Combat",

    combo:
      "Combat + Fitness",

    fitness:
      "Fitness"
  };

  return (
    labels[normalize(value)] ||
    String(value) ||
    "Membership"
  );
}

function labelDiscipline(value = "") {
  const labels = {
    wrestling:
      "Wrestling",

    boxing:
      "Boxing",

    "muay-thai":
      "Muay Thai",

    muaythai:
      "Muay Thai"
  };

  return (
    labels[normalize(value)] ||
    String(value)
  );
}

function labelBilling(value = "", prepaid = false) {
  const key =
    normalize(value);

  if (
    key === "annual" ||
    key === "12-month" ||
    key === "12_month"
  ) {
    return prepaid ? "12-month paid-in-full agreement" : "12-month agreement + autopay";
  }

  if (
    key === "monthly" ||
    key === "month-to-month" ||
    key === "month_to_month"
  ) {
    return "Month-to-month";
  }

  return String(value) || "—";
}

function showMessage(
  message,
  error = false
) {
  const target =
    $("pageMessage");

  target.hidden = false;
  target.textContent =
    message;

  target.classList.toggle(
    "error",
    error
  );
}

function hideMessage() {
  $("pageMessage").hidden = true;
}

function renderAthletes(
  athletes = [],
  prepaid = false
) {
  $("athletes").innerHTML =
    athletes.length
      ? athletes.map(
          (athlete = {}) => {
            const disciplines =
              Array.isArray(
                athlete.disciplines
              )
                ? athlete.disciplines
                    .map(
                      labelDiscipline
                    )
                    .join(" · ")
                : "";

            return `
              <article class="athlete-card">
                <h3>
                  ${esc(
                    athlete.name ||
                    "Athlete"
                  )}
                </h3>

                <p class="athlete-line">
                  ${esc(
                    labelJourney(
                      athlete.journey
                    )
                  )}
                </p>

                <p class="athlete-line">
                  ${esc(
                    labelPlan(
                      athlete.plan
                    )
                  )}
                  ${
                    disciplines
                      ? ` · ${esc(disciplines)}`
                      : ""
                  }
                </p>

                <p class="athlete-line">
                  ${esc(
                    labelBilling(
                      athlete.billingTerm,
                      prepaid
                    )
                  )}
                </p>
              </article>
            `;
          }
        ).join("")
      : `
          <p>
            No athlete membership information
            was included in this proposal.
          </p>
        `;
}

function scheduleItem(
  label,
  value
) {
  return `
    <div class="schedule-item">
      <small>${esc(label)}</small>
      <strong>${esc(value)}</strong>
    </div>
  `;
}

function renderProposal(
  proposal = {}
) {
  const prospect =
    proposal.prospect || {};

  const pricing =
    proposal.pricing || {};
  if (runtimeEnvironment === "staging" && pricing.paymentArrangement === "prepaid_cash_check" &&
      !$("cashTermsConfirmed")) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = "cashTermsConfirmed";
    label.append(checkbox, " I confirm the prepaid amount, membership term, coverage dates, annual fee allocation and separate outstanding balance shown above. No automatic renewal is authorized.");
    $("acceptProposalButton").before(label);
  }


  const familyName =
    prospect.familyName ||
    "Family Proposal";

  $("proposalNumber").textContent =
    `Membership Proposal · ${proposalId}`;

  $("familyName").textContent =
    familyName;

  $("proposalFamilyName").textContent =
    familyName;

  if (pricing.prepaidTerms && pricing.paymentArrangement !== "monthly_autopay") {
    const t = pricing.prepaidTerms;
    const consent = document.querySelector(".terms-copy");
    if (consent) consent.textContent = "By accepting, you confirm the prepaid membership term, price, coverage dates, annual-fee allocation and separately outstanding fee shown above. No recurring billing or automatic renewal is authorized. Review & Confirm remains required; acceptance alone is not payment evidence.";
    $("dueNow").textContent = money(pricing.dueNow);
    $("monthlyMembership").textContent = "No recurring charge";
    $("annualRenewal").textContent = "No automatic renewal";
    renderAthletes(Array.isArray(proposal.athletes) ? proposal.athletes : [], true);
    $("paymentSchedule").innerHTML = [
      scheduleItem("Payment arrangement", pricing.paymentArrangement === "prepaid_stripe" ? "Paid in Full — one-time Stripe payment" : "Paid in Full — existing cash/check reconciliation"),
      scheduleItem("Locked membership", `${t.monthsCovered} months · ${moneyFromCents(t.membershipAmountCents)}`),
      scheduleItem("Coverage", `${t.membershipStartDate} through ${t.paidThroughDate}`),
      ...(t.annualEnrollmentFee.previouslyPaidCents > 0 ? [scheduleItem("Annual fee previously paid", moneyFromCents(t.annualEnrollmentFee.previouslyPaidCents))] : []),
      scheduleItem("Annual fee allocated", moneyFromCents(t.annualEnrollmentFee.paidWithPrepaymentCents)),
      scheduleItem("Annual fee separately outstanding", moneyFromCents(t.annualEnrollmentFee.outstandingCents)),
      scheduleItem("Earliest renewal", `${t.nextBillingDate} — separate approval required`),
      scheduleItem("Payment evidence", "Acceptance does not mark payment received. Verified reconciliation is required."),
    ].join("");
    return;
  }
  if (pricing.billingType === "seasonal_one_time") {
    $("proposalNumber").textContent = `Seasonal Proposal · ${proposalId}`;
    $("dueNow").textContent = moneyFromCents(pricing.dueNowCents);
    $("monthlyMembership").textContent = "No recurring charge";
    $("annualRenewal").textContent = "Season ends February 14, 2027";
    renderAthletes(Array.isArray(proposal.athletes) ? proposal.athletes : []);
    const scheduleLabel = pricing.trainingSchedule === "tuesday-thursday-saturday"
      ? "Tuesday / Thursday / Saturday"
      : "Monday / Wednesday / Saturday";
    const installments = Array.isArray(pricing.installments) ? pricing.installments : [];
    $("paymentSchedule").innerHTML = [
      scheduleItem("Season", "November 15, 2026 – February 14, 2027"),
      scheduleItem("Training schedule", scheduleLabel),
      scheduleItem("Approved price", `$350 per athlete · ${moneyFromCents(pricing.listPriceTotalCents)} list total`),
      scheduleItem("Late-start adjustment", `${pricing.proration?.missedRequiredPracticeCount || 0} missed required practices · ${Number(pricing.proration?.appliedPercent || 0)}% (25% maximum)`),
      scheduleItem("Locked seasonal total", moneyFromCents(pricing.totalCents)),
      ...installments.map((entry) => scheduleItem(
        `One-time installment ${entry.number}`,
        `${moneyFromCents(entry.amountCents)} · due ${formatDate(entry.dueDate)}`
      )),
      scheduleItem("Future payments", "Not automatic — each installment requires a separate approved Checkout")
    ].join("");
    return;
  }

  $("dueNow").textContent =
    money(
      pricing.dueNow
    );

  $("monthlyMembership").textContent =
    `${money(
      pricing.monthlyBalance
    )}/month`;

  $("annualRenewal").textContent =
    `${money(
      pricing.annualRenewal
    )}/year`;

  renderAthletes(
    Array.isArray(
      proposal.athletes
    )
      ? proposal.athletes
      : []
  );

  const firstMonth =
    pricing.paymentStartMode ===
    "deferred_family"
      ? "Deferred to next billing cycle"
      : `${money(
          pricing.proratedFirstMonth
        )} (${Number(
          pricing.prorationPercent ||
          0
        )}%)`;

  const historical = proposal.historicalCash;
  const historicalRows = historical ? [
    scheduleItem("Historical cash received", moneyFromCents(historical.recordedCashCents)),
    scheduleItem("Paid membership months", (historical.fullyPaidPeriods || []).map(esc).join(", ") || "None"),
    scheduleItem("Partial membership months", (historical.partiallyPaidPeriods || []).map(esc).join(", ") || "None"),
    scheduleItem("Enrollment paid and still due",
      `${moneyFromCents(historical.enrollmentPaidCents)} paid · ${moneyFromCents(historical.enrollmentRemainingCents)} due`),
    scheduleItem("Unapplied historical cash", moneyFromCents(historical.unappliedMembershipCents)),
    scheduleItem("Management cash disposition", historical.disposition
      ? ({
          hold_unapplied: "Held as unapplied — not spent",
          future_month_credit_pending: "Future-month credit proposed — not yet applied",
          refund_pending: "Refund pending — not yet issued"
        }[historical.disposition.kind] || "Review required") +
        (historical.disposition.targetPeriod ? ` · ${esc(historical.disposition.targetPeriod)}` : "")
      : "No unapplied cash"),
    scheduleItem("Proposed next recurring charge",
      `${esc(historical.proposedFirstRecurringChargeDate)} · regular ${moneyFromCents(historical.monthlyMembershipCents)}/month · ${moneyFromCents(historical.proposedFirstRecurringPeriodPaidCents)} already covered for that month`),
    scheduleItem("Historical cash checkout", proposal.historicalCashCheckoutTerms
      ? `${proposal.historicalCashCheckoutTerms.mode === "card_setup_then_subscription"
        ? "After you sign, secure card setup charges $0 today."
        : `After you sign, secure checkout collects ${moneyFromCents(proposal.historicalCashCheckoutTerms.dueNowCents)} in remaining enrollment fees.`} Your membership subscription starts ${esc(proposal.historicalCashCheckoutTerms.firstRecurringChargeDate)} at ${moneyFromCents(proposal.historicalCashCheckoutTerms.monthlyMembershipCents)}/month. The ${moneyFromCents(proposal.historicalCashCheckoutTerms.unappliedCashHeldCents)} unapplied cash remains held and is not used, refunded, or charged again.`
      : "Not authorized — credit, refund and Stripe payment require a separate approved arrangement")
  ] : [];
  $("paymentSchedule").innerHTML =
    [
      scheduleItem(
        "Membership start",
        formatDate(
          pricing.membershipStartDate
        )
      ),

      scheduleItem(
        "Enrollment package",
        `${
          pricing.enrollmentPackageName ||
          "Enrollment package"
        } · ${money(
          pricing.enrollmentDueNow
        )}`
      ),

      scheduleItem(
        "First-month membership",
        firstMonth
      ),

      scheduleItem(
        "Total due now",
        money(
          pricing.dueNow
        )
      ),

      scheduleItem(
        "Regular monthly membership",
        `${money(
          pricing.monthlyBalance
        )}/month`
      ),

      scheduleItem(
        "First recurring charge",
        formatDate(
          pricing.firstRecurringChargeDate
        )
      ),

      scheduleItem(
        "Recurring billing",
        `${
          pricing.recurringBillingDay ||
          5
        }th of each month`
      ),

      scheduleItem(
        "Next annual package",
        `${
          pricing.renewalPackageName ||
          "Renewal package"
        } · ${money(
          pricing.annualRenewal
        )}/year`
      )
      ,...historicalRows
    ].join("");
}


function moneyFromCents(value) {
  return money(
    (Number(value) || 0) / 100
  );
}

function renderMembershipChoice(
  request = {}
) {
  // The review callable may return null when no choice is pending.
  // Treat that as an inactive choice, not an invalid review link.
  const safeRequest = request && typeof request === "object" ? request : {};
  const options =
    Array.isArray(safeRequest.options)
      ? safeRequest.options
      : [];

  if (!safeRequest.active || !options.length) {
    return false;
  }

  $("membershipChoiceSection").hidden =
    false;

  $("signatureSection").hidden =
    true;

  $("membershipChoiceContext").textContent =
    safeRequest.contextNote ||
    "Choose the membership option you want Sandman Academy to prepare for final Review & Confirm.";

  $("membershipChoiceOptions").innerHTML =
    options
      .map(
        (option, index) => `
          <label class="membership-choice-card">
            <input
              type="radio"
              name="membershipChoice"
              value="${esc(option.id)}"
              ${index === 0 ? "" : ""}
            >

            <span>
              <strong>
                ${esc(option.title)}
              </strong>

              <span>
                ${esc(
                  `${moneyFromCents(option.monthlyCents)}/month · ${option.paymentMethodLabel || ""}`
                )}
              </span>

              <span>
                Due now: ${esc(
                  moneyFromCents(
                    option.dueNowCents
                  )
                )}
              </span>

              ${option.note
                ? `<span>${esc(option.note)}</span>`
                : ""
              }
            </span>
          </label>
        `
      )
      .join("");

  return true;
}

async function submitMembershipChoice() {
  hideMessage();

  const selected =
    document.querySelector(
      'input[name="membershipChoice"]:checked'
    );

  if (!selected) {
    showMessage(
      "Choose a membership option before continuing.",
      true
    );
    return;
  }

  const button =
    $("submitMembershipChoiceButton");

  button.disabled = true;
  button.textContent =
    "Submitting…";

  try {
    const submitChoice =
      httpsCallable(
        functions,
        "submitProposalMembershipChoice"
      );

    const response =
      await submitChoice({
        proposalId,
        token,
        optionId:
          selected.value
      });

    if (
      response.data?.status !==
      "CLIENT_CHANGES_REQUESTED"
    ) {
      throw new Error(
        "Membership choice was not returned to Management."
      );
    }

    showConfirmation(
      "Membership Choice Received",
      "Thank you. Sandman Academy will update the proposal to match your selection and send the final Review & Confirm step."
    );

    $("continueCheckoutButton").hidden =
      true;
  } catch (error) {
    console.error(
      "Membership choice failed:",
      error
    );

    button.disabled = false;
    button.textContent =
      "Confirm Membership Choice";

    showMessage(
      error?.message ||
      "Unable to submit your membership choice.",
      true
    );
  }
}

function showConfirmation(
  title,
  text
) {
  $("proposalContent").hidden =
    true;

  $("confirmation").hidden =
    false;

  $("confirmationTitle").textContent =
    title;

  $("confirmationText").textContent =
    text;

  $("proposalStatus").textContent =
    title;
}

async function loadProposal() {
  if (
    !proposalId ||
    !token
  ) {
    throw new Error(
      "This proposal review link is incomplete."
    );
  }

  const getReview =
    httpsCallable(
      functions,
      "getProposalClientReview"
    );

  const response =
    await getReview({
      proposalId,
      token
    });

  const data =
    response.data || {};

  if (!data.proposal) {
    throw new Error(
      "Proposal details are unavailable."
    );
  }

  renderProposal(
    data.proposal
  );

  if (
    renderMembershipChoice(
      data.membershipChoiceRequest
    )
  ) {
    $("proposalStatus").textContent =
      "Choose Your Membership";
    return;
  }

  if (data.signed) {
    showConfirmation(
      "Proposal Accepted",
      "Thank you. Your proposal has been accepted."
    );

    return;
  }

  if (
    data.changesRequested
  ) {
    showConfirmation(
      "Changes Requested",
      "Your request has been sent to Sandman Academy. The Academy will prepare an updated proposal for you to review."
    );

    return;
  }

  $("proposalStatus").textContent =
    "Ready for Your Review";
}

async function acceptProposal() {
  hideMessage();

  const signerRole =
    $("signerRole").value;

  const signerName =
    $("signerName")
      .value
      .trim();

  const signature =
    $("signature")
      .value
      .trim();

  const consentAccepted =
    $("consentAccepted")
      .checked;

  if (
    !signerRole ||
    !signerName ||
    !signature ||
    !consentAccepted
  ) {
    showMessage(
      "Complete the signer relationship, legal name, signature, and acceptance checkbox before continuing.",
      true
    );

    return;
  }

  const cashAcknowledgment = $("cashTermsConfirmed");
  if (cashAcknowledgment && !cashAcknowledgment.checked) {
    showMessage("Confirm the prepaid payment terms before signing.", true);
    return;
  }

  const button =
    $("acceptProposalButton");

  button.disabled =
    true;

  button.textContent =
    "Submitting…";

  try {
    if (cashAcknowledgment) await ensureSignedIn();
    const accept =
      httpsCallable(
        functions,
        "acceptProposalClientReview"
      );

    const response =
      await accept({
        proposalId,
        token,
        signerRole,
        signerName,
        signature,
        consentAccepted,
        ...(cashAcknowledgment ? {cashTermsConfirmed: true} : {})
      });

    if (
      response.data?.status !==
      "READY_FOR_CHECKOUT"
    ) {
      throw new Error(
        "The checkout-ready status was not returned."
      );
    }

    showConfirmation(
      "Proposal Accepted",
      "Thank you. Your proposal has been accepted."
    );
  } catch (error) {
    console.error(
      "Proposal acceptance failed:",
      error
    );

    button.disabled =
      false;

    button.textContent =
      "Sign & Accept Proposal";

    showMessage(
      error?.message ||
      "Unable to accept the proposal.",
      true
    );
  }
}

async function continueToCheckout() {
  hideMessage();

  const button =
    $("continueCheckoutButton");

  button.disabled = true;
  button.textContent =
    "Opening Review & Confirm…";

  try {
    if (runtimeEnvironment === "staging" && $("cashTermsConfirmed")) await ensureSignedIn();
    const issueEnrollment =
      httpsCallable(
        functions,
        "issueProposalEnrollmentHandoff"
      );

    const response =
      await issueEnrollment({
        proposalId,
        clientReviewToken:
          token,
        delivery:
          "local"
      });

    if (response.data?.intakeComplete) {
      showConfirmation("Paperwork Complete", "Your Intake is complete. Management will verify the payment separately.");
      button.hidden = true;
      return;
    }
    const enrollmentPath =
      String(
        response.data?.intakePath || response.data?.enrollmentPath || ""
      ).trim();

    if (!enrollmentPath) {
      throw new Error(
        "Review & Confirm is not available."
      );
    }

    window.location.assign(
      enrollmentPath
    );
  } catch (error) {
    console.error(
      "Review & Confirm handoff failed:",
      error
    );

    button.disabled = false;
    button.textContent =
      "Continue to Review & Confirm";

    showMessage(
      error?.message ||
      "Unable to continue to Review & Confirm.",
      true
    );
  }
}

$("acceptProposalButton")
  .addEventListener(
    "click",
    acceptProposal
  );

$("submitMembershipChoiceButton")
  .addEventListener(
    "click",
    submitMembershipChoice
  );

$("continueCheckoutButton")
  .addEventListener(
    "click",
    continueToCheckout
  );

loadProposal().catch(
  (error) => {
    console.error(
      "Unable to load client proposal:",
      error
    );

    $("proposalContent").hidden =
      true;

    $("proposalStatus")
      .textContent =
      "Link Unavailable";

    $("proposalStatus")
      .classList
      .add("error");

    showMessage(
      error?.message ||
      "This proposal review link is unavailable.",
      true
    );
  }
);
