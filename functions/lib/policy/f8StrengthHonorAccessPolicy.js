"use strict";
Object.defineProperty(exports, "__esModule", { value: true });

/** Youth age gates: no early remote privileges when age is missing or invalid. */
const F8_COMBAT_MERIT_RULE = Object.freeze({ durationMinutes: 30, xp: 5, maxDaysPerWeek: 1 });
const F8_SHADOW_ACTS_GATEWAY = Object.freeze({ combat: 3, strength: 1, honor: 2 });
const F8_REMOTE_ACCESS_GATEWAY = Object.freeze({ progressionTier: "T1", stripeCount: 1 });

function tierIndex(value) {
  const match = String(value ?? "").trim().toUpperCase().match(/^T([0-4])$/);
  return match ? Number(match[1]) : null;
}

function resolveF8Age(athlete = {}, now = new Date()) {
  const raw = [athlete.dateOfBirth, athlete.dob, athlete.birthDate, athlete.profile?.dob, athlete.profile?.dateOfBirth]
    .find(value => value != null && (typeof value !== "string" || value.trim() !== ""));
  if (raw != null) {
    let date;
    try { date = typeof raw?.toDate === "function" ? raw.toDate().toISOString() : raw instanceof Date ? raw.toISOString() : String(raw).trim(); }
    catch { return null; }
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z)?$/.exec(date);
    if (!m || (date.length > 10 && !Number.isFinite(Date.parse(date)))) return null;
    const [year,month,day] = m.slice(1).map(Number);
    const birth = new Date(Date.UTC(year,month-1,day));
    if (birth.getUTCFullYear() !== year || birth.getUTCMonth() !== month-1 || birth.getUTCDate() !== day) return null;
    let age = now.getUTCFullYear()-year;
    if (now.getUTCMonth()+1 < month || (now.getUTCMonth()+1 === month && now.getUTCDate() < day)) age--;
    return age >= 7 && age <= 13 ? age : null;
  }
  const ageValue = athlete.age ?? athlete.athleteAge ?? athlete.currentAge;
  if (ageValue == null || !["string","number"].includes(typeof ageValue) || !String(ageValue).trim()) return null;
  const age = Number(ageValue);
  return Number.isInteger(age) && age >= 7 && age <= 13 ? age : null;
}

function reached(tier, stripes, requiredTier, requiredStripe) {
  return tier !== null && (tier > requiredTier || (tier === requiredTier && stripes >= requiredStripe));
}

function hasReachedF8RemoteAccessGateway(progressionTier, stripeCount) {
  return reached(tierIndex(progressionTier), Number(stripeCount ?? 0), 1, 1);
}

// Coach-led recognition for the youngest athletes, not remote authorization or awards.
function resolveF8ShadowActs(athlete = {}) {
  const tier = tierIndex(athlete.progressionTier ?? athlete.tier);
  const rawStripes = Number(athlete.stripeCount ?? athlete.stripesEarned ?? 0);
  const stripes = Number.isInteger(rawStripes) && rawStripes >= 0 && rawStripes <= 4 ? rawStripes : 0;
  const age = resolveF8Age(athlete);
  const coachLed = age === null || age <= 8;
  return Object.freeze({
    combat: coachLed && reached(tier,stripes,0,F8_SHADOW_ACTS_GATEWAY.combat),
    strength: coachLed && reached(tier,stripes,0,F8_SHADOW_ACTS_GATEWAY.strength),
    honor: coachLed && reached(tier,stripes,0,F8_SHADOW_ACTS_GATEWAY.honor),
  });
}

function resolveF8RemoteAccess(athlete = {}, now = new Date()) {
  const tier = tierIndex(athlete.progressionTier ?? athlete.tier);
  const rawStripes = Number(athlete.stripeCount ?? athlete.stripesEarned ?? 0);
  const stripes = Number.isInteger(rawStripes) && rawStripes >= 0 && rawStripes <= 4 ? rawStripes : 0;
  const age = resolveF8Age(athlete, now);
  const requiredTier = age === null ? null : age <= 8 ? 1 : 0;
  const strengthReached = requiredTier !== null && reached(tier,stripes,requiredTier,1);
  const honorReached = requiredTier !== null && reached(tier,stripes,requiredTier,2);
  const combatMeritEligible = requiredTier !== null && reached(tier,stripes,requiredTier,3);
  // Grandfather explicit prior remote unlocks only beyond Shadow; stale T0 flags do not grant access.
  const grandfathered = tier !== null && tier >= 1;
  const rankLabel = requiredTier === 0 ? "Shadow" : "Prospect";
  return Object.freeze({
    age,
    coachLedActs: age === null || age <= 8,
    strength: strengthReached || (grandfathered && athlete.unlocks?.strength === true),
    honor: honorReached || (grandfathered && athlete.unlocks?.honor === true),
    strengthReached, honorReached,
    strengthRequirement: requiredTier === null ? "Confirm age with Coach" : `${rankLabel} Stripe 1`,
    honorRequirement: requiredTier === null ? "Confirm age with Coach" : `${rankLabel} Stripe 2`,
    combatMeritEligible,
    // Old remote Combat gate remains unchanged until a verified merit award path exists.
    combat: hasReachedF8RemoteAccessGateway(athlete.progressionTier ?? athlete.tier, stripes),
    gatewayReached: hasReachedF8RemoteAccessGateway(athlete.progressionTier ?? athlete.tier, stripes),
  });
}

exports.F8_COMBAT_MERIT_RULE = F8_COMBAT_MERIT_RULE;
exports.F8_SHADOW_ACTS_GATEWAY = F8_SHADOW_ACTS_GATEWAY;
exports.F8_REMOTE_ACCESS_GATEWAY = F8_REMOTE_ACCESS_GATEWAY;
exports.resolveF8Age = resolveF8Age;
exports.hasReachedF8RemoteAccessGateway = hasReachedF8RemoteAccessGateway;
exports.resolveF8ShadowActs = resolveF8ShadowActs;
exports.resolveF8RemoteAccess = resolveF8RemoteAccess;
