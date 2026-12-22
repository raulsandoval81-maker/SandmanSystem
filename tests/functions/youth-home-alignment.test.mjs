import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { athleteSkillTreePage } from '../../public/assets/js/athlete-shadow-route.js';

const athlete = Object.freeze({
  primaryDiscipline: 'wrestling',
  programTrack: 'zero2hero',
  track: 'zero2hero',
  trackCode: 'zero2hero-wrestling',
  tier: 'T0',
});
const route = (overrides={}, sport='wrestling', experience='mini') =>
  athleteSkillTreePage({ athlete: { ...athlete, ...overrides }, athleteId: 'F8_FIXTURE' }, sport, experience);

test('legacy Youth Wrestling tag links the corroborated Road to Champion assignment', () => {
  assert.equal(route(), '/athletes/arsenal/combat/z2h/wrestling/study/skilltree.html');
});

test('legacy route still rejects conflict, archived records, other sports and the wrong experience', () => {
  assert.equal(route({ track: 'path2legend' }), '');
  assert.equal(route({ rosterStatus: 'archived' }), '');
  assert.equal(route({ programTrack: '', track: '' }), '');
  assert.equal(route({}, 'boxing'), '');
  assert.equal(route({}, 'wrestling', 'full'), '');
});

test('Youth Home Base leads with verified rank art and the two action cards', async () => {
  const html = await readFile(new URL('../../public/athletes/hub/mini-hub.html', import.meta.url), 'utf8');
  assert.match(html, /id="hubRankBadge"[^>]*hidden/);
  assert.match(html, /gardenArtForRecord/);
  assert.match(html, /resolveSignedInSelfAthlete/);
  assert.ok(html.indexOf('id="heroTitle"') < html.indexOf('id="journeyProgress"'));
  assert.ok(html.indexOf('id="journeyProgress"') < html.indexOf('id="journeyArsenal"'));
  assert.ok(html.indexOf('id="journeyArsenal"') < html.indexOf('class="youth-home-culture"'));
  assert.doesNotMatch(html, /athleteStatusGrid|data-home-spartan|hub-house-badge/);
});


test('Youth Home Base uses one framed proportional poster before competition at every breakpoint', async () => {
  const html = await readFile(new URL('../../public/athletes/hub/mini-hub.html', import.meta.url), 'utf8');
  assert.equal((html.match(/<img class="youth-home-standard"/g) || []).length, 1);
  assert.match(html, /src="\/assets\/images\/brand\/combat-is-life-youth\.webp"/);
  assert.ok(html.indexOf('<img class="youth-home-standard"') < html.indexOf('id="youthCompetitionTitle"'));
  assert.doesNotMatch(html, /youth-home-desktop-standard|combat-is-life-mini\.png/);
  assert.match(html, /\.youth-home-standard\s*\{[^}]*width: min\(100%, 720px\); height: auto/);
  assert.match(html, /<figure class="youth-home-standard-frame"[^>]*>\s*<img class="youth-home-standard"/);
  assert.match(html, /\.youth-home-standard-frame\s*\{[^}]*width: 100%[^}]*padding: clamp\(14px, 2\.6vw, 28px\)/);
  const art = await readFile(new URL('../../public/assets/images/brand/combat-is-life-youth.webp', import.meta.url));
  assert.equal(art.toString('ascii', 0, 4), 'RIFF');
  assert.equal(art.toString('ascii', 8, 12), 'WEBP');
});
