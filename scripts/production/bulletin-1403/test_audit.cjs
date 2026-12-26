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
    { id: athleteUid, locationId, discipline: "wrestling", journey: "r2c" },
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
