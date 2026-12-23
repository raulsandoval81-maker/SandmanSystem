// Parent-only schedule presentation. Does not change access or event records.
const DAYS = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
export function splitNextTrainingDay(rows = [], now = new Date(), timeZone = "America/Los_Angeles") {
  const next = rows.find(row => DAYS.includes(String(row.day || "").trim().toLowerCase()));
  if (!next) return { nextDay: [], remaining: [...rows], dateLabel: "" };
  const key = String(next.day).trim().toLowerCase();
  const sameDay = row => String(row.day || "").trim().toLowerCase() === key;
  const local = new Intl.DateTimeFormat("en-US", {timeZone,weekday:"long",year:"numeric",month:"numeric",day:"numeric"}).formatToParts(now);
  const part = type => local.find(item => item.type === type)?.value;
  let delta = (DAYS.indexOf(key) - DAYS.indexOf(part("weekday").toLowerCase()) + 7) % 7;
  if (delta === 0) delta = 7;
  const date = new Date(Date.UTC(Number(part("year")), Number(part("month")) - 1, Number(part("day")) + delta));
  return {
    nextDay: rows.filter(sameDay),
    remaining: rows.filter(row => !sameDay(row)),
    dateLabel: new Intl.DateTimeFormat("en-US", {timeZone:"UTC",weekday:"long",month:"short",day:"numeric"}).format(date),
  };
}
const audienceTags = new Set(["youth", "teen", "adult"]);
const normalize = value => String(value ?? "").trim().toLowerCase();
export function parentCompetitionAudience(athlete = {}) {
  const raw = athlete.age ?? athlete.athleteAge ?? athlete.currentAge;
  if (raw === null || raw === undefined || String(raw).trim() === "") return "";
  const age = Number(raw);
  if (!Number.isInteger(age) || age < 0 || age > 120) return "";
  if (age < 14) return "youth";
  if (age >= 18) return "adult";
  // Athlete age alone cannot distinguish teen from an Adult Quest enrollment.
  const track = normalize(athlete.programTrack || athlete.track);
  if (/quest.?to.?mastery|quest2mastery|adult/.test(track)) return "adult";
  return "teen";
}
export function competitionAudienceStatus(event = {}, athlete = {}) {
  const reviewed = event.stage1CompetitionReview;
  if (reviewed) {
    const groups = Array.isArray(reviewed.groups) ? reviewed.groups : [];
    const match = reviewed.match;
    return {status: match === "match" || match === "other" ? match : "review", groups};
  }
  const groups = Array.isArray(event.ageGroups) ? event.ageGroups.map(value => String(value ?? "").trim()).filter(Boolean) : [];
  const tags = groups.map(normalize).filter(value => audienceTags.has(value));
  const audience = parentCompetitionAudience(athlete);
  if (audience && tags.includes(audience)) return {status:"match",groups};
  if (audience && tags.length) return {status:"other",groups};
  return {status:"review",groups};
}
export function splitParentCompetitions(events = [], athlete = {}) {
  const matched = [], review = [], other = [];
  for (const event of events) {
    const info = competitionAudienceStatus(event, athlete);
    (info.status === "match" ? matched : info.status === "other" ? other : review).push(event);
  }
  return {matched,review,other};
}

