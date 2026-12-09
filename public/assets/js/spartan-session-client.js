import { functions, httpsCallable } from "./firebase-init.js";
import { normalizeSpartanSession, resolveSpartanCurriculum } from "./spartan-curriculum.js";

export async function spartanAction(action, fields) {
  return (await httpsCallable(functions, "spartanSessionCall")({ action, ...fields })).data;
}

export async function loadSpartanDelivery(athleteId, { open = false } = {}) {
  return spartanAction("delivery", { athleteId, open });
}

export async function loadAssignedSpartanWorkout(athleteId, track) {
  const state = await loadSpartanDelivery(athleteId, { open: true });
  const revision = state.revisionSession;
  const session = revision ?? state.session;
  if (!session || (state.complete && !revision)) return { state, workout: null };
  const sessionN = revision?.sessionN ?? state.nextSessionN;
  const source = resolveSpartanCurriculum({ track, level: revision?.level ?? state.level });
  if (!source?.available || session.track !== track || session.sessionN !== sessionN ||
      (revision && revision.status !== "needs_revision")) {
    throw new Error("The assigned workout does not match this Spartan track.");
  }
  const response = await fetch(source.sourcePath, { cache: "no-store" });
  if (!response.ok) throw new Error("The assigned workout could not be loaded.");
  const { sessions } = await response.json();
  const workout = normalizeSpartanSession(sessions.find(row => row.n === sessionN), source);
  if (!workout) throw new Error("The assigned workout is unavailable.");
  return { state: { ...state, session }, workout };
}
