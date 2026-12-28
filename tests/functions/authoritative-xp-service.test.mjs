import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CHAMPIONSHIP_TOTALS,
  activeXpCap,
  buildParentSignalInputs,
  buildAwardPlan,
  classifyAthlete,
  dispatchAuthoritativeXp,
  emitParentSignalsBestEffort,
  normalizeXpRequest,
  persistedStripeCount,
  requestAwardIdentity,
} from "../../functions/lib/services/authoritativeXpService.js";

const f4 = (overrides = {}) => ({
  uid: "F4_1000", trackBase: "F4", tier: "T0", xp: 100, xpCap: 1000,
  xpDaily: 900, xpArena: 500, xpFightIQ: 200, ...overrides,
});
const f8 = (overrides = {}) => {
  const tier = overrides.progressionTier ?? overrides.tier ?? "T0";
  return { uid: "F8_1000", trackBase: "F8", tier, progressionTier: tier,
    xp: 100, xpCap: 600, xpDaily: 900, xpArena: 500, xpFightIQ: 200, ...overrides };
};
const req = (kind, amount, meta = {}) => {
  const attendance = ["ATTENDANCE", "DAILY_GRIND"].includes(String(kind).toUpperCase());
  const trustedMeta = attendance ? {
    practiceEvidenceKey: `practice-evidence-v1:2026-10-23:wrestling:${meta.attendanceSessionId || "unit-practice"}`,
    ...meta,
  } : meta;
  return normalizeXpRequest({ uid: "athlete", kind, amount, meta: trustedMeta });
};
const plan = (athlete, request, monthly = {}, championshipAwarded = 0, extra = {}) =>
  buildAwardPlan({ athlete, athleteId: athlete.uid, request, monthly, championshipAwarded, ...extra });

test("classification is positive and fails closed for ambiguous or unknown athletes", () => {
  assert.equal(classifyAthlete(f4()), "F4");
  assert.equal(classifyAthlete(f8()), "F8");
  assert.equal(classifyAthlete({ uid: "A_1", trackBase: "ADULT" }), "ADULT");
  assert.throws(() => classifyAthlete({ uid: "F8_1", trackBase: "F4" }), /AMBIGUOUS/);
  assert.throws(() => classifyAthlete({ uid: "X_1" }), /UNCLASSIFIED/);
});

test("canonical and legacy journey aliases map to their authoritative program bases", () => {
  for (const journey of ["Z2H", "ROAD2CHAMPION"]) {
    assert.equal(classifyAthlete({ journey }, "staging-athlete"), "F8");
  }
  for (const journey of ["P2L", "PATH2LEGEND"]) {
    assert.equal(classifyAthlete({ journey }, "staging-athlete"), "F4");
  }
});

test("program markers remain authoritative and fail closed", () => {
  assert.throws(
    () => classifyAthlete({ journey: "Z2H", programTrack: "PATH2LEGEND" }, "staging-athlete"),
    /AMBIGUOUS_ATHLETE_PROGRAM/
  );
  assert.throws(
    () => classifyAthlete({ profileType: "youth" }, "staging-athlete"),
    /UNCLASSIFIED_ATHLETE_PROGRAM/
  );
  assert.throws(
    () => classifyAthlete({ profileType: "teen" }, "staging-athlete"),
    /UNCLASSIFIED_ATHLETE_PROGRAM/
  );
});

test("journey-classified Daily Grind awards preserve XP values and stable identity", () => {
  const attendance = req("DAILY_GRIND", 10, {
    attendanceSessionId: "staging-practice-1",
    practiceEvidenceKey: "practice-evidence-v1:2026-10-23:wrestling:staging-practice-1",
  });
  const youth = { journey: "Z2H", tier: "T0", progressionTier: "T0", xp: 100 };
  const teen = { journey: "P2L", tier: "T1", xp: 100 };

  assert.equal(plan(youth, attendance).afterXp, 110);
  assert.equal(plan(teen, attendance).afterXp, 110);
  assert.equal(requestAwardIdentity(attendance), "attendance:staging-practice-1");
  assert.equal(
    requestAwardIdentity(req("DAILY_GRIND", 10, {
      attendanceSessionId: "staging-practice-1",
      practiceEvidenceKey: "ignored-for-receipt-identity",
    })),
    "attendance:staging-practice-1"
  );
  assert.throws(() => plan(youth, req("DAILY_GRIND", 15, {
    attendanceSessionId: "staging-practice-2",
    practiceEvidenceKey: "practice-evidence-v1:2026-10-23:wrestling:staging-practice-2",
  })), /F8 practice amount is not approved/);
});

