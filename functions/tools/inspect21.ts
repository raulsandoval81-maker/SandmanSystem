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
function proposalReceiptRecipient(proposal: Data): string {
  const locked = proposal.lockedSnapshot || {};
  const prospects = [locked.prospect, proposal.prospect];
  const contacts = [locked.contact || locked.parent, proposal.contact || proposal.parent];
  return [...prospects.flatMap(prospect => [prospect?.email, prospect?.parentEmail, prospect?.primaryContactEmail]),
    ...contacts.flatMap(contact => [contact?.email, contact?.parentEmail])]
    .map(email).find(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !value.endsWith(".invalid")) || "";
}

export async function inspect(db: Firestore, verified: string) {
  const recipient = clean(verified);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.endsWith(".invalid")) {
    throw new Error("Independent verification required");
  }
  return db.runTransaction(async tx => {
    const ref = db.doc("proposals/" + id);
    const proposal = await tx.get(ref);
    if (!proposal.exists) throw new Error("Missing case");
    const p = proposal.data()!;
    const [tokens, receipts, submissions, history] = await Promise.all([
      tx.get(db.collection("intakeTokens").where("proposalId", "==", id).limit(2)),
      tx.get(ref.collection("delivery").select("status").limit(1)),
      tx.get(db.collection("intakes").where("proposalId", "==", id).select("proposalId").limit(1)),
      tx.get(ref.collection("history").select("event", "intakeTokenId")),
    ]);
    const invitation = tokens.size === 1 ? tokens.docs[0] : undefined;
    const t = invitation?.data() || {};
    const direct = invitation && (await tx.getAll(db.doc("intakes/" + invitation.id), {fieldMask: ["proposalId"]}))[0];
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
    const flags = {
      verifiedCheck: verified,
      signedTermsMatch: !!p.clientAcceptance?.signedAt && isDeepStrictEqual(locked, p.clientAcceptance.signedSnapshot),
      liveContactMatches: agrees(live.emails, recipient),
      lockedContactMatches: agrees(signed.emails, recipient),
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
    const signedAmountMatches = locked.pricing?.prepaidTerms?.amountCents === 96000;
    const ownershipMatches = t.proposalId === id && !!p.locationId && flags.locationMatches;
    const known = !!invitation;
    return {
      ...flags, signedAmountMatches, ownershipMatches,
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
  }, {readOnly: true});
}

if (require.main === module) {
  (async () => {
    if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error();
    const db = getFirestore(initializeApp({projectId: "sandmandashboard"}));
    const result = await inspect(db, process.env.VERIFIED_GUARDIAN || "");
    if (Object.values(result).some(v => v !== null && typeof v !== "boolean")) throw new Error();
    console.log(JSON.stringify(result));
  })().catch(() => {
    console.error("Inspection unavailable. No case evidence released.");
    process.exitCode = 1;
  });
}
