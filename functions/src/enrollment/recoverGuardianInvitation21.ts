import { isDeepStrictEqual } from "node:util";
import { Firestore, getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { MANAGEMENT_STAFF_ROLES, isAuthorizedStaffRecord, normalizeStaffRecord,
  requireStaffLocation, requireActiveStaff } from "../services/staffAuthorization";
import { cashReceiptDetails, proposalReceiptRecipient, receiptReservation } from "./combinedEnrollmentReceipt";
import { requireVerifiedCashCheckIntakePayment } from "./requireVerifiedCashCheckIntakePayment";

const id = "P-000021";
const clean = (v: unknown) => typeof v === "string" ? v.trim().toLowerCase() : "";
type Data = Record<string, any>;

function contacts(p: Data) {
  const q = p.prospect;
  const sources = [p.contact, p.parent];
  return {
    emails: [q?.email, q?.parentEmail, q?.primaryContactEmail, p.email, p.parentEmail,
      ...sources.flatMap(c => [c?.email, c?.parentEmail])],
    names: [q?.primaryContactName, q?.parentName, p.parentName,
      ...sources.flatMap(c => [c?.name, c?.parentName])]
  };
}

function agrees(values: unknown[], expected: string) {
  const supplied = values.filter(v => v != null && v !== "");
  return !!expected && supplied.length > 0 && supplied.every(v => clean(v) === expected);
}

// No caller-selected proposal, invitation or replacement address.
export async function inspectOrRepair(db: Firestore, uid: string, input: Data) {
  const recipient = clean(input.confirmedRecipient);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.endsWith(".invalid") ||
      !["inspect", "repair"].includes(input.mode)) {
    throw new HttpsError("invalid-argument", "Confirm the verified guardian recipient and operation.");
  }
  return db.runTransaction(async tx => {
    const staff = (await tx.get(db.doc("staff/" + uid))).data() || {};
    if (!isAuthorizedStaffRecord(staff, MANAGEMENT_STAFF_ROLES)) {
      throw new HttpsError("permission-denied", "Active Management access required.");
    }
    const ref = db.doc("proposals/" + id);
    const proposal = await tx.get(ref);
    const p = proposal.data() || {};
    const actor = normalizeStaffRecord(staff);
    requireStaffLocation({role: actor.role, staff: actor}, p.locationId);
    const [tokens, receipts, submissions, history] = await Promise.all([
      tx.get(db.collection("intakeTokens").where("proposalId", "==", id).limit(2)),
      tx.get(ref.collection("delivery").limit(1)),
      tx.get(db.collection("intakes").where("proposalId", "==", id).limit(1)),
      tx.get(ref.collection("history")),
    ]);
    const invitation = tokens.size === 1 ? tokens.docs[0] : undefined;
    const t = invitation?.data() || {};
    const direct = invitation && await tx.get(db.doc("intakes/" + invitation.id));
    const locked = p.lockedSnapshot || {};
    const live = contacts(p);
    const signed = contacts(locked);
    const guardian = clean(t.prefill?.parentName);
    const athlete = locked.athletes?.[0];
    const name = clean(athlete?.name || athlete?.fullName || athlete?.athleteName ||
      [athlete?.first, athlete?.last].filter(Boolean).join(" "));
    let verified = false;
    try {
      const payment = cashReceiptDetails(p);
      verified = payment.method === "check" && payment.amount === 96000 &&
        await requireVerifiedCashCheckIntakePayment(db, tx, {proposalId: id, locationId: p.locationId});
    } catch (err) {
      if ((err as Data).code !== "failed-precondition") throw err;
    }
    const now = Date.now();
    // Run 52688570159: only the signed email fields were absent. Never
    // classify whitespace, malformed values or a secondary conflict as absent.
    const signedTermsMatch = !!p.clientAcceptance?.signedAt &&
      isDeepStrictEqual(locked, p.clientAcceptance.signedSnapshot);
    const signedEmailsAbsent = signedTermsMatch && signed.emails.every(v => v == null || v === "");
    const lockedContactMatches = agrees(signed.emails, recipient);
    const liveProspectMatches = proposalReceiptRecipient({prospect: p.prospect}) === recipient;
    const flags = {
      verifiedCheck: verified,
      signedTermsMatch,
      signedAmountMatches: locked.pricing?.prepaidTerms?.amountCents === 96000,
      ownershipMatches: t.proposalId === id,
      liveContactMatches: agrees(live.emails, recipient),
      signedContactSafe: lockedContactMatches || (signedEmailsAbsent && liveProspectMatches),
      receiptRecipientMatches: proposalReceiptRecipient(p) === recipient,
      singleInvitation: !!invitation,
      guardianMatches: agrees(live.names, guardian) && agrees(signed.names, guardian),
      athleteMatches: locked.athletes?.length === 1 && !!name && name === clean(t.prefill?.athleteName),
      locationMatches: t.locationId === p.locationId,
      guardianRoute: t.source === "management_enrollment" && t.mode === "new_athlete" &&
        t.intakeAudience === "parent_guardian" && t.intakeRoute === "parent" &&
        !t.earlyCashCheckOwnerUid && !p.earlyCashCheckIntakeTokenId && !t.existingAthleteUid && !p.existingAthleteUid,
      unused: t.used === false && t.status === "invited" && !t.usedAt && !t.submittedAt && !t.supersededAt,
      unexpired: Number.isSafeInteger(t.exp) && t.exp > now,
      noReceipt: receipts.empty,
      noSubmission: submissions.empty && direct?.exists === false,
      noDelivery: !!invitation && !Object.keys(t).some(k => /^(delivery|delivered|twoC|combined|sent|recipient|prefillHydrated|guardianRecovery)/i.test(k)),
      clearHistory: !history.docs.some(d => {
        const h = d.data();
        return (h.intakeTokenId && h.intakeTokenId !== invitation?.id) ||
          (/INTAKE|RECEIPT/i.test(h.event) && h.event !== "INTAKE_INVITE_CREATED");
      }),
    };
    const prefillMatches = clean(t.prefill?.email) === recipient;
    const missing = t.prefill?.email == null || t.prefill.email === "";
    const eligible = missing && Object.values(flags).every(Boolean);
    const revision = [proposal, invitation].map(s => s?.updateTime?.seconds + "." + s?.updateTime?.nanoseconds).join("/");
    if (input.mode === "inspect") return {flags, lockedContactMatches, signedEmailsAbsent, liveProspectMatches, prefillMatches, missing, eligible, revision};
    if (!eligible || input.reviewedRevision !== revision || !invitation ||
        receiptReservation({}, t, recipient, invitation.id, now) !== "SEND") {
      throw new HttpsError("failed-precondition", "Stop and review the invitation again.");
    }
    tx.update(invitation.ref, {"prefill.email": proposalReceiptRecipient(p),
      guardianRecovery: {by: uid, at: FieldValue.serverTimestamp()}});
    return {repaired: true};
  });
}

export const recoverGuardianInvitation21 = onCall(async req => {
  const actor = await requireActiveStaff(req.auth?.uid, MANAGEMENT_STAFF_ROLES);
  return inspectOrRepair(getFirestore(), actor.uid, req.data || {});
});
