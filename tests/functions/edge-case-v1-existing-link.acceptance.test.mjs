import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("Pricing selects an authorized canonical Member and carries its UID into proposal creation", () => {
  const pricing = read("public/management/pricing/pricing.js");
  const create = read("functions/src/proposals/createProposalDraft.ts");
  const update = read("functions/src/proposals/updateProposalDraft.ts");
  assert.match(pricing, /httpsCallable\(functions, "searchManagementMembers"\)/);
  assert.match(pricing, /selectExistingMember\(member\)/);
  assert.match(pricing, /existingAthleteUid: existingAthleteUid \|\| null/);
  for (const source of [create, update]) {
    assert.match(source, /collection\("athletes"\)/);
    assert.match(source, /athleteLocation/);
    assert.match(source, /athleteRecordMode: "existing"/);
  }
});

test("paid and early cash-check intake handoffs preserve the proposal-bound athlete", () => {
  const paid = read("functions/src/enrollment/supersedeEnrollmentIntakeInvites.ts");
  const early = read("functions/src/enrollment/earlyCashCheckIntake.ts");
  for (const source of [paid, early]) {
    assert.match(source, /proposal\.existingAthleteUid/);
    assert.match(source, /existingAthleteUid/);
    assert.match(source, /existingAthleteName/);
    assert.match(source, /athleteLocation/);
  }
});

test("Parent and Adult Intake preserve verified existing UID on ordinary enrollment submission", () => {
  const parent = read("public/intake-parent/parent.intake.js");
  const athlete = read("public/intake-athlete/athlete.intake.js");
  for (const source of [parent, athlete]) {
    assert.match(source, /const existingAthleteUid\s*=\s*String\(token\.existingAthleteUid/);
    assert.match(source, /existingAthleteUid:\s*existingAthleteUid/);
  }
});

test("Management review exposes only the assigned UID and canonical approval enforces identity and location", () => {
  const html = read("public/intake-management/review.html");
  const review = read("public/intake-management/review.js");
  const approve = read("functions/src/modules/approveIntakeCall.ts");
  assert.match(html, /id="existing-athlete-uid"[^>]*readonly/);
  assert.match(html, /id="btn-link-existing"/);
  assert.match(review, /verifiedExistingUid/);
  assert.match(review, /\$\("btn-approve"\)\.hidden = true/);
  assert.match(approve, /assignedExistingUid && normalizedApprovedUid !== assignedExistingUid/);
  assert.match(approve, /athleteLocation !== String\(intake\.locationId/);
  assert.match(approve, /requireVerifiedCashCheckIntakePayment/);
});
