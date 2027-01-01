const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT_DIR + '/node_modules/playwright');
const { join } = require('node:path');

const oldWorker = readFileSync(process.argv[2]);
const newWorker = readFileSync(join(__dirname, '../../public/sw.js'));
let worker = oldWorker;
let header = 'old duplicate navigation';
const pagePath = '/communications/coach/hub.html';
const shellPath = '/coaches/_ui/coach-shell.js';
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/sw.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' });
    res.end(worker);
  } else if (path === shellPath) {
    res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'max-age=3600' });
    res.end('window.headerVersion=' + JSON.stringify(header) + ';');
  } else if (path === pagePath || path === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<html><script src="' + shellPath + '?v=2"></script></html>');
  } else {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('fixture');
  }
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + pagePath;
  const browser = await chromium.launch({ headless: true });
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      worker = oldWorker;
      header = 'old duplicate navigation';
      const context = await browser.newContext({ viewport });
      try {
        const page = await context.newPage();
        await page.goto(url);
        await page.evaluate(async () => {
          await navigator.serviceWorker.register('/sw.js');
          await navigator.serviceWorker.ready;
        });
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await page.reload();
        assert.equal(await page.evaluate(() => window.headerVersion), header);

        header = 'clean header';
        await page.reload();
        assert.equal(await page.evaluate(() => window.headerVersion), 'old duplicate navigation');

        worker = newWorker;
        await page.evaluate(async () => {
          const changed = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
          await (await navigator.serviceWorker.getRegistration()).update();
          await Promise.race([changed, new Promise((_, reject) => setTimeout(() => reject(new Error('Worker update timed out')), 15000))]);
        });
        await page.reload();
        assert.equal(await page.evaluate(() => window.headerVersion), 'clean header');
        await context.setOffline(true);
        await page.reload();
        assert.equal(await page.evaluate(() => window.headerVersion), 'clean header');
        console.log('PASS', viewport.width, 'stale shell reproduced, updated online, preserved offline');
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; }).finally(() => server.close());
