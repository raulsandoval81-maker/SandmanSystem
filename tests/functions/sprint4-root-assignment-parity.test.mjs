import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Read-only drift detection. This is NOT a substitute for emulator evaluation.
const root = readFileSync("firestore.rules", "utf8");
const staging = readFileSync("scripts/staging/p0-containment/firestore.rules", "utf8");
const extract = (text) => {
  const start = text.indexOf("match /laneSubmissions/{athleteId} {");
  const end = text.indexOf("match /laneHistory/", start);
  assert.ok(start >= 0 && end > start, "laneSubmissions block must be present");
  return text.slice(start, end);
};

test("root and staging reject athlete-created Coach-owned assignment fields", () => {
  for (const [name, text] of [["root", root], ["staging", staging]]) {
    const block = extract(text);
    for (const key of ["conditioning_assignment", "spartan_assignment"]) {
      assert.match(block, new RegExp('!\\("' + key + '" in request\\.resource\\.data\\)'),
        name + " must deny " + key + " on owner creation");
    }
    assert.match(block, /isCoachAssignedToAthlete\(athleteId\)/, name + " must retain scoped Coach authorization");
  }
});

test("root and staging forbid athlete mutation of Spartan assignment", () => {
  for (const [name, text] of [["root", root], ["staging", staging]]) {
    const block = extract(text);
    assert.match(block, /request\.resource\.data\.spartan_assignment == resource\.data\.spartan_assignment/,
      name + " must require identical Coach-owned Spartan assignment");
    assert.match(block, /preservesCoachOwnedConditioningAssignment\(\)/,
      name + " must preserve legacy conditioning assignment guard");
  }
});

test("root and staging require athlete-specific Coach authorization for lane writes", () => {
  for (const [name, text] of [["root", root], ["staging", staging]]) {
    const block = extract(text);
    assert.match(block, /allow list: if isAdmin\(\);/, name + " must reserve collection listing for Admin");
    assert.equal(block.includes("isActiveCoachOrAdmin()"), false,
      name + " must not grant unscoped Coach role access to lane submissions");
    assert.equal((block.match(/isCoachAssignedToAthlete\(athleteId\)/g) || []).length, 3,
      name + " must scope get, create and update by actual athlete relationship");
    assert.match(text, /function isCoachAssignedToAthlete\(athleteUid\)/,
      name + " must retain existing roster/location authorization helper");
  }
});
