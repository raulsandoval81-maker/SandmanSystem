import { FieldValue } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { classifyAthlete } from "./authoritativeXpService";
import { resolveScheduledSpartanDelivery } from "./spartanDeliverySchedule";
import { honorSessionIdentity } from "./honorSessionIdentity";
import { spartanRefs } from "./spartanSessions";

/** Caller has already authenticated the athlete and verified the open session. */
export function createHonorSubmission(
  previous: FirebaseFirestore.DocumentData | undefined,
  body: string,
  expectedRevision: number,
) {
  const revision = previous?.submissionRevision ?? (previous ? 1 : 0);
  if (previous?.status === "pending" && previous.body === body && revision === expectedRevision + 1) {
    return { duplicate: true as const, revision };
  }
  if (revision !== expectedRevision || (previous && previous.status !== "needs_revision")) {
    throw new HttpsError("failed-precondition", "This Honor submission is no longer editable.");
  }
  const submittedAt = FieldValue.serverTimestamp();
  return {
    duplicate: false as const,
    revision: revision + 1,
    fields: {
      body,
      status: "pending",
      submittedAt,
      firstSubmittedAt: previous?.firstSubmittedAt ?? previous?.submittedAt ?? submittedAt,
      submissionRevision: revision + 1,
    },
  };
}

export function honorSessionKey(segment: number, sessionN: number) {
  return `HON${segment === 1 ? "" : segment}-${String(sessionN).padStart(3, "0")}`;
}

