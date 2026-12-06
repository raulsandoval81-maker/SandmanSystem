import { auth, db, collection, doc, getDoc, getDocs, limit, query, where } from "/assets/js/firebase-init.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";
import { resolveAuthenticatedSelfAthlete } from "/assets/js/athlete-self-context.js";

function currentUser() {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  return new Promise((resolve, reject) => {
    const off = onAuthStateChanged(auth, user => { off(); resolve(user || null); },
      error => { off(); reject(error); });
  });
}

export async function verifyShadowSelf() {
  const user = await currentUser();
  if (!user) return { user: null, verified: null };
  const verified = await resolveAuthenticatedSelfAthlete({
    user,
    getAthleteById: async id => {
      const row = await getDoc(doc(db, "athletes", id));
      return row.exists() ? row.data() : null;
    },
    findAthletesByAuthUid: async uid => {
      const rows = await getDocs(query(collection(db, "athletes"), where("authUid", "==", uid), limit(2)));
      return rows.docs.map(row => ({ athleteId: row.id, athlete: row.data() }));
    },
  });
  return { user, verified };
}

export { auth, onAuthStateChanged };
