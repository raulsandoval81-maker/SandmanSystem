import {
  FieldValue,
  type DocumentData as Row,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import {
  academy,
  facilities,
  staffMatches,
  disciplineId,
  disciplines,
  journeys,
} from "./bulletinAudience";
import { resourceNotice } from "./notificationPolicy";

function check(ok: unknown): asserts ok {
  if (!ok)
    throw new HttpsError(
      "permission-denied",
      "Invalid or unauthorized Bulletin request.",
    );
}
function content(data: Row) {
  const { title, message } = data;
  check(
    typeof title === "string" &&
      title.trim() &&
      title.length <= 300 &&
      typeof message === "string" &&
      message.trim() &&
      message.length <= 3000,
  );
  return { title: title.trim(), message: message.trim() };
}
// Called inside the same transaction as the authenticated active staff lookup.
export async function manageBulletin(
  tx: Transaction,
  db: Firestore,
  uid: string,
  staff: Row,
  data: Row,
) {
  const posts = db.collection("paraAnnouncements"),
    stamp = FieldValue.serverTimestamp();
  const {
    action,
    id,
    locationId,
    audienceType,
    scope,
    category,
    expiresAt,
    journey,
  } = data;
  const academyId = academy(staff);
  if (action === "facilities")
    return { locations: academyId === null ? [] : facilities(staff) };
  if (action === "publish") {
    check(
      academyId !== null &&
        facilities(staff).includes(locationId) &&
        (!("academyId" in data) || data.academyId === academyId),
    );
    check(!data.athleteId && !data.athleteUid && !data.kind);
    check(
      ["parents", "athletes", "all"].includes(audienceType) &&
        ["discipline", "all"].includes(scope),
    );
    check([...journeys, "all"].includes(journey));
    const discipline =
      scope === "discipline" ? disciplineId(data.discipline) : "";
    check(
      scope === "discipline"
        ? typeof data.discipline === "string" &&
            disciplines.includes(discipline)
        : !data.discipline,
    );
    check(
      [
        "Strength",
        "Honor",
        "Practice Update",
        "Tournament Info",
        "Schedule Change",
        "Gear Reminder",
        "Team Announcement",
        "Important Notice",
        "Family Resource",
        "Other",
        "Bilingual Update",
      ].includes(category),
    );
    const resource = category === "Family Resource";
    check(
      !resource ||
        (resourceNotice(data) &&
          audienceType === "parents" &&
          journey === "all"),
    );
    check(
      !expiresAt ||
        (typeof expiresAt === "string" && Date.parse(expiresAt) > Date.now()),
    );
    const ref = posts.doc();
    tx.create(ref, {
      ...content(data),
      teamId: "law",
      from: "coach",
      fromName: "Coach",
      authorUid: uid,
      createdAt: stamp,
      category,
      locationId,
      ...(academyId ? { academyId } : {}),
      audienceType,
      scope,
      discipline,
      journey,
      ...(expiresAt ? { expiresAt } : {}),
      ...(resource ? { resourceUrl: data.resourceUrl } : {}),
      pinned: false,
      archived: false,
      deleted: false,
    });
    return { id: ref.id };
  }
  check(typeof id === "string" && /^[\w-]{1,128}$/.test(id));
  const ref = posts.doc(id),
    n = (await tx.get(ref)).data();
  check(
    n &&
      n.teamId === "law" &&
      !n.deleted &&
      !n.athleteId &&
      !n.athleteUid &&
      n.kind !== "lane" &&
      staffMatches(staff, n),
  );
  let patch: Row;
  switch (action) {
    case "pin":
      check(typeof data.pinned === "boolean");
      patch = {
        pinned: data.pinned,
        [data.pinned ? "pinnedAt" : "unpinnedAt"]: stamp,
      };
      break;
    case "archive":
    case "unarchive":
      patch = { archived: action === "archive", [action + "dAt"]: stamp };
      break;
    case "delete":
      patch = { deleted: true, deletedAt: stamp };
      break;
    case "edit":
      patch = { ...content(data), editedAt: stamp };
      break;
    default:
      throw new HttpsError("invalid-argument", "Unknown Bulletin action.");
  }
  tx.update(ref, patch);
  return { id };
}
