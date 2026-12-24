import {
  DocumentData,
  getFirestore,
  Timestamp,
  Transaction,
  FieldPath,
} from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  normalizeStaffRecord,
  normalizeStaffRole,
} from "../services/staffAuthorization";

type Person = { personId: string; label: string; accountUids: string[] };
type Route = {
  academyId: string;
  reviewId: string;
  people: Person[];
  managerUid?: string;
  adminUid?: string;
};
const unavailable = () =>
  new HttpsError(
    "permission-denied",
    "No verified route available. Use the external reporting options.",
  );
function requireAccess(ok: unknown): asserts ok {
  if (!ok) throw unavailable();
}
function validId(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,128}$/.test(value);
}

// Separate from staff governance. No app role can assign a reviewer or edit
// the reviewed identity mapping. A missing or expired review disables access.
async function directory(tx: Transaction, location: string): Promise<Route> {
  requireAccess(validId(location));
  const route = (
    await tx.get(getFirestore().collection("safeguardingRoutes").doc(location))
  ).data();
  requireAccess(
    route?.enabled === true &&
      validId(route.reviewId) &&
      validId(route.academyId) &&
      route.reviewedUntil instanceof Timestamp &&
      route.reviewedUntil.toMillis() > Date.now() &&
      Array.isArray(route.people) &&
      route.people.length > 0 &&
      route.people.length <= 150,
  );
  const ids = new Set(),
    names = new Set(),
    accounts = new Set();
  for (const p of route.people) {
    requireAccess(
      p &&
        validId(p.personId) &&
        !ids.has(p.personId) &&
        typeof p.label === "string" &&
        p.label.trim() &&
        !names.has(p.label.trim().toLowerCase()) &&
        Array.isArray(p.accountUids) &&
        p.accountUids.length > 0 &&
        p.accountUids.length <= 8,
    );
    ids.add(p.personId);
    names.add(p.label.trim().toLowerCase());
    for (const uid of p.accountUids) {
      requireAccess(validId(uid) && !accounts.has(uid));
      accounts.add(uid);
    }
  }
  // The directory exposes public selection IDs, never authentication UIDs.
  for (const person of route.people)
    requireAccess(!accounts.has(person.personId));
  return route as Route;
}

function findAccount(route: Route, uid: unknown) {
  return route.people.find((p) => p.accountUids.some((id) => id === uid));
}

// Include secondary and inactive identities when checking conflicts. Only
// the exact active, nominated account can receive or open a report.
async function staffIdentity(
  tx: Transaction,
  person: Person,
  location: string,
  academyId: string,
) {
  const docs = await tx.get(
    getFirestore()
      .collection("staff")
      .where("personId", "==", person.personId)
      .limit(9),
  );
  requireAccess(docs.size === person.accountUids.length);
  const roles = new Set<string>();
  const eligible = new Map<string, string>();
  for (const doc of docs.docs) {
    requireAccess(person.accountUids.includes(doc.id));
    const raw = doc.data();
    const staff = normalizeStaffRecord(raw);
    for (const field of [raw.role, raw.roles, raw.secondaryRoles]) {
      if (field == null) continue;
      const values = Array.isArray(field)
        ? field
        : typeof field === "object"
          ? Object.keys(field).filter((k) => field[k] === true)
          : [field];
      for (const value of values) {
        const role = normalizeStaffRole(value);
        requireAccess(["admin", "management", "coach"].includes(role));
        roles.add(role);
      }
    }
    if (
      staff.status === "active" &&
      staff.scope.academyIds.includes(academyId) &&
      (staff.scope.locationIds.includes(location) ||
        (staff.role === "admin" && !staff.scope.locationIds.length))
    ) {
      eligible.set(doc.id, staff.role);
    }
  }
  requireAccess(eligible.size > 0);
  return { roles, eligible };
}

async function resolve(
  tx: Transaction,
  route: Route,
  location: string,
  subjectId: string,
  conflict: boolean,
  reporter: string,
) {
  const subject = route.people.find((p) => p.personId === subjectId);
  requireAccess(subject && !subject.accountUids.includes(reporter));
  const target = await staffIdentity(tx, subject, location, route.academyId);
  // An Admin conflict has no higher in-app authority.
  requireAccess(!target.roles.has("admin"));
  const manager = findAccount(route, route.managerUid);
  const escalate =
    conflict ||
    target.roles.has("management") ||
    subject === manager ||
    manager?.accountUids.includes(reporter);
  const role = escalate ? "admin" : "management";
  const uid = escalate ? route.adminUid : route.managerUid;
  const reviewer = findAccount(route, uid);
  requireAccess(
    uid &&
      reviewer &&
      reviewer !== subject &&
      !reviewer.accountUids.includes(reporter),
  );
  if (escalate) requireAccess(reviewer !== manager);
  const authority = await staffIdentity(
    tx,
    reviewer,
    location,
    route.academyId,
  );
  requireAccess(authority.eligible.get(uid) === role);
  if (escalate) requireAccess(!authority.roles.has("management"));
  return { subject, reviewer, role, uid };
}

