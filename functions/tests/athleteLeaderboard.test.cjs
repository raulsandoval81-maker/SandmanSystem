const assert = require("node:assert/strict");
const {test} = require("node:test");
const Module = require("node:module");
const {buildAthleteLeaderboard, belongsToCaller} = require("../lib/services/athleteLeaderboard.js");

const make = (id, extra = {}) => ({
  id, data: {authUid: `auth-${id}`, academyId: "sandman", locationId: "solvang",
    disciplineIds: ["wrestling"], discipline: "wrestling", tier: "t1", rankName: "Warrior",
    rosterStatus: "current", active: true, publicName: `Public ${id}`, xp: 100,
    fullName: "Unpublished Legal Name", phone: "private phone", email: "private email", ...extra}
});
const self = make("F4_1000", {xp:200,lifetimeXp:600,lifetimeStrengthXp:50,lifetimeHonorXp:20,
  lifetimeCombatXp:310,lifetimeCombatByDiscipline:{wrestling:310}});
const near = make("F4_2000",{xp:250,lifetimeXp:650,lifetimeCombatByDiscipline:{wrestling:400}});
const differentTier = make("F4_3000",{tier:"t2",xp:100});
const opts = {mode:"progression",view:"tier",privateView:true,discipline:"wrestling"};
const rank = (rows, overrides) => buildAthleteLeaderboard(self, rows, {...opts,...overrides});

test("ownership never uses the requested ID alone", () => {
  assert.ok(belongsToCaller(self,self.data.authUid));
  assert.equal(belongsToCaller(self,self.id),false);
  assert.ok(belongsToCaller(make("F4_3002",{authUid:undefined}),"F4_3002"));
  assert.equal(belongsToCaller(make("STAFF_3002",{authUid:undefined}),"STAFF_3002"),false);
});

test("matches tier, discipline and program; overall still orders tier before XP", () => {
  const b = rank([self,near,differentTier,make("F4_3333",{discipline:"boxing",disciplineIds:["boxing"]}),
    make("F4_4444",{programTrack:"quest2mastery"})]);
  assert.deepEqual(b.top.map(r => [r.position,r.score,r.isSelf]), [[1,250,false],[2,200,true]]);
  assert.equal(b.ownPosition,2);
  assert.deepEqual(b.target,{kind:"next",displayName:near.data.publicName,position:1,xp:51});
  assert.deepEqual(rank([self,near,differentTier],{view:"overall"}).top.map(r=>r.score),[100,250,200]);
});

test("excludes other locations/academies, youth, inactive, suspended and synthetic rows", () => {
  const b = rank([self,near,make("F4_1001",{locationId:"other"}),make("F4_1002",{academyId:"other"}),
    make("F4_1003",{academyId:undefined}),make("F8_1004"),make("F4_1005",{active:false}),
    make("F4_1006",{rosterStatus:"suspended"}),make("F4_1007",{synthetic:true}),
    make("F4_1008",{isTest:true}),make("F4_1009",{discipline:{state:"suspended"}})]);
  assert.equal(b.top.length,2);
});

test("does not return athlete IDs, legal names, or roster fields", () => {
  const privatePeer = make("F4_2009",{publicName:undefined,authUid:"sensitive UID"});
  const b = rank([self,privatePeer]);
  assert.deepEqual(Object.keys(b.top[0]).sort(),["displayName","isSelf","position","rank","score","stripe","tier"]);
  assert.equal(b.top[1].displayName,"Athlete");
  assert.doesNotMatch(JSON.stringify(b), /Unpublished Legal Name|sensitive UID|private phone|private email|F4_2009|authUid|locationId/);
});

test("keeps lifetime and pillar scoring; lifetime breakdown only for the viewer in private view", () => {
  const rows = [self,near,make("F4_2001",{lifetimeXp:5})];
  const priv = rank(rows,{mode:"lifetime"});
  assert.deepEqual(priv.top.map(r=>r.score),[650,600,5]);
  assert.deepEqual(priv.ownLifetime,{lifetimeXp:600,combatXp:310,disciplines:[{discipline:"wrestling",xp:310}],strengthXp:50,honorXp:20});
  const pub = rank(rows,{mode:"lifetime",privateView:false});
  assert.deepEqual(pub.zone,[]);
  assert.equal(pub.ownLifetime,null);
  assert.equal(pub.target.kind,"none");
  assert.deepEqual(rank(rows,{mode:"strength"}).top.map(r=>r.score),[50]);
  assert.deepEqual(rank(rows,{mode:"honor"}).top.map(r=>r.score),[20]);
  assert.deepEqual(rank(rows,{mode:"wrestling"}).top.slice(0,2).map(r=>r.score),[400,310]);
});

