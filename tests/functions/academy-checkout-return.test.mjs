import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL("../../"+p, import.meta.url), "utf8");
for(const route of ["success","cancel"]){
  test(route+" serves a static return page without trusting session data",()=>{
    const doc = read("public/billing/"+route+"/index.html");
    assert.match(doc, /<h1>/);
    assert.match(doc, /name="referrer" content="no-referrer"/);
    assert.match(doc, /name="viewport"/);
    assert.doesNotMatch(doc, /<script|<form|http[s]?:|session_id|window.location|dataLayer|<iframe/i);
    assert.match(doc, route==="success" ? /doesn.t confirm a payment or an autopay setup/ : /can.t check your payment status/);
  });
}
test("existing proposal and autopay URLs use these hosting routes",()=>{
  for(const file of ["functions/src/proposals/createProposalCheckout.ts","functions/src/billing/proposalAutopaySetup.ts"]){
    const s=read(file);
    assert.match(s, /\/billing\/success\/\?(?:autopay=1&)?session_id=\{CHECKOUT_SESSION_ID\}/);
    assert.match(s, /\/billing\/cancel\//);
  }
});