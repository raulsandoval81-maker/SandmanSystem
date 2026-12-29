import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
const path=process.argv[2]||"public/coaches/competition/index.html";
const page=fs.readFileSync(path,"utf8");
const sha=s=>createHash("sha256").update(s).digest("hex");
test("only presentation is changed from the verified deployed page",()=>{
  let reverted=page.replace(/  <style>\n    \.operations-hero > \.operations-flow\{[\s\S]*?  <\/style>\n/,"");
  const flow=reverted.match(/    (<section class="operations-flow"[^\n]+<\/section>)\n  <\/header>/);
  assert.ok(flow);
  reverted=reverted.replace(flow[0],"  </header>\n  "+flow[1]);
  assert.equal(sha(reverted),"e322ecd249787cff3763dc79e29c681d3bff5bc5d11c9bde879c1aa6ac70deee");
});
test("one integrated hero and all six original links",()=>{
 const hero=page.match(/<header class="operations-hero">[\s\S]*?<\/header>/)[0];
 assert.equal((page.match(/class="operations-flow"/g)||[]).length,1);
 assert.ok(hero.includes('aria-label="Competition workflow"'));
 const labels=[...hero.matchAll(/<span>([^<]+)<\/span>/g)].map(x=>x[1]);
 assert.deepEqual(labels,["1. Schedule","2. Attendance","3. Clipboard","4. Event Log","5. Arena XP","6. Tracking"]);
 assert.equal((page.match(/class="operations-card(?: |")/g)||[]).length,6);
});
