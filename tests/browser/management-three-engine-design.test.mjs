import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const pricing = read("public/management/pricing/index.html");
const proposals = read("public/connect/proposals/index.html");
const prospectBuilder = read("public/connect/admissions/calculator/index.html");
const edgeCase = read("public/management/manual-edge-case-proposal/index.html");
const css = read("public/management/shared/management-engine-workspace.css");
const js = read("public/management/shared/management-engine-workspace.js");

const pages = [
  ["pricing", pricing, "Engine 01 · Configure", "Pricing &amp; Enrollment Setup"],
  ["proposal", proposals, "Engine 02 · Execute", "Proposal Management"],
  ["edge-case", edgeCase, "Engine 03 · Resolve", "Exception Resolution"],
];

test("all three canonical engines use the same presentation layer", () => {
  for (const [engine, html, label, title] of pages) {
    assert.match(html, new RegExp(`data-management-engine="${engine}"`));
    assert.ok(html.includes(label));
    assert.ok(html.includes(title));
    assert.match(html, /management-engine-workspace\.css/);
    assert.match(html, /management-engine-workspace\.js/);
  }
  assert.match(prospectBuilder, /data-management-engine="pricing"/);
  assert.match(prospectBuilder, /Engine 01 · Configure · Prospect Builder/);
  assert.match(prospectBuilder, /management-engine-workspace\.css/);
  assert.match(prospectBuilder, /management-engine-workspace\.js/);
});

test("shared navigation keeps canonical workspaces separate and Pipeline History observational", () => {
  assert.match(js, /Pricing & Enrollment/);
  assert.match(js, /Proposal Management/);
  assert.match(js, /Exception Resolution/);
  assert.match(js, /Pipeline History/);
  assert.match(js, /\/management\/pricing\//);
  assert.match(js, /\/connect\/proposals\//);
  assert.match(js, /\/management\/manual-edge-case-proposal\//);
  assert.match(js, /\/management\/pipeline-history\//);
  assert.doesNotMatch(js, /httpsCallable|firebase|firestore|stripe|proposalId|payment/iu);
});

test("day and night appearance is local presentation state only", () => {
  assert.match(css, /data-management-theme="night"/);
  assert.match(css, /color-scheme: dark/);
  assert.match(js, /localStorage\.setItem\(STORAGE_KEY, next\)/);
  assert.match(js, /aria-pressed/);
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|indexedDB/);
});

test("responsive and accessibility contracts cover mobile, focus, dialogs and reduced motion", () => {
  assert.match(css, /@media \(max-width: 720px\)/);
  assert.match(css, /@media \(max-width: 420px\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /dialog::backdrop/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(js, /aria-label", "Management engines"/);
});

test("existing operational identifiers remain available", () => {
  for (const id of ["pricingMode", "enrollmentEntryPanel", "athletesHeading"]) {
    assert.ok(pricing.includes(`id="${id}"`));
  }
  for (const id of ["appointmentContext", "openProspectBuilderBtn"]) {
    assert.ok(proposals.includes(`id="${id}"`));
  }
  for (const id of ["caseSearchForm", "loadForm", "recoveryPanel", "editPanel", "previewPanel"]) {
    assert.ok(edgeCase.includes(`id="${id}"`));
  }
  for (const id of ["backToProposalBtn", "proposalWorkflow", "dueNow"]) {
    assert.ok(prospectBuilder.includes(`id="${id}"`));
  }
});
