const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { summarize } = require("./audit.cjs");
const locationId = "secret-facility",
  athleteUid = "secret-athlete",
  parentUid = "secret-parent";
const row = {
  teamId: "law",
  message: "secret-body",
  discipline: "wrestling",
  scope: "discipline",
  locationId,
  journey: "road2champion",
};
const fixture = {
  posts: [row],
  athletes: [
    {
      id: athleteUid,
      active: true,
      locationId,
      discipline: "wrestling",
      journey: "r2c",
    },
  ],
  staff: [{ status: "active", role: "coach", locationId }],
  links: [{ parentUid, athleteUid, status: "active" }],
  receipts: [{}],
};
test("no raw values; valid enrollment and active guardian", () => {
  const result = summarize(fixture);
  assert.equal(result.stop, false);
  assert.equal(result.counts["links.active"], 1);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});
test("unscoped, pinned, archived and revoked", () => {
  const result = summarize({
    ...fixture,
    posts: [
      { ...row, locationId: null, pinned: true },
      { ...row, locationId: null, archived: true },
    ],
    links: [...fixture.links, { parentUid, athleteUid, status: "revoked" }],
  });
  assert.equal(result.stop, true);
  for (const k of [
    "unscoped.active.pinned",
    "unscoped.archived",
    "links.excluded",
  ])
    assert.equal(result.counts[k], 1);
});
test("journey conflict, absent scope, missing athlete and stale enrollment stop", () => {
  for (const patch of [
    { posts: [{ ...row, journey: "path2legend" }] },
    { staff: [{ role: "coach", status: "active" }] },
    { athletes: [] },
    { athletes: [{ ...fixture.athletes[0], active: false }] },
  ])
    assert.equal(summarize({ ...fixture, ...patch }).stop, true);
});
test("historical and unmatched records confer no coverage, global admin needs no site", () => {
  const r = summarize({
    ...fixture,
    posts: [],
    staff: [{ status: "active", role: "admin" }],
    athletes: [
      ...fixture.athletes,
      { id: "old", active: false },
      { id: "unknown" },
    ],
    links: [
      ...fixture.links,
      { parentUid, athleteUid: "old", status: "active" },
      { parentUid, athleteUid: "gone", status: "inactive" },
      { parentUid, athleteUid: "unknown", status: "active" },
    ],
  });
  assert.equal(r.stop, false);
  for (const key of [
    "staff.systemAdmin",
    "athletes.eligible",
    "athletes.historical",
    "athletes.unverified",
    "links.active",
    "links.historical",
  ])
    assert.equal(r.counts[key], 1);
  assert.equal(r.counts["links.noEnrollment"], 2);
});
test("revocation dominates legacy, duplicate guardians count once and self is denied", () => {
  const a = { ...fixture.athletes[0], parentUid, authUid: "self" };
  const link = fixture.links[0];
  const check = (links) =>
    summarize({ ...fixture, athletes: [a], links }).counts;
  assert.equal(check([])["links.legacy"], 1);
  assert.equal(check([link, link])["links.active"], 1);
  assert.equal(
    check([link, { ...link, revokedAt: 1 }])["links.active"],
    undefined,
  );
  assert.equal(check([{ ...link, parentUid: "self" }])["links.selfDenied"], 1);
});
test("journey unknown excludes journey targeting, conflicting eligible status blocks release", () => {
  const a = { ...fixture.athletes[0], journey: null };
  assert.equal(
    summarize({ ...fixture, posts: [], athletes: [a] }).counts[
      "enrollment.noVerifiedJourney"
    ],
    1,
  );
  assert.equal(
    summarize({ ...fixture, athletes: [{ ...a, status: "unclear" }] }).stop,
    true,
  );
});

test("reconcile old unsafe candidates from the same snapshot without inferring access", () => {
  const active = {
    id: "canonical",
    state: "CA",
    isCanonical: true,
    isDev: false,
    disciplineIds: ["bjj"],
    locationId,
    disciplines: {
      bjj: {
        discipline: "bjj",
        createdAt: { toMillis: () => 100 },
        locationId,
      },
    },
  };
  const athletes = [
    active,
    { ...fixture.athletes[0], state: "CA" },
    ...Array.from({ length: 20 }, (_, i) => ({
      id: "unknown" + i,
      discipline: "boxing",
      locationId,
    })),
  ];
  const result = summarize({
    ...fixture,
    posts: [],
    athletes,
    assignments: [
      {
        athleteId: "canonical",
        approvedBy: "staff",
        homeLocationId: locationId,
        hostLocationId: "visitor",
        status: "active",
        disciplineIds: ["submission-grappling"],
      },
    ],
  });
  assert.equal(result.stop, false);
  assert.equal(result.counts["previous.unsafeMatch"], 22);
  assert.equal(result.counts["previous.denied"], 20);
  assert.equal(result.counts["previous.verified"], 2);
  assert.equal(result.counts["athletes.eligible"], 2);
  assert.equal(
    result.counts["enrolled.facility-2.submission-grappling.unknown"],
    1,
  );
  assert.equal(result.counts["links.active"], 1);
  for (const patch of [
    { archived: true },
    { memberStatus: "inactive" },
    { rosterStatus: "former" },
    { active: false },
    { isDev: true },
    { disciplineIds: [] },
  ]) {
    const denied = summarize({
      ...fixture,
      posts: [],
      athletes: [{ ...active, ...patch }],
    });
    assert.equal(denied.counts["athletes.eligible"], undefined);
  }
});

