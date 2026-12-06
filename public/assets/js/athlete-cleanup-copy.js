// Pure formatting for the verified state returned by existing athlete services.
export function rankProgressCopy(xp, cap) {
  const value = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  const current = value.toLocaleString("en-US");
  if (!Number.isFinite(cap) || cap <= 0) return { status: "", amount: `${current} XP` };
  if (value >= cap) return { status: "XP target reached", amount: `${current} / ${cap.toLocaleString("en-US")} XP` };
  const percent = Math.min(99, Math.round(value * 100 / cap));
  return { status: `${percent}% to next rank`, amount: `${current} / ${cap.toLocaleString("en-US")} XP` };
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
