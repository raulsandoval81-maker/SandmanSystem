import { Timestamp } from "firebase-admin/firestore";
import {
  onCall,
  HttpsError,
} from "firebase-functions/v2/https";

import { requireAthleteProfileRead } from "../../services/athleteProfileReadAuthorization";

const ALLOWED_STATES = new Set([
  "LEARNED",
  "APPLIED",
  "MASTERED",
  "REFINED",
]);

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizeDiscipline(value: unknown): string {
  const raw = clean(value).toLowerCase();

  if (raw.includes("wrest")) return "wrestling";

  if (
    raw.includes("muay") ||
    raw.includes("kickbox")
  ) {
    return "muay-thai";
  }

  if (raw.includes("box")) return "boxing";

  return raw.replace(/[\s_]+/g, "-");
}

function skillDocDiscipline(
  docId: string,
  data: Record<string, unknown>
): string {
  const explicit =
    normalizeDiscipline(data.discipline);

  if (explicit) return explicit;

  const separator = docId.indexOf("__");

  if (separator > 0) {
    return normalizeDiscipline(
      docId.slice(0, separator)
    );
  }

  return "wrestling";
}

function skillDocFamilyId(
  docId: string,
  data: Record<string, unknown>
): string {
  const explicit =
    clean(data.familyId).toLowerCase();

  if (explicit) return explicit;

  const separator = docId.indexOf("__");

  return separator > 0
    ? docId.slice(separator + 2)
    : docId;
}

// The existing profile authorization is mandatory before this additional
// enrollment check. This is a read filter only, never assessment authority.
export function canReadMmaSummary(athlete: Record<string, any>, athleteId: string): boolean {
  const key = (v: unknown) => clean(v).toLowerCase().replace(/[^a-z0-9]/g, "");
  const markers = (row: Record<string, unknown>) =>
    ["profileType","programTrack","journey","track","trackCode","program","ladderKey"].map(k => key(row[k]));
  const blocked = (row: Record<string, unknown>) => row.active === false || row.enabled === false ||
    markers(row).some(v => /^(teen|youth|path2legend|p2l|f8|foundry8|road2champion|zero2hero|z2h|r2c|road2greatness|r2g)/.test(v)) ||
    [row.state,row.status,row.rosterStatus,row.enrollmentStatus].some(v =>
      /^(archived|cancelled|canceled|disabled|dropped|frozen|inactive|paused|removed|revoked|suspended|withdrawn)$/.test(key(v)));
  if (/^F8_/i.test(athleteId) || blocked(athlete) ||
      !markers(athlete).some(v => /^(adult|quest2mastery|questtomastery|q2m)(mma|submissiongrappling)?$/.test(v))) return false;
  const primary = normalizeDiscipline(athlete.primaryDiscipline || athlete.discipline || athlete.art || athlete.sport);
  if (Array.isArray(athlete.disciplineIds)
    ? !athlete.disciplineIds.map(normalizeDiscipline).includes("mma") : primary !== "mma") return false;
  const matches = Object.keys(athlete.disciplines || {}).filter(k => normalizeDiscipline(k) === "mma");
  if (!matches.length) return primary === "mma";
  const lane = athlete.disciplines[matches[0]];
  return matches.length === 1 && !!lane && typeof lane === "object" && !Array.isArray(lane) &&
    !blocked(lane) && (!lane.discipline || normalizeDiscipline(lane.discipline) === "mma");
}

export const getAthleteSkillsSummary =
  onCall(async (req) => {
    const { db, athleteId, athlete } = await requireAthleteProfileRead(
      req.auth, req.data?.athleteId || req.data?.uid,
    );

    const discipline =
      normalizeDiscipline(
        req.data?.discipline || "wrestling"
      );

    if (discipline === "mma") {
      if (!canReadMmaSummary(athlete, athleteId)) {
        throw new HttpsError("permission-denied", "Active adult MMA assignment required.");
      }
    } else if (!["wrestling", "boxing", "muay-thai"].includes(
      discipline
    )) {
      throw new HttpsError(
        "invalid-argument",
        "Unsupported skills discipline."
      );
    }

    const snapshot =
      await db
        .collection("athletes")
        .doc(athleteId)
        .collection("skills")
        .get();

    const skillsByFamily =
      snapshot.docs.reduce((map, docSnap) => {
        const data =
          docSnap.data() || {};

        const docDiscipline =
          skillDocDiscipline(
            docSnap.id,
            data
          );

        if (docDiscipline !== discipline) {
          return map;
        }

        const familyId =
          skillDocFamilyId(
            docSnap.id,
            data
          );

        const state =
          clean(
            data.state ||
            data.status ||
            "NOT_INTRODUCED"
          ).toUpperCase();

        if (!ALLOWED_STATES.has(state)) {
          return map;
        }

        const isCanonical =
          docSnap.id ===
          `${discipline}__${familyId}`;

        const existing =
          map.get(familyId);

        if (!existing || isCanonical) {
          map.set(familyId, {
            familyId,
            name:
              clean(
                data.name ||
                data.familyId ||
                familyId
              ),
            state,
            assessedAt: data.updatedAt instanceof Timestamp ? data.updatedAt.toDate().toISOString() : null,
          });
        }

        return map;
      }, new Map<string, {
        familyId: string;
        name: string;
        state: string;
        assessedAt: string | null;
      }>());

    const skills =
      Array.from(skillsByFamily.values())
        .sort((a, b) =>
          a.name.localeCompare(b.name)
        );

    return {
      ok: true,
      athleteId,
      discipline,
      skills,
    };
  });
