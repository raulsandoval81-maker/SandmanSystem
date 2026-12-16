const assert = require('node:assert/strict');
const test = require('node:test');
const { SESSION_REVIEW_MS, pendingSessionAutoAward } = require('../lib/services/sessionAutoAwardPolicy.js');

const submittedAtMs = 1_795_000_000_000;
const due = submittedAtMs + 20 * 60 * 60 * 1000;

test('the review window is exactly 20 hours', () => {
  assert.equal(SESSION_REVIEW_MS, 20 * 60 * 60 * 1000);
});
const fixture = {
  complete: true, flagged: false, alreadyAwarded: false,
  submittedAtMs, enabledSinceMs: submittedAtMs, nowMs: due,
};
for (const [program, status, amount] of [
  ['spartan', 'submitted', 5], ['iron', 'pending', 10], ['honor', 'pending', 5],
]) {
  test(program + ': no award before 20 hours, correct amount at deadline', () => {
    assert.equal(pendingSessionAutoAward({ ...fixture, program, status, nowMs: due - 1 }), null);
    assert.deepEqual(pendingSessionAutoAward({ ...fixture, program, status }), { amount, dueAtMs: due });
  });
  test(program + ': revisions, flags and pre-activation submissions stay out', () => {
    for (const hold of [{status:'needs_revision'}, {flagged:true}, {complete:false}, {enabledSinceMs:submittedAtMs+1}])
      assert.equal(pendingSessionAutoAward({ ...fixture, program, status, ...hold }), null);
  });
  test(program + ': an existing award blocks a later timer attempt', () => {
    assert.equal(pendingSessionAutoAward({ ...fixture, program, status, alreadyAwarded: true }), null);
  });
}
