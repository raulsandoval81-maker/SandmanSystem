import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
const raw=fs.readFileSync(new URL("../../public/management/hub/management.css",import.meta.url));
const original=raw.subarray(0,13721), patch=raw.subarray(13721).toString();
test("Audited existing Management stylesheet preserved byte for byte",()=>{
 assert.equal(crypto.createHash("sha256").update(original).digest("hex"),"ce2a0e1663b2258760026eb545b06abfa7f046cf29a42d207bf26b53d35f99ec");
});
test("Only phone and short landscape shared header overrides",()=>{
 assert.match(patch,/@media screen and \(max-width: 820px\), screen and \(max-width: 1000px\) and \(max-height: 500px\)/);
 assert.match(patch,/body \.management-main > \.management-header \{[\s\S]*?position: relative;[\s\S]*?min-height: 60px/);
 assert.doesNotMatch(patch,/\.coach-shell|\.parent-shell|\.management-sidebar\s*\{/);
});
test("Prevent full-width header action conflict while retaining one Guide",()=>{
 assert.match(patch,/\.management-header > \.header-actions \{[\s\S]*?width: auto !important;[\s\S]*?flex: 0 0 auto/);
 assert.match(patch,/\.management-header__identity \{[\s\S]*?flex: 1 1 0;[\s\S]*?width: 0/);
 assert.match(patch,/\.management-guide-slot--header > details > summary \{[\s\S]*?min-height: 44px/);
 assert.match(patch,/max-height: min\(50dvh, 360px\)/);
});
test("Menu target remains touch friendly; no content hidden except redundant eyebrow",()=>{
 assert.match(patch,/\.menu-toggle \{[\s\S]*?min-width: 44px;[\s\S]*?min-height: 44px/);
 assert.equal((patch.match(/display: none/g)||[]).length,1);
 assert.match(patch,/\.management-header__identity \.eyebrow \{\s*display: none/);
});
