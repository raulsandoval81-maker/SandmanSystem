import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const exported = read("functions/src/index.ts");

test("Payment Resolution uses the audited historical allocation and canonical payment services", () => {
  const workspace = read("public/management/manual-edge-case-proposal/tool.js");
  assert.match(workspace, /httpsCallable\(functions, "manualEdgeCaseProposal"\)/);
  assert.match(workspace, /mode:"preview"/);
  assert.match(workspace, /mode:"commit"/);
  assert.match(exported, /manualEdgeCaseProposal/);
  assert.match(exported, /recordProposalPriorPayment/);
  assert.match(exported, /recordProposalPrepaidCash/);
});

test("Agreement Resolution reuses canonical proposal draft creation and update", () => {
  const pricing = read("public/management/pricing/pricing.js");
  assert.match(pricing, /"createProposalDraft"/);
  assert.match(pricing, /"updateProposalDraft"/);
  assert.match(pricing, /confirmExistingAgreement: true/);
  assert.match(read("functions/src/proposals/createProposalDraft.ts"), /managementHistorical/);
});

test("Billing Transition exposes explicit renewal-autopay approval and setup", () => {
  const approval = read("functions/src/billing/approveProposalRenewalAutopay.ts");
  const setup = read("functions/src/billing/proposalAutopaySetup.ts");
  assert.match(approval, /export const approveProposalRenewalAutopay/);
  assert.match(setup, /export const createProposalAutopaySetup/);
  assert.match(exported, /approveProposalRenewalAutopay/);
  assert.match(exported, /createProposalAutopaySetup/);
});

test("Lifecycle Recovery reuses Secure Intake supersession and delivery callables", () => {
  const supersede = read("functions/src/enrollment/supersedeEnrollmentIntakeInvites.ts");
  const delivery = read("functions/src/enrollment/sendEnrollmentIntakeEmail.ts");
  assert.match(supersede, /export const supersedeEnrollmentIntakeInvites/);
  assert.match(supersede, /status: "superseded"/);
  assert.match(delivery, /export const sendEnrollmentIntakeEmail/);
  assert.match(exported, /supersedeEnrollmentIntakeInvites/);
  assert.match(exported, /sendEnrollmentIntakeEmail/);
});

test("Membership Resolution searches and links the verified Legacy Member without minting a duplicate", () => {
  const pricing = read("public/management/pricing/pricing.js");
  const approval = read("functions/src/modules/approveIntakeCall.ts");
  assert.match(pricing, /"searchManagementMembers"/);
  assert.match(approval, /assignedExistingUid/);
  assert.match(approval, /approvedUid: normalizedApprovedUid/);
  assert.match(exported, /searchManagementMembers/);
  assert.match(exported, /approveIntakeCall/);
});

test("Account & Financial Recovery reuses receipt and access-recovery services", () => {
  const receipt = read("functions/src/billing/sendProposalPrepaidCashReceipt.ts");
  const access = read("functions/src/access/issueAccessInvitation.ts");
  assert.match(receipt, /export const sendProposalPrepaidCashReceipt/);
  assert.match(access, /export const issueAccessInvitation/);
  assert.match(exported, /sendProposalPrepaidCashReceipt/);
  assert.match(exported, /issueAccessInvitation/);
});
