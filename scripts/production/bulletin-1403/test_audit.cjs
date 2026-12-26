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
