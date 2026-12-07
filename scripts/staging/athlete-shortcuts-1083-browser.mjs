import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://sandman-combat-staging.web.app';
const project = 'sandman-combat-staging';
const candidate = resolve(process.env.ATHLETE_SHORTCUTS_CANDIDATE || 'candidate', 'public');
const stagingOnly = new Set(['/staging-environment.json', '/assets/js/runtime-environment.js']);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const db = 'projects/' + project + '/databases/(default)';
let step = 'protected workflow and existing fixture', browser;
try {
  assert.equal(process.env.GITHUB_REPOSITORY, 'raulsandoval81-maker/SandmanSystem');
  assert.equal(process.env.GITHUB_WORKFLOW_REF, 'raulsandoval81-maker/SandmanSystem/.github/workflows/staging-exact-sha-release.yml@refs/heads/main');
  assert.equal(process.env.CONFIRM_PROJECT, project);
  assert.match(process.env.GITHUB_RUN_ID || '', /^[0-9]{6,20}$/);
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  const fixtures = JSON.parse(process.env.P0_STAGING_FIXTURES || '{}');
  const fixture = fixtures.roles?.athlete;
  const own = fixtures.ownAthlete;
  const password = process.env.P0_STAGING_PASSWORD;
  assert.equal(own, 'F4_STAGING_SHORTCUTS_1083_' + process.env.GITHUB_RUN_ID);
  assert.equal(fixture?.uid, own);
  assert.ok(/^(?:staging-[\w-]+|F[48]_STAGING_[A-Z0-9_]+)$/.test(fixture?.uid || ''));
  assert.ok(/^[^@\s]+@example\.(?:com|net|org|invalid)$/.test(fixture?.email || '') && password);
  step = 'confirm staging marker';
  const markerRes = await fetch(origin + '/staging-environment.json', { redirect: 'error' });
  assert.ok(markerRes.ok);
  const marker = await markerRes.json();
  assert.ok(marker.projectId === project && marker.environment === 'staging' && marker.syntheticDataOnly === true);

  const { chromium } = await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  let authKey = '';
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    const read = method === 'GET' || method === 'HEAD';
    if (url.origin === origin && read) {
      if (stagingOnly.has(url.pathname)) return route.continue();
      const path = resolve(candidate, '.' + (url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname));
      const type = types[extname(path)];
      if (!path.startsWith(candidate + sep) || !type) return route.abort();
      try {
        return await route.fulfill({ status: 200, contentType: type, body: await readFile(path) });
      } catch {
        return route.abort();
      }
    }
    if (url.origin === 'https://www.gstatic.com' && read) return route.continue();
    if (authKey && url.searchParams.get('key') === authKey && method === 'POST') {
      if (url.origin === 'https://identitytoolkit.googleapis.com' &&
          ['/v1/accounts:signInWithPassword', '/v1/accounts:lookup'].includes(url.pathname)) return route.continue();
      if (url.origin === 'https://securetoken.googleapis.com' && url.pathname === '/v1/token') return route.continue();
    }
    if (url.origin === 'https://firestore.googleapis.com') {
      if (url.pathname === '/google.firestore.v1.Firestore/Listen/channel' &&
          (read || method === 'POST') && url.searchParams.get('database') === db) return route.continue();
      if (read && url.pathname.startsWith('/v1/' + db + '/documents/')) return route.continue();
    }
    return route.abort();
  });
  const page = await context.newPage();
  step = 'verify staging Firebase before signing in';
  await page.goto(origin + '/staging-environment.json');
  assert.equal(new URL(page.url()).origin, origin);
  authKey = await page.evaluate(async project => {
    const runtime = await import('/assets/js/runtime-environment.js');
    const config = runtime.runtimeFirebaseConfig;
    if (runtime.runtimeEnvironment !== 'staging' || config?.projectId !== project ||
        config.authDomain !== project + '.firebaseapp.com') return null;
    const { auth } = await import('/assets/js/firebase-init.js');
    return auth.app.options.projectId === project ? auth.app.options.apiKey : null;
  }, project);
  assert.ok(authKey);
  step = 'verify existing synthetic account ownership';
  const signedIn = await page.evaluate(async ({ project, fixture, own, password, runId }) => {
    const { auth } = await import('/assets/js/firebase-init.js');
    const { signInWithEmailAndPassword } = await import('https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js');
    if (auth.app.options.projectId !== project) return false;
    const { user } = await signInWithEmailAndPassword(auth, fixture.email, password);
    const { claims } = await user.getIdTokenResult();
    if (user.uid !== fixture.uid || claims.aud !== project || claims.synthetic !== true || claims.shortcutsFixtureRun !== runId) return false;
    const { resolveSignedInSelfAthlete } = await import('/assets/js/athlete-dashboard-data.js');
    const resolved = await resolveSignedInSelfAthlete();
    return resolved.athleteId === own && Boolean(resolved.athlete);
  }, {project, fixture, own, password, runId: process.env.GITHUB_RUN_ID});
  assert.ok(signedIn);

  if (process.env.ATHLETE_SHORTCUTS_TEST_MODE === 'leaderboard') {
    step = 'signed-in Leaderboard diagnostic';
    const { diagnoseLeaderboard } = await import('./leaderboard-1083-diagnostic.mjs');
    await diagnoseLeaderboard(page, origin, own);
  } else {
    const home = origin + '/athletes/hub/full-hub.html';
    const shortcuts = [
      ['journeyProgress', '/athletes/profile/'], ['journeyArsenal', '/athletes/arsenal/'],
      ['journeyComms', '/communications/athlete/'], ['journeyLeaderboard', '/athletes/leaderboard/']
    ];
    step = 'four Home Base shortcuts';
    await page.goto(home);
    await page.locator('#journeyLeaderboard[href]').waitFor();
    assert.equal(await page.locator('.athlete-journey-grid a[href]').count(), 4);
    for (const [id, prefix] of shortcuts) {
      await page.goto(home);
      const link = page.locator('#' + id + '[href]');
      await link.waitFor();
      const dest = new URL(await link.getAttribute('href'), origin);
      assert.ok(dest.origin === origin && dest.pathname.startsWith(prefix));
      await Promise.all([
        page.waitForURL(u => u.origin === origin && u.pathname.startsWith(prefix)),
        link.click()
      ]);
    }
    console.log('PASS: four Home Base shortcuts');

    step = 'Skill Tree: await signed-in Home Base';
    await page.goto(home);
    await page.waitForURL(url => url.origin === origin &&
      url.pathname === '/athletes/hub/full-hub.html' && url.searchParams.get('id') === own);
    await page.locator('#journeyLeaderboard[href]').waitFor();
    console.log('CHECKPOINT: signed-in Home Base ready');

    // The staging-only informational banner can wrap over Menu. Keep it visible
    // while making it non-interactive in this browser test only.
    step = 'Skill Tree: verify visible staging banner in test browser';
    const stagingBanner = page.getByRole('status').filter({
      hasText: /^STAGING — synthetic data only — sandman-combat-staging$/,
    });
    await stagingBanner.waitFor();
    const bannerInterceptedMenu = await stagingBanner.evaluate(banner => {
      if (document.documentElement.dataset.sandmanEnvironment !== 'staging') throw new Error('Staging marker missing');
      const button = document.querySelector('.athlete-menu-button');
      const rect = button?.getBoundingClientRect();
      const hit = rect ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : null;
      banner.style.pointerEvents = 'none';
      return Boolean(hit && banner.contains(hit));
    });
    assert.ok(await stagingBanner.isVisible());
    console.log('CHECKPOINT: visible staging banner no longer intercepts taps; prior Menu overlap: ' + bannerInterceptedMenu);

    step = 'Skill Tree: open athlete drawer';
    const menu = page.locator('.athlete-menu-button');
    try {
      await menu.click();
      await page.locator('#athleteDrawer[aria-hidden="false"]').waitFor();
    } catch (error) {
      const state = await page.evaluate(() => {
        const buttons = document.querySelectorAll('.athlete-menu-button');
        if (!buttons.length) return 'Menu button missing';
        if (buttons.length !== 1) return 'multiple Menu buttons';
        const button = buttons[0];
        if (button.disabled || button.getAttribute('aria-disabled') === 'true') return 'Menu button disabled';
        const rect = button.getBoundingClientRect();
        if (!rect.width || !rect.height || getComputedStyle(button).visibility !== 'visible') return 'Menu button hidden';
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        if (hit && !button.contains(hit)) return 'Menu button covered by another element';
        return 'Menu button present but drawer did not open';
      }).catch(() => 'Menu state unavailable');
      console.error('DIAGNOSTIC: ' + state);
      throw error;
    }
    console.log('CHECKPOINT: athlete drawer opened');

    step = 'Skill Tree: locate assigned link in drawer';
    const tree = page.locator('#athleteDrawer a').filter({ hasText: /^(Skill Tree|Árbol de habilidades)$/ });
    await tree.waitFor();
    console.log('CHECKPOINT: assigned Skill Tree link visible');

    step = 'Skill Tree: validate and open assigned route';
    const treeUrl = new URL(await tree.getAttribute('href'), origin);
    assert.ok(treeUrl.origin === origin &&
      /^\/athletes\/arsenal\/combat\/p2l\/(wrestling|boxing|kickboxing)\/study\/skilltree\.html$/.test(treeUrl.pathname));
    await Promise.all([page.waitForURL(u => u.pathname === treeUrl.pathname), tree.click()]);
    console.log('CHECKPOINT: assigned Skill Tree route opened');

    step = 'Skill Tree: render current rank';
    try {
      await page.locator('.rank-tree.current-rank').waitFor();
    } catch (error) {
      // Report fixed labels only; never include page text, identifiers, or URLs.
      const state = await page.evaluate(() => {
        const root = document.getElementById('path2LegendSkillTree');
        const message = document.getElementById('skillTreeMessage');
        if (!root || !message) return 'page elements missing';
        if (!root.hidden) return 'tree visible without a current-rank marker';
        const status = message.textContent?.trim() ?? '';
        if (/^Loading skill tree/.test(status)) return 'still loading';
        if (/missing or insufficient permissions|permission.denied/i.test(status)) return 'permission error';
        if (/^Athlete not found/.test(status)) return 'athlete unavailable';
        if (/^Missing athlete id/.test(status)) return 'athlete ID absent from route';
        if (/^Skill tree curriculum/.test(status)) return 'curriculum load error';
        return 'tree did not render';
      }).catch(() => 'page state unavailable');
      console.error('DIAGNOSTIC: Skill Tree render state: ' + state);
      throw error;
    }
    console.log('CHECKPOINT: current rank rendered');

    step = 'Skill Tree: verify future ranks remain locked';
    const currentTier = Number((await page.locator('.rank-tree.current-rank').getAttribute('data-tier')).slice(1));
    const locked = page.locator('.rank-tree.locked-rank');
    assert.ok(await locked.count() > 0);
    for (const card of await locked.all()) {
      assert.ok(Number((await card.getAttribute('data-tier')).slice(1)) > currentTier);
      assert.equal(await card.locator('.simple-skill').count(), 0);
    }
    console.log('PASS: assigned Skill Tree shows current rank and withholds locked skill titles');

    step = 'Combat opens assigned preview and timer only starts on tap';
    await page.goto(origin + '/athletes/arsenal/');
    const combat = page.locator('#combat-card[href]');
    await combat.waitFor();
    const trainer = new URL(await combat.getAttribute('href'), origin);
    const discipline = treeUrl.pathname.split('/')[5];
    const trainerDiscipline = trainer.searchParams.get('discipline');
    assert.ok(trainer.origin === origin && trainer.pathname === '/athletes/shadow-trainer/');
    assert.equal(trainerDiscipline, discipline === 'kickboxing' ? 'muay-thai' : discipline);
    await Promise.all([page.waitForURL(u => u.pathname === trainer.pathname), combat.click()]);
    await page.locator('#sessionBrief').waitFor();
    const start = page.locator('#startBtn'), stop = page.locator('#stopBtn');
    assert.ok(await start.isEnabled());
    assert.ok(await stop.isDisabled());
    await start.click();
    await stop.waitFor();
    assert.ok(await stop.isEnabled());
    assert.ok(!(await page.locator('#sessionBrief').isVisible()));
    await stop.click();
    console.log('PASS: assigned Combat preview stays idle until Start Session');
  }
} catch {
  // Never print fixture details, URLs containing identifiers, or auth errors.
  console.error('STOP: ' + step);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