test("HTTP and callable adapters share the same authoritative dispatcher contract", async () => {
  const calls = [];
  const mockAward = async (coachUid, payload) => {
    calls.push({ coachUid, payload });
    return { ok: true, afterXp: 10 };
  };
  const httpResult = await dispatchAuthoritativeXp("http-coach", { uid: "F4_1" }, mockAward);
  const callableResult = await dispatchAuthoritativeXp("callable-coach", { uid: "F4_2" }, mockAward);
  assert.deepEqual(httpResult, callableResult);
  assert.deepEqual(calls.map((call) => call.coachUid), ["http-coach", "callable-coach"]);
});

test("live HTTP and callable modules import the same dispatcher", () => {
  const http = readFileSync("functions/src/modules/xpHttp.ts", "utf8");
  const callable = readFileSync("functions/src/modules/incrementXp.ts", "utf8");
  assert.match(http, /dispatchAuthoritativeXp/);
  assert.match(callable, /dispatchAuthoritativeXp/);
  assert.doesNotMatch(http, /runIncrementXp/);
  assert.match(callable, /if \(!kind\.startsWith\("DEV\/"\)\)/);
});

test("qualifying awards attempt the existing attendance, stripe, and eligibility signals", () => {
  const signals = buildParentSignalInputs({ uid: "F4_1", athleteName: "Athlete",
    kind: "ATTENDANCE", delta: 10, logId: "log-1", becameEligible: true,
    earnedStripe: true, stripeCount: 4 });
  assert.deepEqual(signals.map((signal) => signal.type), [
    "TESTING_ELIGIBLE", "XP_MILESTONE", "DAILY_GRIND_LOGGED",
  ]);
  assert.equal(signals[1].stripeCount, 4);
  assert.equal(signals[2].amount, 10);
});

test("parent-signal failure is swallowed after a successful XP result", async () => {
  let attempts = 0;
  await assert.doesNotReject(() => emitParentSignalsBestEffort({
    uid: "F4_1", kind: "ATTENDANCE", delta: 10, logId: "log-1",
    becameEligible: false, earnedStripe: false,
  }, async () => {
    attempts += 1;
    throw new Error("notification unavailable");
  }));
  assert.equal(attempts, 1);
});

test("authoritative service contains no migration, curriculum routing, or promotion dependency", () => {
  const source = readFileSync("functions/src/services/authoritativeXpService.ts", "utf8");
  assert.doesNotMatch(source, /migrat/i);
  assert.match(source, /resolveF8ProgressionTier/);
  assert.doesNotMatch(source, /curriculumTier|skilltree|lesson|cardCompletion/i);
  assert.doesNotMatch(source, /promoteTier|PROMOTE/);
});

test("F8 caps come only from the Phase 1 five-rank policy", () => {
  assert.equal(activeXpCap(f8({ tier: "T0", xpCap: 600 }), "F8"), 800);
  assert.equal(activeXpCap(f8({ tier: "T4", xpCap: 1400 }), "F8"), 3200);
  assert.throws(() => activeXpCap(f8({ tier: "T7" }), "F8"), /INVALID_PROGRESSION_TIER/);
});

test("active XP begins at athlete.xp and never reconstructs source buckets", () => {
  const out = plan(f4({ xp: 100, xpDaily: 900, xpArena: 500 }), req("ATTENDANCE", 10));
  assert.equal(out.beforeXp, 100);
  assert.equal(out.afterXp, 110);
});

test("F4 Strength accepts +5/+10, leaves main XP unchanged, and caps at 120", () => {
  for (const amount of [5, 10]) {
    const out = plan(f4(), req("STRENGTH", amount), { strength: 100 });
    assert.equal(out.afterXp, 100);
    assert.equal(out.delta, amount);
  }
  assert.throws(() => plan(f4(), req("STRENGTH", 7)), /must be 5 or 10/);
  assert.throws(() => plan(f4(), req("STRENGTH", 10), { strength: 115 }), /CAP_REACHED/);
});

test("F4 apprentice and existing daily practice ceilings remain enforced", () => {
  assert.throws(() => plan(f4(), req("ATTENDANCE", 15, { durationMinutes: 120 })),
    /APPRENTICE_PRACTICE/);
  const veteran = f4({ tier: "T1", xpCap: 1600 });
  assert.equal(plan(veteran, req("ATTENDANCE", 10, { durationMinutes: 90 }), {}, 0,
    { practiceState: { count: 1, xp: 5 } }).practiceStateAfter.xp, 15);
  assert.throws(() => plan(veteran, req("ATTENDANCE", 10), {}, 0,
    { practiceState: { count: 2, xp: 10 } }), /DAILY_GRIND/);
});

