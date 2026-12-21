const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {resolve, dirname} = require("node:path");
const ts = require("../../functions/node_modules/typescript");

function fixture() {
  const base = resolve(__dirname, "../../functions/src");
  const owner = "F4_SYNTHETIC1", other = "F4_SYNTHETIC2", nonparticipant = "F4_SYNTHETIC3";
  const teen = (n, home, xp, sport = "wrestling") => ({
    authUid: "athlete" + n, publicName: "Fixture " + n, fullName: "Hidden Private Field",
    locationId: home, active: true, primaryDiscipline: sport, disciplineIds: [sport], xp,
    track: "teen", programTrack: "path2legend", tier: "T1", rank: "Warrior",
    disciplines: {[sport]: {tier: "T1", rank: "Warrior", journey: "path2legend", xp: 123}},
  });
  const docs = new Map([
    ["athletes/" + owner, teen(1, "santa-ynez", 1270)],
    ["athletes/" + other, teen(2, "lompoc", 855)],
    ["athletes/" + nonparticipant, teen(3, "lompoc", 1800)],
    ["intakes/one", {approvedUid:owner, minted:true, status:"approved", approved:true, approvedAt:"fixture", dob:"2000-01-01"}],
    ["intakes/two", {approvedUid:other, minted:true, status:"approved", approved:true, approvedAt:"fixture", dob:"2000-02-01"}],
    ["parentAthleteLinks/one", {parentUid: "guardian1", athleteUid: owner, status: "active"}],
    ["parentAthleteLinks/two", {parentUid: "guardian2", athleteUid: other, status: "active"}],
  ]);
  const writes = [];
  const snapshot = (path, data = docs.get(path)) => ({id: path.split("/").at(-1), exists: Boolean(data), data: () => data});
  const coll = (path, filters = [], limit = Infinity, fields) => ({
    doc: id => ({path: path + "/" + id, get: async () => snapshot(path + "/" + id),
      collection: child => coll(path + "/" + id + "/" + child)}),
    where: (field, op, val) => {
      assert.equal(op, "=="); return coll(path, [...filters, [field,val]], limit, fields);
    },
    limit: n => coll(path, filters, n, fields),
    select: (...next) => coll(path, filters, limit, next),
    async get() {
      const rows = [...docs.entries()].filter(([p,d]) => p.slice(0,p.lastIndexOf("/")) === path &&
        filters.every(([f,v]) => d[f] === v)).slice(0,limit)
        .map(([p,d]) => snapshot(p,fields ? Object.fromEntries(fields.filter(f=>f in d).map(f=>[f,d[f]])) : d));
      return {docs: rows, size: rows.length};
    }
  });
  const db = {collection: coll,
    getAll: async (...args) => {
      const {fieldMask} = args.pop();
      return args.filter(r => docs.has(r.path)).map(r => snapshot(r.path,
        Object.fromEntries(fieldMask.filter(f=>f in docs.get(r.path)).map(f=>[f,docs.get(r.path)[f]]))));
    },
    runTransaction: async fn => fn({get: ref => ref.get(), set: (ref,value) => { writes.push(ref.path); docs.set(ref.path,value); }}),
  };
  const mocks = {
    "firebase-admin/firestore": {getFirestore: () => db, FieldValue: {serverTimestamp: () => "fake-server-time"}},
    "firebase-admin/auth": {getAuth: () => ({getUser: async () => ({disabled:false, customClaims:{sandmanVerifiedAdult:true}})})},
    "firebase-functions/v2/https": {onCall: fn => fn, HttpsError: class extends Error {
      constructor(code, msg) { super(msg); this.code = code; }
    }},
  };
  const cache = new Map(), fakeProcess = {env: {SANDMAN_WIDE_LEADERBOARD_ENABLED: "true"}};
  function load(path) {
    if (cache.has(path)) return cache.get(path);
    const out = ts.transpileModule(readFileSync(path, "utf8"),
      {compilerOptions: {module: ts.ModuleKind.CommonJS,target: ts.ScriptTarget.ES2020}}).outputText;
    const mod = {exports:{}};
    new Function("exports","require","module","process",out)(mod.exports,
      name => name.startsWith(".") ? load(resolve(dirname(path), name + ".ts")) : mocks[name] ?? require(name),
      mod,fakeProcess);
    cache.set(path, mod.exports);
    return mod.exports;
  }
  const api = load(resolve(base,"modules/athlete/sandmanWideConsent.ts")).manageSandmanWideConsent;
  const board = load(resolve(base,"modules/athlete/getAthleteLeaderboard.ts")).getAthleteLeaderboard;
  const auth = (uid, adult = false) => uid ? {uid, token: {firebase:{sign_in_provider:"password"},sandmanVerifiedAdult:adult}} : undefined;
  const consent = (uid, action, athleteId = owner, extra = {}, adult = false) =>
    api({auth:auth(uid, adult), data:{athleteId, discipline:"wrestling", action,...extra}});
  const view = (uid = "athlete1", extra = {}) => board({auth:auth(uid), data:{
    athleteId:owner, mode:"progression", view:"overall", privateView:true, discipline:"wrestling",...extra}});
  const join = async (n, id = owner) => {
    const pending = await consent("athlete"+n,"request",id);
    await consent("guardian"+n,"approve",id,{requestId:pending.requestId});
    return pending;
  };
  const ageCheck = load(resolve(base,"services/leaderboardConsentPolicy.ts")).ageVerifiedForSandmanWide;
  return {owner,other,nonparticipant,docs,writes,consent,view,join,fakeProcess,ageCheck};
}
const denied = {code:"permission-denied"};

