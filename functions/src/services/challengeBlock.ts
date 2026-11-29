import { Timestamp } from "firebase-admin/firestore";

type Pillar = "strength" | "honor";
const days = {
  strength: new Set(["Mon", "Wed", "Fri"]),
  honor: new Set(["Tue", "Thu", "Sat"]),
};
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", weekday: "short", hour: "2-digit", hourCycle: "h23",
});

// Matches the existing Athlete lane release calendar, including local DST.
export function nextChallengeCoreRelease(pillar: Pillar, completedAt: number): number {
  const hour = 3600000;
  const first = (Math.floor(completedAt / hour) + 1) * hour;
  for (let step = 0; step < 192; step++) {
    const candidate = first + step * hour;
    const parts = clock.formatToParts(candidate);
    if (parts.find(part => part.type === "hour")?.value === "08"
      && days[pillar].has(parts.find(part => part.type === "weekday")?.value ?? "")) {
      return candidate;
    }
  }
  throw new Error("Unable to calculate the next core release.");
}

export function challengePillars(athlete: Record<string, any>, youth: boolean): Pillar[] {
  const tier = /^T([0-4])$/.exec(String(athlete.progressionTier ?? athlete.tier ?? "").trim().toUpperCase());
  const tierN = tier ? Number(tier[1]) : -1;
  const stripes = Number(athlete.stripeCount ?? athlete.stripesEarned ?? 0);
  const gateway = tierN > 1 || (tierN === 1 && stripes >= 1);
  const legacy = athlete.legacyAthlete === true || athlete.legacy === true;
  const required: Pillar[] = [];
  if (youth ? gateway : athlete.unlocks?.strength === true || stripes >= (legacy ? 2 : 1)) {
    required.push("strength");
  }
  if (youth ? tierN > 0 && (gateway || athlete.unlocks?.honor === true)
    : athlete.unlocks?.honor === true || stripes >= (legacy ? 3 : 2)) {
    required.push("honor");
  }
  return required;
}

export function evaluateChallengeBlock(
  required: Pillar[],
  verified: Partial<Record<Pillar, Timestamp>>,
  now: number,
  nextSpartanAssigned: boolean,
) {
  if (!required.length || (nextSpartanAssigned && required.includes("strength"))) {
    return { open: false, closesAt: null, required };
  }
  let closesAt = Infinity;
  for (const lane of required) {
    const time = verified[lane]?.toMillis();
    if (time === undefined || time > now) return { open: false, closesAt: null, required };
    closesAt = Math.min(closesAt, nextChallengeCoreRelease(lane, time));
  }
  return closesAt > now
    ? { open: true, closesAt, required }
    : { open: false, closesAt: null, required };
}

export function challengeHonorIdentity(key: unknown) {
  if (typeof key !== "string") return null;
  const canonical = /^HON([2-6])?-(0(?:0[1-9]|[1-3][0-9]|40))$/.exec(key);
  if (!canonical) return null;
  const segment = Number(canonical[1] || 1);
  const sessionN = Number(canonical[2]);
  // The first segment ends at 39 in the approved Vault.
  if (segment === 1 && sessionN === 40) return null;
  return { key, segmentId: `segment${segment}`, sessionN };
}
