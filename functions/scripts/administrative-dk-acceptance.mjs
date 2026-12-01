import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { Firestore, Timestamp } from "@google-cloud/firestore";
import { verifyStagingBoundary } from "../../scripts/staging/verify-staging-boundary.mjs";
import { validateStagingWebConfig } from "../../scripts/staging/validate-staging-config.mjs";

const boundary = await verifyStagingBoundary();
const web = validateStagingWebConfig();
if (boundary.projectId !== web.projectId || boundary.projectId !== "sandman-combat-staging") {
  throw new Error("Administrative DK acceptance is staging-only.");
}
const accessToken = String(process.env.SANDMAN_STAGING_ACCESS_TOKEN || "").trim();
const password = String(process.env.SANDMAN_STAGING_TEST_PASSWORD || "");
const runId = String(process.env.GITHUB_RUN_ID || "local").replace(/[^a-zA-Z0-9_-]/g, "");
if (!accessToken || password.length < 12 || !runId) throw new Error("Missing protected staging acceptance credentials.");
const credential = { getAccessToken: async () => ({ access_token: accessToken, expires_in: 3600 }) };
const app = initializeApp({ credential, projectId: boundary.projectId }, `administrative-dk-${runId}`);
const auth = getAuth(app);
const db = new Firestore({ projectId: boundary.projectId });
const managerUid = `staging-management-dk-${runId}`;
const managerEmail = `management.dk.${runId}@example.invalid`;
try {
  const existing = await auth.getUser(managerUid);
  if (existing.email !== managerEmail || existing.customClaims?.synthetic !== true) {
    throw new Error("Refusing to reuse a non-synthetic Management identity.");
  }
  await auth.updateUser(managerUid, { password });
} catch (error) {
  if (error.code !== "auth/user-not-found") throw error;
  await auth.createUser({ uid: managerUid, email: managerEmail, password, emailVerified: true });
}
await auth.setCustomUserClaims(managerUid, { synthetic: true, environment: "staging" });

const maxId = `staging-dk-max-${runId}`;
const warningId = `staging-dk-warning-${runId}`;
const decayIds = [1, 2, 3, 4].map(index => `staging-dk-${runId}-hit-${index}`);
const rank = xp => ({
  xp, xpCap: 800, stripeCount: 3, framework: "foundry8", ladderKey: "F8",
  journey: "zero2hero", tier: "T0", rankName: "Shadow",
});
const baseline = Timestamp.fromDate(new Date("2026-09-23T07:00:00.000Z"));
const batch = db.batch();
batch.set(db.doc(`staff/${managerUid}`), {
  synthetic: true, role: "management", status: "active",
  locationId: "santa-ynez-valley", locationIds: ["santa-ynez-valley"],
});
batch.set(db.doc(`athletes/${maxId}`), {
  synthetic: true, fullName: "Synthetic DK Max", publicName: "Synthetic Max",
  locationId: "santa-ynez-valley", primaryDiscipline: "wrestling",
  ...rank(700), lifetimeXp: 1200,
  disciplines: { wrestling: rank(700) }, promotionLocked: false,
  decay: { state: "DECAY_ACTIVE", points: 100, hits: 4, decayBaselineAt: baseline },
});
batch.set(db.doc(`athletes/${warningId}`), {
  synthetic: true, fullName: "Synthetic DK Warning", publicName: "Synthetic Warning",
  locationId: "santa-ynez-valley", primaryDiscipline: "wrestling",
  ...rank(400), lifetimeXp: 400,
  disciplines: { wrestling: rank(400) }, promotionLocked: true,
  decay: { state: "WARNING", points: 0, hits: 0, decayBaselineAt: baseline },
});
decayIds.forEach((id, index) => batch.set(db.doc(`decayHitReceipts/${id}`), {
  synthetic: true, athleteId: maxId, pointsApplied: 25,
  beforeXp: 800 - index * 25, afterXp: 775 - index * 25,
  createdAt: Timestamp.now(),
}));
await batch.commit();