test("off by default: release switch cannot widen or write when disabled", async () => {
  const f = fixture(); delete f.fakeProcess.env.SANDMAN_WIDE_LEADERBOARD_ENABLED;
  assert.deepEqual(await f.consent("athlete1","request"),{enabled:false});
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide"}),denied);
  assert.equal(f.writes.length,0);
  assert.deepEqual((await f.view()).top.map(r=>r.score),[1270]);
});

test("only a verified guardian can approve an actual request for the athlete", async () => {
  const f = fixture();
  const pending = await f.consent("athlete1","request");
  assert.equal(pending.state,"pending");
  assert.equal((await f.consent("athlete1","request")).requestId,pending.requestId);
  await assert.rejects(f.consent("athlete1","approve",f.owner,{requestId:pending.requestId}),denied);
  await assert.rejects(f.consent("guardian2","approve",f.owner,{requestId:pending.requestId}),denied);
  await assert.rejects(f.consent("guardian1","approve",f.owner,{requestId:"stale"}),denied);
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide"}),denied);
  const guardian = await f.consent("guardian1","status",f.owner,{discipline:"",guardian:true});
  assert.equal(guardian.entries[0].requestId,pending.requestId);
  assert.equal((await f.consent("guardian1","approve",f.owner,{requestId:pending.requestId})).state,"approved");
});

test("approved same-sport participants cross locations; names, ids, stripes and nonparticipants do not", async () => {
  const f = fixture();
  await f.join(1); await f.join(2,f.other);
  assert.deepEqual((await f.view()).top.map(r=>r.score),[1270]);
  const wide = await f.view("athlete1",{scope:"sandman-wide"});
  assert.deepEqual(wide.top.map(r=>r.score),[1270,855]);
  wide.top.forEach(row=>{
    assert.match(row.displayName,/^Athlete [A-F0-9]{12}$/);
    assert.equal(row.stripe,null);
    assert.deepEqual(Object.keys(row).sort(),["displayName","isSelf","position","rank","score","stripe","tier"]);
  });
  assert.doesNotMatch(JSON.stringify(wide),/santa-ynez|lompoc|Private Field|F4_SYNTHETIC|athlete2/);
  await assert.rejects(f.view("athlete2",{scope:"sandman-wide"}),denied);
  await assert.rejects(f.view(null,{scope:"sandman-wide"}),{code:"unauthenticated"});
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide",discipline:"boxing"}),denied);
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide",mode:"lifetime"}),denied);
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide",privateView:false}),denied);
});