test("F4 Honor retains approved +5/+10 behavior and separate 120 ceiling", () => {
  assert.equal(plan(f4(), req("HONOR", 5), { honor: 115 }).monthlyAfter, 120);
  assert.throws(() => plan(f4(), req("HONOR", 10), { honor: 115 }), /CAP_REACHED/);
  assert.throws(() => plan(f4(), req("HONOR", 15)), /not approved/);
});

test("F4 regular Arena has an 80 monthly ceiling", () => {
  assert.equal(plan(f4(), req("ARENA/BATTLE", 10), { arena: 70 }).monthlyAfter, 80);
  assert.throws(() => plan(f4(), req("ARENA/BATTLE", 10), { arena: 75 }), /MONTHLY_ARENA/);
});

test("F4 stripes persist at the existing 25/50/75/100 boundaries", () => {
  assert.deepEqual([249, 250, 500, 750, 999, 1000].map((xp) =>
    persistedStripeCount("F4", "T0", xp, 1000)), [0, 1, 2, 3, 3, 4]);
  assert.equal(plan(f4({ xp: 740 }), req("ATTENDANCE", 10)).stripeCount, 3);
});

test("F8 stripes use 25/50/75/100 boundaries", () => {
  assert.deepEqual([199, 200, 400, 600, 799, 800].map((xp) =>
    persistedStripeCount("F8", "T0", xp, 800)), [0, 1, 2, 3, 3, 4]);
});

test("F8 practice is +5/+10 only and uses active XP", () => {
  assert.equal(plan(f8(), req("ATTENDANCE", 10)).afterXp, 110);
  assert.throws(() => plan(f8(), req("ATTENDANCE", 15)), /not approved/);
});

test("F8 practice permits two qualifying sessions per discipline and no more than 20 daily XP", () => {
  const request = req("ATTENDANCE", 10, { discipline: "wrestling" });
  assert.deepEqual(plan(f8(), request, {}, 0, { practiceState: { count: 1, xp: 10 } }).practiceStateAfter,
    {
      count: 2,
      xp: 20,
      evidenceKeys: ["practice-evidence-v1:2026-10-23:wrestling:unit-practice"],
    });
  assert.throws(() => plan(f8(), request, {}, 0, { practiceState: { count: 2, xp: 20 } }),
    /DAILY_PRACTICE_LIMIT/);
});

test("F8 Strength and Honor share the Phase 1 monthly ceiling", () => {
  assert.equal(plan(f8(), req("STRENGTH", 10), { strength: 20, honor: 10 }).monthlyAfter, 30);
  assert.throws(() => plan(f8(), req("HONOR", 5), { strength: 20, honor: 20 }), /STRENGTH_HONOR/);
});

test("F8 regular competition uses Phase 1 caps and Style IQ progression is zero", () => {
  assert.throws(() => plan(f8(), req("ARENA/BATTLE", 10)), /MONTHLY_ARENA/);
  const prospect = f8({ tier: "T1", xp: 100, xpCap: 800 });
  const style = plan(prospect, req("ARENA/STYLEIQ", 5), { arena: 50 });
  assert.equal(style.delta, 0);
  assert.equal(style.afterXp, 100);
});

test("F8 tournament progression is limited to 20 with podium and second division once each", () => {
  const prospect = f8({ tier: "T1", xp: 100 });
  const second = req("ARENA/SECOND_DIVISION", 5, { tournamentId: "event" });
  assert.equal(plan(prospect, second, {}, 0, { arenaEventState: { xp: 15, kinds: {} } })
    .arenaEventStateAfter.xp, 20);
  assert.throws(() => plan(prospect, second, {}, 0, {
    arenaEventState: { xp: 10, kinds: { "ARENA/SECOND_DIVISION": true } },
  }), /LAYER_ALREADY_AWARDED/);
  assert.throws(() => plan(prospect, req("ARENA/PODIUM", 5, { tournamentId: "event" }), {}, 0, {
    arenaEventState: { xp: 20, kinds: {} },
  }), /TOURNAMENT_XP_MAX/);
});

test("championship scoring is cumulative 15/30/50 and outside regular Arena monthly usage", () => {
  assert.deepEqual(CHAMPIONSHIP_TOTALS, { COMPETE: 15, PLACE: 30, CHAMPION: 50 });
  const meta = { tournamentId: "event-1", source: "championship-arena", matchCount: 3 };
  const compete = plan(f4(), req("CHAMPIONSHIP/COMPETE", undefined, meta), { arena: 80 });
  const place = plan(f4(), req("CHAMPIONSHIP/PLACE", undefined, meta), { arena: 80 }, 15);
  const champion = plan(f4(), req("CHAMPIONSHIP/CHAMPION", undefined, meta), { arena: 80 }, 30);
  assert.deepEqual([compete.delta, place.delta, champion.delta], [15, 15, 20]);
  assert.ok([compete, place, champion].every((value) => value.monthlyField === null));
});