const signIn = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(web.config.apiKey)}`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: managerEmail, password, returnSecureToken: true }),
});
const signInBody = await signIn.json();
if (!signIn.ok || !signInBody.idToken) throw new Error(`Synthetic Management sign-in failed (HTTP ${signIn.status}).`);
const call = async (name, data, expectedError = "") => {
  const response = await fetch(`https://us-central1-${boundary.projectId}.cloudfunctions.net/${name}`, {
    method: "POST",
    headers: { authorization: `Bearer ${signInBody.idToken}`, "content-type": "application/json" },
    body: JSON.stringify({ data }),
  });
  const body = await response.json();
  if (expectedError) {
    if (response.ok || !JSON.stringify(body).includes(expectedError)) {
      throw new Error(`${name} did not reject with ${expectedError}: ${response.status} ${JSON.stringify(body)}`);
    }
    return body;
  }
  if (!response.ok || !body.result?.ok) throw new Error(`${name} failed: ${response.status} ${JSON.stringify(body)}`);
  return body.result;
};

const restored = await call("createManagementXpAdjustment", {
  athleteUid: maxId, discipline: "wrestling", amount: 100,
  adjustmentId: `staging-max-${runId}`, category: "correction",
  semantic: "RESTORE_ALREADY_COUNTED_XP", sourceDecayReceiptIds: decayIds,
  confirmationReference: `staging-founder-${runId}`, confirmationAuthority: "FOUNDER",
  reason: "Synthetic aggregate paper tally confirms incorrect historical decay.",
});
if (restored.delta !== 100 || restored.lifetimeXpDelta !== 0 || restored.activeOnlyRestoration !== true) {
  throw new Error(`Active-only restoration accounting mismatch: ${JSON.stringify(restored)}`);
}
await call("createManagementXpAdjustment", {
  athleteUid: maxId, discipline: "wrestling", amount: 100,
  adjustmentId: `staging-max-duplicate-${runId}`, category: "correction",
  semantic: "RESTORE_ALREADY_COUNTED_XP", sourceDecayReceiptIds: decayIds,
  confirmationReference: `staging-founder-duplicate-${runId}`, confirmationAuthority: "FOUNDER",
  reason: "Synthetic duplicate restoration attempt.",
}, "SOURCE_DECAY_ALREADY_RESTORED");

const resolutionPayload = {
  athleteUid: warningId, resolutionId: `staging-warning-${runId}`,
  evidenceType: "AGGREGATE_PAPER_TALLY", verifiedActiveThrough: new Date().toISOString(),
  confirmationAuthority: "FOUNDER", confirmationReference: `staging-warning-evidence-${runId}`,
  reason: "Synthetic aggregate paper tally proves activity without exact attendance dates.",
};
const resolved = await call("resolveManagementInactivityState", resolutionPayload);
const retry = await call("resolveManagementInactivityState", { ...resolutionPayload, resolutionId: `staging-warning-retry-${runId}` });
if (resolved.priorState !== "WARNING" || retry.idempotent !== true) throw new Error("Administrative resolution idempotency failed.");

const [maxSnap, warningSnap] = await Promise.all([
  db.doc(`athletes/${maxId}`).get(), db.doc(`athletes/${warningId}`).get(),
]);
const max = maxSnap.data();
const warning = warningSnap.data();
if (max.xp !== 800 || max.lifetimeXp !== 1200 || max.stripeCount !== 3) throw new Error("Max fixture accounting changed unexpectedly.");
if (warning.xp !== 400 || warning.lifetimeXp !== 400 || warning.promotionLocked !== true || warning.decay?.state !== "CLEAR") {
  throw new Error("Warning fixture preservation failed.");
}
if (warning.lastAttendanceAt) throw new Error("Administrative resolution fabricated attendance.");
console.log(JSON.stringify({ ok: true, projectId: boundary.projectId, runId, maxId, warningId, authenticatedUid: managerUid }));
await db.terminate();
await deleteApp(app);
