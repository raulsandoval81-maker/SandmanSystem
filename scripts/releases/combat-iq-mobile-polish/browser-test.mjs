import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.IQ_PLAYWRIGHT || 'playwright');
const root = resolve(process.argv[2] || '.', 'public');
const types = {html:'text/html', css:'text/css', js:'text/javascript', mjs:'text/javascript', json:'application/json'};
const server = createServer(async (req, res) => {
  try {
    let name = new URL(req.url, 'http://localhost').pathname;
    if (name.endsWith('/')) name += 'index.html';
    const file = resolve(root, '.' + name);
    if (!file.startsWith(root + sep)) throw Error('Outside public fixture');
    const content = await readFile(file);
    res.writeHead(200, {'Content-Type':types[name.split('.').pop()] || 'application/octet-stream'}).end(content);
  } catch {res.writeHead(404).end();}
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.IQ_CHROMIUM ? {executablePath:process.env.IQ_CHROMIUM} : {});
  const url = 'http://127.0.0.1:' + server.address().port + '/athletes/combat-iq/';
  for (const [width, tier, theme] of [[320,1,'day'],[390,1,'night'],[430,0,'day'],[1024,1,'day']]) {
    const page = await browser.newPage({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const headerColors = () => page.locator('.athlete-shell-header').evaluate(node => {
      const colors = getComputedStyle(node);
      return [colors.backgroundImage, colors.borderBottomColor,
        getComputedStyle(node.querySelector('.athlete-shell-brand span')).color];
    });
    await page.route('**/assets/js/athlete-dashboard-data.js', route => route.fulfill({
      contentType:'text/javascript',
      body:`export async function resolveSignedInSelfAthlete(){
        await new Promise(resolve => { window.__iqResolveProfile = resolve; });
        return ${JSON.stringify({athleteId:'F4_MOBILE_FIXTURE',
          athlete:{profileType:'teen',age:16,discipline:'boxing',tier}})};
      }`,
    }));
    await page.route('**/assets/js/athlete-nav.js', route => route.fulfill({
      contentType:'text/javascript',
      body:`document.documentElement.dataset.athleteTheme = '${theme}';
        document.body.classList.add('athlete-app');
        const header = document.createElement('header');
        header.className = 'athlete-shell-header';
        header.innerHTML = '<div class="athlete-shell-brand"><span>Combat · Strength · Honor</span></div>';
        document.body.prepend(header);`,
    }));
    await page.goto(url, {waitUntil:'commit'});
    await page.waitForFunction(() => typeof window.__iqResolveProfile === 'function');
    await page.locator('body.combat-iq-profile-pending .athlete-shell-header').waitFor();
    const initialHeader = await headerColors();
    assert.match(initialHeader[0], /rgb\(5, 5, 5\)/, 'No blue on the initial header');
    await page.evaluate(() => window.__iqResolveProfile());
    await page.locator('#modePicker').waitFor();
    assert.deepEqual(await headerColors(), initialHeader, 'Header palette does not change during Athlete authentication');
    const play = page.getByRole('button',{name:/Play Match Decisions/});
    assert.equal(await play.count(), tier);
    if (!tier) {
      assert.equal(await page.locator('[data-mode="rules-challenge"]').isVisible(),false);
      assert.equal(await page.getByText('Opens with rank promotion').count(),4);
    } else {
      if (width<700) assert.ok((await play.boundingBox()).width > width - 80);
      assert.ok((await play.boundingBox()).height >= 60);
      await play.click();
      const panel = page.locator('.combat-iq-match');
      await panel.getByRole('heading',{name:'IQ 1 · Match Decisions'}).waitFor();
      const title = await panel.getByRole('heading').boundingBox();
      const header = await page.locator('header').boundingBox();
      assert.ok(title.y >= header.y + header.height, 'Heading clear of fixed header');
      const size = await panel.evaluate(node => node.clientWidth - parseFloat(getComputedStyle(node).paddingLeft) - parseFloat(getComputedStyle(node).paddingRight));
      for (const control of [panel.getByLabel('Difficulty'),panel.getByRole('button',{name:/Classic/}),
        panel.getByRole('button',{name:'Qualifying Round'}),panel.getByRole('button',{name:'Back to Foundations'})]) {
        const box = await control.boundingBox();
        assert.ok(box.height>=52);
        if (width<700) assert.ok(Math.abs(box.width-size)<=1);
      }
      await panel.getByRole('button',{name:'Qualifying Round'}).click();
      await panel.getByText(/85 out of 100 across 20/).waitFor();
      await panel.getByRole('button',{name:'Back',exact:true}).click();
      await panel.getByRole('button',{name:/Classic/}).click();
      await panel.getByRole('heading',{name:'Scenario 1 of 5'}).waitFor();
      const answer=panel.locator('.combat-iq-choice').first();
      assert.ok((await answer.boundingBox()).height>=52);
      await answer.click();
      await panel.getByRole('button',{name:'Next scenario'}).click();
      await panel.getByRole('heading',{name:'Scenario 2 of 5'}).waitFor();
      await panel.getByRole('button',{name:'Leave round'}).click();
      await panel.getByRole('button',{name:'Back to Foundations'}).click();
      assert.equal(await play.evaluate(e => document.activeElement === e),true);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS: viewport '+width+', rank '+tier+', '+theme+' theme');
  }
  console.log('PASS_COMBAT_IQ_MOBILE_POLISH_BROWSER');
} finally {
  await browser?.close();
  server.close();
}
