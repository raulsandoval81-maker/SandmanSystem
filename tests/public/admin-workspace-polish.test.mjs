import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=p=>readFileSync(new URL("../../public/"+p,import.meta.url),"utf8");
const pages={
 command:"admin/command-center/index.html", staff:"admin/people/staff.html",oversight:"admin/oversight/index.html",
 reception:"admin/reception/index.html",audit:"admin/system/progression-audit.html",ledger:"admin/system/xp-master-log.html",
 adjustments:"admin/system/xp-adjustments.html",doctrine:"admin/doctrine/apprentice-safeguards.html",documents:"admin/docs/index.html"
};
test("All nine changed screens use a scoped style, original Admin shell and navigation",()=>{
 for(const [key,p] of Object.entries(pages)){const h=read(p);assert.match(h,new RegExp('admin-polished--'+key));assert.match(h,/\/admin\/workspace-polish\.css/);assert.match(h,/id="adminShell"[^>]*hidden/);assert.match(h,/data-admin-nav/);}
});
test("Founder gate and lifecycle/evidence actions retained; next action first",()=>{
 const s=read("admin/command-center/command-center.js"),h=read(pages.command);
 assert.match(s,/await requireCommandCenterOwner\(\)/); assert.match(s,/await archiveProject\(project.id\)/); assert.match(s,/saveProject\(/);
 assert.ok(s.indexOf('text("strong", "Next action")')<s.indexOf('projectDetails.append'));
 for (const x of ["projectEditor","projectForm","saveProject","newProject","cancelEdit","evidenceUrl","approvalDecision","reconciliationInventory"])assert.match(h,new RegExp('id="'+x+'"'));
 assert.match(s,/Milestones, sprints, tasks & evidence/);assert.match(s,/Auditable status history/);assert.match(s,/Legacy record preserved/);
});
test("Staff search is local and contains no backend or writes",()=>{
 const h=read(pages.staff),s=read("admin/staff-search.js");assert.match(h,/await requireAdmin\(\)/);assert.match(h,/await saveStaffAccess\(uid,/);
 assert.match(h,/id="adminStaffSearch"/);assert.match(s,/querySelectorAll\("tr\[data-uid\]"\)/);assert.match(s,/row.hidden = Boolean/);assert.doesNotMatch(s,/\b(fetch|httpsCallable|saveStaffAccess|localStorage|sessionStorage)\b/);
});
test("Oversight exceptions remain visible; location detail is expandable and still read-only",()=>{
 const s=read("admin/oversight/oversight.js");assert.ok(s.indexOf("admin-exceptions")<s.indexOf("metric-grid"));assert.ok(s.indexOf("metric-grid")<s.indexOf("<details"));
 assert.match(s,/getAdminOversightSummary/);assert.match(s,/await requireAdmin/);assert.match(s,/Assigned Coaches/);assert.match(s,/Assigned Management/);
});
test("Reception queue, status/search, original routing and all filters still present",()=>{
 const h=read(pages.reception);for(const id of ["statusFilter","topicFilter","organizationFilter","locationFilter","messageSearch","routingForm","messageQueue","detailEmail","detailMessage","selectedMessageId"])assert.equal((h.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 assert.ok(h.indexOf('id="messageSearch"')<h.indexOf('reception-advanced-filters'));
 assert.ok(h.indexOf('id="detailMessage"')<h.indexOf('reception-contact-details'));assert.match(h,/value="solvang"/);assert.match(h,/\/admin\/reception\/reception.js/);
});
test("Audit and ledger retain all counters, filters and service paths",()=>{
 const a=read(pages.audit),l=read(pages.ledger);for(const stem of ["cooldown","xp","stripe","tier"])for(const suffix of ["Count","List"])assert.match(a,new RegExp('id="'+stem+suffix+'"'));assert.match(a,/progression-audit.page.js/);for(const id of ["q","lane","kind","from","to","btnRefresh","btnClear","xpRows"])assert.match(l,new RegExp('id="'+id+'"'));assert.match(l,/xp-master-log.service.js/);
});
test("XP adjustment retains original inputs and action; no new write path",()=>{
 const h=read(pages.adjustments);for(const id of ["uid","amount","kind","presetNote","note","btnApply","athletePreview"])assert.equal((h.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 assert.match(h,/xp-adjustments.page.js\?v=3/);assert.match(h,/ACCOUNTABILITY\/MAJOR/);assert.match(h,/Use negative numbers for deductions/);
});
test("Doctrine section index anchors and document links remain valid",()=>{
 const h=read(pages.doctrine),d=read(pages.documents);const refs=[...h.matchAll(/href="#(doctrine-section-\d+)"/g)].map(m=>m[1]);assert.ok(refs.length>=20);for(const id of refs)assert.match(h,new RegExp('id="'+id+'"'));assert.match(d,/policy-template.html/);assert.match(d,/waiver-template.pdf/);
});
test("Responsive layout and focus treatments, scoped only to approved pages",()=>{
 const c=read("admin/workspace-polish.css");assert.match(c,/@media\(max-width:650px\)/);assert.match(c,/:focus-visible/);assert.match(c,/admin-polished--doctrine/);assert.match(c,/@media print/);assert.doesNotMatch(c,/admin-shell\[hidden\]/);
});
