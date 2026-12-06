import assert from 'node:assert/strict';
import test from 'node:test';
import {nextDrop,releaseCalendar,releaseStatus} from './cadence.mjs';
const utc=s=>new Date(s);
const moment=utc('2026-12-07T15:59:59Z'); // shortly before Monday 8am Pacific
for(const [cohort,lane,full] of [
  ['youth','spartan',['07','10','14']],
  ['youth','honor',['08','11','15']],
  ['older','spartan',['07','09','11','14']],
  ['older','honor',['08','10','12','15']],
]){
  test(cohort+' '+lane+' exact weekly calendar',()=>{
    let cursor=moment;
    for(const day of full){
      cursor=nextDrop({cohort,lane,after:cursor});
      assert.equal(cursor.toISOString(),'2026-12-'+day+'T16:00:00.000Z');
    }
  });
}
const base={cohort:'youth',lane:'spartan',sessionN:2,sessionCount:40,eligible:true,assigned:true,
  previousVerifiedAt:utc('2026-12-07T18:00:00Z')};
const state=(props)=>releaseStatus({...base,...props}).state;
test('opens exactly on the next eligible drop and does not expire',()=>{
  assert.equal(state({now:utc('2026-12-10T15:59:59Z')}),'waiting');
  assert.equal(state({now:utc('2026-12-10T16:00:00Z')}),'open');
  assert.equal(state({now:utc('2026-12-18T21:00:00Z')}),'open');
});
test('late catch-up does not advance beyond the session selected by progression',()=>{
  const result=releaseStatus({...base,sessionN:7,now:utc('2027-01-02T22:00:00Z')});
  assert.equal(result.sessionN,7);
  assert.equal(result.state,'open');
});
test('older lanes can both remain open on one day',()=>{
  for(const lane of ['spartan','honor']){
    assert.equal(state({lane,cohort:'older',now:utc('2026-12-11T18:00:00Z')}),'open');
  }
});
test('first session and work already open stay available only if otherwise allowed',()=>{
  const now=moment;
  assert.equal(state({now,sessionN:1}),'open');
  assert.equal(state({now,openedBefore:true}),'open');
  assert.equal(state({now,openedBefore:true,eligible:false}),'eligibility-required');
  assert.equal(state({now,openedBefore:true,assigned:false}),'assignment-required');
});
test('missing timestamp and unknown cohort cannot unlock future sessions',()=>{
  const now=moment;
  assert.equal(state({now,previousVerifiedAt:null}),'verification-time-missing');
  assert.equal(state({now,cohort:'unknown'}),'unknown-policy');
});
test('completion has no next drop',()=>{
  assert.equal(state({now:moment,sessionN:41}),'complete');
});
test('Pacific spring and fall clock changes keep the drop at 8 a.m. local',()=>{
  assert.equal(nextDrop({cohort:'youth',lane:'spartan',after:utc('2027-03-13T12:00Z')}).toISOString(),
    '2027-03-15T15:00:00.000Z');
  assert.equal(nextDrop({cohort:'youth',lane:'spartan',after:utc('2027-11-06T12:00Z')}).toISOString(),
    '2027-11-08T16:00:00.000Z');
});
test('Challenges and Early Bird are not part of the release calendar',()=>{
  assert.deepEqual(Object.keys(releaseCalendar.youth),['spartan','honor']);
  assert.equal(state({now:moment,lane:'early-bird'}),'unknown-policy');
});
