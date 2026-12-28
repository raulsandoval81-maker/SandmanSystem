import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const html=read("public/connect/appointments/index.html"),css=read("public/connect/appointments/appointments.css"),js=read("public/connect/appointments/appointments.js");
const ids=["appointmentList","pageStatus","schedulePanel","selectedLeadSummary","scheduleForm","appointmentDate","appointmentTime","appointmentLocationDisplay","appointmentLocation","appointmentLocationNote","appointmentCoach","appointmentNotes","scheduleBtn"];
const helpers=js.slice(js.indexOf("function clean("),js.indexOf("async function requireManagementSession("));
const ctx=vm.createContext({});vm.runInContext(helpers+"\nthis.helpers={labelForProgram,formatAppointmentDate,formatAppointmentTime,labelForConfirmationStatus};",ctx);

test("existing scheduler inputs survive exactly once and panel stays hidden by default",()=>{
 for(const id of ids) assert.equal([...html.matchAll(new RegExp('id="'+id+'"',"g"))].length,1,id);
 assert.match(html,/<section\s+id="schedulePanel"[^>]*hidden/);
 assert.match(html,/name="viewport"/);
 assert.match(html,/id="appointmentDate" type="date" required/);
 assert.match(html,/id="appointmentTime" type="time" required/);
 assert.match(html,/src="\/management\/shared\/management-shell.js"/);
});
test("guide is compact in page heading and queue has explicit upcoming heading",()=>{
 const header=html.match(/<header class="appointments-header[\s\S]*?<\/header>/)[0];
 assert.match(header,/<details class="management-page-guide">/);
 assert.match(header,/<span>Guide<\/span>/);
 assert.match(html,/<h2 id="upcomingAppointmentHeading">Upcoming Appointments<\/h2>/);
 assert.match(html,/id="appointmentCount"[^>]*aria-live="polite"/);
});
test("appointment grouping uses the dates already eligible under the existing filter",()=>{
 assert.match(js,/appointmentDay >= today/);
 assert.match(js,/appointmentStatus !== "scheduled"[\s\S]*?appointmentStatus !== "confirmed"/);
 assert.match(js,/a\.appointmentDate \|\| a\.appointment\?\.date[\s\S]*?b\.appointmentDate \|\| b\.appointment\?\.date/);
 assert.match(js,/const groups = new Map\(\)[\s\S]*?groups\.get\(date\)\.push\(appointment\)/);
 assert.match(js,/class="appointment-day-heading"/);
 assert.match(js,/class="appointment-time"/);
});
test("confirmation labels reflect existing actual status, not invented confirmation",()=>{
 const f=ctx.helpers.labelForConfirmationStatus;
 assert.equal(f("pending"),"Confirmation Pending");
 assert.equal(f("sent"),"Confirmation Sent");
 assert.equal(f("confirmed"),"Confirmed");
 assert.equal(f("declined"),"Declined");
 assert.equal(f("cancelled"),"Cancelled");
 assert.equal(f(""),"Confirmation Pending");
 assert.match(js,/labelForConfirmationStatus\(lead\.appointmentConfirmationStatus\)/);
});
test("display-only discipline-first labels retain known aliases",()=>{
 const f=ctx.helpers.labelForProgram;
 assert.equal(f("z2h-wrestling"),f("zero2hero-wrestling"));
 assert.equal(f("zero2hero-kickboxing"),f("zero2hero-muay-thai"));
 assert.equal(f("p2l-boxing"),f("path2legend-boxing"));
 assert.equal(f("quest2mastery-sub-grappling"),f("quest2mastery-submission-grappling"));
 assert.equal(f("future-program"),"future-program");
});
test("queue details and selected source details default collapsed, and saved notes remain visible",()=>{
 assert.match(js,/<details class="appointment-details">\s*<summary>Details<\/summary>[\s\S]*?Starting Plan[\s\S]*?Prior Experience[\s\S]*?Primary Goal/);
 assert.match(js,/<details class="appointment-details">\s*<summary>Contact, preferences &amp; experience<\/summary>/);
 assert.match(html,/<details class="appointment-form-notes">/);
 assert.match(js,/notesDetails\.open = Boolean\(appointmentNotes\.value\)/);
});
test("existing lead-review and admissions decision paths and scheduling safeguards remain",()=>{
 assert.match(js,/href="\/connect\/appointments\/\?leadId=\$\{esc\(lead\.id\)\}"/);
 assert.match(js,/href="\/connect\/admissions\/\?appointmentId=\$\{encodeURIComponent\(lead\.id\)\}"/);
 assert.match(js,/await requireManagement\(\)/);
 assert.match(js,/where\(\s*"locationId",\s*"in",\s*locationChunk/);
 assert.match(js,/if \(!selectedLeadId \|\| !selectedLead\)/);
 assert.match(js,/Gatekeeper will send the initial confirmation email/);
});
test("day-theme colors and responsive layout are page scoped",()=>{
 assert.match(html,/<body class="management-appointments-page">/);
 assert.match(css,/body\.management-appointments-page \.management-header h1,[\s\S]*?color: var\(--management-text\) !important/);
 assert.match(css,/grid-template-areas: "when who next" "when details next"/);
 assert.match(css,/@media \(max-width: 640px\)[\s\S]*?grid-template-areas: "when" "who" "next" "details"/);
 assert.match(css,/\.appointment-confirmation--confirmed[\s\S]*?var\(--management-success\)/);
});
