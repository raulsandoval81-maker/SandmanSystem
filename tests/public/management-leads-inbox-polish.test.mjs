import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const html=read("public/connect/leads/index.html"), code=read("public/connect/leads/leads.js"), css=read("public/connect/leads/leads.css");
const inboxHtml=read("public/management/inbox/index.html"), inboxCss=read("public/management/inbox/inbox.css");
const helpers=code.slice(code.indexOf("function timestampMillis"),code.indexOf("function labelForMeetingWindow"));
const {triageForLead,isActiveLead,canonicalProgram,labelForProgram}=vm.runInNewContext(helpers+"\n({triageForLead,isActiveLead,canonicalProgram,labelForProgram})");

test("four filter counters use stable internal values and accessible pressed state",()=>{
 assert.deepEqual([...html.matchAll(/data-lead-filter="([^"]+)"/g)].map(m=>m[1]),["all","new","waiting","issue"]);
 for(const id of ["countAll","countNew","countWaiting","countIssue","statusFilter","programFilter","searchInput","leadList","pageStatus"]) assert.equal([...html.matchAll(new RegExp('id="'+id+'"',"g"))].length,1);
 assert.match(code,/statusFilter\.value = button\.dataset\.leadFilter/);
 assert.match(code,/button\.setAttribute\("aria-pressed", String\(active\)\)/);
 assert.match(css,/body\.management-leads-page \[hidden\] \{ display: none !important; \}/);
});
test("program alias normalization preserves established distinctions",()=>{
 for(const [alias,expected] of Object.entries({"z2h-wrestling":"zero2hero-wrestling","z2h-kickboxing":"zero2hero-kickboxing","zero2hero-muay-thai":"zero2hero-kickboxing","z2h-muay-thai":"zero2hero-kickboxing","p2l-wrestling":"path2legend-wrestling","p2l-boxing":"path2legend-boxing"})) {
   assert.equal(canonicalProgram(alias),expected);
   assert.equal(labelForProgram(alias),labelForProgram(expected));
 }
 assert.notEqual(canonicalProgram("path2legend-wrestling"),canonicalProgram("zero2hero-wrestling"));
 assert.equal(canonicalProgram("future-program"),"future-program");
 assert.equal(canonicalProgram("learning-more"),"learning-more");
 assert.match(html,/option value="learning-more"/);
 assert.match(code,/canonicalProgram\(lead\.programInterest\) !== wantedProgram/);
});
test("age triage and downstream exclusions remain intact",()=>{
 const now=Date.now(), at=h=>new Date(now-h*3600000).toISOString();
 assert.equal(triageForLead({createdAt:at(23)},now).key,"new");
 assert.equal(triageForLead({createdAt:at(24)},now).key,"waiting");
 assert.equal(triageForLead({createdAt:at(72)},now).key,"issue");
 assert.equal(triageForLead({},now).key,"issue");
 assert.equal(isActiveLead({status:"new"}),true);
 for(const lead of [{status:"closed"},{status:"appointment_scheduled"},{processedToAppointment:true},{appointmentStatus:"scheduled"},{walkInEnrollment:true},{status:"ready_for_proposal"}]) assert.equal(isActiveLead(lead),false);
});
test("contact and experience disclosed separately from exceptional actions",()=>{
 assert.match(code,/<details class="lead-option">\s*<summary>Contact &amp; Lead Details<\/summary>[\s\S]*?esc\(lead\.email \|\| "—"\)[\s\S]*?esc\(lead\.phone \|\| "—"\)[\s\S]*?renderReportedExperience\(lead\)[\s\S]*?<\/details>/);
 assert.match(code,/<details class="lead-option">\s*<summary>More Actions<\/summary>[\s\S]*?data-walk-in-enrollment=[\s\S]*?data-close-lead=[\s\S]*?<\/details>/);
 assert.match(code,/href="\/connect\/appointments\/\?leadId=\$\{esc\(lead\.id\)\}"/);
 assert.match(code,/Pending Coach verification/);
 assert.doesNotMatch(code,/<details class="lead-option" open/);
});
test("existing scoped query, contact and exceptional action safeguards remain",()=>{
 assert.match(code,/await requireManagement\(\)/);
 assert.match(code,/where\(\s*"locationId",\s*"in",\s*locationChunk/);
 assert.match(code,/\.filter\(isActiveLead\)/);
 assert.match(code,/Close this lead\? It will remain available in Pipeline History\./);
 assert.match(code,/Start Walk-In Enrollment\?/);
 assert.match(code,/if \(!confirmed\) return;/);
 assert.match(code,/contactedAt: serverTimestamp\(\)/);
});
test("Inbox toolbar moved into its page header with non-shell sign-out fallback",()=>{
 const header=inboxHtml.match(/<header class="inbox-header[\s\S]*?<\/header>/)[0];
 for(const id of ["refreshButton","signOutButton"]) assert.match(header,new RegExp('id="'+id+'"'));
 assert.match(header,/class="management-page-guide"/);
 assert.match(inboxCss,/body\.management-inbox-page:has\(#sidebarSignOutBtn\) \.inbox-toolbar #signOutButton \{ display: none !important; \}/);
 assert.match(inboxHtml,/<body class="management-inbox-page">/);
});
function contrast(a,b){
 const rgb=s=>s.match(/.{2}/g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));
 const l=s=>rgb(s).reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
 return (Math.max(l(a),l(b))+.05)/(Math.min(l(a),l(b))+.05);
}
test("day colors for visible message text, header, primary controls and labels meet readable contrast",()=>{
 assert.match(inboxCss,/body\.management-inbox-page[\s\S]*?--text: var\(--management-text\)/);
 assert.match(inboxCss,/#detailMessage,\.message-card[\s\S]*?color: var\(--management-text\) !important/);
 assert.match(inboxCss,/\.management-header h1,[\s\S]*?color: var\(--management-text\) !important/);
 assert.match(inboxCss,/\.inbox-view\.is-active[\s\S]*?color: #59440b/);
 for(const [fg,bg] of [["172033","fffdf8"],["172033","faf6ec"],["172033","d1aa55"],["795807","faf6ec"],["59440b","f3e8bd"],["667085","ffffff"]]) assert.ok(contrast(fg,bg)>=4.5,fg+"/"+bg+" "+contrast(fg,bg));
});
