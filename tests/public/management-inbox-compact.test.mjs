import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const read = p => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const html = read("public/management/inbox/index.html");
const css = read("public/management/inbox/inbox.css");
const js = read("public/management/inbox/inbox.js");
const state = read("public/management/inbox/inbox-state.js");
const {inboxView, passActionState} = vm.runInNewContext(state.replace(/export /g, "") + "\n({inboxView, passActionState})");
const ids = ["managementIdentity","refreshButton","signOutButton","messageSearch","messageCount","loadingState","errorState","emptyState","messageQueue","detailEmpty","messageDetail","detailTopic","detailContactName","detailSubmittedAt","detailStatus","detailEmail","detailPhone","detailOrganization","detailLocation","detailRoutingStage","detailAssignment","detailMessage","passPaymentPanel","passAttendanceStatus","passPaymentStatus","passPaymentLinkPanel","passPaymentUrl","openPassPaymentLink","copyPassPaymentLink","confirmPassAttendanceButton","collectPassPaymentButton","assignmentForm","selectedMessageId","coachSelect","managementNotes","assignCoachButton","formStatus","suggestedResponseLabel","suggestedResponseSelect","suggestedResponseText","copySuggestedResponseButton","managementReplyEmail","markRespondedButton","closeMessageButton","requestAdminGuidanceButton","deleteMessageButton"];

test("every original Inbox control remains exactly once",()=>{
  for(const id of ids) assert.equal([...html.matchAll(new RegExp('id="'+id+'"',"g"))].length,1,id);
  assert.deepEqual([...html.matchAll(/data-inbox-view="([^"]+)"/g)].map(x=>x[1]),["ACTIVE","WAITING","RESPONDED"]);
  assert.match(html,/src="\/management\/shared\/management-shell\.js"/);
  assert.match(html,/src="\/management\/inbox\/inbox\.js"/);
});
test("message and reply precede More Options, email is the primary action",()=>{
  const order=["detailMessage","suggestedResponseText","managementReplyEmail","markRespondedButton","closeMessageButton","inboxMoreHeading"];
  assert.ok(order.every((id,i)=>i===0||html.indexOf('id="'+order[i-1]+'"')<html.indexOf('id="'+id+'"')));
  assert.match(html,/id="managementReplyEmail"\s+class="button button-primary"/);
  assert.match(html,/id="markRespondedButton"\s+class="button button-secondary"/);
});
test("all four native disclosures start closed and retain existing actions",()=>{
  const sections=[...html.matchAll(/<details class="inbox-option[^"]*">\s*<summary>([^<]+)<\/summary>([\s\S]*?)<\/details>/g)];
  assert.equal(sections.length,4);
  assert.deepEqual(sections.map(x=>x[1]),["Contact &amp; Routing Details","Coach Input","Admin Guidance","Advanced Actions"]);
  for (const [i,id] of [[0,"detailEmail"],[1,"assignmentForm"],[2,"requestAdminGuidanceButton"],[3,"deleteMessageButton"]]) assert.ok(sections[i][2].includes('id="'+id+'"'));
  assert.match(js,/renderedMessageId !== message\.id[\s\S]*?option\.open = false/);
});
test("status remains outside message detail and Coach Input",()=>{
  assert.match(html,/<\/section>\s*<p id="formStatus"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(css,/\.inbox-action-status:not\(:empty\)[\s\S]*?position: fixed/);
});
test("pass controls are grouped and hidden until eligible",()=>{
  const panel=html.match(/<section id="passPaymentPanel"[^>]*hidden[^>]*>([\s\S]*?)<\/section>/)[1];
  for(const id of ["confirmPassAttendanceButton","collectPassPaymentButton"]) assert.match(panel,new RegExp('id="'+id+'"[^>]*hidden'));
  assert.match(css,/\.inbox-layout \[hidden\] \{ display: none !important; \}/);
  const normal=passActionState({topic:"schedule",status:"ACTIVE"});assert.equal(normal.confirmAttendance,false);assert.equal(normal.collectPayment,false);assert.equal(normal.close,true);
  const pass={topic:"request-pass",passType:"fitness-dropin",status:"ACTIVE"};
  assert.equal(passActionState(pass).confirmAttendance,true);
  assert.equal(passActionState(pass).collectPayment,false);
  assert.equal(passActionState(pass).close,false);
  const attended={...pass,passAttendanceConfirmedAt:true};
  assert.equal(passActionState(attended).confirmAttendance,false);assert.equal(passActionState(attended).collectPayment,true);
  assert.equal(passActionState({...attended,passPaymentStatus:"paid"}).close,false);
  assert.equal(passActionState({...attended,passPaymentStatus:"paid",stripePaymentIntentId:"mock"}).close,true);
});
test("view classifications unchanged",()=>{
  assert.equal(inboxView({status:"ACTIVE"}),"ACTIVE");
  assert.equal(inboxView({routingStage:"COACH_ASSIGNED"}),"WAITING");
  assert.equal(inboxView({routingStage:"ADMIN_GUIDANCE_REQUESTED"}),"WAITING");
  assert.equal(inboxView({topic:"request-pass",passPaymentStatus:"pending"}),"WAITING");
  assert.equal(inboxView({status:"RESPONDED"}),"RESPONDED");
  assert.equal(inboxView({status:"CLOSED"}),"CLOSED");
});
test("rendering is compact at the same breakpoint in CSS and JS",()=>{
  assert.match(css,/-webkit-line-clamp: 2/);
  assert.match(css,/@media \(max-width:\s*1100px\)/);
  assert.equal([...js.matchAll(/\(max-width: 1100px\)/g)].length,2);
  assert.match(js,/selectedWrapper\.appendChild\(\s*detailPanel/);
  assert.match(js,/detailPanel\.parentElement !== inboxLayout[\s\S]*?messageQueue\.replaceChildren/);
  assert.match(js,/selectedMessage && !matchesFilters\(selectedMessage\)/);
});
test("existing authority and callable paths remain in use",()=>{
  assert.match(js,/await requireManagement\(\)/);
  assert.match(js,/where\("locationId", "in", chunk\)/);
  assert.match(js,/where\("assignedManagerUid", "==", managementContext\.user\.uid\)/);
  for (const name of ["sendManagementMessageEmail","markManagementMessageResponded","storeClosedMessageIntelligence","confirmManagementPassAttendance","createManagementPassCheckout"]) assert.ok(js.includes('"'+name+'"'),name);
  assert.match(js,/Permanently delete this message\?[^"]*cannot be undone/);
  assert.match(js,/if \(!confirmed\) return;/);
});
