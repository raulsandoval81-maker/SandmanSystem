// Only projected metadata enters memory. No document bodies, identities or raw
// labels are returned. Location ordinals are stable within one snapshot only.
const { createRequire } = require("node:module");
const load = createRequire(
  require("node:path").resolve(__dirname, "../../../functions/package.json"),
);
const {
  matchesEnrollment,
  disciplines,
  journeys,
  disciplineId,
  facilities,
  academy,
} = load("./lib/modules/parent/bulletinAudience");
const { bulletinArchived } = load("./lib/modules/parent/notificationPolicy");
const { guardianLinkDecision } = load("./lib/services/guardianRelationship");
const { createHash } = require("node:crypto");

function summarize({ posts, athletes, staff, links, receipts }) {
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
  const positive = row => row.active === true || status(row).some(v=>["active","enrolled","current"].includes(v));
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
  for (const a of athletes) {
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
    const seen = new Set();
    for (const locationId of locations)
      for (const academyId of academies)
        for (const discipline of disciplines) {
          const n = { locationId, academyId, discipline, scope: "discipline" };
          if (!matchesEnrollment(a, n)) continue;
          const records = Array.isArray(a.disciplines)
            ? []
            : Object.entries(a.disciplines || {})
                .filter(([key]) => disciplineId(key) === discipline)
                .map(([, r]) => r);
          const r = records[0] || {};
          // If the unchanged reader could deliver despite conflicting evidence,
          // stop the release. Never count a projection as a runtime permission.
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
            bump("enrollment.unsafeMatch");
            continue;
          }
          const journey = journeys.find((j) =>
            matchesEnrollment(a, { ...n, journey: j }),
          );
          const key = JSON.stringify([locationId, academyId, discipline]);
          if (seen.has(key)) continue;
          seen.add(key);
          bump(
            [
              "enrolled",
              site(locationId),
              discipline,
              journey || "unknown",
            ].join("."),
          );
          if (!journey) bump("enrollment.noVerifiedJourney");
        }
    if (seen.size) {
      eligible.add(a.id);
      bump("athletes.eligible");
    } else if (historical(a)) bump("athletes.historical");
    else bump("athletes.unverified");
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
          !matchesEnrollment(a, n) &&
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
  if (counts["scoped.active"] && !eligible.size) bump("notice.noVerifiedRoster");
  counts.receipts = receipts.length;
  const stop = [
    "unscoped.active",
    "possibleLoss.active",
    "possibleLoss.archived",
    "notice.ambiguous",
    "notice.noVerifiedRoster",
    "staff.ambiguous",
    "links.unsafeMatch",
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
          "authUid parentUid locationId academyLocationId location.id locations locationIds academyId disciplineIds disciplines discipline primaryDiscipline activeDiscipline art sport programTrack journey trackCode track status state rosterStatus enrollmentStatus enabled active deleted revokedAt",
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
      const report = summarize(
        Object.fromEntries(
          Object.entries(docs).map(([k, rows]) => [
            k,
            rows.map((d) => ({ ...d.data(), id: d.id })),
          ]),
        ),
      );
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