async function authorized(
  tx: Transaction,
  uid: string,
  report: DocumentData | undefined,
) {
  requireAccess(
    report && report.recipientUid === uid && !report.excludedUids.includes(uid),
  );
  const route = await directory(tx, report.location);
  requireAccess(route.academyId === report.academyId);
  const current = await resolve(
    tx,
    route,
    report.location,
    report.subjectId,
    report.conflict,
    report.reporterUid,
  );
  requireAccess(
    current.uid === uid &&
      current.reviewer.personId === report.recipientId &&
      current.role === report.recipientRole &&
      !current.reviewer.accountUids.some((id) =>
        report.excludedUids.includes(id),
      ),
  );
  return { current, report };
}

export const safetyReports = onCall(async (req) => {
  const uid = req.auth?.uid;
  requireAccess(
    validId(uid) && req.auth?.token?.firebase?.sign_in_provider !== "anonymous",
  );
  const data = req.data || {};
  const db = getFirestore();
  const reports = db.collection("safetyReports");
  return db.runTransaction(async (tx) => {
    if (data.action === "assigned") {
      const actor = (await tx.get(db.collection("staff").doc(uid))).data();
      requireAccess(actor && validId(actor.personId));
      const staff = normalizeStaffRecord(actor);
      requireAccess(
        staff.status === "active" &&
          ["management", "admin"].includes(staff.role),
      );
      // Keep narrative text out of list reads, even on the server.
      let query = reports
        .where("recipientUid", "==", uid)
        .where("recipientId", "==", actor.personId)
        .where("recipientRole", "==", staff.role)
        .orderBy(FieldPath.documentId())
        .limit(10)
        .select(
          "recipientUid",
          "recipientId",
          "recipientRole",
          "subjectId",
          "excludedUids",
          "reporterUid",
          "location",
          "academyId",
          "conflict",
          "createdAt",
        );
      if (data.after !== undefined) {
        requireAccess(validId(data.after));
        query = query.startAfter(data.after);
      }
      const page = await tx.get(query);
      const cases = [];
      for (const snapshot of page.docs) {
        try {
          const report = snapshot.data();
          await authorized(tx, uid, report);
          cases.push({
            id: snapshot.id,
            createdAt: report.createdAt.toMillis(),
          });
        } catch (error) {
          if (
            !(error instanceof HttpsError && error.code === "permission-denied")
          )
            throw error;
        }
      }
      return { cases, next: page.size === 10 ? page.docs[9].id : null };
    }
    if (data.action === "open") {
      requireAccess(validId(data.id));
      const { current, report } = await authorized(
        tx,
        uid,
        (await tx.get(reports.doc(data.id))).data(),
      );
      return {
        subject: current.subject.label,
        location: report.location,
        body: report.body,
        createdAt: report.createdAt.toMillis(),
      };
    }
    const route = await directory(tx, data.location);
    if (data.action === "directory") {
      return {
        people: route.people.map((p) => ({ id: p.personId, label: p.label })),
      };
    }
    requireAccess(
      ["preview", "submit"].includes(data.action) &&
        typeof data.conflict === "boolean",
    );
    const match = await resolve(
      tx,
      route,
      data.location,
      data.subjectId,
      data.conflict,
      uid,
    );
    if (data.action === "preview") {
      return {
        label: match.reviewer.label,
        role: match.role,
        reviewId: route.reviewId,
        recipientId: match.reviewer.personId,
      };
    }
    // Reject a route change between showing the reviewer and submission.
    requireAccess(
      data.reviewId === route.reviewId &&
        data.recipientId === match.reviewer.personId &&
        data.role === match.role,
    );
    if (
      typeof data.body !== "string" ||
      !data.body.trim() ||
      data.body.length > 4000
    )
      throw new HttpsError(
        "invalid-argument",
        "Enter a report of up to 4,000 characters.",
      );
    tx.create(reports.doc(), {
      reporterUid: uid,
      subjectId: match.subject.personId,
      excludedUids: match.subject.accountUids,
      location: data.location,
      academyId: route.academyId,
      conflict: data.conflict,
      reviewId: route.reviewId,
      recipientId: match.reviewer.personId,
      recipientUid: match.uid,
      recipientRole: match.role,
      body: data.body.trim(),
      createdAt: Timestamp.now(),
    });
    return { submitted: true };
  });
});
