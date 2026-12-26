// Only projected metadata enters memory. No document bodies, identities or raw
// labels are returned. Location ordinals are stable within one snapshot only.
const { createRequire } = require("node:module");
const load = createRequire(
  require("node:path").resolve(__dirname, "../../../functions/package.json"),
);
const {
  matchesEnrollment,
  enrollmentScopes,
  currentRoster,
  historical: inactive,
  disciplines,
  journeys,
  disciplineId,
  facilities,
  academy,
} = load("./lib/modules/parent/bulletinAudience");
const { bulletinArchived } = load("./lib/modules/parent/notificationPolicy");
const { guardianLinkDecision } = load("./lib/services/guardianRelationship");
const { createHash } = require("node:crypto");

function summarize({
  posts,
  athletes,
  staff,
  links,
  receipts,
  assignments = [],
}) {
  const counts = {};
  const bump = (key) => (counts[key] = (counts[key] || 0) + 1);
  const groups = new Map(),
    sites = new Map();
  const site = (id) => {
    if (!sites.has(id)) sites.set(id, "facility-" + (sites.size + 1));
    return sites.get(id);
  };
  for (const s of staff.filter(
    (s) => s.status === "active" && ["admin", "coach"].includes(s.role),
  )) {
    bump("staff.active");
    if (s.role === "admin" && !facilities(s).length) bump("staff.systemAdmin");
    else if (!facilities(s).length || academy(s) === null)
      bump("staff.ambiguous");
    else for (const id of facilities(s)) bump("staff." + site(id));
  }
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const eligible = new Set();
  const positive = (row) =>
    row.active === true ||
    status(row).some((v) => ["active", "enrolled", "current"].includes(v));
  const valid = (id) =>
    typeof id === "string" && !!id && id.trim() === id && !id.includes("/");
  const status = (row) =>
    [row.status, row.state, row.enrollmentStatus, row.rosterStatus]
      .filter((v) => v != null && v !== "")
      .map((v) => String(v).trim().toLowerCase());
  const historical = (row) =>
    row.active === false ||
    row.enabled === false ||
    !!row.deleted ||
    row.revokedAt != null ||
    status(row).some((v) =>
      [
        "archived",
        "cancelled",
        "canceled",
        "disabled",
        "dropped",
        "frozen",
        "inactive",
        "paused",
        "removed",
        "revoked",
        "suspended",
        "withdrawn",
        "pending",
        "expired",
      ].includes(v),
    );
  const ambiguous = (row) =>
    status(row).some((v) => !["active", "enrolled", "current"].includes(v));
  const byAthlete = new Map(),
    access = new Map(),
    now = new Date();
  for (const x of assignments) {
    if (!byAthlete.has(x.athleteId)) byAthlete.set(x.athleteId, []);
    byAthlete.get(x.athleteId).push(x);
  }
  for (const a of athletes) {
    const { scopes, rejected } = enrollmentScopes(
      a,
      a.id,
      byAthlete.get(a.id),
      now,
    );
    access.set(a.id, scopes);
    for (const reason of rejected) bump("denied." + reason);
    if (scopes.length && (inactive(a) || a.isDev === true))
      bump("enrollment.unsafeMatch");
    if (currentRoster(a) && !a.isDev && inactive(a))
      bump("enrollment.conflictingAuthority");
    // Roster-only history is never a grant. Missing site on an otherwise
    // evidenced enrollment still requires private Management review.
    const missing = rejected.includes("missingPlacement");
    const placementEvidence = (row) =>
      row.active === true ||
      !!row.enrollmentIntakeId ||
      !!row.enrollmentProposalId ||
      !!row.placement?.locationId ||
      [row.memberStatus, row.enrollmentStatus].some((v) =>
        ["active", "current", "enrolled"].includes(
          String(v).trim().toLowerCase(),
        ),
      );
    const liveAssignment = (x) => {
      if (x.status !== "active" || !x.approvedBy || inactive(x)) return false;
      const end = x.activeTo?.toMillis?.() ?? Date.parse(x.activeTo);
      return !Number.isFinite(end) || end >= now.getTime();
    };
    const rosterOnly =
      missing &&
      !scopes.length &&
      currentRoster(a) &&
      rejected.every((reason) => reason === "missingPlacement") &&
      !placementEvidence(a) &&
      !byAthlete.get(a.id)?.some(liveAssignment) &&
      !Object.values(a.disciplines || {}).some(
        (r) =>
          r &&
          typeof r === "object" &&
          !inactive(r) &&
          (placementEvidence(r) || positive(r)),
      );
    if (missing && !rosterOnly) bump("enrollment.placementReview");
    if (rosterOnly) bump("athletes.unplacedDenied");
    if (scopes.length) {
      eligible.add(a.id);
      bump("athletes.eligible");
    } else if (inactive(a)) bump("athletes.historical");
    else {
      bump("athletes.unverified");
      if (
        !a.isDev &&
        !rosterOnly &&
        (currentRoster(a) ||
          a.active === true ||
          a.memberStatus === "active" ||
          a.enrollmentStatus === "enrolled")
      )
        bump("enrollment.reviewCurrent");
    }
    for (const scope of scopes) {
      bump(
        [
          "enrolled",
          site(scope.locationId),
          scope.discipline,
          scope.journey || "unknown",
        ].join("."),
      );
      if (!scope.journey) bump("enrollment.noVerifiedJourney");
    }
    // Replay #1408's comparison for aggregate reconciliation only.
    // This projection cannot grant access or override the packaged reader.
    const legacy = new Map();
    for (const ids of [a.disciplineIds, a.disciplines])
      if (Array.isArray(ids))
        for (const id of ids)
          if (typeof id === "string") legacy.set(disciplineId(id), {});
    if (!Array.isArray(a.disciplines))
      for (const [key, value] of Object.entries(a.disciplines || {}))
        legacy.set(disciplineId(key), value);
    if (!legacy.size)
      legacy.set(
        disciplineId(a.primaryDiscipline || a.discipline || a.art || a.sport),
        {},
      );
    bump("athletes.total");
    const rows = Object.values(a.disciplines || {}).filter(
      (r) => r && typeof r === "object",
    );
    const locations = new Set(
      [
        a.locationId,
        a.location?.id,
        a.academyLocationId,
        ...rows.map((r) => r.locationId),
      ].filter(Boolean),
    );
    const academies = new Set([
      a.academyId || "",
      ...rows.map((r) => r.academyId || a.academyId || ""),
    ]);

    for (const locationId of locations)
      for (const academyId of academies)
        for (const discipline of disciplines) {
          const n = { locationId, academyId, discipline, scope: "discipline" };
          const old = legacy.get(discipline);
          if (
            !old ||
            typeof old !== "object" ||
            historical(a) ||
            historical(old) ||
            (old.locationId ||
              a.locationId ||
              a.location?.id ||
              a.academyLocationId) !== locationId ||
            (old.academyId || a.academyId || "") !== academyId
          )
            continue;
          const records = Array.isArray(a.disciplines)
            ? []
            : Object.entries(a.disciplines || {})
                .filter(([key]) => disciplineId(key) === discipline)
                .map(([, r]) => r);
          const r = records[0] || {};
          if (
            (!positive(a) && !positive(r)) ||
            !valid(locationId) ||
            (academyId && !valid(academyId)) ||
            historical(a) ||
            ambiguous(a) ||
            historical(r) ||
            ambiguous(r) ||
            records.length > 1 ||
            (records.length &&
              (!records[0] || typeof r !== "object" || Array.isArray(r))) ||
            (r.academyId && a.academyId && r.academyId !== a.academyId)
          ) {
            bump("previous.unsafeMatch");
            bump(
              matchesEnrollment(scopes, n)
                ? "previous.verified"
                : "previous.denied",
            );
          } else if (!matchesEnrollment(scopes, n)) {
            bump("previous.excluded");
            if (currentRoster(a) && !inactive(a) && !inactive(r) && !a.isDev)
              bump("enrollment.reviewCurrent");
          }
        }
  }
  for (const l of links) {
    const id = String(l.athleteUid ?? "").trim();
    if (!valid(l.parentUid) || !valid(id) || !byId.has(id)) {
      bump(
        guardianLinkDecision([l]) === true
          ? "links.orphan"
          : "links.historical",
      );
      continue;
    }
    if (l.athleteUid !== id && eligible.has(id)) bump("links.unsafeMatch");
    const key = JSON.stringify([l.parentUid, id]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  for (const a of athletes)
    if (valid(a.parentUid)) {
      const key = JSON.stringify([a.parentUid, a.id]);
      if (!groups.has(key)) groups.set(key, []);
    }
  for (const [key, rows] of groups) {
    const [parent, id] = JSON.parse(key),
      a = byId.get(id);
    const decision = guardianLinkDecision(rows);
    if (parent === id || parent === a.authUid) bump("links.selfDenied");
    else if (!(decision ?? a.parentUid === parent)) bump("links.excluded");
    else if (!eligible.has(id)) bump("links.noEnrollment");
    else {
      bump("links.active");
      if (decision === undefined) bump("links.legacy");
    }
  }
  for (const n of posts) {
    if (n.teamId !== "law" || n.deleted || n.category === "Family Resource")
      continue;
    const age = bulletinArchived(n) ? "archived" : "active";
    const prefix = n.locationId ? "scoped" : "unscoped";
    bump(prefix + "." + age);
    if (n.pinned) bump(prefix + "." + age + ".pinned");
    if (!n.locationId) continue;
    const sport = n.scope === "discipline" ? disciplineId(n.discipline) : "all";
    const journey = n.journey || "all";
    if (
      ![...disciplines, "all"].includes(sport) ||
      ![...journeys, "all"].includes(journey) ||
      !["all", "discipline"].includes(n.scope ?? "all") ||
      (n.discipline && n.scope !== "discipline") ||
      !["all", "athletes", "parents"].includes(n.audienceType || "all")
    ) {
      bump("notice.ambiguous");
      continue;
    }
    bump(["notices", site(n.locationId), sport, journey, age].join("."));
    // Conservative upper bound. Count notices with ANY possible lost reader,
    // including a formerly selected discipline or an uncertain legacy scope.
    if (
      athletes.some((a) => {
        if (!eligible.has(a.id)) return false;
        const target = n.athleteId || n.athleteUid;
        const locations = [
          a.locationId,
          ...[a.locations, a.locationIds].flatMap((v) =>
            Array.isArray(v) ? v : [],
          ),
        ];
        return (
          (!target || target === a.id) &&
          locations.includes(n.locationId) &&
          (!n.academyId || a.academyId === n.academyId) &&
          !matchesEnrollment(access.get(a.id), n) &&
          (sport === "all" ||
            disciplineId(
              a.activeDiscipline ||
                a.primaryDiscipline ||
                a.discipline ||
                a.sport,
            ) === sport)
        );
      })
    )
      bump("possibleLoss." + age);
  }
  if (counts["scoped.active"] && !eligible.size)
    bump("notice.noVerifiedRoster");
  counts.receipts = receipts.length;
  const stop = [
    "unscoped.active",
    "possibleLoss.active",
    "possibleLoss.archived",
    "notice.ambiguous",
    "notice.noVerifiedRoster",
    "staff.ambiguous",
    "links.unsafeMatch",
    "enrollment.reviewCurrent",
    "enrollment.placementReview",
    "denied.conflict",
    "enrollment.conflictingAuthority",
    "enrollment.unsafeMatch",
  ].some((k) => counts[k]);
  return { counts, stop };
}

async function audit(db) {
  return db.runTransaction(
    async (tx) => {
      const read = async (ref, fields) => {
        const result = await tx.get(
          ref.select(...fields.split(" ").filter(Boolean)).limit(50001),
        );
        if (result.size > 50000) throw Error("Incomplete snapshot");
        return result.docs;
      };
      const docs = {
        posts: await read(
          db.collection("paraAnnouncements"),
          "teamId deleted category locationId academyId athleteId athleteUid scope audienceType discipline journey archived active expiresAt createdAt pinned kind",
        ),
        athletes: await read(
          db.collection("athletes"),
          "enrollmentIntakeId enrollmentProposalId placement.locationId isCanonical isDev memberStatus authUid parentUid locationId academyLocationId location.id locations locationIds academyId disciplineIds disciplines discipline primaryDiscipline activeDiscipline art sport programTrack journey trackCode track status state rosterStatus enrollmentStatus enabled active deleted archived archivedAt deletedAt revokedAt",
        ),
        assignments: await read(
          db.collection("athleteCrossTrainingAssignments"),
          "athleteId homeLocationId hostLocationId academyId disciplineId disciplineIds approvedBy status activeFrom activeTo active enabled memberStatus enrollmentStatus rosterStatus state revokedAt deleted archived archivedAt deletedAt",
        ),
        links: await read(
          db.collection("parentAthleteLinks"),
          "parentUid athleteUid status revokedAt deactivationReason",
        ),
        staff: await read(
          db.collection("staff"),
          "role status locationId locationIds locations academyId academyIds",
        ),
        receipts: (await read(db.collectionGroup("notices"), "")).filter((d) =>
          /^bulletinReaders\/[^/]+\/notices\/[^/]+$/.test(d.ref.path),
        ),
      };
      // Corroborate query + single-document access within this snapshot.
      // This evidence is diagnostic only and never replaces IAM checks.
      const sample = docs.athletes[0];
      if (!sample) throw Error("No roster read evidence");
      const [verified] = await tx.getAll(sample.ref, {
        fieldMask: ["rosterStatus"],
      });
      if (!verified.exists || !verified.updateTime.isEqual(sample.updateTime))
        throw Error("Inconsistent roster read");
      const report = summarize(
        Object.fromEntries(
          Object.entries(docs).map(([k, rows]) => [
            k,
            rows.map((d) => ({ ...d.data(), id: d.id })),
          ]),
        ),
      );
      report.readScope =
        "projects/" + db.projectId + "/databases/" + db.databaseId;
      report.version = createHash("sha256")
        .update(
          JSON.stringify(
            Object.values(docs)
              .flat()
              .map((d) => [
                d.ref.path,
                d.updateTime.seconds,
                d.updateTime.nanoseconds,
              ])
              .sort(),
          ),
        )
        .digest("hex");
      return report;
    },
    { readOnly: true },
  );
}
module.exports = { summarize, audit };
if (require.main === module) {
  if (
    process.env.FIRESTORE_EMULATOR_HOST ||
    process.env.BULLETIN_AUDIT !== "protected-1403"
  )
    process.exit(1);
  const app = load("firebase-admin/app").initializeApp({
    projectId: "sandmandashboard",
  });
  audit(load("firebase-admin/firestore").getFirestore(app))
    .then((r) => console.log(JSON.stringify(r)))
    .catch(() => process.exit(1));
}
