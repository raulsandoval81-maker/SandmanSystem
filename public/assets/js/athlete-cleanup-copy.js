// Pure formatting for the verified state returned by existing athlete services.
export function memberXpProgress(xp, cap, rounding = "floor") {
  const raw = Number(xp);
  const earned = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  const amount = earned.toLocaleString("en-US") + " XP";
  const limit = Number(cap);
  if (!Number.isFinite(limit) || limit <= 0) return { amount, percent:null, remaining:null };
  const complete = earned >= limit;
  const round = rounding === "nearest" ? Math.round : Math.floor;
  const percent = complete ? 100 : Math.max(0, Math.min(99, round(earned * 100 / limit)));
  return { amount, percent, remaining:100 - percent };
}
export function memberXpMilestone(xp, cap) {
  const { remaining } = memberXpProgress(xp, cap);
  return remaining == null ? "" : remaining === 0 ? "XP milestone complete · Coach review is separate" : `${remaining}% remaining to complete this tier's XP milestone`;
}
export function rankProgressCopy(xp, cap) {
  const value = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  const current = value.toLocaleString("en-US");
  if (!Number.isFinite(cap) || cap <= 0) return { status: "", amount: `${current} XP` };
  if (value >= cap) return { status: "XP target reached", amount: `${current} XP` };
  const percent = Math.min(99, Math.round(value * 100 / cap));
  return { status: `${percent}% to next rank`, amount: `${current} XP` };
}
export function ironWorkPhase(phase, source) {
  const labels = { preseason: "Preseason", inseason: "In-Season", postseason: "Postseason" };
  if (!Object.hasOwn(labels, phase) || source === "fallback" || !source) return null;
  return { phase, label: labels[phase] };
}

export function olderPillarAvailability(athlete, combat) {
  const stripes = Number(combat?.stripeCount ?? combat?.stripesEarned ?? combat?.stripes ?? 0);
  const legacy = athlete?.legacyAthlete === true || athlete?.legacy === true;
  const strengthRequired = legacy ? 2 : 1;
  const honorRequired = legacy ? 3 : 2;
  return {
    strengthRequired, honorRequired,
    strength: athlete?.unlocks?.strength === true || stripes >= strengthRequired,
    honor: athlete?.unlocks?.honor === true || stripes >= honorRequired,
  };
}

export function apprenticeBadgeFile(discipline) {
  return ["boxing", "muay-thai", "kickboxing", "karate", "taekwondo"].includes(discipline)
    ? "apprentice-gray-v3.png" : "apprentice-white-v3.png";
}

export function latestPositiveAward(rows = []) {
  return rows.find(item => Number.isFinite(item?.amount) && item.amount > 0 &&
    typeof item.createdAt === "string" && !!item.createdAt && Number.isFinite(Date.parse(item.createdAt))) || null;
}
