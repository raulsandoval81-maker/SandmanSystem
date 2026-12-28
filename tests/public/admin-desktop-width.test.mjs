import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const css=readFileSync(new URL("../../public/assets/css/admin-ui.css",import.meta.url),"utf8");
const marker="/* Admin desktop workspace:";
const before=css.slice(0,css.indexOf(marker));
const desktop=css.slice(css.indexOf(marker));
test("Header and sidebar workspace fill desktop from the left edge",()=>{
 assert.match(desktop,/@media\(min-width:801px\)/);
 assert.match(desktop,/\.admin-shell > \.admin-workspace\{width:100%;max-width:none;margin:0;grid-template-columns:250px minmax\(0,1fr\)\}/);
 assert.match(desktop,/\.admin-shell > \.admin-header > \.admin-header__inner\{width:100%;max-width:none;margin:0;padding-inline:24px\}/);
});
test("Main area fills remaining space without minimum intrinsic grid width",()=>{
 assert.match(desktop,/\.admin-workspace > \.admin-wrap\{width:100%;max-width:none;min-width:0;margin:0;padding-inline:clamp\(18px,2vw,32px\)\}/);
 assert.match(desktop,/\.admin-workspace \+ \.admin-footer\{width:calc\(100% - 250px\)/);
});
test("Desktop sidebar scrolls independently and Admin body padding is scoped",()=>{
 assert.match(desktop,/\.admin-sidebar\{max-height:100vh;max-height:100dvh;overflow-y:auto/);
 assert.match(desktop,/body\.admin-app:has\(\.admin-shell > \.admin-workspace\)\{padding:0\}/);
 assert.doesNotMatch(desktop,/admin-auth-card|admin-nav-open|transform:/);
});
test("Mobile drawer rules and auth hidden guard remain untouched",()=>{
 assert.match(before,/@media\(max-width:800px\)/);
 assert.match(before,/\.admin-menu-toggle\{display:inline-flex\}\.admin-workspace\{display:block\}/);
 assert.match(before,/body\.admin-nav-open \.admin-sidebar\{transform:translateX\(0\)\}/);
 assert.match(before,/\.admin-shell\[hidden\]\{display:none!important\}/);
});