test("current roster beats descriptive profile text, archive and restore follow the roster", () => {
  const a = {
    id: athleteUid,
    rosterStatus: "current",
    status: "Already Warrior",
    primaryDiscipline: "wrestling",
    locationId,
    journey: "p2l",
    state: "CA",
  };
  const check = (patch) =>
    summarize({ ...fixture, posts: [], athletes: [{ ...a, ...patch }] });
  for (const status of ["Already Warrior", "Progress label"]) {
    const result = check({ status });
    assert.equal(result.stop, false);
    assert.equal(result.counts["links.active"], 1);
    assert.equal(result.counts["enrolled.facility-1.wrestling.path2legend"], 1);
  }
  for (const patch of [
    { rosterStatus: "archived" },
    { status: "inactive" },
    { revokedAt: 1 },
    { enrollmentStatus: "expired" },
    { memberStatus: "suspended" },
    { active: false },
    { rosterStatus: "unknown" },
  ]) {
    assert.equal(check(patch).counts["athletes.eligible"], undefined);
  }
  assert.equal(check({ rosterStatus: "archived" }).stop, false);
  assert.equal(
    check({ locationId: null, enrollmentStatus: "enrolled" }).stop,
    true,
  );
  assert.equal(check({ enrollmentStatus: "expired" }).stop, true);
  const legacy = check({ rosterStatus: null, isCanonical: true });
  assert.equal(legacy.stop, false);
  assert.equal(legacy.counts["athletes.eligible"], undefined);
});

test("enrolled primary and secondary placements stay separate and never invent a crossover", () => {
  const {
    enrollmentScopes,
    matchesEnrollment,
  } = require("../../../functions/lib/modules/parent/bulletinAudience");
  const a = {
    rosterStatus: "current",
    locationId: "santa-ynez-valley",
    primaryDiscipline: "wrestling",
    disciplines: { "muay-thai": { locationId: "lompoc" } },
    status: "Already Warrior",
  };
  const allowed = (data, locationId, discipline) =>
    matchesEnrollment(enrollmentScopes(data, "example").scopes, {
      locationId,
      discipline,
      scope: "discipline",
    });
  assert.ok(allowed(a, "santa-ynez-valley", "wrestling"));
  assert.ok(allowed(a, "lompoc", "muay-thai"));
  assert.ok(!allowed(a, "lompoc", "wrestling"));
  assert.ok(!allowed(a, "santa-ynez-valley", "muay-thai"));
  assert.ok(
    !allowed(
      { ...a, primaryDiscipline: null, activeDiscipline: "wrestling" },
      "santa-ynez-valley",
      "wrestling",
    ),
  );
  for (const status of ["expired", "inactive", "unconfirmed"])
    assert.ok(
      !allowed(
        { ...a, disciplines: { wrestling: { status } } },
        "santa-ynez-valley",
        "wrestling",
      ),
    );
});

test("unplaced roster labels grant nothing and verified placement gaps still stop release", () => {
  const athletes = Array.from({ length: 6 }, (_, i) => ({
    id: "old" + i,
    rosterStatus: "current",
    discipline: "wrestling",
    rank: "Warrior",
    xp: 8000,
  }));
  const links = athletes.map((a) => ({
    athleteUid: a.id,
    parentUid,
    status: "active",
  }));
  const check = (patch = {}, assignments = []) =>
    summarize({
      ...fixture,
      links,
      assignments,
      athletes: [
        ...fixture.athletes,
        ...athletes.map((a) => ({ ...a, ...patch })),
      ],
    });
  const r = check();
  assert.equal(r.stop, false);
  assert.equal(r.counts["athletes.unplacedDenied"], 6);
  assert.equal(r.counts["links.noEnrollment"], 6);
  assert.equal(r.counts["athletes.eligible"], 1);
  assert.equal(r.counts["links.active"], undefined);
  for (const p of [
    { active: true },
    { enrollmentIntakeId: "ref" },
    { memberStatus: "active" },
    { locationId: "bad/path" },
    { disciplines: { wrestling: { status: "active" } } },
    { placement: { locationId } },
  ])
    assert.equal(check(p).stop, true);
  assert.equal(
    check({}, [{ athleteId: "old0", status: "active", approvedBy: "staff" }])
      .stop,
    true,
  );
  assert.equal(
    check({}, [
      {
        athleteId: "old0",
        status: "active",
        approvedBy: "staff",
        activeTo: "2001-01-01",
      },
    ]).stop,
    false,
  );
  assert.equal(check({ locationId, journey: "r2c" }).counts["links.active"], 6);
});