test("unassigned requested discipline falls back; Top 8 and nearby window are bounded", () => {
  const rows=[self,...Array.from({length:12},(_,i)=>make(`F4_2${i}00`,{xp:290-i*10}))];
  const b=rank(rows,{discipline:"boxing"});
  assert.equal(b.board.discipline,"wrestling");
  assert.equal(b.top.length,8);
  assert.equal(b.ownPosition,10);
  assert.equal(b.zone.length,5);
});

test("callable validates authorization before any roster read and queries an assigned location", async () => {
  let owner = self, reads = [];
  const fake = { collection(name) {
    assert.equal(name,"athletes");
    return {
      doc(id) { return { async get() { reads.push(["own",id]); return {id:owner.id,data:()=>owner.data}; } }; },
      where(field, op, value) { reads.push(["scope",field,op,value]);
        return { select(...fields) { reads.push(["fields",...fields]); return {async get(){return {docs:[self,near].map(x=>({id:x.id,data:()=>x.data}))};}}; } };
      }
    };
  } };
  class HttpsError extends Error { constructor(code,msg){super(msg);this.code=code;} }
  const original = Module._load;
  let handler;
  try {
    Module._load = function(name,...args) {
      if (name==="firebase-admin/firestore") return {getFirestore:()=>fake};
      if (name==="firebase-functions/v2/https") return {onCall:fn=>fn,HttpsError};
      return original.call(this,name,...args);
    };
    handler=require("../lib/modules/athlete/getAthleteLeaderboard.js").getAthleteLeaderboard;
  } finally { Module._load=original; }
  const req = {auth:{uid:self.data.authUid,token:{firebase:{sign_in_provider:"password"}}},
    data:{...opts,athleteId:self.id}};
  await assert.rejects(handler({...req,auth:undefined}),{code:"unauthenticated"});
  await assert.rejects(handler({...req,auth:{uid:self.data.authUid,token:{firebase:{sign_in_provider:"anonymous"}}}}),{code:"unauthenticated"});
  await assert.rejects(handler({...req,data:{...req.data,mode:"email"}}),{code:"invalid-argument"});
  assert.deepEqual(reads,[]);
  await assert.rejects(handler({...req,auth:{...req.auth,uid:"other user"}}),{code:"permission-denied"});
  assert.deepEqual(reads,[["own",self.id]]);
  owner=make(self.id,{academyId:undefined,locationId:undefined});
  await assert.rejects(handler(req),{code:"failed-precondition"});
  assert.equal(reads.length,2);
  owner=self;
  const result=await handler(req);
  assert.deepEqual(reads[3],["scope","locationId","==","solvang"]);
  assert.ok(!reads[4].includes("email") && !reads[4].includes("phone"));
  assert.equal(result.ownPosition,2);
});

test("client waits for sign-in, calls only standings, and ignores a stale filter response", async () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const dir = require("node:path").resolve(__dirname,"../../public/athletes/leaderboard");
  const code = fs.readFileSync(dir+"/leaderboard-scoring.js","utf8").replace(/^export /mg,"")+"\n"+
    fs.readFileSync(dir+"/leaderboard.app.js","utf8").replace(/^import .*;$/mg,"");
  const nodes = new Map(), calls=[];
  let ready;
  const auth={authStateReady:()=>new Promise(resolve=>{ready=resolve;}),currentUser:null};
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {value:{'rank-mode':'progression','view-mode':'tier','mode-toggle':'private'}[id] ?? '',
      listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},
      replaceChildren(el){this.innerHTML=el.textContent;}});
    return nodes.get(id);
  };
  const context={document:{readyState:"complete",getElementById:node,createElement:()=>({})},
    window:{location:{search:"?id=F4_1000"}},localStorage:{getItem(){}},sessionStorage:{getItem(){}},
    URLSearchParams,auth,functions:{},httpsCallable(_functions,name){
      assert.equal(name,"getAthleteLeaderboard");
      return input=>new Promise(resolve=>calls.push({input,resolve}));
    }};
  vm.runInNewContext(code,context);
  assert.equal(calls.length,0);
  auth.currentUser={uid:self.data.authUid};
  ready();
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  await tick();
  assert.equal(calls[0].input.mode,"progression");
  node("rank-mode").value="lifetime";
  node("rank-mode").listeners.change();
  ready();
  await tick();
  assert.equal(calls[1].input.mode,"lifetime");
  const result=rank([self, near],{mode:"lifetime"});
  result.top[0].displayName="<b>untrusted</b>";
  calls[1].resolve({data:result});
  await tick();
  assert.match(node("top8-list").innerHTML,/&lt;b&gt;untrusted&lt;\/b&gt;/);
  assert.match(node("your-zone").innerHTML,/Lifetime XP breakdown/);
  calls[0].resolve({data:rank([self,near])});
  await tick();
  assert.match(node("board-title").textContent,/Lifetime XP/);
});
