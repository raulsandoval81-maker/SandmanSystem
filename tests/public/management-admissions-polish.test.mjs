import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
const read = p => readFileSync(new URL('../../public/connect/'+p,import.meta.url),'utf8');
const decision=read('admissions/index.html'), decisionJS=read('admissions/admissions.js');
const proposals=read('proposals/index.html'), proposalJS=read('proposals/proposals.js');
const builder=read('admissions/calculator/index.html'), builderJS=read('admissions/calculator/calculator.js');
test('Decision summary precedes lifecycle and required working form',()=>{
 assert.ok(decision.indexOf('id="appointmentSummary"') < decision.indexOf('id="admissionsLifecycle"'));
 assert.ok(decision.indexOf('id="followUpField"') < decision.indexOf('id="recommendedJourney"'));
 for(const id of ['appointmentOutcome','enrollmentDecision','recommendedJourney','recommendedDiscipline','followUpDate','privateNotes','saveDecisionBtn','openProposalBtn','notEnrollingBtn']) assert.match(decision,new RegExp('id="'+id+'"'));
 assert.match(decision,/id="appointmentOutcome"\s+required/);
 assert.match(decision,/id="enrollmentDecision"\s+required/);
 assert.match(decision,/id="openProposalBtn"\s+class="btn"\s+href="#" aria-disabled="true"/);
});
test('Read-only Coach verification remains visible; notes and history expandable',()=>{
 for(const id of ['coachVerificationStatus','verifiedExperienceDisplay','assessedByCoachDisplay','coachRecommendationDisplay','coachAssessmentDisplay']) assert.match(decision,new RegExp('id="'+id+'"'));
 assert.match(decision,/Coach verification is read-only here/);
 assert.match(decision,/details id="privateNotesDisclosure"/);
 assert.match(decisionJS,/privateNotes.value.trim\(\)\) notesDisclosure.open = true/);
 assert.match(decisionJS,/summary.textContent = "View case history"/);
 assert.match(decisionJS,/details.append\(summary, list\)/);
});
test('Decision still gates builder by saved outcome and existing 3 choices',()=>{
 assert.match(decisionJS,/admissionsDecisionSaved &&[\s\S]{0,400}ready-to-enroll[\s\S]{0,200}follow-up[\s\S]{0,200}undecided/);
 assert.match(decisionJS,/\/connect\/admissions\/calculator\//);
 assert.match(decisionJS,/notEnrollingBtn.hidden/);
});
const source=proposalJS.slice(proposalJS.indexOf('function proposalActionHtml('),proposalJS.indexOf('\n\n/**',proposalJS.indexOf('function proposalActionHtml(')));
const context=vm.createContext({esc:s=>String(s),hasActiveMembershipChoice:p=>!!p.active,proposalAction:s=>({CLIENT_SIGNED:'approve-proposal',CLIENT_CHANGES_REQUESTED:'return-to-draft'})[s],actionLabel:s=>s});
vm.runInContext(source+'\nthis.render = proposalActionHtml',context);
const actions=html=>[...html.matchAll(/data-proposal-action="([^"]+)"/g)].map(m=>m[1]).sort();
test('Proposal guide collapsed; standard review actions preserved and alternative accessible',()=>{
 assert.match(proposals,/<details class="management-page-guide">/);
 assert.match(proposals,/<details class="management-rules-panel">/);
 const html=context.render('REVIEW','TEST');
 assert.deepEqual(actions(html),['copy-client-review','email-client-review','open-client-review']);
 assert.match(html,/<details[^>]*><summary>Alternative delivery<\/summary>/);
});
test('Awaiting signature preserves choice and manual signature conditions',()=>{
 assert.deepEqual(actions(context.render('AWAITING_CLIENT_SIGNATURE','TEST')),['copy-client-review','email-client-review','open-client-review','record-manual-signature','send-membership-options']);
 assert.deepEqual(actions(context.render('AWAITING_CLIENT_SIGNATURE','TEST',{active:true})),['record-manual-signature','record-membership-choice','send-membership-options']);
});
test('All checkout states retain both guardian delivery paths, alternative, correction',()=>{
 for(const s of ['READY_FOR_CHECKOUT','CHECKOUT_CREATED','PARTIALLY_PAID','PAYMENT_FAILED']){
 const html=context.render(s,'TEST');
 assert.deepEqual(actions(html),['copy-enrollment-verification','correct-proposal','email-enrollment-verification','preview-enrollment-verification']);
 assert.match(html,/More options &amp; delivery guide/);
 }
});
test('Draft and paid continue to existing destinations; no unknown-state actions',()=>{
 assert.match(context.render('DRAFT','A B'),/\/connect\/admissions\/calculator\/\?proposalId=A%20B/);
 assert.match(context.render('PAID','A B'),/\/intake-management\/\?proposalId=A%20B/);
 assert.deepEqual(actions(context.render('VOID','TEST')),[]);
});
test('Builder starts with family and athletes and retains price recap, optional support and reference',()=>{
 assert.ok(builder.indexOf('<h2>Prospect and family</h2>') < builder.indexOf('<h2>Athletes</h2>'));
 assert.ok(builder.indexOf('<h2>Adjustments & Support</h2>') < builder.indexOf('<h2>Price breakdown</h2>'));
 assert.ok(builder.indexOf('<h2>Prospect summary</h2>') < builder.indexOf('<strong>Membership pricing reference</strong>'));
 for(const id of ['familyName','athleteList','billingProgram','paymentArrangement','prepaidFeeAllocations','membershipStartDate','paymentStartMode','additionalMembershipMonthsDue','breakdown','summary','printButton','saveDraftButton','submitReviewButton','familyPrintProposal']) assert.match(builder,new RegExp('id="'+id+'"'));
 assert.match(builder,/value="prepaid_cash_check"/);
 assert.match(builder,/value="prepaid_stripe"/);
 assert.match(builderJS,/additionalMembershipMonthsDue/);
});
