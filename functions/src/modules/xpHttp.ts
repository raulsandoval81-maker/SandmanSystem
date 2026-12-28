import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import cors from "cors";
import { awardReceiptKey, dispatchAuthoritativeXp } from "../services/authoritativeXpService";
import admin from "firebase-admin";
import { COACH_STAFF_ROLES, requireActiveStaff, requireCoachAthleteAccessById } from "../services/staffAuthorization";

import { honorSessionIdentity } from "../services/honorSessionIdentity";
import { listWeekendClinicRoster } from "../services/weekendClinicAccess";
import { CLOSE_RECORDED_HONOR, recordedHonorReviewPlan, recordedHonorReviewRequest } from "../services/honorReviewReconciliationPolicy";

const corsMw = cors({ origin: true });

function normalizeKind(kind: any): string {
  const raw = String(kind ?? "").trim();
  const up = raw.toUpperCase();

  // Canonicalize common aliases/case
  if (up === "ATTENDANCE") return "ATTENDANCE";
  if (up === "STRENGTH") return "STRENGTH";
  if (up === "HONOR") return "HONOR";

  // Daily Grind frontend → xpEngine contract
  if (up === "DAILY_GRIND") return "ATTENDANCE";

  // Arena kinds should pass through exactly as you use them
  // (e.g., "ARENA/BATTLE", "ARENA/PODIUM", "ARENA/STYLEIQ")
  if (up.startsWith("ARENA/")) return up;

  // Dev kinds (if you use them)
  if (up.startsWith("DEV/")) return up;

  // Otherwise return as-is (xpEngine will decide)
  return raw;
}

async function closeRecordedHonorReview(coachUid: string, payload: unknown) {
  const { uid, key } = recordedHonorReviewRequest(payload);
  const identity = honorSessionIdentity(key);
  if (!identity) throw new Error("INVALID_HONOR_SESSION_KEY");
  const db = getFirestore();
  const receiptId = awardReceiptKey(uid, "lane-submission:honor:" + key);
  const liveRef = db.collection("laneSubmissions").doc(uid);
  const archiveRef = db.collection("laneHistory").doc(uid + "__" + key);
  const receiptRef = db.collection("xpAwardReceipts").doc(receiptId);
  return db.runTransaction(async tx => {
    const [live, archive, receipt] = await tx.getAll(liveRef, archiveRef, receiptRef);
    const plan = recordedHonorReviewPlan({ uid, key, coachUid, receiptId,
      expectedSegment: identity.segmentId, expectedSession: identity.sessionN,
      submission: live.data()?.[key], archive: archive.data(), receipt: receipt.data() });
    if (!plan.alreadyClosed) {
      const now = FieldValue.serverTimestamp();
      tx.update(liveRef, Object.fromEntries(Object.entries({
        ...plan.changes, closedAt: now, reviewedAt: now,
      }).map(([field, value]) => [key + "." + field, value])));
    }
    return { ok: true, operation: CLOSE_RECORDED_HONOR,
      alreadyClosed: plan.alreadyClosed, awardedAmount: plan.awardedAmount, newXp: 0 };
  });
}

export const xpHttp = onRequest((req, res) => {
  corsMw(req, res, async () => {
    if (req.method === "OPTIONS") return res.status(204).send("");
    if (req.method !== "POST") return res.status(405).send("POST only");

    try {
      const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
      if (!bearer) return res.status(401).json({ ok: false, error: "Authentication required" });
      const decoded = await admin.auth().verifyIdToken(bearer);
      const coachUid = decoded.uid;
      const payload = req.body?.data ?? req.body ?? {};
      const actor = await requireActiveStaff(coachUid, COACH_STAFF_ROLES, "Active Coach access required.");
      if (payload.action === "listWeekendClinicRoster") {
        return res.status(200).json(await listWeekendClinicRoster(actor, payload));
      }
      // Only the clinic kind uses the transaction-scoped host/assignment authorization.
      if (String(payload.kind ?? "").trim().toUpperCase() !== "WEEKEND_CLINIC"
        || payload.action === "closeRecordedHonorReview" || payload.kind === CLOSE_RECORDED_HONOR) {
        await requireCoachAthleteAccessById(actor, payload.uid);
      }

      // This operation never enters XP dispatch. Its non-award kind also fails
      // closed on older servers because there is no valid award amount or plan.
      if (payload.action === "closeRecordedHonorReview" || payload.kind === CLOSE_RECORDED_HONOR) {
        const out = await closeRecordedHonorReview(coachUid, payload);
        return res.status(200).json(out);
      }

      // ✅ normalize at the choke point (affects all 4 pages)
      payload.kind = normalizeKind(payload.kind);

      const out = await dispatchAuthoritativeXp(coachUid, payload);
      return res.status(200).json(out);
    } catch (e: any) {
      const msg = e?.message || "XP failed";
      const status = e?.code === "auth/argument-error" || e?.code === "unauthenticated" ? 401
        : e?.code === "permission-denied" ? 403 : 400;
      return res.status(status).json({ ok: false, error: msg });
    }
  });
});
