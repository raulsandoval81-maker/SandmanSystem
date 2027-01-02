import { auth, db, doc, functions, getDoc, httpsCallable } from "./firebase-init.js";

const authorizeProfile = httpsCallable(functions, "getAthleteProfileFeed");

export async function readAuthorizedAthleteProfile(athleteId) {
  if (typeof athleteId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(athleteId)) return null;
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return null;

  const { data } = await authorizeProfile({ athleteId, authorizeOnly: true });
  if (data?.authorized !== true || data.athleteId !== athleteId || auth.currentUser !== user) return null;

  const snapshot = await getDoc(doc(db, "athletes", athleteId));
  if (!snapshot.exists() || auth.currentUser !== user) return null;
  return { ...snapshot.data(), id: snapshot.id };
}

// Display-only role lookup. Read only the signed-in viewer's own staff document,
// after the existing authorized profile read. No athlete access is granted here.
export async function readOwnStaffXpDisplay(uid) {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || user.uid !== uid) return null;
  const snapshot = await getDoc(doc(db, "staff", user.uid));
  return auth.currentUser === user && snapshot.exists() ? snapshot.data() : null;
}
