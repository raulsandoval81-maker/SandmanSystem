import { readFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const html = read("public/management/hub/index.html");
const tabsSource = read("public/management/hub/home-workspace.js");
const css = read("public/management/hub/home-workspace.css");
const navSource = read("public/management/shared/management-shell-frame.js");
const dashboard = read("public/management/hub/management.js");
const keys = ["inbox", "admissions", "members", "operations", "billing"];
const originalRoutes = [
  "/management/inbox/", "/connect/leads/", "/connect/appointments/", "/connect/proposals/",
  "/intake-management/", "/management/members/", "/connect/admissions-requests/",
  "/management/billing/", "/management/schedule/", "/management/competition/",
  "/management/attendance/", "/management/logistics/", "/management/inventory/",
  "/management/reports/", "/management/xp-adjustments/", "/management/pricing/",
  "/management/membership-tools/", "/management/pipeline-history/"
];
const restored = ["/management/hub/messages.html", "/communications/safety-review.html", "/management/enrollment-flow/"];
function links(s) {
  return [...s.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
}
function nav() {
  // Evaluate real constants and pure routing/markup functions without mounting a browser shell.
  const source = navSource.replace(/\nensureManagementShellFrame\(\);\s*\n\s*export \{[^}]+\};\s*$/, "");
  return vm.runInNewContext(source + "\n({NAV_GROUPS, areaForPath, navMarkup})");
}
test("exact five controls and five distinct panels, with accessible identifiers", () => {
  assert.deepEqual([...html.matchAll(/id="management-tab-([^"]+)"/g)].map(m => m[1]),keys);
  assert.deepEqual([...html.matchAll(/id="management-panel-([^"]+)"/g)].map(m => m[1]),keys);
  for (const key of keys) {
    assert.match(html,new RegExp('aria-controls="management-panel-' + key + '"'));
    assert.match(html,new RegExp('id="management-panel-' + key + '" aria-labelledby="management-heading-' + key + '"'));
  }
  assert.match(html,/role="tablist" hidden/);
  assert.doesNotMatch(html, /class="management-quick-panel"[^>]*\bhidden\b/);
});

test("Home and drawer preserve primary destinations; no ambiguous duplicates", () => {
  const n = nav();
  const generated = links(n.navMarkup("home"));
  const fallback = links(html.match(/<nav class="sidebar-nav">[\s\S]+?<\/nav>/)[0]);
  assert.deepEqual(generated,fallback);
  assert.equal(new Set(generated).size,generated.length);
  for (const route of [...originalRoutes,...restored]) assert.ok(generated.includes(route),route);
  const workspace=html.match(/<section class="management-home-workspace"[\s\S]+?<p\s+id="status"/)[0];
  const workspaceRoutes=links(workspace);
  for (const route of originalRoutes) assert.ok(workspaceRoutes.includes(route),route);
  assert.ok(workspaceRoutes.includes(restored[0]));
  assert.ok(workspaceRoutes.includes(restored[2]));
  assert.ok(!workspaceRoutes.includes(restored[1]),"assigned safety reports remain a private drawer route");
});
test("restored drawer routes activate correctly without altering existing URL ownership", () => {
  const n=nav();
  assert.equal(n.areaForPath("/management/hub/"),"home");
  assert.equal(n.areaForPath(restored[0]),"management-cc");
  assert.equal(n.areaForPath(restored[1]),"assigned-safety");
  assert.equal(n.areaForPath(restored[2]),"enrollment-flow");
  assert.equal(n.areaForPath("/management/experience-validation/"),"xp-management");
  assert.equal(n.areaForPath("/management/competition/"),"competition");
});
test("every existing dashboard UI hook still exists exactly once", () => {
  for (const id of ["managerIdentity","arrivalName","locationScope","programScope","accessScope","status",
    "dashboardInboxCount","dashboardInboxDetail","dashboardLeadCount","dashboardLeadDetail",
    "dashboardAppointmentCount","dashboardAppointmentDetail","dashboardProposalCount","dashboardProposalDetail",
    "dashboardEnrollmentCount","dashboardEnrollmentDetail","menuToggleBtn","signOutBtn","sidebarSignOutBtn","managementSidebar","sidebarBackdrop","commitment-title"]) {
    assert.equal([...html.matchAll(new RegExp('id="' + id + '"','g'))].length,1,id);
    if(id.startsWith("dashboard")) assert.ok(dashboard.includes('"' + id + '"'),id);
  }
  assert.match(html,/Management Commitment/);
  assert.match(html,/src="\/management\/shared\/management-shell.js"/);
  assert.match(html,/src="\/management\/hub\/management.js"/);
});
function element() {
  return { hidden:false,tabIndex:0,attrs:new Map(),handlers:{},focused:false,
    setAttribute(key,value){this.attrs.set(key,value);},
    getAttribute(key){return this.attrs.get(key);},
    addEventListener(key,fn){this.handlers[key]=fn;},
    focus(){this.focused=true;}}
}
function mockedTabs({missingPanel=false}={}) {
  const tabs=keys.map(key=>{
    const el=element();
    el.id="management-tab-"+key;
    el.setAttribute("aria-controls","management-panel-"+key);
    return el;
  });
  const panels=keys.map(()=>element());
  const tablist={hidden:true,querySelectorAll:()=>tabs};
  const document={
    querySelector:()=>({querySelector:()=>tablist}),
    getElementById:id=> (missingPanel && id.endsWith("billing"))?null:panels[keys.indexOf(id.replace("management-panel-",""))]
  };
  vm.runInNewContext(tabsSource,{document});
  return {tabs,panels,tablist};
}
test("tab activation displays only the selected panel and exposes selected semantics", () => {
  const {tabs,panels,tablist}=mockedTabs();
  assert.equal(tablist.hidden,false);
  for (let i=0;i<keys.length;i++) {
    tabs[i].handlers.click();
    assert.equal(panels.filter(p=>!p.hidden).length,1);
    assert.equal(panels[i].hidden,false);
    assert.equal(panels[i].getAttribute("role"),"tabpanel");
    assert.equal(panels[i].getAttribute("aria-labelledby"),tabs[i].id);
    for(let j=0;j<keys.length;j++){
      assert.equal(tabs[j].getAttribute("aria-selected"),String(i===j));
      assert.equal(tabs[j].tabIndex,i===j?0:-1);
    }
  }
});
test("keyboard navigation wraps, moves focus, and supports Home and End", () => {
  const {tabs}=mockedTabs();
  const press=(i,key)=>{let prevented=false;tabs[i].handlers.keydown({key,preventDefault(){prevented=true;}});assert.ok(prevented)};
  press(0,"ArrowLeft");
  assert.equal(tabs[4].getAttribute("aria-selected"),"true");
  assert.ok(tabs[4].focused);
  press(4,"ArrowRight");
  assert.equal(tabs[0].getAttribute("aria-selected"),"true");
  press(0,"End");
  assert.equal(tabs[4].getAttribute("aria-selected"),"true");
  press(4,"Home");
  assert.equal(tabs[0].getAttribute("aria-selected"),"true");
});
test("incomplete tab markup fails open rather than hiding operational routes", () => {
  const {panels,tablist}=mockedTabs({missingPanel:true});
  assert.equal(tablist.hidden,true);
  assert.ok(panels.every(p=>!p.hidden));
});
test("responsive home-only styles include hidden handling, focus, and reduced motion", () => {
  assert.match(css,/\.management-home-workspace \[hidden\]/);
  assert.match(css,/\.management-quick-tabs button:focus-visible/);
  assert.match(css,/@media \(max-width: 480px\)/);
  assert.match(css,/@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(tabsSource,/firebase|fetch\s*\(|localStorage|sessionStorage/);
});


test("compact commitment preserves the exact four approved lines and tagline", () => {
  const commitment = html.match(/<section class="portal-commitment"[\s\S]*?<\/section>/)[0];
  const statements = [...commitment.matchAll(/<li>([^<]+)<\/li>/g)].map(m => m[1]);
  assert.deepEqual(statements, ["We take responsibility for the promises we make.","Protect private information, keep accurate records, and follow through on every handoff.","Answer questions in words families can understand.","Coordinate people, facilities, and daily operations so coaches can teach and athletes can train."]);
  assert.match(commitment, /<p>Character today <span>A stronger tomorrow<\/span><\/p>/);
});
test("scope display is collapsed in the drawer outside the rebuilt navigation", () => {
  const drawer=html.match(/<aside[\s\S]*?<\/aside>/)[0];
  const footer=drawer.match(/<div class="sidebar-footer">[\s\S]*?<\/details>/)[0];
  assert.match(footer, /<details class="management-home-scope">/);
  assert.match(footer, /<summary>Assigned access<\/summary>/);
  for(const id of ["locationScope","programScope","accessScope"]) {
    assert.match(footer,new RegExp('id="' + id + '"'));
    assert.doesNotMatch(html.match(/<main[\s\S]*?<\/main>/)[0],new RegExp('id="' + id + '"'));
  }
  assert.match(css,/\.management-sidebar \.management-home-scope summary:focus-visible/);
});

test("Exception Resolution is subordinate to Billing and retains the existing route", () => {
  const route = "/management/manual-edge-case-proposal/";
  const n = nav();
  assert.ok(!links(n.navMarkup("home")).includes(route));
  assert.ok(!links(html).includes(route));
  assert.match(n.navMarkup("manual-edge-case-proposal"), /class="sidebar-link active" href="\/management\/billing\/" aria-current="page"/);
  const billing = read("public/management/billing/index.html");
  const advanced = billing.match(/<details class="billing-advanced-tools">[\s\S]*?<\/details>/)[0];
  assert.match(advanced, /href="\/management\/manual-edge-case-proposal\/">Exception Resolution<\/a>/);
  assert.equal(links(billing).filter(x=>x===route).length, 1);
  for (const id of ["refreshBilling","billingSearch","billingQueue","countNeedsAction","countWaiting","countPaidReady","countClosed"]) assert.match(billing,new RegExp('id="' + id + '"'));
});
test("Parent / Guardian Connection is collapsed under Member Access and returns there", () => {
  const route = "/intake-management/parent-link-tool.html";
  const member = read("public/management/members/index.html");
  assert.ok(!links(nav().navMarkup("members")).includes(route));
  assert.match(member, /<details class="management-page-guide">\s*<summary><span>Parent \/ Guardian Connection<\/span>[\s\S]*?href="\/intake-management\/parent-link-tool.html"[\s\S]*?<\/details>/);
  for(const id of ["memberSearchForm","memberSearch","searchButton","searchStatus","searchResults","memberDetail"]) assert.match(member,new RegExp('id="' + id + '"'));
  const parent = read("public/intake-management/parent-link-tool.html");
  assert.match(parent, /href="\/management\/members\/">← Back to Member Access/);
  for(const id of ["parentLinkForm","athleteUid","parentEmail","submitBtn","openMyAthleteBtn","copyMyAthleteBtn","resultBox"]) assert.match(parent,new RegExp('id="' + id + '"'));
  assert.match(parent, /src="\.\/parent-link-tool.js"/);
});
test("Experience Validation remains an alias, not a separate drawer or Home destination", () => {
  const old="/management/experience-validation/";
  assert.ok(!links(nav().navMarkup("home")).includes(old));
  assert.ok(!links(html).includes(old));
  const page=read("public/management/experience-validation/index.html");
  assert.match(page, /http-equiv="refresh" content="0; url=\/management\/xp-adjustments\/"/);
  assert.match(page, /window.location.replace\("\/management\/xp-adjustments\/"\)/);
});
