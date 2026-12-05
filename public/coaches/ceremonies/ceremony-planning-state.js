function millis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (typeof value?.toDate === "function") return value.toDate().getTime();
  if (typeof value?.seconds === "number") return value.seconds * 1000;
  if (typeof value === "number") return value;
  return value ? Date.parse(value) : NaN;
}

// This is a planning display only. It never awards ranks or issues certificates.
export function ceremonyPlanningState(data = {}, now = Date.now()) {
  const testing = data.testing || {};
  const state = String(testing.state || "").toUpperCase();
  if (state === "FREEZE") return null;
  if (state === "COOLDOWN") {
    const until = millis(testing.cooldownUntil);
    return { status: Number.isFinite(until) && until <= now
      ? "Awaiting promotion · planning only" : "Cooldown · planning only", statusClass: "warn" };
  }
  const promotion = testing.lastPromotion || {};
  if (promotion.result?.ok === true && promotion.result.logId &&
      promotion.toCycleId && promotion.toCycleId === data.progressionCycle?.id &&
      promotion.toTier === data.tier && Number.isFinite(millis(promotion.promotedAt))) {
    return { status: "Promotion recorded · ceremony not confirmed", statusClass: "ok" };
  }
  if (data.ceremony?.pending === true || data.certificate?.ready === true) {
    return { status: "Recognition planning · not a promotion", statusClass: "warn" };
  }
  return null;
}