export async function runHonorSubmission(
  db: FirebaseFirestore.Firestore,
  uid: string,
  athleteId: string,
  data: Record<string, unknown>,
) {
  const key = typeof data.key === "string" ? data.key : "";
  const identity = honorSessionIdentity(key);
  if (!identity) throw new HttpsError("invalid-argument", "Choose an approved Honor session.");
  const { segmentId, sessionN } = identity;
  const segment = Number(segmentId.slice(7));
  const ref = db.doc(`laneSubmissions/${athleteId}`);
  const openRef = ref.collection("honorDelivery").doc("active");
  const schedule = spartanRefs(db, athleteId, 1).progress.parent.doc("scheduleOverride");
  return db.runTransaction(async tx => {
    const [athleteSnap, submissionSnap, openSnap, policySnap, scheduleSnap] = await Promise.all([
      tx.get(db.doc(`athletes/${athleteId}`)), tx.get(ref), tx.get(openRef),
      tx.get(db.doc("spartanDeliverySettings/system")), tx.get(schedule),
    ]);
    const athlete = athleteSnap.data();
    if (!athlete || (athlete.authUid ?? athleteId) !== uid) {
      throw new HttpsError("permission-denied", "Only the athlete can open or submit Honor.");
    }
    const track: "f8" | "f4" = classifyAthlete(athlete, athleteId) === "F8" ? "f8" : "f4";
    const stripe = Number(athlete.stripeCount ?? athlete.stripesEarned ?? 0);
    const tier = /^T([0-4])$/.exec(String(athlete.progressionTier ?? athlete.tier ?? "").trim().toUpperCase());
    const tierN = Number(tier?.[1] ?? -1);
    const unlock = athlete.unlocks?.honor === true;
    const eligible = track === "f8"
      ? tierN > 0 && (unlock || tierN > 1 || stripe >= 1)
      : unlock || stripe >= 2;
    if (!eligible || [athlete.status, athlete.state].some(value => String(value).toLowerCase() === "suspended")) {
      throw new HttpsError("permission-denied", "Honor is unavailable for this athlete.");
    }

    const rows = submissionSnap.data() ?? {};
    const entries = new Map<number, { key: string; row: FirebaseFirestore.DocumentData }>();
    for (const [savedKey, row] of Object.entries(rows)) {
      const saved = honorSessionIdentity(savedKey);
      if (saved?.segmentId !== segmentId || row?.lane !== "honor") continue;
      if (entries.has(saved.sessionN)) {
        throw new HttpsError("failed-precondition", "Conflicting Honor records need Coach review.");
      }
      entries.set(saved.sessionN, { key: savedKey, row });
    }
    const existing = entries.get(sessionN);
    if (existing && existing.key !== key) {
      if (data.action === "honor-submit") throw new HttpsError("failed-precondition", "Reload the original Honor submission.");
      return { state: "existing", key: existing.key, revision: existing.row.submissionRevision ?? 1 };
    }
    const opened = openSnap.data();
    if (data.action === "honor-submit") {
      const body = typeof data.body === "string" ? data.body.trim() : "";
      const revision = data.revision;
      if (!body || body.length > 12000 || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
        throw new HttpsError("invalid-argument", "Valid Honor evidence and revision are required.");
      }
      if (!existing && opened?.key !== key) {
        throw new HttpsError("failed-precondition", "Open the scheduled Honor session first.");
      }
      const next = createHonorSubmission(existing?.row, body, revision);
      if (!next.duplicate) {
        if (existing) {
          tx.create(ref.collection("honorRevisions").doc(`${key}-${revision}`), existing.row);
        }
        tx.set(ref, { [key]: {
          ...next.fields, ...identity, lane: "honor",
          athleteUid: athleteId, athleteName: athlete.fullName ?? athlete.athleteName ?? "",
        } }, { merge: true });
        if (opened?.key === key) tx.delete(openRef);
      }
      return { state: "pending", duplicate: next.duplicate, revision: next.revision };
    }
    if (existing) return { state: "existing", key, revision: existing.row.submissionRevision ?? 1 };
    if (opened) return { state: "existing", key: opened.key, revision: 0 };

    const policy = policySnap.data();
    const activeSegment = policy?.honorSegment ?? "segment1";
    const settings = scheduleSnap.data();
    if (segmentId !== activeSegment || key !== honorSessionKey(segment, sessionN)) {
      throw new HttpsError("failed-precondition", "This Honor session is outside the active segment.");
    }
    const scheduled = policy?.enabled === true;
    let nextSessionN = 1;
    if (scheduled) {
      while (["pending", "approved", "closed"].includes(entries.get(nextSessionN)?.row.status)) nextSessionN++;
    } else {
      for (const [n, { row }] of entries) {
        if (["approved", "closed"].includes(row.status)) nextSessionN = Math.max(nextSessionN, n + 1);
      }
    }
    if (sessionN !== nextSessionN) {
      throw new HttpsError("failed-precondition", "This is not the next Honor session.");
    }
    const last = entries.get(nextSessionN - 1)?.row;
    const toMillis = (value: any) => typeof value === "number" ? value : value?.toMillis?.();
    const previous = last ? {
      sessionN: nextSessionN - 1, track, status: "submitted" as const,
      firstSubmittedAt: toMillis(scheduled
        ? last.firstSubmittedAt ?? last.submittedAt ?? last.closedAt ?? last.reviewedAt
        : last.closedAt ?? last.reviewedAt),
    } : undefined;
    const decision = resolveScheduledSpartanDelivery({
      now: Date.now(), track, eligible: true, supervisedDelivery: true,
      policy: scheduled ? { enabledAt: policy.enabledAt,
        calendars: { f8: ["Mon", "Thu"], f4: ["Mon", "Tue", "Thu", "Fri"] } }
        : { enabledAt: 0, calendars: { f8: ["Tue", "Thu", "Sat"], f4: ["Tue", "Thu", "Sat"] } },
      override: scheduled ? settings as Parameters<typeof resolveScheduledSpartanDelivery>[0]["override"] : undefined,
      sessionCount: segment === 1 ? 39 : 40, nextWorkoutN: nextSessionN, previous,
    });
    if (decision.state !== "ready") return decision;
    tx.create(openRef, { key, ...identity, openedAt: FieldValue.serverTimestamp() });
    return { state: "existing", key, revision: 0 };
  });
}
