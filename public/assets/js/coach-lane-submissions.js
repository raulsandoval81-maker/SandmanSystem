import { collection, db, doc, getDoc, getDocs, onSnapshot, query, where } from "./firebase-init.js";
import { requireCoach } from "./coach-guard.js";

async function laneSubmissionSources(confirmedOnly = false) {
  const { uid, staff } = await requireCoach();
  const submissions = collection(db, "laneSubmissions");
  if (staff.role === "admin") return { submissions };

  const athletes = collection(db, "athletes");
  const rosterQueries = [
    query(athletes, where("coachUid", "==", uid)),
    query(athletes, where("coachIds", "array-contains", uid)),
    ...staff.scope.locationIds.map(locationId => query(athletes, where("locationId", "==", locationId))),
  ];
  const roster = await Promise.all(rosterQueries.map(source => getDocs(source)));
  if (confirmedOnly && roster.some(s => s.metadata.fromCache || s.metadata.hasPendingWrites)) {
    throw new Error("Coach roster unavailable");
  }
  const athleteIds = new Set(roster.flatMap(snapshot => snapshot.docs.map(athlete => athlete.id)));
  return { refs: [...athleteIds].map(athleteId => doc(submissions, athleteId)) };
}

// Coach reads are document snapshots. Expose the QuerySnapshot members used
// by lane screens while retaining the original document snapshots.
function laneSnapshot(snapshots) {
  const docs = snapshots.filter(snapshot => snapshot.exists());
  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach(callback, thisArg) {
      for (const snapshot of docs) callback.call(thisArg, snapshot);
    },
  };
}

export async function loadCoachLaneSubmissions() {
  const { submissions, refs } = await laneSubmissionSources();
  if (submissions) return getDocs(submissions);
  const snapshots = await Promise.all(refs.map(ref => getDoc(ref)));
  return laneSnapshot(snapshots);
}

export function observeCoachLaneSubmissions(onValue, onError, { confirmedOnly = false } = {}) {
  const unsubscribe = [];
  let stopped = false;
  const stop = () => {
    stopped = true;
    unsubscribe.splice(0).forEach(dispose => dispose());
  };
  const fail = error => {
    if (stopped) return;
    stop();
    if (!confirmedOnly) onValue(laneSnapshot([]));
    onError(error);
  };
  // Daily publishes a shared count. Never treat local cache or pending writes
  // as confirmed absence. Metadata-only transitions must also reach Daily.
  const listen = (ref, next) => confirmedOnly
    ? onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
        if (stopped) return;
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {
          next(null);
        } else {
          next(snapshot);
        }
      }, fail)
    : onSnapshot(ref, next, fail);
  laneSubmissionSources(confirmedOnly).then(({ submissions, refs }) => {
    if (stopped) return;
    if (submissions) {
      unsubscribe.push(listen(submissions, onValue));
      return;
    }
    if (!refs.length) {
      onValue(laneSnapshot([]));
      return;
    }
    const snapshots = new Map();
    for (const ref of refs) {
      unsubscribe.push(listen(ref, snapshot => {
        if (stopped) return;
        if (!snapshot) {
          snapshots.delete(ref.id);
          onValue(null);
          return;
        }
        snapshots.set(ref.id, snapshot);
        if (snapshots.size === refs.length) {
          onValue(laneSnapshot(refs.map(source => snapshots.get(source.id))));
        }
      }));
    }
  }).catch(fail);
  return stop;
}
