import test from "node:test";
import assert from "node:assert/strict";
import { dayKey, recentDays, prepareEntry, describeEntry, summarizeWeek } from "../../public/athletes/daily-habits/model.mjs";

test("Pacific day boundary and the DST weekend never duplicate a date",()=>{
  assert.equal(dayKey(new Date("2026-11-01T06:59:00Z")),"2026-10-31");
  assert.equal(dayKey(new Date("2026-11-01T07:00:00Z")),"2026-11-01");
  const week=recentDays(new Date("2026-11-03T15:00:00Z"));
  assert.deepEqual(week.map(x=>x.key),["2026-10-28","2026-10-29","2026-10-30","2026-10-31","2026-11-01","2026-11-02","2026-11-03"]);
});

test("manual meal strips unsupported fields; empty or oversize meals fail",()=>{
  const input={meal:"Lunch",note:" rice and fish ",calories:800,photo:"not stored",athleteId:"other"};
  const value=prepareEntry("food",input);
  assert.deepEqual(Object.keys(value).sort(),["day","kind","meal","note"]);
  assert.deepEqual(describeEntry(value),["Lunch","rice and fish"]);
  assert.throws(()=>prepareEntry("food",{meal:"Lunch",note:" "}));
  assert.throws(()=>prepareEntry("food",{meal:"Lunch",note:"x".repeat(101)}));
});

test("amount rules distinguish a measurement from no entry",()=>{
  assert.equal(prepareEntry("water",{amount:"8"}).amount,8);
  assert.equal(prepareEntry("sleep",{amount:"0"}).amount,0);
  assert.equal(prepareEntry("sleep",{amount:"7.25"}).amount,435);
  assert.deepEqual(describeEntry(prepareEntry("sleep",{amount:"7.25"})),["Sleep","7.25 hr last night"]);
  for(const value of ["",null,"-1","24.25","3.1","Infinity"]) assert.throws(()=>prepareEntry("sleep",{amount:value}));
  assert.throws(()=>prepareEntry("water",{amount:"1.5"}));
  assert.throws(()=>prepareEntry("water",{amount:"129"}));
  assert.equal(prepareEntry("training",{session:"Practice",amount:""}).amount,undefined);
  assert.throws(()=>prepareEntry("training",{session:"Practice",amount:0}));
});

test("two water entries on one day count once; training and sleep rows stay separate",()=>{
  const days=recentDays(new Date("2026-11-03T15:00:00Z"));
  const a=days[0].key,b=days[1].key;
  const week=summarizeWeek(days,[{day:a,kind:"water"},{day:a,kind:"water"},{day:a,kind:"training"},{day:b,kind:"sleep"}]);
  assert.equal(week.filter(d=>d.logged).length,2);
  assert.deepEqual(week.filter(d=>d.training).map(d=>d.key),[a]);
  assert.deepEqual(week.filter(d=>d.sleep).map(d=>d.key),[b]);
});
