import {spawnSync} from "node:child_process";
import {join} from "node:path";

const required = [
  "receiptLockedProspectMatches", "receiptLiveProspectMatches",
  "receiptLockedContactMatches", "receiptLiveContactMatches",
  "verifiedCheck", "signedTermsMatch", "liveContactMatches", "lockedContactMatches",
  "receiptRecipientMatches", "singleInvitation", "guardianMatches", "athleteMatches",
  "locationMatches", "guardianRoute", "unused", "unexpired", "noReceipt", "noSubmission",
  "noDelivery", "clearHistory", "signedAmountMatches", "ownershipMatches",
  "competingInvitation", "submissionFound", "eligible"
];
const nullable = [
  "guardianPromptDefaultMatches", "signedEmailsAbsent", "signedEmailConflict", "signedEmailInvalid",
  "guardianAudience", "prefillMatches", "emailMissing", "emailConflicts",
  "used", "expired", "sent", "sending"
];

export function evidence(value: Record<string, unknown>): string {
  if (Object.keys(value).length !== required.length + nullable.length ||
      !required.every(k => typeof value[k] === "boolean") ||
      !nullable.every(k => value[k] === null || typeof value[k] === "boolean")) {
    throw new TypeError("Invalid evidence");
  }
  return JSON.stringify(value);
}

const phases = ["recipient","initialize","transaction","proposal","invitations","delivery",
  "submissions","history","direct","payment","predicates"];
const classes = ["InputError","DataError","GrpcError","TypeError","Error"];
const codes = ["INVALID","MISSING","NOT_FOUND","UNKNOWN","permission-denied","unauthenticated",
  "unavailable","deadline-exceeded","failed-precondition","not-found","invalid-argument",
  "app/invalid-credential","app/invalid-app-options","ECONNRESET","ETIMEDOUT","ENOTFOUND",
  ...Array.from({length:16}, (_, i) => String(i+1))];

// Buffer the entire child output. Never forward SDK logs, stderr or partial records.
export function checkedReport(status: number | null, stdout: string) {
  try {
    const value = JSON.parse(stdout);
    // The producer writes one compact JSON line. Reject duplicate keys and extra output.
    if (JSON.stringify(value) + "\n" === stdout) {
      if (status === 0) return {status, line: evidence(value)};
      if (status === 1 && Object.keys(value).length === 3 && phases.includes(value.phase) &&
          classes.includes(value.errorClass) && codes.includes(value.code)) {
        return {status, line: JSON.stringify(value)};
      }
    }
  } catch {
    // Parsing errors may contain the original input.
  }
  return {status: 1, line: '{"phase":"runner","errorClass":"Error","code":"UNKNOWN"}'};
}

if (require.main === module) {
  const child = spawnSync(process.execPath, [join(__dirname, "inspect21.js")], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8192
  });
  const report = checkedReport(child.status, child.stdout);
  console.log(report.line);
  process.exitCode = report.status;
}
