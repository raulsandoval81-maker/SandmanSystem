import {
  findExactLaneSession,
  getCompletedLaneSubmissionIdentities,
  resolveLaneSubmissionIdentity,
} from "./athlete-lane-context.js";

export const SANDMAN_OPERATIONAL_TIME_ZONE = "America/Los_Angeles";

const RELEASE_DAYS = Object.freeze({
  strength: new Set(["Mon", "Wed", "Fri"]),
  honor: new Set(["Tue", "Thu", "Sat"]),
});

function toDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value?.toDate === "function") {
    const date = value.toDate();
    return Number.isFinite(date?.getTime?.()) ? date : null;
  }
  if (Number.isFinite(value?.seconds)) return new Date(value.seconds * 1000);
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
  }
  return null;
}

function zonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(
    formatter.formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
}

export function nextLaneReleaseAt(lane, after, {
  timeZone = SANDMAN_OPERATIONAL_TIME_ZONE,
  releaseDays = null,
} = {}) {
  const normalizedLane = String(lane || "").trim().toLowerCase();
  const days = Array.isArray(releaseDays) ? new Set(releaseDays) : RELEASE_DAYS[normalizedLane];
  const afterDate = toDate(after);
  if (!days || !afterDate) return null;

  const hourMs = 60 * 60 * 1000;
  let candidateMs = Math.floor(afterDate.getTime() / hourMs) * hourMs;
  if (candidateMs <= afterDate.getTime()) candidateMs += hourMs;

  for (let step = 0; step <= 8 * 24; step += 1) {
    const candidate = new Date(candidateMs + step * hourMs);
    const parts = zonedParts(candidate, timeZone);
    if (days.has(parts.weekday) && parts.hour === "08" && parts.minute === "00") {
      return candidate;
    }
  }

  throw new Error(`Unable to resolve the next ${normalizedLane} release window.`);
}

function completionTimestamp(entry) {
  return toDate(entry?.closedAt) || toDate(entry?.reviewedAt) || null;
}

export function resolveLaneRelease({
  lane,
  segmentId,
  sessions = [],
  submissions = {},
  now = new Date(),
  timeZone = SANDMAN_OPERATIONAL_TIME_ZONE,
  calendar = null,
} = {}) {
  const currentTime = toDate(now);
  if (!currentTime) throw new Error("A valid release-resolution time is required.");

  if (lane === "honor" && calendar?.enabled === true) {
    return resolveScheduledHonor({ segmentId, sessions, submissions, currentTime, timeZone, calendar });
  }
  const completed = getCompletedLaneSubmissionIdentities({ submissions, lane, segmentId });
  const highestCompleted = completed[0] || null;
  const nextSessionN = highestCompleted ? highestCompleted.identity.sessionN + 1 : 1;
  const session = findExactLaneSession(sessions, nextSessionN);

  if (!session) {
    return {
      state: "content-missing",
      activeSession: null,
      activeSessionN: null,
      expectedSessionN: nextSessionN,
      nextEligible: false,
      nextReleaseAt: null,
      blockedByIncomplete: false,
      waitingForRelease: false,
    };
  }

  const openEntry = Object.entries(submissions)
    .map(([key, entry]) => ({
      entry,
      identity: resolveLaneSubmissionIdentity({ lane, entry, key }),
    }))
    .find(({ entry, identity }) => {
      const status = String(entry?.status || "").trim().toLowerCase();
      return identity.segmentId === segmentId &&
        identity.sessionN === nextSessionN &&
        !["approved", "closed"].includes(status);
    });

  if (!highestCompleted) {
    return {
      state: "active",
      activeSession: session,
      activeSessionN: nextSessionN,
      expectedSessionN: nextSessionN,
      nextEligible: true,
      nextReleaseAt: null,
      blockedByIncomplete: Boolean(openEntry),
      waitingForRelease: false,
    };
  }

  const completedAt = completionTimestamp(highestCompleted.entry);
  if (!completedAt) {
    return {
      state: "completion-time-missing",
      activeSession: null,
      activeSessionN: null,
      expectedSessionN: nextSessionN,
      nextEligible: false,
      nextReleaseAt: null,
      blockedByIncomplete: false,
      waitingForRelease: true,
    };
  }

  const releaseAt = nextLaneReleaseAt(lane, completedAt, { timeZone });
  if (openEntry || currentTime >= releaseAt) {
    return {
      state: "active",
      activeSession: session,
      activeSessionN: nextSessionN,
      expectedSessionN: nextSessionN,
      nextEligible: true,
      nextReleaseAt: nextLaneReleaseAt(lane, currentTime, { timeZone }),
      blockedByIncomplete: true,
      waitingForRelease: false,
    };
  }

  return {
    state: "waiting",
    activeSession: null,
    activeSessionN: null,
    expectedSessionN: nextSessionN,
    nextEligible: false,
    nextReleaseAt: releaseAt,
    blockedByIncomplete: false,
    waitingForRelease: true,
  };
}

export function formatLaneReleaseAt(value, {
  timeZone = SANDMAN_OPERATIONAL_TIME_ZONE,
} = {}) {
  const date = toDate(value);
  if (!date) return "Unavailable";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

/** Honor delivery advances on submission, never on an XP award. Revisions
 * remain accessible and pause further delivery until corrected. */
function resolveScheduledHonor({segmentId,sessions,submissions,currentTime,timeZone,calendar}) {
  const entries = new Map();
  for (const [key, entry] of Object.entries(submissions)) {
    const identity = resolveLaneSubmissionIdentity({lane:"honor",entry,key});
    if (entry?.lane === "honor" && identity.segmentId === segmentId && Number.isInteger(identity.sessionN)) {
      entries.set(identity.sessionN, entry);
    }
  }
  const revision = [...entries].filter(([,entry]) => entry.status === "needs_revision").sort((a,b)=>a[0]-b[0])[0];
  let n = 1;
  while (["pending","approved","closed"].includes(entries.get(n)?.status)) n++;
  if (revision) n = revision[0];
  const session = findExactLaneSession(sessions,n);
  const result = (state,releaseAt=null) => ({
    state,activeSession:state==="active"?session:null,activeSessionN:state==="active"?n:null,
    expectedSessionN:n,nextEligible:state==="active",nextReleaseAt:releaseAt,
    blockedByIncomplete:state==="active"&&entries.has(n),waitingForRelease:state==="waiting"||state==="paused"
  });
  if (!session) return result("content-missing");
  if (entries.has(n)) return result("active");
  const override=calendar.override;
  if (override?.paused || override?.kind==="paused") return result("paused");
  const days=override?.kind==="custom"?override.days:calendar.days;
  const anchor=toDate(calendar.enabledAt);
  const changed=override?toDate(override.effectiveAt):anchor;
  const previous=n>1?entries.get(n-1):null;
  const previousAt=previous?(toDate(previous.submittedAt)||completionTimestamp(previous)):anchor;
  if (!anchor||!changed||!previousAt||!Array.isArray(days)||!days.length||
    days.some(day=>!["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].includes(day))) return result("completion-time-missing");
  const releaseAt=nextLaneReleaseAt("honor",new Date(Math.max(+anchor,+changed,+previousAt)),{timeZone,releaseDays:days});
  return currentTime>=releaseAt?result("active",releaseAt):result("waiting",releaseAt);
}
