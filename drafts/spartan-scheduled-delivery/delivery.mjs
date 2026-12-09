// Review model only. No Firebase or client imports.
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", weekday: "short", hour: "2-digit", hourCycle: "h23",
});
const hour = 3600000;
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function nextStrengthDrop(after, schedule) {
  if (!Number.isSafeInteger(after) || after < 0 || !Array.isArray(schedule) ||
      !schedule.length || schedule.some(day => !weekdays.includes(day))) {
    throw new RangeError("Verified date and Strength calendar are required.");
  }
  for (let time = (Math.floor(after / hour) + 1) * hour; time <= after + 8 * 24 * hour; time += hour) {
    const parts = clock.formatToParts(time);
    if (parts.find(part => part.type === "hour")?.value === "08" &&
        schedule.includes(parts.find(part => part.type === "weekday")?.value)) return time;
  }
  throw new RangeError("No upcoming drop.");
}

export function deliveryDecision({
  eligible, sessionN, sessionCount, existing, schedule, serverNow, rolloutAnchor, previousFirstSubmittedAt,
}) {
  if (eligible !== true) return { state: "locked" };
  if (!Number.isSafeInteger(sessionN) || sessionN < 1 || !Number.isSafeInteger(sessionCount) ||
      sessionCount < 1 || !Number.isSafeInteger(serverNow) || serverNow < 0) throw new RangeError("Invalid session context.");
  if (sessionN > sessionCount) return { state: "complete" };
  if (existing) return { state: "preserve-existing" };
  if (!schedule?.length) return { state: "unconfigured" };
  const after = sessionN === 1 ? rolloutAnchor : previousFirstSubmittedAt;
  if (!Number.isSafeInteger(after) || after < 0 || after > serverNow) return { state: "waiting" };
  const releaseAt = nextStrengthDrop(after, schedule);
  return { state: serverNow >= releaseAt ? "ready" : "scheduled", releaseAt };
}