test("Place and Champion require at least three matches", () => {
  for (const result of ["PLACE", "CHAMPION"]) {
    assert.throws(() => plan(f4(), req(`CHAMPIONSHIP/${result}`, undefined, {
      tournamentId: "event-1", source: "championship-arena", matchCount: 2,
    })), /THREE_MATCHES/);
  }
});

test("Declared Championship uses identical scoring with a distinct source", () => {
  const out = plan(f4(), req("CHAMPIONSHIP/CHAMPION", undefined, {
    tournamentId: "event-2", source: "declared-championship", matchCount: 3,
  }), { arena: 80 });
  assert.equal(out.delta, 50);
  assert.equal(out.source, "declared-championship");
  assert.equal(out.monthlyField, null);
});

test("PRESTIGE maps only with trustworthy current result metadata", () => {
  const mapped = normalizeXpRequest({ uid: "F4_1", kind: "PRESTIGE", amount: 75,
    meta: { tournamentId: "event", result: "CHAMPION", matchCount: 3 } });
  assert.equal(mapped.kind, "CHAMPIONSHIP/CHAMPION");
  assert.equal(mapped.amount, 50);
  assert.equal(mapped.meta.compatibilityKind, "PRESTIGE");
  assert.throws(() => normalizeXpRequest({ uid: "F4_1", kind: "PRESTIGE", amount: 25,
    meta: { level: "state", title: "LION" } }), /PRESTIGE requires/);
});

test("generic TOURNAMENT fails clearly instead of inventing a mapping", () => {
  assert.throws(() => normalizeXpRequest({ uid: "F4_1", kind: "TOURNAMENT", amount: 10,
    meta: { result: "SHOW" } }), /cannot be inferred/);
});

test("reaching a rank cap makes the athlete eligible but does not promote tiers", () => {
  const out = plan(f8({ xp: 795 }), req("ATTENDANCE", 10));
  assert.equal(out.afterXp, 800);
  assert.equal(out.tier, "T0");
  assert.equal(out.stripeCount, 4);
});

test("verified weekend clinic tiers, shared training limits and receipt identity", async () => {
  const { weekendClinicXp } = await import("../../functions/lib/services/authoritativeXpService.js");
  for (const date of ["2026-09-05", "2026-09-06"]) {
    assert.throws(() => weekendClinicXp(date, 59), /60_VERIFIED/);
    for (const [minutes, expected] of [[60,10],[89,10],[90,15],[119,15],[120,20],[180,20]]) {
      const amount = weekendClinicXp(date, minutes);
      assert.equal(amount, expected);
      const meta = { practiceCategory: "weekend-clinic", source: "coach-verified-practice",
        sessionDateKey: date, durationMinutes: minutes, discipline: "wrestling",
        verifiedCoachUid: "fixture-coach", practiceKey: "morning" };
      const clinic = req("WEEKEND_CLINIC", amount, { ...meta, practiceEvidenceKey: "fixture" });
      const ordinary = req("ATTENDANCE", 5, { ...meta, practiceCategory: "ordinary" });
      assert.equal(requestAwardIdentity(clinic), requestAwardIdentity(ordinary));
      for (const base of ["F8", "F4", "ADULT"]) {
        for (const tier of ["T0", "T1", "T2", "T3", "T4"]) {
          const athlete = { ...f4(), uid: base + "_1000", trackBase: base, tier, progressionTier: tier };
          assert.equal(plan(athlete, clinic).delta, expected);
        }
      }
      if (amount === 15) {
        assert.equal(plan(f4(), clinic, {}, 0, { practiceState: { count: 1, xp: 5 } }).practiceStateAfter.xp, 20);
        assert.equal(plan(f4(), ordinary, {}, 0, { practiceState: { count: 1, xp: 15 } }).practiceStateAfter.xp, 20);
        assert.throws(() => plan(f4(), clinic, {}, 0, { practiceState: { count: 1, xp: 10 } }), /DAILY_GRIND/);
        assert.throws(() => plan(f4(), ordinary, {}, 0, { practiceState: { count: 2, xp: 10 } }), /DAILY_GRIND/);
        assert.throws(() => plan(f4(), clinic, { attendance: 215 }), /MONTHLY_ATTENDANCE/);
      }
    }
  }
  assert.throws(() => weekendClinicXp("2026-09-07", 120), /REQUIRES_WEEKEND/);
});
