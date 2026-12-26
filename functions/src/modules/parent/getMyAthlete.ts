import { guardianLinkDecision } from "../../services/guardianRelationship";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { getFirestore, type Firestore, type Transaction, type DocumentData } from "firebase-admin/firestore";

const summaryFields = [
  "uid", "athleteUid", "publicName", "fullName", "displayName", "name", "athleteName",
  "locationId", "academyLocationId", "activeDiscipline", "primaryDiscipline", "discipline",
  "sport", "art", "programInterest", "trackDiscipline", "team", "teamName", "academy",
  "rank", "rankName", "tier", "tierName", "progressionTier", "journey", "track", "trackCode",
  "xp", "xpCap", "stripeCount", "stripesTotal", "mintVirtueTagDisplay", "virtueName",
  "virtue", "virtueCode", "mintVirtueTag",
] as const;

function parentAthleteSummary(id: string, record: DocumentData) {
  const summary: Record<string, unknown> = { id };
  for (const key of summaryFields) {
    const value = record[key];
    if (typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) {
      summary[key] = value;
    }
  }
  const disciplines = record.disciplines;
  const ids = [
    ...(Array.isArray(record.disciplineIds) ? record.disciplineIds : []),
    ...(Array.isArray(disciplines) ? disciplines : []),
  ].filter((value) => typeof value === "string");
  const locations = disciplines && typeof disciplines === "object" && !Array.isArray(disciplines)
    ? Object.entries(disciplines as Record<string, { locationId?: unknown }>).map(([key, value]) => [
      key, typeof value?.locationId === "string" ? { locationId: value.locationId } : {},
    ]) : [];
  if (ids.length) summary.disciplineIds = ids;
  if (locations.length) summary.disciplines = Object.fromEntries(locations);
  if (typeof record.location?.id === "string") summary.location = { id: record.location.id };

  const age = Number(record.age ?? record.athleteAge ?? record.currentAge);
  if (Number.isFinite(age) && age >= 0) {
    summary.age = age;
  } else {
    const raw = record.dateOfBirth || record.dob || record.birthDate;
    if (typeof raw === "string") {
      const birth = new Date(raw);
      const today = new Date();
      if (Number.isFinite(birth.getTime()) && birth <= today) {
        const birthdayAhead = today.getMonth() < birth.getMonth() ||
          (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
        summary.age = today.getFullYear() - birth.getFullYear() - Number(birthdayAhead);
      }
    }
  }
  return summary;
}

export async function guardianRoster(db: Firestore, tx: Transaction, parentUid:string) {
    const [links, legacy] = await Promise.all([
      tx.get(db.collection("parentAthleteLinks").where("parentUid", "==", parentUid)),
      tx.get(db.collection("athletes").where("parentUid", "==", parentUid)),
    ]);
    const byAthlete = new Map<string, DocumentData[]>();
    for (const link of links.docs) {
      const data = link.data();
      const id = String(data.athleteUid ?? "").trim();
      if (!id || id.includes("/")) continue;
      byAthlete.set(id, [...(byAthlete.get(id) ?? []), data]);
    }
    const linkStatus = new Map([...byAthlete].map(([id, records]) => [id, guardianLinkDecision(records)]));

    const legacyById = new Map(legacy.docs.map((record) => [record.id, record]));
    const ids = new Set([
      ...[...linkStatus].filter(([, active]) => active).map(([id]) => id),
      ...legacy.docs.filter((record) => linkStatus.get(record.id) === undefined).map((record) => record.id),
    ]);
    return (await Promise.all([...ids].map(async (id) => {
      const record = legacyById.get(id) ?? await tx.get(db.collection("athletes").doc(id));
      const data = record.data();
      return data ? { id:record.id, data } : null;
    }))).filter((record) => record !== null);
}

export const getMyAthlete = onCall(async (request) => {
  const parentUid = request.auth?.uid;
  if (!parentUid || request.auth?.token.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("unauthenticated", "Parent must be signed in.");
  }

  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const athletes = (await guardianRoster(db,tx,parentUid)).map(({id,data})=>parentAthleteSummary(id,data));
    const athlete = athletes[0] ?? null;
    return { ok: true, linked: athlete !== null, parentUid, athleteId: athlete?.id ?? null, athlete, athletes };
  }, { readOnly: true });
});
