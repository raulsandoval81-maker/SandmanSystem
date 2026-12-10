const PACIFIC_TIME_ZONE = "America/Los_Angeles";
const pacificParts = new Intl.DateTimeFormat("en-US", {
  timeZone: PACIFIC_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function partsAt(value) {
  return Object.fromEntries(pacificParts.formatToParts(new Date(value))
    .filter(part => part.type !== "literal")
    .map(part => [part.type, part.value]));
}

export function pacificCalendarDate(value) {
  const parts = partsAt(value);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function pacificEndOfDay(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!match) throw new RangeError("Choose a valid end date.");
  const [, year, month, day] = match;
  const selected = Date.UTC(Number(year), Number(month) - 1, Number(day));
  if (new Date(selected).toISOString().slice(0, 10) !== dateKey) throw new RangeError("Choose a valid end date.");
  const nextDate = new Date(selected + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const searchStart = selected + 24 * 60 * 60 * 1000;
  for (let candidate = searchStart; candidate <= searchStart + 12 * 60 * 60 * 1000; candidate += 60 * 1000) {
    const parts = partsAt(candidate);
    if (`${parts.year}-${parts.month}-${parts.day}` === nextDate && parts.hour === "00" && parts.minute === "00") {
      return candidate - 1;
    }
  }
  throw new RangeError("Unable to resolve the Pacific end date.");
}
