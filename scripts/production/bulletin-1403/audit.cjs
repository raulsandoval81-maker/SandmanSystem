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
    if (!facilities(s).length || academy(s) === null) bump("staff.ambiguous");
    else for (const id of facilities(s)) bump("staff." + site(id));
  }
  const ids = new Set(athletes.map((a) => a.id));
  for (const l of links) {
    if (!l.parentUid || !ids.has(l.athleteUid)) {
      bump("links.invalid");
      continue;
    }
    const key = JSON.stringify([l.parentUid, l.athleteUid]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  for (const [key, rows] of groups) {
    const [parent, id] = JSON.parse(key);
    const a = athletes.find((row) => row.id === id);
    if (parent === id || parent === a.authUid) bump("links.self");
    else
      bump(
        guardianLinkDecision(rows) === true ? "links.active" : "links.excluded",
      );
  }
  for (const a of athletes) {
    bump("athletes.total");
    const locations = new Set(
      [
        a.locationId,
        a.location?.id,
        a.academyLocationId,
        ...Object.values(a.disciplines || {}).map((r) => r?.locationId),
      ].filter(Boolean),
    );
    let found = false;
    for (const locationId of locations)
      for (const discipline of disciplines) {
        const n = {
          locationId,
          academyId: a.academyId,
          discipline,
          scope: "discipline",
        };
        if (!matchesEnrollment(a, n)) continue;
        found = true;
        const journey = journeys.find((j) =>
          matchesEnrollment(a, { ...n, journey: j }),
        );
        bump(
          ["enrolled", site(locationId), discipline, journey || "unknown"].join(
            ".",
          ),
        );
        if (!journey) bump("enrollment.unknownJourney");
      }
    if (!found) bump("enrollment.unresolved");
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
  counts.receipts = receipts.length;
  const stop = [
    "unscoped.active",
    "possibleLoss.active",
    "possibleLoss.archived",
    "notice.ambiguous",
    "staff.ambiguous",
    "links.invalid",
    "links.self",
    "enrollment.unknownJourney",
    "enrollment.unresolved",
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
          "authUid locationId academyLocationId location.id locations locationIds academyId disciplineIds disciplines discipline primaryDiscipline activeDiscipline art sport programTrack journey trackCode track status state rosterStatus enrollmentStatus enabled active deleted revokedAt",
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
            [...docs.posts, ...docs.receipts]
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
