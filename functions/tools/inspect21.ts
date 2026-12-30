import {evidence} from "./inspect21.output";
// Read-only projection of #1530 e57ebe5. No callable, staff impersonation or repair mode.
import {isDeepStrictEqual} from "node:util";
import {initializeApp} from "firebase-admin/app";
import {Firestore, getFirestore} from "firebase-admin/firestore";
import {cashReceiptDetails} from "../src/enrollment/combinedEnrollmentReceipt";
import {requireVerifiedCashCheckIntakePayment} from "../src/enrollment/requireVerifiedCashCheckIntakePayment";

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

// Mirror the private recipient selector in combinedEnrollmentReceipt.
const email = (value: unknown) => String(value || "").trim().toLowerCase();
const usable = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !value.endsWith(".invalid");

function recipientEvidence(proposal: Data, recipient: string, signedTermsMatch: boolean) {
  const locked = proposal.lockedSnapshot || {};
  const prospect = (p: Data) => [p.prospect?.email, p.prospect?.parentEmail, p.prospect?.primaryContactEmail];
  const contact = (p: Data) => {
    const c = p.contact || p.parent;
    return [c?.email, c?.parentEmail];
  };
  // Preserve receipt selection order. Only the winning group can report a match.
  const groups = [prospect(locked), prospect(proposal), contact(locked), contact(proposal)];
  const candidates = groups.map(group => group.map(email).find(usable));
  const winner = candidates.findIndex(value => value !== undefined);
  const matches = winner >= 0 && candidates[winner] === recipient;

  // The Management prompt defaults to guardian-first order. It can be overridden.
  const q = locked.prospect || proposal.prospect || {};
  const initial = email(q.parentEmail || q.primaryContactEmail || q.email);
  // Only attribute locked fields to the signer when both snapshots match.
  const supplied = contacts(locked).emails.filter(v => v != null && v !== "");
  return {
    receiptRecipientMatches: matches,
    receiptLockedProspectMatches: matches && winner === 0,
    receiptLiveProspectMatches: matches && winner === 1,
    receiptLockedContactMatches: matches && winner === 2,
    receiptLiveContactMatches: matches && winner === 3,
    guardianPromptDefaultMatches: initial && !initial.endsWith(".invalid") ? initial === recipient : null,
    signedEmailsAbsent: signedTermsMatch ? supplied.length === 0 : null,
    signedEmailConflict: signedTermsMatch ? supplied.some(v => usable(clean(v)) && clean(v) !== recipient) : null,
    signedEmailInvalid: signedTermsMatch ? supplied.some(v => !usable(clean(v))) : null
  };
}

// Never propagate SDK messages, metadata, request paths or arbitrary error names.
class Diagnostic extends Error {
  constructor(readonly phase: string, readonly errorClass: string, readonly code: string) {
    super("Inspection failed");
  }
}

function failure(phase: string, error: unknown): Diagnostic {
  if (error instanceof Diagnostic) return error;
  const code = (error as {code?: unknown})?.code;
  if (typeof code === "number" && Number.isInteger(code) && code >= 1 && code <= 16) {
    return new Diagnostic(phase, "GrpcError", String(code));
  }
  const known = ["permission-denied", "unauthenticated", "unavailable", "deadline-exceeded",
    "failed-precondition", "not-found", "invalid-argument", "app/invalid-credential",
    "app/invalid-app-options", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND"];
  return new Diagnostic(phase, error instanceof TypeError ? "TypeError" : "Error",
    typeof code === "string" && known.includes(code) ? code : "UNKNOWN");
}

async function at<T>(phase: string, run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (error) { throw failure(phase, error); }
}

export async function inspect(db: Firestore, verified: string) {
  const recipient = clean(verified);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.endsWith(".invalid")) {
    throw new Diagnostic("recipient", "InputError", verified ? "INVALID" : "MISSING");
  }
  return at("transaction", () => db.runTransaction(async tx => {
    const ref = db.doc("proposals/" + id);
    const proposal = await at("proposal", () => tx.get(ref));
    if (!proposal.exists) throw new Diagnostic("proposal", "DataError", "NOT_FOUND");
    const p = proposal.data()!;
    const [tokens, receipts, submissions, history] = await Promise.all([
      at("invitations", () => tx.get(db.collection("intakeTokens").where("proposalId", "==", id).limit(2))),
      at("delivery", () => tx.get(ref.collection("delivery").select("status").limit(1))),
      at("submissions", () => tx.get(db.collection("intakes").where("proposalId", "==", id).select("proposalId").limit(1))),
      at("history", () => tx.get(ref.collection("history").select("event", "intakeTokenId"))),
    ]);
    const invitation = tokens.size === 1 ? tokens.docs[0] : undefined;
    const t = invitation?.data() || {};
    const direct = invitation && (await at("direct", () => tx.getAll(db.doc("intakes/" + invitation.id), {fieldMask: ["proposalId"]})))[0];
    return at("predicates", async () => {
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
          await at("payment", () => requireVerifiedCashCheckIntakePayment(db, tx, {proposalId: id, locationId: p.locationId}));
      } catch (err) {
        if ((err as Data).code !== "failed-precondition") throw err;
      }
      const now = Date.now();
      const signedTermsMatch = !!p.clientAcceptance?.signedAt && isDeepStrictEqual(locked, p.clientAcceptance.signedSnapshot);
      // Diagnostic fields must never participate in the recovery eligibility gate.
      const {receiptRecipientMatches, ...diagnostics} = recipientEvidence(p, recipient, signedTermsMatch);
      const flags = {
        verifiedCheck: verified,
        signedTermsMatch,
        liveContactMatches: agrees(live.emails, recipient),
        lockedContactMatches: agrees(signed.emails, recipient),
        receiptRecipientMatches,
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
      const signedAmountMatches = locked.pricing?.prepaidTerms?.amountCents === 96000;
      const ownershipMatches = t.proposalId === id && !!p.locationId && flags.locationMatches;
      const known = !!invitation;
      return {
        ...flags, ...diagnostics, signedAmountMatches, ownershipMatches,
        competingInvitation: tokens.size > 1,
        guardianAudience: known ? t.intakeAudience === "parent_guardian" : null,
        prefillMatches: known ? prefillMatches : null,
        emailMissing: known ? missing : null,
        emailConflicts: known ? !missing && !prefillMatches : null,
        used: known && typeof t.used === "boolean" ? t.used : null,
        expired: known && Number.isSafeInteger(t.exp) ? !flags.unexpired : null,
        sent: known ? t.deliveryStatus === "SENT" || t.twoCEmailStatus === "SENT" : null,
        sending: known ? t.twoCEmailStatus === "SENDING" : null,
        submissionFound: !submissions.empty || direct?.exists === true,
        eligible: missing && ownershipMatches && signedAmountMatches && Object.values(flags).every(Boolean)
      };
    });
  }, {readOnly: true}));
}

if (require.main === module) {
  (async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST) throw new Diagnostic("initialize", "InputError", "INVALID");
    const db = getFirestore(initializeApp({projectId: "sandmandashboard"}));
    const flags = await inspect(db, process.env.VERIFIED_GUARDIAN || "");
    console.log(await at("predicates", async () => evidence(flags)));
  })().catch(error => {
    const {phase, errorClass, code} = failure("initialize", error);
    console.log(JSON.stringify({phase, errorClass, code}));
    process.exitCode = 1;
  });
}
