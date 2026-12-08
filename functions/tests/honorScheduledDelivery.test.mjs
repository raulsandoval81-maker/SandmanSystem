import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
// Load the browser module without changing the repository's module type.
let ctx=await readFile(new URL("../../public/assets/js/athlete-lane-context.js",import.meta.url),"utf8");
let moduleUrl="data:text/javascript;base64,"+Buffer.from(ctx).toString("base64");
let source=await readFile(new URL("../../public/assets/js/lane-release-schedule.js",import.meta.url),"utf8");
let {resolveLaneRelease}=await import("data:text/javascript;base64,"+Buffer.from(source.replace("./athlete-lane-context.js",moduleUrl)).toString("base64"));
const sessions=[{n:1},{n:2},{n:3}], calendar={enabled:true,enabledAt:Date.parse("2026-12-07T15:00:00Z"),days:["Mon","Thu"]};
const input={lane:"honor",segmentId:"segment1",sessions,calendar};
const pending=()=>({one:{lane:"honor",segmentId:"segment1",sessionN:1,status:"pending",submittedAt:Date.parse("2026-12-07T18:00:00Z")}});
test("first scheduled drop",()=>assert.equal(resolveLaneRelease({...input,now:new Date("2026-12-07T16:01:00Z")}).activeSessionN,1));
test("no early delivery while XP pending",()=>assert.equal(resolveLaneRelease({...input,submissions:pending(),now:new Date("2026-12-08T18:00:00Z")}).state,"waiting"));
test("next drop while XP pending",()=>assert.equal(resolveLaneRelease({...input,submissions:pending(),now:new Date("2026-12-10T16:01:00Z")}).activeSessionN,2));
test("pause prevents future delivery",()=>assert.equal(resolveLaneRelease({...input,submissions:pending(),calendar:{...calendar,override:{kind:"paused"}},now:new Date("2026-12-10T16:01:00Z")}).state,"paused"));
test("revision remains accessible",()=>{let submissions=pending();submissions.one.status="needs_revision";assert.equal(resolveLaneRelease({...input,submissions}).activeSessionN,1)});
test("disabled calendar keeps legacy pending session",()=>assert.equal(resolveLaneRelease({...input,calendar:{enabled:false},submissions:pending()}).activeSessionN,1));
