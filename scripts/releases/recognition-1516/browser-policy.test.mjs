import assert from "node:assert/strict";
import test from "node:test";
import {allowed} from "./stage-browser.mjs";
const origin="https://sandman-combat-staging.web.app";
test("only read-only staging recognition and coach assets",()=>{
  assert.ok(allowed({url:origin+"/testRecognitionQueue",method:"GET"}));
  assert.ok(allowed({url:origin+"/coaches/progression/queue.html",method:"GET"}));
  for (const method of ["POST","PUT","PATCH","DELETE"])assert.equal(allowed({url:origin+"/testRecognitionQueue",method}),false);
  assert.equal(allowed({url:origin+"/api/awardXP",method:"GET"}),false);
  assert.equal(allowed({url:"https://sandmancombat.com/testRecognitionQueue",method:"GET"}),false);
});
test("Firestore write channels and other projects blocked",()=>{
  const db="projects/sandman-combat-staging/databases/(default)";
  assert.ok(allowed({url:"https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel?database="+db,method:"POST"}));
  assert.equal(allowed({url:"https://firestore.googleapis.com/google.firestore.v1.Firestore/Write/channel?database="+db,method:"POST"}),false);
  assert.equal(allowed({url:"https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel?database=projects/sandmandashboard/databases/(default)",method:"POST"}),false);
});
