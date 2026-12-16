type Row = Record<string, unknown>;

export const CLOSE_RECORDED_HONOR = "HONOR_RECONCILE_EXISTING";

export function recordedHonorReviewRequest(value: unknown) {
  const request = row(value);
  check(request.action === "closeRecordedHonorReview" && request.kind === CLOSE_RECORDED_HONOR &&
    Object.keys(request).length === 4 && typeof request.uid === "string" &&
    /^[A-Za-z0-9_-]{1,100}$/.test(request.uid) && typeof request.key === "string" && request.key.length <= 40,
  "INVALID_HONOR_CLOSE_REQUEST");
  return { uid: request.uid, key: request.key };
}

function row(value: unknown): Row {
  return value !== null && typeof value === "object" ? value as Row : {};
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

type StoredTimestamp = { seconds: number; nanoseconds: number };
function timestamp(value: unknown): StoredTimestamp | null {
  const t = row(value);
  const { seconds, nanoseconds } = t;
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds < 0 ||
      typeof nanoseconds !== "number" || !Number.isInteger(nanoseconds) || nanoseconds < 0 || nanoseconds >= 1e9) return null;
  return { seconds, nanoseconds };
}

export function recordedHonorReviewPlan(input: {
  uid: string; key: string; coachUid: string; receiptId: string; expectedSegment: string; expectedSession: number;
  submission: unknown; archive: unknown; receipt: unknown;
}) {
  const { uid, key, coachUid, receiptId, expectedSegment, expectedSession } = input;
  const submission = row(input.submission), archive = row(input.archive), receipt = row(input.receipt);
  check(submission.status === "pending" || submission.status === "closed", "HONOR_REVIEW_MUST_BE_PENDING");
  check(submission.lane === "honor", "NOT_AN_HONOR_SUBMISSION");
  check(submission.kind !== "remote_hiit", "REMOTE_HONOR_REQUIRES_SEPARATE_REVIEW");
  check(archive.athleteId === uid && archive.sourceAthleteId === uid && archive.sourceKey === key &&
    archive.sourceCollection === "laneSubmissions" && archive.historyType === "submission" && archive.lane === "honor" &&
    archive.status === "closed" && archive.segmentId === expectedSegment && archive.sessionN === expectedSession,
  "HISTORY_ARCHIVE_CONFLICT_REQUIRES_REVIEW");
  check((submission.segmentId === undefined || submission.segmentId === expectedSegment) &&
    (submission.sessionN === undefined || submission.sessionN === expectedSession),
  "HONOR_SUBMISSION_IDENTITY_CONFLICT");
  const currentTime = timestamp(submission.submittedAt), archiveTime = timestamp(archive.submittedAt);
  check(typeof submission.body === "string" && submission.body.trim() && submission.body === archive.body &&
    currentTime && archiveTime && currentTime.seconds === archiveTime.seconds && currentTime.nanoseconds === archiveTime.nanoseconds,
  "HONOR_SUBMISSION_VERSION_CONFLICT");
  const amount = row(receipt.result).delta;
  const awardTime = timestamp(receipt.createdAt);
  check(receipt.uid === uid && receipt.kind === "HONOR" && receipt.awardIdentity === "lane-submission:honor:" + key &&
    (amount === 5 || (amount === 10 && !/^F8[_-]/i.test(uid))) &&
    awardTime && (awardTime.seconds > currentTime.seconds ||
      (awardTime.seconds === currentTime.seconds && awardTime.nanoseconds >= currentTime.nanoseconds)),
  "HONOR_RECORDED_XP_RECEIPT_REQUIRED");
  check(archive.awardedXp === amount && (archive.xpAwarded === undefined || archive.xpAwarded === amount) &&
    (submission.awardedXp == null || submission.awardedXp === amount) &&
    (submission.awardReceiptId == null || submission.awardReceiptId === receiptId),
  "HONOR_RECORDED_XP_MISMATCH_REQUIRES_REVIEW");
  if (submission.status === "closed") {
    check(submission.awardedXp === amount && submission.awardReceiptId === receiptId, "HONOR_CLOSED_STATE_MISMATCH");
    return { alreadyClosed: true as const, awardedAmount: amount };
  }

  return { alreadyClosed: false as const, awardedAmount: amount,
    changes: { status: "closed", reviewedBy: coachUid, awardReceiptId: receiptId, awardedXp: amount } };
}