test("guardian-link revocation and athlete withdrawal remove the entry; stale approval cannot revive it", async () => {
  const f = fixture();
  await f.join(1); const old = await f.join(2,f.other);
  f.docs.get("parentAthleteLinks/two").revokedAt = Date.now();
  assert.deepEqual((await f.view("athlete1",{scope:"sandman-wide"})).top.map(r=>r.score),[1270]);
  await f.consent("athlete1","revoke");
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide"}),denied);
  await assert.rejects(f.consent("guardian2","approve",f.other,{requestId:old.requestId}),denied);
  assert.deepEqual((await f.view()).top.map(r=>r.score),[1270]);
  assert.ok(f.writes.every(path=>path.startsWith("sandmanWideConsent/wrestling/entries/")));
});

test("verified adult still needs a separate explicit approve action", async () => {
  const f=fixture();
  f.docs.delete("intakes/one");
  const pending = await f.consent("athlete1","request",f.owner,{},true);
  assert.equal(pending.state,"pending");
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide"}),denied);
  await f.consent("athlete1","approve",f.owner,{requestId:pending.requestId},true);
  assert.equal((await f.view("athlete1",{scope:"sandman-wide"})).top[0].score,1270);
});

test("same sport but different journey is excluded; Overall never crosses journey", async () => {
  const f = fixture();
  await f.join(1); await f.join(2,f.other);
  const other = f.docs.get("athletes/" + f.other);
  other.disciplines.wrestling.journey = "quest2mastery";
  other.programTrack = "quest2mastery";
  assert.deepEqual((await f.view("athlete1",{scope:"sandman-wide"})).top.map(r=>r.score),[1270]);
});

test("14th birthday boundary, conflicting or invalid DOB, and youth track", () => {
  const {ageCheck, owner} = fixture();
  assert.equal(ageCheck(owner,["2012-12-20"],false,"2026-12-19"),false);
  assert.equal(ageCheck(owner,["2012-12-20"],false,"2026-12-20"),true);
  assert.equal(ageCheck(owner,["2012-12-20","2013-12-20"],false,"2026-12-20"),false);
  assert.equal(ageCheck(owner,["2010-02-31"],false,"2026-12-20"),false);
  assert.equal(ageCheck(owner,[],false,"2026-12-20"),false);
  assert.equal(ageCheck("F8_SYNTHETIC",["2000-01-01"],true,"2026-12-20"),false);
});

test("missing verified intake never borrows a profile DOB; approval and direct wide requests are blocked", async () => {
  const f=fixture();
  const pending = await f.consent("athlete1","request");
  f.docs.get("athletes/" + f.owner).dob = "1980-01-01";
  f.docs.delete("intakes/one");
  assert.deepEqual(await f.consent("athlete1","status"),{enabled:false});
  await assert.rejects(f.consent("athlete1","request"),denied);
  await assert.rejects(f.consent("guardian1","approve",f.owner,{requestId:pending.requestId}),denied);
  await assert.rejects(f.view("athlete1",{scope:"sandman-wide"}),denied);
  assert.equal((await f.view()).top[0].score,1270);
});

test("a corrected age removes a previously approved peer from cross-location rankings", async () => {
  const f=fixture();
  await f.join(1); await f.join(2,f.other);
  f.docs.get("intakes/two").dob = "2020-09-01";
  assert.deepEqual((await f.view("athlete1",{scope:"sandman-wide"})).top.map(r=>r.score),[1270]);
});

test("youth receives no wide status, cannot request, and keeps existing In-house access", async () => {
  const f=fixture(), youth="F8_SYNTHETIC1";
  f.docs.set("athletes/" + youth,{...f.docs.get("athletes/" + f.owner),authUid:"youth1"});
  assert.deepEqual(await f.consent("youth1","status",youth),{enabled:false});
  await assert.rejects(f.consent("youth1","request",youth),{code:"invalid-argument"});
  await assert.rejects(f.view("youth1",{athleteId:youth,scope:"sandman-wide"}),denied);
  await assert.doesNotReject(f.view("youth1",{athleteId:youth}));
});
