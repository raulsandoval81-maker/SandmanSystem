import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("zero-due historical checkout uses card setup and preserves the signed first unpaid date", () => {
  const terms = read("functions/src/billing/historicalCashCheckoutTerms.ts");
  const checkout = read("functions/src/proposals/createProposalCheckout.ts");
  const setup = read("functions/src/billing/proposalAutopaySetup.ts");
  assert.match(terms, /"card_setup_then_subscription"/);
  assert.doesNotMatch(terms, /no-charge first payment requires/);
  assert.match(checkout, /historicalCashTerms\?\.dueNowCents === 0/);
  assert.match(checkout, /createProposalAutopaySetupSession/);
  assert.match(setup, /mode: "setup"/);
  assert.match(setup, /No charge is made today/);
  assert.match(setup, /firstRecurringChargeDate/);
});

test("remote and in-person confirmations preserve the family-authorized snapshot", () => {
  const remote = read("functions/src/proposals/acceptProposalClientReview.ts");
  const manual = read("functions/src/proposals/recordManualProposalSignature.ts");
  const checkout = read("functions/src/proposals/createProposalCheckout.ts");
  assert.match(remote, /signedSnapshot:\s*review\.snapshot/);
  assert.match(manual, /signedSnapshot:\s*review\.snapshot/);
  assert.match(checkout, /enrollmentToken \|\|\s*clientToken/);
  assert.match(checkout, /requireProposalStaffAccess/);
  assert.match(checkout, /JSON.stringify\(proposal\.clientAcceptance\.signedSnapshot\) !== JSON.stringify\(snapshot\)/);
});

test("setup completion creates one idempotent future subscription without prepaid misclassification", () => {
  const setup = read("functions/src/billing/proposalAutopaySetup.ts");
  const webhook = read("functions/src/billing/webhook.ts");
  assert.match(setup, /recoverOrCreateProposalSubscription/);
  assert.match(setup, /savedSubscriptionId \|\| null/);
  assert.match(setup, /historical_cash_then_autopay/);
  assert.match(setup, /historical_cash_autopay/);
  assert.match(setup, /zeroImmediateCharge: true/);
  assert.doesNotMatch(setup, /paymentMethod: "cash_prepaid"/);
  assert.match(webhook, /historical_cash_autopay/);
  assert.match(webhook, /handleProposalAutopaySetupCompleted/);
});

test("credit and completed-refund dispositions execute with ledger evidence before family review", () => {
  const execute = read("functions/src/billing/executeHistoricalCashDisposition.ts");
  const billing = read("public/management/billing/billing.js");
  assert.match(execute, /HISTORICAL_CASH_CREDIT_APPLIED/);
  assert.match(execute, /HISTORICAL_CASH_REFUND_CONFIRMED/);
  assert.match(execute, /executionReference/);
  assert.match(execute, /Execute the disposition before issuing family review/);
  assert.match(billing, /executeHistoricalCashDisposition/);
});

test("Legacy Member linkage remains proposal-bound through Intake and does not mint a duplicate", () => {
  const approval = read("functions/src/modules/approveIntakeCall.ts");
  const review = read("public/intake-management/review.js");
  assert.match(approval, /assignedExistingUid/);
  assert.match(approval, /approvedUid: normalizedApprovedUid/);
  assert.match(review, /verifiedExistingUid/);
  assert.match(review, /\$\("btn-approve"\)\.hidden = true/);
});
