import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const h=readFileSync("public/athletes/arsenal/arsenal.html","utf8");
const css=readFileSync("public/athletes/arsenal/arsenal.css","utf8");
test("persistent descriptions precede mutable session status for all three Teen cards",()=>{
 for(const title of ["Combat","Strength","Honor"]){
  const card=h.match(new RegExp('<a\\s+class="card pillar-card[^"]*"\\s+id="'+title.toLowerCase()+'-card"[\\s\\S]*?</a>'))?.[0];
  assert.ok(card);
  assert.match(card,new RegExp("<h2>"+title));
  assert.match(card,/<div class="pillar-description">[\s\S]+?<\/div>\s*<p class="pillar-status">/);
  assert.equal(card.match(/<p\b/)?.[0],"<p");
  assert.ok(card.indexOf('<p class="pillar-status">')===card.indexOf("<p"));
 }
 assert.match(css,/card-head \.card-icon\{font-size:28px/);
 assert.match(css,/lane-heading h2\{[^}]+text-transform:none/);
});
