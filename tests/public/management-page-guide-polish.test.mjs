
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
const read = p => readFileSync(new URL("../../public/" + p, import.meta.url), "utf8");
const guideSlot = /<div class="management-guide-slot">[\s\S]*?<\/details>\s*<\/div>/;
const oldGuide = /<details class="management-page-guide">\s*<summary>\s*<span>(?:Guide|How this page works)<\/span>[\s\S]*?<\/details>/;
const strip = s => s.replace(guideSlot,"").replace(oldGuide,"").replace(/\s*<link rel="stylesheet" href="\/management\/shared\/page-guide\.css\?v=20261227">\s*/,"").replaceAll("management-guide-group ","").replace(/>\s+</g,"><").replace(/\s+/g," ").trim();
const hash = s => createHash("sha256").update(s).digest("hex");
const bases = {
  "management/hub/index.html": [
    "29d36f89517f0983af8ef2b48ea19f40fa414f732145a29894a228e4ae6307ad"
  ],
  "management/inbox/index.html": [
    "cd056ad43c74063d6fe968af719347547535d06900a547482015fb728de88557"
  ],
  "connect/leads/index.html": [
    "b577bcaef4c7dd084f0ff7a95b400d1aab7bf27a8ee49b3c993768ccb746733a"
  ],
  "connect/appointments/index.html": [
    "c70bbde7f15b292a7e2b1d9a5ab617efc61aa7e0a1a5a75a4f83eae5ff6bb94f"
  ],
  "connect/admissions/index.html": [
    "154414ac212754e98d26c673fe8beb9a98fee0719926fdc5b41dafe11c6e5937"
  ],
  "connect/proposals/index.html": [
    "18e90e010293fd2e6daf6be62cce5da8cc6ede38b66e26dd87e5fa9cfdbfd299",
    "9178d37097ee27c6eb2adb42560e4c40619f6ad9867409d22779631d604dc0d9"
  ],
  "connect/admissions/calculator/index.html": [
    "e53bdf20e10ed961f7bc1e8e3b3d67e1b010cde86067a6290d2be20e9d4d1eb0",
    "45561c4f80508b94863aa9371aeccf9942341872a65bc5b65faa16011116a6eb"
  ],
  "intake-management/index.html": [
    "14c8d07c3be3f2ff8909604b00639bd4deda86f9cfa0b6aa9834325f045986c2",
    "c769516ff22d76799621836100bb98e1636c00997c60c26a4379fb8501f78c5f"
  ],
  "management/enrollment-flow/index.html": [
    "264d1bb6afebdbcf5b093de9c35abb5caa3a8d4d0301e60a34dcfbb9b5d54e2a"
  ],
  "management/members/index.html": [
    "3d3ce700f9f218210230e1a5d172aa31f994ac533bf2561996b8326811b070e5"
  ],
  "management/pipeline-history/index.html": [
    "9b9c75e7a21c5bbcfffc7d993ad4efc6e06f302f800aa19a05b4773e1f16716a"
  ],
  "connect/admissions-requests/index.html": [
    "89df1784202a44e64e5063a724f55181bc7764927e8775aa9db4a7d8007a7bca",
    "d6a9b782681ccbd038965efb0a5086788f9f6a4225c2205ea4277ac7dbeaa7ca"
  ],
  "management/hub/messages.html": [
    "3e1f6a21f3e4ef529a81c3ff75ba4fe133e374c321a791d56e310891ad88a217"
  ],
  "communications/safety-review.html": [
    "6ab017f852ada8908fb1ee3edb066481ce10f1df26a2dd29f0cb6a7ff8bcb378"
  ],
  "management/billing/index.html": [
    "dd32e93190682375d366c529df13f0a785360a77dea037e40c78cdda32837663"
  ],
  "management/schedule/index.html": [
    "d5edcdc89fc97a5164b43c3f57f5b991ed6901ae9dbb875a48cc743724e53f71"
  ],
  "management/competition/index.html": [
    "ee8fde278aa27dee96560bff96e36ac227cb3f559d20628b866065e788cd4c45",
    "72180126490a84ab807fb8b57af64a78092a06f5c5a81a6497ba6a83ec884448"
  ],
  "management/attendance/index.html": [
    "7a88fc29c1bf2fce56d9ed594eb0727e94f7516dbf9781621349868acb07a9fb"
  ],
  "management/logistics/index.html": [
    "25afbf74298068799edc1c17c2e5982c64ece4e774e71b6a173b691b88546c31"
  ],
  "management/inventory/index.html": [
    "c4a9bb13156ca940cb5076e4b86efb56934c286cb8a4c2a0f3fc7aaffed59123"
  ],
  "management/reports/index.html": [
    "a948f91fc91806f9c85ec48d24c46180c1d8f8206f475e60200928fb338dd07c"
  ],
  "management/xp-adjustments/index.html": [
    "9e6baeead25a945cf0f90d85a90b31f6775f4125e723b7e192c850566afe39d7"
  ],
  "management/pricing/index.html": [
    "c5e57ce891f9aad5f89dd8b859de5ba3d1863e2c66825d85c9f93accf7426907"
  ],
  "management/membership-tools/index.html": [
    "abbb2b3a000f1087deffa27d245aa2245103077f912de68cdc54422d10b4fd34"
  ],
  "management/manual-edge-case-proposal/index.html": [
    "dbe43ada586fa84e076ec40ab69ccf3a7e0b367b6ac6bacf27978bf2c2806d14"
  ],
  "intake-management/parent-link-tool.html": [
    "439aa6aeabf4c11b75c66ab23d968642fac1f13ccac839c2d1f34c3e93338739"
  ],
  "management/experience-validation/index.html": [
    "e45f4e56e0639af046d2a5df8323831cd27a7ea16936c1ca31b4b6a485f71721"
  ]
};
const paths = Object.keys(bases);
for (const p of paths) test("Guide only: " + p, () => {
  const s = read(p);
  if (p === "management/experience-validation/index.html") {
    assert.match(s,/window.location.replace\("\/management\/xp-adjustments\/"\)/);
    assert.equal(s.includes("management-guide-slot"), false);
  } else {
    const matched=s.match(guideSlot);
    assert.ok(matched,p);
    assert.equal((s.match(/class="management-guide-slot"/g)||[]).length,1);
    assert.match(matched[0],/<details class="management-page-guide">\s*<summary><span>Guide<\/span><\/summary>/);
    assert.equal((matched[0].match(/class="management-page-guide__section"/g)||[]).length,3);
    assert.ok(s.indexOf("management-guide-slot")<s.indexOf("</main>"));
    assert.equal((s.match(/href="\/management\/shared\/page-guide\.css\?v=20261227"/g)||[]).length,1);
  }
  // Exact baseline presentation after removal of the guide; both original repo and the protected live overlay are allowed.
  assert.ok(bases[p].includes(hash(strip(s))), p+" changed outside the approved guide, link and heading wrap");
});
test("Compact responsive guide uses native details, focus and print safeguards",()=>{
  const css=read("management/shared/page-guide.css");
  assert.match(css,/min-height: 44px/);
  assert.match(css,/justify-content: flex-end/);
  assert.match(css,/summary:focus-visible/);
  assert.match(css,/@media \(max-width: 800px\)/);
  assert.match(css,/@media print \{ \.management-guide-slot \{ display: none !important/);
});
test("Critical guide content retains original authority boundaries",()=>{
  const proposal=read("connect/proposals/index.html");
  assert.match(proposal,/Staff cannot confirm on the guardian/);
  assert.match(proposal,/without a second charge/);
  const xp=read("management/xp-adjustments/index.html");
  assert.match(xp,/1 Year: 200 XP now · 2 Years: 200 now \+ 200 held · 3\+ Years: 300 now \+ 300 held/);
  const incident=read("communications/safety-review.html");
  assert.match(incident,/Use a private screen\. If you recognize a conflict, close the report and follow your external safeguarding procedure\. Keep case details out of email and coaching messages\./);
  const inventory=read("management/inventory/index.html");
  assert.match(inventory,/Issuing a shirt never changes an athlete's XP, stripes, rank, enrollment or billing\./);
  assert.match(read("management/members/index.html"),/Parent \/ Guardian Connection<\/span>/);
});
test("Schedule controls keep their existing roles and join into a desktop row",()=>{
  const schedule=read("management/schedule/index.html");
  for(const x of ['data-view="daily"','data-view="weekly"','data-filter="all"','data-filter="combat"','data-filter="fitness"','id="scheduleViewSummary"']) assert.ok(schedule.includes(x),x);
  const css=read("management/schedule/schedule.css");
  assert.match(css,/@media screen and \(min-width: 1200px\)/);
  assert.match(css,/\.schedule-filter-row\[aria-label="Schedule view"\],\s*\.schedule-filter-row\[aria-label="Schedule filters"\]\s*\{\s*display: inline-flex/);
});
test("Proposal spacing only targets the existing queue and its mobile layout",()=>{
  const css=read("connect/connect-hub.css");
  assert.match(css,/#proposalQueue\s*\{\s*box-sizing: border-box;\s*padding:/);
  assert.match(css,/#proposalQueueBody \{ display: grid; gap: 14px/);
  assert.match(css,/#proposalQueue \.proposal-group \{ box-sizing: border-box; min-width: 0; padding:/);
  assert.match(css,/@media \(max-width: 700px\)/);
});
