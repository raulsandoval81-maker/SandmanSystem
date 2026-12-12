export const KINDS = Object.freeze(["food","water","training","sleep"]);
export const MEALS = Object.freeze(["Breakfast","Lunch","Dinner","Snack"]);
export const TRAINING = Object.freeze(["Practice","Strength","Conditioning","Other"]);
const calendar = new Intl.DateTimeFormat("en-US", {
  timeZone:"America/Los_Angeles", year:"numeric", month:"2-digit", day:"2-digit",
});
const weekday = new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short"});

export function dayKey(now = new Date()) {
  const parts = Object.fromEntries(calendar.formatToParts(now).map(({type,value})=>[type,value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}
export function recentDays(now = new Date()) {
  const midnight = Date.parse(dayKey(now)+"T00:00:00Z");
  return Array.from({length:7}, (_,i)=>{
    const day = new Date(midnight - (6-i)*86400000);
    return {key:day.toISOString().slice(0,10),label:weekday.format(day)};
  });
}
export function prepareEntry(kind, value, now = new Date()) {
  if (!KINDS.includes(kind)) throw new Error("Choose a habit to log.");
  const entry = {kind, day:dayKey(now)};
  if (kind === "food") {
    const note = String(value.note || "").trim();
    if (!MEALS.includes(value.meal) || !note || note.length > 100) throw new Error("Choose a meal and enter up to 100 characters.");
    return {...entry, meal:value.meal, note};
  }
  if (kind === "training") {
    if (!TRAINING.includes(value.session)) throw new Error("Choose a training type.");
    if (!value.amount && value.amount !== 0) return {...entry, session:value.session};
    const amount = Number(value.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 300) throw new Error("Enter a duration from 1 to 300 minutes, or leave it blank.");
    return {...entry, session:value.session, amount};
  }
  const amount = typeof value.amount === "number" || (typeof value.amount === "string" && value.amount.trim())
    ? Number(value.amount) : NaN;
  if (kind === "water" && (!Number.isInteger(amount) || amount < 1 || amount > 128))
    throw new Error("Enter the amount logged, from 1 to 128 fl oz.");
  if (kind === "sleep" && (!Number.isFinite(amount) || amount < 0 || amount > 24 || !Number.isInteger(amount*4)))
    throw new Error("Enter hours slept, from 0 to 24, in quarter-hour steps.");
  return {...entry, amount:kind === "sleep" ? amount*60 : amount};
}
export function describeEntry(entry) {
  switch (entry.kind) {
    case "food": return [entry.meal,entry.note];
    case "water": return ["Water", entry.amount + " fl oz"];
    case "training": return ["Training", entry.session + (entry.amount ? " · "+entry.amount+" min" : "")];
    case "sleep": return ["Sleep", (entry.amount/60) + " hr last night"];
    default:return ["Activity",""];
  }
}
export function summarizeWeek(days, entries) {
  return days.map(day=>{
    const kinds = new Set(entries.filter(entry=>entry.day===day.key).map(entry=>entry.kind));
    return {...day,logged:kinds.size>0, training:kinds.has("training"), sleep:kinds.has("sleep")};
  });
}
