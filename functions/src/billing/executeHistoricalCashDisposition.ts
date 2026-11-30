import { HttpsError, onCall } from "firebase-functions/v2/https";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { requireProposalLocationAccess, requireProposalStaffAccess } from "../proposals/proposalAccess";
import { validateHistoricalCashDisposition } from "./historicalCashDisposition";

const clean = (value: unknown) => String(value ?? "").trim();

function nextMonthFifth(period: string): string {
  const [year, month] = period.split("-").map(Number);
  const date = new Date(Date.UTC(year, month, 5));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-05`;
}

/** Posts an already-recorded credit or confirms an externally completed cash refund. */
export const executeHistoricalCashDisposition = onCall(async req => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in to Management.");
  if (req.data?.confirmed !== true) {
    throw new HttpsError("invalid-argument", "Explicit execution confirmation is required.");
  }
  const proposalId = clean(req.data?.proposalId);
  const executionReference = clean(req.data?.executionReference);
  if (!proposalId || executionReference.length < 4 || executionReference.length > 200) {
    throw new HttpsError("invalid-argument", "Proposal ID and a 4–200 character execution reference are required.");
  }
  const actor = await requireProposalStaffAccess(req.auth.uid);
  const db = getFirestore();
  const ref = db.collection("proposals").doc(proposalId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Proposal not found.");
    const proposal = snap.data() || {};
    requireProposalLocationAccess(actor, proposal.locationId);
    if (clean(proposal.status).toUpperCase() !== "DRAFT" || clean(proposal.clientReview?.tokenHash)) {
      throw new HttpsError("failed-precondition", "Execute the disposition before issuing family review.");
    }
    const disposition = proposal.historicalCashDisposition || {};
    if (disposition.status === "executed") {
      return { ok: true, proposalId, idempotent: true, disposition };
    }
    if (disposition.status !== "recorded" ||
        !["future_month_credit_pending", "refund_pending"].includes(disposition.kind)) {
      throw new HttpsError("failed-precondition", "A pending credit or refund decision is required.");
    }
    const priorPayments = Array.isArray(proposal.priorPayments) ? proposal.priorPayments : [];
    const monthlyMembershipCents = Math.round(Number(proposal.pricing?.monthlyBalance) * 100);
    const enrollmentFeeCents = Math.round(Number(proposal.pricing?.enrollmentBase) * 100);
    const decision = validateHistoricalCashDisposition({
      priorPayments, monthlyMembershipCents, enrollmentFeeCents,
      kind: disposition.kind, amountCents: disposition.amountCents,
      targetPeriod: disposition.targetPeriod,
    });
    if (decision.ledgerFingerprint !== disposition.ledgerFingerprint) {
      throw new HttpsError("failed-precondition", "The historical ledger changed after the disposition was recorded.");
    }
    if (decision.kind === "future_month_credit_pending" &&
        decision.amountCents !== monthlyMembershipCents) {
      throw new HttpsError("failed-precondition", "A future billing transition requires a full-month credit; partial credits need revised family terms.");
    }
    const executed = {
      ...disposition, status: "executed",
      executionReference,
      executedBy: req.auth!.uid, executedByName: actor.fullName || null,
      executedAt: FieldValue.serverTimestamp(),
      creditApplied: decision.kind === "future_month_credit_pending",
      refundExecuted: decision.kind === "refund_pending",
      checkoutAuthorized: false,
    };
    const pricing = proposal.pricing || {};
    const updates: Record<string, unknown> = {
      historicalCashDisposition: executed,
      updatedBy: req.auth!.uid, updatedAt: FieldValue.serverTimestamp(),
    };
    if (decision.kind === "future_month_credit_pending") {
      updates.pricing = {
        ...pricing,
        firstRecurringChargeDate: nextMonthFifth(decision.targetPeriod!),
      };
      updates.historicalCashCredit = {
        period: decision.targetPeriod, amountCents: decision.amountCents,
        ledgerFingerprint: decision.ledgerFingerprint,
        executionReference,
      };
    }
    tx.update(ref, updates);
    tx.create(ref.collection("history").doc(), {
      proposalId, event: decision.kind === "future_month_credit_pending"
        ? "HISTORICAL_CASH_CREDIT_APPLIED" : "HISTORICAL_CASH_REFUND_CONFIRMED",
      kind: decision.kind, amountCents: decision.amountCents,
      targetPeriod: decision.targetPeriod, executionReference,
      createdBy: req.auth!.uid, createdByName: actor.fullName || null,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { ok: true, proposalId, disposition: {
      kind: decision.kind, amountCents: decision.amountCents,
      targetPeriod: decision.targetPeriod, creditApplied: executed.creditApplied,
      refundExecuted: executed.refundExecuted,
    }};
  });
});
