import { getApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { autoAwardStagingHonor, autoAwardStagingIron, autoAwardStagingSpartan } from "../../services/authoritativeXpService";
import { honorSessionIdentity } from "../../services/honorSessionIdentity";
import { SESSION_REVIEW_MS } from "../../services/sessionAutoAwardPolicy";
import { spartanRefs } from "../../services/spartanSessions";

/** Bounded, disabled-by-default staging pilot. Never scans production or a real roster. */
export const stagingSessionAutoAwards = onSchedule({ schedule: "0 */4 * * *", timeZone: "Etc/UTC", maxInstances: 1 }, async () => {
  if ((getApp().options.projectId ?? process.env.GCLOUD_PROJECT) !== "sandman-combat-staging") return;
  const db = getFirestore();
  const settings = (await db.doc("sessionAutoAwardSettings/staging").get()).data();
  const enabledSinceMs = settings?.enabledSince?.toMillis?.();
  if (settings?.enabled !== true || !Number.isSafeInteger(enabledSinceMs)
      || !Array.isArray(settings.syntheticAthleteIds) || settings.syntheticAthleteIds.length > 12) return;
  const now = Timestamp.now().toMillis();
  const due = (row: FirebaseFirestore.DocumentData, status: string) => {
    const ms = row.submittedAt?.toMillis?.();
    return row.status === status && Number.isSafeInteger(ms) && ms >= enabledSinceMs
      && now - ms >= SESSION_REVIEW_MS && row.flagged !== true && row.reviewHold !== true;
  };
  for (const athleteId of new Set<unknown>(settings.syntheticAthleteIds)) {
    if (typeof athleteId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(athleteId)) continue;
    const ref = db.doc(`laneSubmissions/${athleteId}`);
    const athlete = (await db.doc(`athletes/${athleteId}`).get()).data();
    if (athlete?.isSynthetic !== true && athlete?.synthetic !== true && athlete?.testOnly !== true) continue;
    const rows = (await ref.get()).data() ?? {};
    const run = async (award: () => Promise<unknown>, program: string) => {
      try { await award(); }
      catch (error: unknown) {
        const code = (error as { code?: string })?.code;
        if (code !== "failed-precondition" && code !== "permission-denied") {
          console.error("[stagingSessionAutoAwards] award attempt failed", { program, code });
        }
      }
    };
    for (const [key, row] of Object.entries(rows)) {
      if (key !== "strength_iron_logs" && row?.lane === "honor" && honorSessionIdentity(key) && due(row, "pending")) {
        await run(() => autoAwardStagingHonor(athleteId, key, row.submittedAt.toMillis()), "honor");
      }
    }
    for (const [key, row] of Object.entries(rows.strength_iron_logs ?? {}) as [string, FirebaseFirestore.DocumentData][]) {
      if (/^\d{4}-\d{2}-\d{2}_\d{4}$/.test(key) && row?.kind === "iron" && due(row, "pending")) {
        await run(() => autoAwardStagingIron(athleteId, key, row.submittedAt.toMillis()), "iron");
      }
    }
    const progress = (await spartanRefs(db, athleteId, 1).progress.get()).data();
    const n = progress?.nextSessionN ?? 1;
    if (Number.isSafeInteger(n) && n >= 1 && n <= 120) {
      const row = (await spartanRefs(db, athleteId, n).session.get()).data();
      if (row && Number.isSafeInteger(row.revision) && due(row, "submitted")) {
        await run(() => autoAwardStagingSpartan(athleteId, n, row.revision), "spartan");
      }
    }
  }
});
