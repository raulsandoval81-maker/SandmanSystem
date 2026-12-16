import * as admin from "firebase-admin";

admin.initializeApp();

// The isolated staging deployment exposes only the supervised Wrestling
// callable plus the canonical practice lifecycle needed for end-to-end
// staging validation. Production continues to use src/index.ts unchanged.
export { skillCheckCoachCall } from "./modules/skillCheckCoachCall";

export {
  openPracticeSession,
  createOrRecoverCanonicalPractice,
  getPracticeAttendanceReview,
  searchPracticeAttendanceAthletes,
  updatePracticeCheckIn,
  finalizePracticeAttendance,
  completePracticeDailyGrind,
  savePracticeAthleteInput,
  getPracticeSession,
  closePracticeSession,
  savePracticeSessionMemory,
  saveDailyPracticeLog,
} from "./practice/practiceSessions";

// Existing authenticated XP HTTP service, isolated to the staging Firebase project.
export { xpHttp } from "./modules/xpHttp";

// Synthetic-only Strength / Honor acceptance pilot.
export { spartanSessionCall } from "./modules/athlete/spartanSessionCall";
export { stagingSessionAutoAwards } from "./modules/athlete/stagingSessionAutoAwards";
