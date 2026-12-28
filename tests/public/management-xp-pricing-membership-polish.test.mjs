import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';import {test} from 'node:test';
const read=p=>readFileSync(new URL('../../public/'+p,import.meta.url),'utf8');
const xp=read('management/xp-adjustments/index.html'),xpCss=read('management/xp-adjustments/xp-adjustments.css'),pr=read('management/pricing/index.html'),prCss=read('management/pricing/pricing.css'),mem=read('management/membership-tools/index.html'),memCss=read('management/membership-tools/membership-tools.css');
test('XP starts with mode selection and athlete search; existing Coach report queues remain',()=>{
 for(const id of ['experienceModeButton','adjustmentModeButton','experienceQueueBadge','experienceQueueList','athleteSearchForm','athleteSearch','searchResults','selectedAthlete','adjustmentPanel','experienceValidationPanel','xpAdjustmentPanel','coachPaperQueue','coachRecoveryQueue','paperReportList','coachRecoveryList','refreshPaperReports','refreshCoachRecovery'])assert.match(xp,new RegExp('id="'+id+'"'));
 assert.ok(xp.indexOf('id="athleteSearchForm"')<xp.indexOf('id="coachPaperQueue"'));
 assert.ok(xp.indexOf('id="adjustmentPanel"')<xp.indexOf('id="coachPaperQueue"'));
 assert.match(xp,/id="selectedAthlete"\s+class="adjustment-card"\s+hidden/);
 assert.match(xp,/id="adjustmentPanel"\s+class="adjustment-card"\s+hidden/);
 assert.match(xpCss,/#selectedAthlete\[hidden\]/);
});
test('XP adjustment and inactivity remain separate, with existing safeguards',()=>{
 for(const id of ['adjustmentForm','adjustmentCategory','adjustmentSemantic','sourceDecayReceiptIds','adjustmentAmount','adjustmentReason','applyAdjustmentButton','inactivityResolutionForm','inactivityEvidenceType','inactivityVerifiedThrough','inactivityConfirmationAuthority','inactivityConfirmationReference','inactivityResolutionReason','resolveInactivityButton'])assert.match(xp,new RegExp('id="'+id+'"'));
 assert.match(xp,/<details class="xp-inactivity-disclosure">\s*<summary>Administrative Inactivity Resolution<\/summary>/);
 assert.match(xp,/does not award XP/);assert.match(xp,/audit logging,/);assert.match(xp,/duplicate protection/);
 assert.match(xp,/src="\.\/xp-adjustments.js\?v=20261123-1"/);
});
test('Pricing retains normal enrollment entry, historical selection and visible family summary',()=>{
 for(const id of ['enrollmentEntrySource','enrollmentPaymentRoute','enrollmentRegistrantRole','enrollmentAthleteRecord','managementHistoricalFields','enrollmentExistingLookup','historicalPaymentRouteNotice','athleteList','monthlyMembership','dueAtEnrollment','nextMonthlyPayment','continueProposalBtn','customerEstimate','athleteTemplate','enrollmentStartDate'])assert.match(pr,new RegExp('id="'+id+'"'));
 assert.match(pr,/id="enrollmentPaymentRoute">\s*<option value="standard">/);
 assert.match(pr,/id="managementHistoricalFields" hidden/);
 assert.match(pr,/id="winterSeasonalPanel" hidden/);
 assert.match(pr,/src="\.\/pricing.js\?v=20261008-6"/);
});
test('Advanced pricing tools are grouped without suppressing payment evidence or support controls',()=>{
 const a=pr.indexOf('Existing agreement / prior cash or check'),b=pr.indexOf('Approved support and promotion');
 assert.ok(a>=0&&b>a);
 const first=pr.slice(a,pr.indexOf('</details>',a)),second=pr.slice(b,pr.indexOf('</details>',b));
 for(const id of ['startAnnualThisMonthBtn','priorPaymentAmount','priorPaymentMethod','priorPaymentFirstMonth','priorPaymentLastMonth','priorPaymentEnrollmentIncluded','priorPaymentEnrollmentAmount','priorPaymentNote'])assert.match(first,new RegExp('id="'+id+'"'));
 for(const id of ['enrollmentSupport','monthlySponsor','promotionCode','applyPromotionBtn','promotionStatus'])assert.match(second,new RegExp('id="'+id+'"'));
 assert.ok(!first.includes('id="enrollmentStartDate"')&&!second.includes('id="enrollmentStartDate"'));
 assert.match(prCss,/\.pricing-wrap > \*:not\(\.customer-estimate\)/);
});
test('Membership resource links and matching copy buttons remain present',()=>{
 const urls=[...mem.matchAll(/data-copy-url="([^"]+)"/g)].map(m=>m[1]);assert.equal(urls.length,5);
 for(const url of urls)assert.ok(mem.includes('href="'+url+'"'));
 for(const title of ['AAU','USA Wrestling','USA Boxing','USA Muaythai','CAMO'])assert.ok(mem.includes(title));
 assert.match(mem,/src="\.\/membership-tools.js"/);assert.match(memCss,/\.tools-wrap \.tool-card\{min-height:0/);
});
