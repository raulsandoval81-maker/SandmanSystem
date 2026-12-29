"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitVolunteer = exports.submitContact = exports.onboardingConfirmStep1 = exports.consumeOnboardingToken = exports.recordManualEnrollmentIntakeDelivery = exports.getEnrollmentIntakeHandoffStatus = exports.sendEnrollmentIntakeEmail = exports.supersedeEnrollmentIntakeInvites = exports.hydrateEnrollmentIntakePrefill = exports.consumeSubmittedIntakeToken = exports.syncActivatedEnrollmentPlacement = exports.syncActivatedAdultContact = exports.getEnrollmentPlacementActivity = exports.recordEnrollmentAthleteActivated = exports.recordEnrollmentIntakeSubmitted = exports.recordEnrollmentIntakeInvite = exports.addDisciplineCoachCall = exports.createCoachAthleteCall = exports.approveAndActivate = exports.createAthleteFromIntakeCall = exports.approveIntakeCall = exports.logArenaHttp = exports.getAthleteSkillsSummary = exports.getAthleteProfileFeed = exports.skillCheckCoachCall = exports.coachAction = exports.markStripeCertificateIssued = exports.testProgressionEngine = exports.testCertificatePayloadEngine = exports.testAthleteNormalizer = exports.linkParentToAthlete = exports.sendTestDayPings = exports.saveCoachNote = exports.markParentInboxRead = exports.getParentInbox = exports.getMyAthlete = exports.sendTournamentPing = exports.scheduledDecaySweep = exports.testRecognitionQueue = exports.getTestingHistory = exports.startTesting = exports.scheduleTesting = exports.finalizeTestingSession = exports.freezeAthlete = exports.passAthleteTest = exports.promoteTier = exports.xpHttp = exports.incrementXp = exports.testAthleteXp = exports.ping = void 0;
exports.deleteTestProposal = exports.returnProposalToDraft = exports.requestProposalClientChanges = exports.saveProposalEnrollmentAgreement = exports.getProposalEnrollment = exports.issueProposalEnrollmentHandoff = exports.recordManualProposalSignature = exports.acceptProposalClientReview = exports.getProposalClientReview = exports.issueProposalClientReview = exports.updateStaffGovernance = exports.getAdminOversightSummary = exports.getAthleteSessionHistory = exports.listManagementAttendance = exports.savePracticeSessionMemory = exports.closePracticeSession = exports.getPracticeSession = exports.savePracticeAthleteInput = exports.completePracticeDailyGrind = exports.finalizePracticeAttendance = exports.updatePracticeCheckIn = exports.getPracticeAttendanceReview = exports.createOrRecoverCanonicalPractice = exports.openPracticeSession = exports.listMyCompetitionEvents = exports.setCompetitionPublication = exports.upsertCompetitionEvent = exports.listCompetitionEvents = exports.upsertAthleteCrossTrainingAssignment = exports.getAthleteScheduleScope = exports.cornermanRoster = exports.searchManagementMembers = exports.transitionAthleteAccessMode = exports.consumeAccessInvitation = exports.getAccessSetupStatus = exports.sendAccessInvitationEmail = exports.issueAccessInvitation = exports.createAthleteOnboardingToken = exports.createProposalCheckout = exports.approveProposal = exports.submitProposalForReview = exports.updateProposalDraft = exports.createProposalDraft = exports.createProposalAutopaySetup = exports.recordProposalPrepaidCash = exports.stripeBillingWebhook = exports.createBillingCheckoutCall = exports.retestAthlete = exports.sendGatekeeperEmailV2 = exports.sendGatekeeperEmail = void 0;
exports.confirmManagementPassAttendance = exports.createManagementPassCheckout = exports.storeClosedMessageIntelligence = exports.markManagementMessageResponded = exports.sendManagementMessageEmail = exports.createManagementXpAdjustment = exports.finalizeExperienceValidation = exports.recordAthleteAssessmentPlacement = exports.returnAthleteAssessmentPin = exports.listAthleteAssessmentPins = exports.createAthleteAssessmentPin = void 0;
const admin = __importStar(require("firebase-admin"));
admin.initializeApp();
/* =========================
   HEALTH / DEBUG
========================= */
var ping_1 = require("./modules/ping");
Object.defineProperty(exports, "ping", { enumerable: true, get: function () { return ping_1.ping; } });
var testAthleteXp_1 = require("./modules/testAthleteXp");
Object.defineProperty(exports, "testAthleteXp", { enumerable: true, get: function () { return testAthleteXp_1.testAthleteXp; } });
/* =========================
   XP SYSTEM
========================= */
var incrementXp_1 = require("./modules/incrementXp");
Object.defineProperty(exports, "incrementXp", { enumerable: true, get: function () { return incrementXp_1.incrementXp; } });
var xpHttp_1 = require("./modules/xpHttp");
Object.defineProperty(exports, "xpHttp", { enumerable: true, get: function () { return xpHttp_1.xpHttp; } });
var promoteTierAction_1 = require("./modules/promotion/promoteTierAction");
Object.defineProperty(exports, "promoteTier", { enumerable: true, get: function () { return promoteTierAction_1.promoteTier; } });
var passAthleteTest_1 = require("./modules/passAthleteTest");
Object.defineProperty(exports, "passAthleteTest", { enumerable: true, get: function () { return passAthleteTest_1.passAthleteTest; } });
var freezeAthlete_1 = require("./modules/freezeAthlete");
Object.defineProperty(exports, "freezeAthlete", { enumerable: true, get: function () { return freezeAthlete_1.freezeAthlete; } });
var finalizeTestingSession_1 = require("./modules/finalizeTestingSession");
Object.defineProperty(exports, "finalizeTestingSession", { enumerable: true, get: function () { return finalizeTestingSession_1.finalizeTestingSession; } });
var scheduleTesting_1 = require("./modules/scheduleTesting");
Object.defineProperty(exports, "scheduleTesting", { enumerable: true, get: function () { return scheduleTesting_1.scheduleTesting; } });
var startTesting_1 = require("./modules/startTesting");
Object.defineProperty(exports, "startTesting", { enumerable: true, get: function () { return startTesting_1.startTesting; } });
var getTestingHistory_1 = require("./modules/getTestingHistory");
Object.defineProperty(exports, "getTestingHistory", { enumerable: true, get: function () { return getTestingHistory_1.getTestingHistory; } });
var testRecognitionQueue_1 = require("./modules/testRecognitionQueue");
Object.defineProperty(exports, "testRecognitionQueue", { enumerable: true, get: function () { return testRecognitionQueue_1.testRecognitionQueue; } });
var scheduledDecaySweep_1 = require("./modules/decay/scheduledDecaySweep");
Object.defineProperty(exports, "scheduledDecaySweep", { enumerable: true, get: function () { return scheduledDecaySweep_1.scheduledDecaySweep; } });
/* =========================
   PARENT PORTAL
========================= */
var sendTournamentPing_1 = require("./modules/parent/sendTournamentPing");
Object.defineProperty(exports, "sendTournamentPing", { enumerable: true, get: function () { return sendTournamentPing_1.sendTournamentPing; } });
var getMyAthlete_1 = require("./modules/parent/getMyAthlete");
Object.defineProperty(exports, "getMyAthlete", { enumerable: true, get: function () { return getMyAthlete_1.getMyAthlete; } });
var getParentInbox_1 = require("./modules/parent/getParentInbox");
Object.defineProperty(exports, "getParentInbox", { enumerable: true, get: function () { return getParentInbox_1.getParentInbox; } });
var markParentInboxRead_1 = require("./modules/parent/markParentInboxRead");
Object.defineProperty(exports, "markParentInboxRead", { enumerable: true, get: function () { return markParentInboxRead_1.markParentInboxRead; } });
var saveCoachNote_1 = require("./modules/parent/saveCoachNote");
Object.defineProperty(exports, "saveCoachNote", { enumerable: true, get: function () { return saveCoachNote_1.saveCoachNote; } });
var sendTestDayPings_1 = require("./modules/parent/sendTestDayPings");
Object.defineProperty(exports, "sendTestDayPings", { enumerable: true, get: function () { return sendTestDayPings_1.sendTestDayPings; } });
var linkParentToAthlete_1 = require("./modules/parent/linkParentToAthlete");
Object.defineProperty(exports, "linkParentToAthlete", { enumerable: true, get: function () { return linkParentToAthlete_1.linkParentToAthlete; } });
/*
  createParentSignal()
  is an internal helper.

  Do NOT export unless you intend
  to call it directly from Firebase.
*/
/* =========================
   ENGINE TESTING
========================= */
var testAthleteNormalizer_1 = require("./modules/testAthleteNormalizer");
Object.defineProperty(exports, "testAthleteNormalizer", { enumerable: true, get: function () { return testAthleteNormalizer_1.testAthleteNormalizer; } });
var testCertificatePayloadEngine_1 = require("./modules/testCertificatePayloadEngine");
Object.defineProperty(exports, "testCertificatePayloadEngine", { enumerable: true, get: function () { return testCertificatePayloadEngine_1.testCertificatePayloadEngine; } });
var testProgressionEngine_1 = require("./modules/testProgressionEngine");
Object.defineProperty(exports, "testProgressionEngine", { enumerable: true, get: function () { return testProgressionEngine_1.testProgressionEngine; } });
var markStripeCertificateIssued_1 = require("./modules/markStripeCertificateIssued");
Object.defineProperty(exports, "markStripeCertificateIssued", { enumerable: true, get: function () { return markStripeCertificateIssued_1.markStripeCertificateIssued; } });
var coachAction_1 = require("./modules/coachAction");
Object.defineProperty(exports, "coachAction", { enumerable: true, get: function () { return coachAction_1.coachAction; } });
var skillCheckCoachCall_1 = require("./modules/skillCheckCoachCall");
Object.defineProperty(exports, "skillCheckCoachCall", { enumerable: true, get: function () { return skillCheckCoachCall_1.skillCheckCoachCall; } });
/* =========================
 ATHLETE
========================= */
var getAthleteProfileFeed_1 = require("./modules/athlete/getAthleteProfileFeed");
Object.defineProperty(exports, "getAthleteProfileFeed", { enumerable: true, get: function () { return getAthleteProfileFeed_1.getAthleteProfileFeed; } });
var getAthleteSkillsSummary_1 = require("./modules/athlete/getAthleteSkillsSummary");
Object.defineProperty(exports, "getAthleteSkillsSummary", { enumerable: true, get: function () { return getAthleteSkillsSummary_1.getAthleteSkillsSummary; } });
/* =========================
   ARENA
========================= */
var logArenaHttp_1 = require("./modules/logArenaHttp");
Object.defineProperty(exports, "logArenaHttp", { enumerable: true, get: function () { return logArenaHttp_1.logArenaHttp; } });
/* =========================
   INTAKE
========================= */
var approveIntakeCall_1 = require("./modules/approveIntakeCall");
Object.defineProperty(exports, "approveIntakeCall", { enumerable: true, get: function () { return approveIntakeCall_1.approveIntakeCall; } });
var createAthleteFromIntakeCall_1 = require("./modules/createAthleteFromIntakeCall");
Object.defineProperty(exports, "createAthleteFromIntakeCall", { enumerable: true, get: function () { return createAthleteFromIntakeCall_1.createAthleteFromIntakeCall; } });
var approveAndActivate_1 = require("./approveAndActivate");
Object.defineProperty(exports, "approveAndActivate", { enumerable: true, get: function () { return approveAndActivate_1.approveAndActivate; } });
var createCoachAthleteCall_1 = require("./modules/createCoachAthleteCall");
Object.defineProperty(exports, "createCoachAthleteCall", { enumerable: true, get: function () { return createCoachAthleteCall_1.createCoachAthleteCall; } });
var addDisciplineCoachCall_1 = require("./modules/addDisciplineCoachCall");
Object.defineProperty(exports, "addDisciplineCoachCall", { enumerable: true, get: function () { return addDisciplineCoachCall_1.addDisciplineCoachCall; } });
var enrollmentActivity_1 = require("./enrollment/enrollmentActivity");
Object.defineProperty(exports, "recordEnrollmentIntakeInvite", { enumerable: true, get: function () { return enrollmentActivity_1.recordEnrollmentIntakeInvite; } });
Object.defineProperty(exports, "recordEnrollmentIntakeSubmitted", { enumerable: true, get: function () { return enrollmentActivity_1.recordEnrollmentIntakeSubmitted; } });
Object.defineProperty(exports, "recordEnrollmentAthleteActivated", { enumerable: true, get: function () { return enrollmentActivity_1.recordEnrollmentAthleteActivated; } });
Object.defineProperty(exports, "getEnrollmentPlacementActivity", { enumerable: true, get: function () { return enrollmentActivity_1.getEnrollmentPlacementActivity; } });
var syncActivatedAdultContact_1 = require("./enrollment/syncActivatedAdultContact");
Object.defineProperty(exports, "syncActivatedAdultContact", { enumerable: true, get: function () { return syncActivatedAdultContact_1.syncActivatedAdultContact; } });
var syncActivatedEnrollmentPlacement_1 = require("./enrollment/syncActivatedEnrollmentPlacement");
Object.defineProperty(exports, "syncActivatedEnrollmentPlacement", { enumerable: true, get: function () { return syncActivatedEnrollmentPlacement_1.syncActivatedEnrollmentPlacement; } });
var consumeSubmittedIntakeToken_1 = require("./enrollment/consumeSubmittedIntakeToken");
Object.defineProperty(exports, "consumeSubmittedIntakeToken", { enumerable: true, get: function () { return consumeSubmittedIntakeToken_1.consumeSubmittedIntakeToken; } });
var hydrateEnrollmentIntakePrefill_1 = require("./enrollment/hydrateEnrollmentIntakePrefill");
Object.defineProperty(exports, "hydrateEnrollmentIntakePrefill", { enumerable: true, get: function () { return hydrateEnrollmentIntakePrefill_1.hydrateEnrollmentIntakePrefill; } });
var supersedeEnrollmentIntakeInvites_1 = require("./enrollment/supersedeEnrollmentIntakeInvites");
Object.defineProperty(exports, "supersedeEnrollmentIntakeInvites", { enumerable: true, get: function () { return supersedeEnrollmentIntakeInvites_1.supersedeEnrollmentIntakeInvites; } });
var sendEnrollmentIntakeEmail_1 = require("./enrollment/sendEnrollmentIntakeEmail");
Object.defineProperty(exports, "sendEnrollmentIntakeEmail", { enumerable: true, get: function () { return sendEnrollmentIntakeEmail_1.sendEnrollmentIntakeEmail; } });
var getEnrollmentIntakeHandoffStatus_1 = require("./enrollment/getEnrollmentIntakeHandoffStatus");
Object.defineProperty(exports, "getEnrollmentIntakeHandoffStatus", { enumerable: true, get: function () { return getEnrollmentIntakeHandoffStatus_1.getEnrollmentIntakeHandoffStatus; } });
var recordManualEnrollmentIntakeDelivery_1 = require("./enrollment/recordManualEnrollmentIntakeDelivery");
Object.defineProperty(exports, "recordManualEnrollmentIntakeDelivery", { enumerable: true, get: function () { return recordManualEnrollmentIntakeDelivery_1.recordManualEnrollmentIntakeDelivery; } });
/* =========================
   ONBOARDING
========================= */
var consumeOnboardingToken_1 = require("./modules/consumeOnboardingToken");
Object.defineProperty(exports, "consumeOnboardingToken", { enumerable: true, get: function () { return consumeOnboardingToken_1.consumeOnboardingToken; } });
var onboardingConfirmStep1_1 = require("./onboardingConfirmStep1");
Object.defineProperty(exports, "onboardingConfirmStep1", { enumerable: true, get: function () { return onboardingConfirmStep1_1.onboardingConfirmStep1; } });
/* =========================
   COMMUNICATIONS
========================= */
var forms_1 = require("./handlers/forms");
Object.defineProperty(exports, "submitContact", { enumerable: true, get: function () { return forms_1.submitContact; } });
Object.defineProperty(exports, "submitVolunteer", { enumerable: true, get: function () { return forms_1.submitVolunteer; } });
var sendGatekeeperEmail_1 = require("./modules/gatekeeper/sendGatekeeperEmail");
Object.defineProperty(exports, "sendGatekeeperEmail", { enumerable: true, get: function () { return sendGatekeeperEmail_1.sendGatekeeperEmail; } });
Object.defineProperty(exports, "sendGatekeeperEmailV2", { enumerable: true, get: function () { return sendGatekeeperEmail_1.sendGatekeeperEmailV2; } });
var retestAthlete_1 = require("./modules/retestAthlete");
Object.defineProperty(exports, "retestAthlete", { enumerable: true, get: function () { return retestAthlete_1.retestAthlete; } });
/* =========================
   BILLING
========================= */
var checkoutCall_1 = require("./billing/checkoutCall");
Object.defineProperty(exports, "createBillingCheckoutCall", { enumerable: true, get: function () { return checkoutCall_1.createBillingCheckoutCall; } });
var webhook_1 = require("./billing/webhook");
Object.defineProperty(exports, "stripeBillingWebhook", { enumerable: true, get: function () { return webhook_1.stripeBillingWebhook; } });
var recordProposalPrepaidCash_1 = require("./billing/recordProposalPrepaidCash");
Object.defineProperty(exports, "recordProposalPrepaidCash", { enumerable: true, get: function () { return recordProposalPrepaidCash_1.recordProposalPrepaidCash; } });
var proposalAutopaySetup_1 = require("./billing/proposalAutopaySetup");
Object.defineProperty(exports, "createProposalAutopaySetup", { enumerable: true, get: function () { return proposalAutopaySetup_1.createProposalAutopaySetup; } });
/* =========================
   PROPOSALS
========================= */
var createProposalDraft_1 = require("./proposals/createProposalDraft");
Object.defineProperty(exports, "createProposalDraft", { enumerable: true, get: function () { return createProposalDraft_1.createProposalDraft; } });
var updateProposalDraft_1 = require("./proposals/updateProposalDraft");
Object.defineProperty(exports, "updateProposalDraft", { enumerable: true, get: function () { return updateProposalDraft_1.updateProposalDraft; } });
var submitProposalForReview_1 = require("./proposals/submitProposalForReview");
Object.defineProperty(exports, "submitProposalForReview", { enumerable: true, get: function () { return submitProposalForReview_1.submitProposalForReview; } });
var approveProposal_1 = require("./proposals/approveProposal");
Object.defineProperty(exports, "approveProposal", { enumerable: true, get: function () { return approveProposal_1.approveProposal; } });
var createProposalCheckout_1 = require("./proposals/createProposalCheckout");
Object.defineProperty(exports, "createProposalCheckout", { enumerable: true, get: function () { return createProposalCheckout_1.createProposalCheckout; } });
var createAthleteOnboardingToken_1 = require("./modules/createAthleteOnboardingToken");
Object.defineProperty(exports, "createAthleteOnboardingToken", { enumerable: true, get: function () { return createAthleteOnboardingToken_1.createAthleteOnboardingToken; } });
var issueAccessInvitation_1 = require("./access/issueAccessInvitation");
Object.defineProperty(exports, "issueAccessInvitation", { enumerable: true, get: function () { return issueAccessInvitation_1.issueAccessInvitation; } });
var sendAccessInvitationEmail_1 = require("./access/sendAccessInvitationEmail");
Object.defineProperty(exports, "sendAccessInvitationEmail", { enumerable: true, get: function () { return sendAccessInvitationEmail_1.sendAccessInvitationEmail; } });
var getAccessSetupStatus_1 = require("./access/getAccessSetupStatus");
Object.defineProperty(exports, "getAccessSetupStatus", { enumerable: true, get: function () { return getAccessSetupStatus_1.getAccessSetupStatus; } });
var consumeAccessInvitation_1 = require("./access/consumeAccessInvitation");
Object.defineProperty(exports, "consumeAccessInvitation", { enumerable: true, get: function () { return consumeAccessInvitation_1.consumeAccessInvitation; } });
var transitionAthleteAccessMode_1 = require("./access/transitionAthleteAccessMode");
Object.defineProperty(exports, "transitionAthleteAccessMode", { enumerable: true, get: function () { return transitionAthleteAccessMode_1.transitionAthleteAccessMode; } });
var searchManagementMembers_1 = require("./access/searchManagementMembers");
Object.defineProperty(exports, "searchManagementMembers", { enumerable: true, get: function () { return searchManagementMembers_1.searchManagementMembers; } });
var cornermanRoster_1 = require("./modules/cornermanRoster");
Object.defineProperty(exports, "cornermanRoster", { enumerable: true, get: function () { return cornermanRoster_1.cornermanRoster; } });
var getAthleteScheduleScope_1 = require("./schedules/getAthleteScheduleScope");
Object.defineProperty(exports, "getAthleteScheduleScope", { enumerable: true, get: function () { return getAthleteScheduleScope_1.getAthleteScheduleScope; } });
var upsertAthleteCrossTrainingAssignment_1 = require("./schedules/upsertAthleteCrossTrainingAssignment");
Object.defineProperty(exports, "upsertAthleteCrossTrainingAssignment", { enumerable: true, get: function () { return upsertAthleteCrossTrainingAssignment_1.upsertAthleteCrossTrainingAssignment; } });
var listCompetitionEvents_1 = require("./competitions/listCompetitionEvents");
Object.defineProperty(exports, "listCompetitionEvents", { enumerable: true, get: function () { return listCompetitionEvents_1.listCompetitionEvents; } });
var upsertCompetitionEvent_1 = require("./competitions/upsertCompetitionEvent");
Object.defineProperty(exports, "upsertCompetitionEvent", { enumerable: true, get: function () { return upsertCompetitionEvent_1.upsertCompetitionEvent; } });
var setCompetitionPublication_1 = require("./competitions/setCompetitionPublication");
Object.defineProperty(exports, "setCompetitionPublication", { enumerable: true, get: function () { return setCompetitionPublication_1.setCompetitionPublication; } });
var listMyCompetitionEvents_1 = require("./competitions/listMyCompetitionEvents");
Object.defineProperty(exports, "listMyCompetitionEvents", { enumerable: true, get: function () { return listMyCompetitionEvents_1.listMyCompetitionEvents; } });
var practiceSessions_1 = require("./practice/practiceSessions");
Object.defineProperty(exports, "openPracticeSession", { enumerable: true, get: function () { return practiceSessions_1.openPracticeSession; } });
Object.defineProperty(exports, "createOrRecoverCanonicalPractice", { enumerable: true, get: function () { return practiceSessions_1.createOrRecoverCanonicalPractice; } });
Object.defineProperty(exports, "getPracticeAttendanceReview", { enumerable: true, get: function () { return practiceSessions_1.getPracticeAttendanceReview; } });
Object.defineProperty(exports, "updatePracticeCheckIn", { enumerable: true, get: function () { return practiceSessions_1.updatePracticeCheckIn; } });
Object.defineProperty(exports, "finalizePracticeAttendance", { enumerable: true, get: function () { return practiceSessions_1.finalizePracticeAttendance; } });
Object.defineProperty(exports, "completePracticeDailyGrind", { enumerable: true, get: function () { return practiceSessions_1.completePracticeDailyGrind; } });
Object.defineProperty(exports, "savePracticeAthleteInput", { enumerable: true, get: function () { return practiceSessions_1.savePracticeAthleteInput; } });
Object.defineProperty(exports, "getPracticeSession", { enumerable: true, get: function () { return practiceSessions_1.getPracticeSession; } });
Object.defineProperty(exports, "closePracticeSession", { enumerable: true, get: function () { return practiceSessions_1.closePracticeSession; } });
Object.defineProperty(exports, "savePracticeSessionMemory", { enumerable: true, get: function () { return practiceSessions_1.savePracticeSessionMemory; } });
var listManagementAttendance_1 = require("./practice/listManagementAttendance");
Object.defineProperty(exports, "listManagementAttendance", { enumerable: true, get: function () { return listManagementAttendance_1.listManagementAttendance; } });
var getAthleteSessionHistory_1 = require("./practice/getAthleteSessionHistory");
Object.defineProperty(exports, "getAthleteSessionHistory", { enumerable: true, get: function () { return getAthleteSessionHistory_1.getAthleteSessionHistory; } });
var getAdminOversightSummary_1 = require("./admin/getAdminOversightSummary");
Object.defineProperty(exports, "getAdminOversightSummary", { enumerable: true, get: function () { return getAdminOversightSummary_1.getAdminOversightSummary; } });
var updateStaffGovernance_1 = require("./admin/updateStaffGovernance");
Object.defineProperty(exports, "updateStaffGovernance", { enumerable: true, get: function () { return updateStaffGovernance_1.updateStaffGovernance; } });
var issueProposalClientReview_1 = require("./proposals/issueProposalClientReview");
Object.defineProperty(exports, "issueProposalClientReview", { enumerable: true, get: function () { return issueProposalClientReview_1.issueProposalClientReview; } });
var getProposalClientReview_1 = require("./proposals/getProposalClientReview");
Object.defineProperty(exports, "getProposalClientReview", { enumerable: true, get: function () { return getProposalClientReview_1.getProposalClientReview; } });
var acceptProposalClientReview_1 = require("./proposals/acceptProposalClientReview");
Object.defineProperty(exports, "acceptProposalClientReview", { enumerable: true, get: function () { return acceptProposalClientReview_1.acceptProposalClientReview; } });
var recordManualProposalSignature_1 = require("./proposals/recordManualProposalSignature");
Object.defineProperty(exports, "recordManualProposalSignature", { enumerable: true, get: function () { return recordManualProposalSignature_1.recordManualProposalSignature; } });
var issueProposalEnrollmentHandoff_1 = require("./proposals/issueProposalEnrollmentHandoff");
Object.defineProperty(exports, "issueProposalEnrollmentHandoff", { enumerable: true, get: function () { return issueProposalEnrollmentHandoff_1.issueProposalEnrollmentHandoff; } });
var getProposalEnrollment_1 = require("./proposals/getProposalEnrollment");
Object.defineProperty(exports, "getProposalEnrollment", { enumerable: true, get: function () { return getProposalEnrollment_1.getProposalEnrollment; } });
var saveProposalEnrollmentAgreement_1 = require("./proposals/saveProposalEnrollmentAgreement");
Object.defineProperty(exports, "saveProposalEnrollmentAgreement", { enumerable: true, get: function () { return saveProposalEnrollmentAgreement_1.saveProposalEnrollmentAgreement; } });
var requestProposalClientChanges_1 = require("./proposals/requestProposalClientChanges");
Object.defineProperty(exports, "requestProposalClientChanges", { enumerable: true, get: function () { return requestProposalClientChanges_1.requestProposalClientChanges; } });
var returnProposalToDraft_1 = require("./proposals/returnProposalToDraft");
Object.defineProperty(exports, "returnProposalToDraft", { enumerable: true, get: function () { return returnProposalToDraft_1.returnProposalToDraft; } });
var deleteTestProposal_1 = require("./proposals/deleteTestProposal");
Object.defineProperty(exports, "deleteTestProposal", { enumerable: true, get: function () { return deleteTestProposal_1.deleteTestProposal; } });
/* =========================
   ATHLETE ASSESSMENTS
========================= */
var athleteAssessmentPins_1 = require("./assessments/athleteAssessmentPins");
Object.defineProperty(exports, "createAthleteAssessmentPin", { enumerable: true, get: function () { return athleteAssessmentPins_1.createAthleteAssessmentPin; } });
Object.defineProperty(exports, "listAthleteAssessmentPins", { enumerable: true, get: function () { return athleteAssessmentPins_1.listAthleteAssessmentPins; } });
Object.defineProperty(exports, "returnAthleteAssessmentPin", { enumerable: true, get: function () { return athleteAssessmentPins_1.returnAthleteAssessmentPin; } });
Object.defineProperty(exports, "recordAthleteAssessmentPlacement", { enumerable: true, get: function () { return athleteAssessmentPins_1.recordAthleteAssessmentPlacement; } });
var managementXpTools_1 = require("./management/managementXpTools");
Object.defineProperty(exports, "finalizeExperienceValidation", { enumerable: true, get: function () { return managementXpTools_1.finalizeExperienceValidation; } });
Object.defineProperty(exports, "createManagementXpAdjustment", { enumerable: true, get: function () { return managementXpTools_1.createManagementXpAdjustment; } });
var sendManagementMessageEmail_1 = require("./modules/management/sendManagementMessageEmail");
Object.defineProperty(exports, "sendManagementMessageEmail", { enumerable: true, get: function () { return sendManagementMessageEmail_1.sendManagementMessageEmail; } });
var markManagementMessageResponded_1 = require("./modules/management/markManagementMessageResponded");
Object.defineProperty(exports, "markManagementMessageResponded", { enumerable: true, get: function () { return markManagementMessageResponded_1.markManagementMessageResponded; } });
var storeClosedMessageIntelligence_1 = require("./modules/management/storeClosedMessageIntelligence");
Object.defineProperty(exports, "storeClosedMessageIntelligence", { enumerable: true, get: function () { return storeClosedMessageIntelligence_1.storeClosedMessageIntelligence; } });
var createManagementPassCheckout_1 = require("./modules/management/createManagementPassCheckout");
Object.defineProperty(exports, "createManagementPassCheckout", { enumerable: true, get: function () { return createManagementPassCheckout_1.createManagementPassCheckout; } });
var confirmManagementPassAttendance_1 = require("./modules/management/confirmManagementPassAttendance");
Object.defineProperty(exports, "confirmManagementPassAttendance", { enumerable: true, get: function () { return confirmManagementPassAttendance_1.confirmManagementPassAttendance; } });

// Read-only, roster-authorized Emergency Lookup.
var getCoachSafetyProfile_1 = require("./modules/getCoachSafetyProfile");
Object.defineProperty(exports, "getCoachSafetyProfile", { enumerable: true, get: function () { return getCoachSafetyProfile_1.getCoachSafetyProfile; } });

// Management-maintained facility safety, scoped to existing training locations.
var facilitySafety_1 = require("./modules/facilitySafety");
Object.defineProperty(exports, "facilitySafety", { enumerable: true, get: function () { return facilitySafety_1.facilitySafety; } });
