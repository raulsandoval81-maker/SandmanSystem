import assert from 'node:assert/strict';

// Test-only evidence. Report fixed categories, never roster data, URLs or raw errors.
const firebaseCodes = new Set([
  'permission-denied', 'unauthenticated', 'unavailable', 'failed-precondition',
  'deadline-exceeded', 'resource-exhausted', 'internal', 'invalid-argument'
]);
export function classifyLeaderboardError({ code, name } = {}) {
  if (firebaseCodes.has(code)) return code;
  if (['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError'].includes(name)) return name;
  return 'unclassified';
}
export async function diagnoseLeaderboard(page, origin, own) {
  const logged = [], pending = [];
  const capture = msg => {
    if (msg.type() !== 'error' || !msg.text().startsWith('[leaderboard] load failed:')) return;
    const arg = msg.args()[1];
    if (!arg) logged.push('unclassified');
    else pending.push(arg.evaluate(error => ({ code: error?.code, name: error?.name }))
      .then(category => logged.push(classifyLeaderboardError(category)))
      .catch(() => logged.push('unclassified')));
  };
  page.on('console', capture);
  const handler = error => logged.push(classifyLeaderboardError(error));
  page.on('pageerror', handler);
  try {
    const path = '/athletes/leaderboard/?' + new URLSearchParams({id:own,discipline:'wrestling',tier:'T2'});
    await page.goto(origin + path, {waitUntil:'commit'});
    await page.waitForURL(url => url.origin === origin && url.pathname === '/athletes/leaderboard/teen/' &&
      url.searchParams.get('athleteId') === own);
    const list = page.locator('#top8-list');
    const result = await list.locator('.rank-row, .empty').first()
      .waitFor({timeout:25_000}).then(async () => {
        if (await list.locator('.rank-row.you').count()) return 'fixture-ranked';
        if (await list.locator('.rank-row').count()) return 'populated-without-fixture';
        return await list.locator('.empty').first().textContent();
      }).catch(() => 'timed-out');
    const category = new Map([
      ['fixture-ranked','rankings populated, including the fixture'],
      ['populated-without-fixture','rankings populated, fixture not present in Top 8'],
      ['Leaderboard unavailable.','page reported Leaderboard unavailable'],
      ['Athlete unavailable.','athlete was not eligible or not found'],
      ['No rankings yet.','ranking view had no matching rows'],
      ['timed-out','no ranking or status rendered within 25 seconds']
    ]);
    console.log('LEADERBOARD DIAGNOSTIC: ' + (category.get(result) ?? 'unexpected display'));
    await Promise.all(pending);
    console.log('LEADERBOARD ERROR CATEGORY: ' + (logged.join(', ') || 'none captured'));
    assert.ok(category.has(result) && result !== 'timed-out', 'Diagnostic did not observe a settled page state');
  } finally {
    page.off('console', capture);
    page.off('pageerror', handler);
  }
}
