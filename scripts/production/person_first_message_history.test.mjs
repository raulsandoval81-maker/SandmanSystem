import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {messageTime} from "../../public/assets/js/person-first-messages.js";
const root=process.argv[2]||".";
const source=readFileSync(root+"/public/parent/messages/conversations.js","utf8");
const code=source.slice(source.indexOf("function renderMessageHistory("),source.indexOf("async function detail(id)"));
function fixture(n,role,unread) {
 const el=(tag,label="",cls="")=>({tag,label,cls,children:[],append(...items){this.children.push(...items)}});
 const target=el("root");
 const messages=Array.from({length:n},(_,i)=>({from:i%2?"coach":"parent",body:"Message "+(i+1)+(i===0?" <private>":""),at:i}));
 const thread={role,unread,messages};
 let before=JSON.stringify(thread);
 runInNewContext(code+"\nrenderMessageHistory(target,thread);",{target,thread,el,Date,messageTime});
 assert.equal(JSON.stringify(thread),before);
 const stream=target.children[0];
 assert.equal(stream.cls,"message-stream");
 const detail=stream.children[0]?.tag==="details"?stream.children[0]:null;
 const older=detail?detail.children[1].children:[];
 const recent=stream.children.slice(detail?1:0);
 return {detail,older,recent,messages};
}
test("up to ten messages remain visible with no empty history",()=>{
 for(let n of [0,1,10]){let f=fixture(n,"parent",false);assert.equal(f.detail,null);assert.equal(f.recent.length,n);}
});
test("eleven and large histories display the newest ten, older messages remain in chronological order",()=>{
 for(let n of [11,23,100]){const f=fixture(n,"coach",false);assert.equal(f.detail.open,false);assert.equal(f.recent.length,10);assert.equal(f.older.length,n-10);
 assert.deepEqual([...f.older,...f.recent].map(x=>x.children[1].label),f.messages.map(m=>m.body));
 assert.match(f.detail.children[0].label,/View History/);}
});
test("unread thread always shows older authorized messages on first open",()=>{
 for(const role of ["parent","athlete","coach","management"]){const f=fixture(25,role,true);assert.equal(f.detail.open,true);assert.equal(f.older.length,15);assert.equal(f.recent.length,10);}
});
test("all roles preserve sender attribution and private text as text nodes",()=>{
 for(const role of ["parent","athlete","coach","management"]){const f=fixture(12,role,false);assert.equal(f.older[0].children[1].label,"Message 1 <private>");assert.equal(f.older[0].cls,role==="parent"?"bubble mine":"bubble");assert.equal(f.older[1].cls,role==="coach"?"bubble mine":"bubble");}
});
test("existing open, unread handling, reply escalation and guardian restrictions remain intact",()=>{
 assert.match(source,/await call\("open", \{ id \}\)/);
 assert.match(source,/if \(t\.unread\)/);
 assert.match(source,/if \(t\.count >= t\.promptAt\)/);
 assert.match(source,/t\.role !== "management" && !\(t\.role === "parent" && t\.mode === "teen"\)/);
 assert.match(source,/renderMessageHistory\(root, t\)/);
 assert.doesNotMatch(code,/call\(|fetch\(|innerHTML|localStorage|sessionStorage/);
});
