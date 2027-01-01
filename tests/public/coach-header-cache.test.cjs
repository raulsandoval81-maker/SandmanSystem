const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');

const source = readFileSync(join(__dirname, '../../public/sw.js'), 'utf8');
const origin = 'https://sandmancombat.com';
const shell = origin + '/coaches/_ui/coach-shell.js';

function harness({ online = true, status = 200, cacheWriteFails = false } = {}) {
  const values = new Map();
  const calls = [];
  const handlers = {};
  const warnings = [];
  const key = req => typeof req === 'string' ? req : req.url;
  const caches = {
    match: async req => values.get(key(req))?.clone(),
    open: async name => ({
      put: async (req, res) => {
        if (cacheWriteFails) throw new Error('cache full');
        calls.push({ put: key(req), name });
        values.set(key(req), res.clone());
      }
    })
  };
  vm.runInNewContext(source, {
    URL, Response, caches,
    self: { location: { origin }, addEventListener: (type, fn) => handlers[type] = fn },
    console: { warn: (...args) => warnings.push(args) },
    fetch: async (req, opts) => {
      calls.push({ fetch: key(req), cache: opts?.cache });
      if (!online) throw new Error('offline');
      return new Response('fresh', { status });
    },
  });
  return {
    values, calls, warnings,
    run(url, { method = 'GET', destination = 'script', accept = '*/*' } = {}) {
      let response;
      handlers.fetch({
        request: { url, method, destination, headers: { get: () => accept } },
        respondWith: value => { response = value; }
      });
      return response;
    }
  };
}

test('all known Coach shell URL versions use fresh bytes and replace stale cached copies', async () => {
  const h = harness();
  for (const suffix of ['', '?v=1', '?v=2', '?v=3', '?v=4', '?v=5', '?v=coach-home-1', '?v=20261011-3']) {
    const url = shell + suffix;
    h.values.set(url, new Response('old duplicate navigation'));
    assert.equal(await (await h.run(url)).text(), 'fresh');
    assert.equal(await h.values.get(url).text(), 'fresh');
    assert.deepEqual(h.calls.slice(-2), [
      { fetch: url, cache: 'no-store' },
      { put: url, name: 'sandman-runtime-v1.0.4' }
    ]);
  }
});

test('offline retains the exact requested version', async () => {
  const h = harness({ online: false });
  h.values.set(shell + '?v=2', new Response('cached version 2'));
  h.values.set(shell + '?v=3', new Response('cached version 3'));
  assert.equal(await (await h.run(shell + '?v=2')).text(), 'cached version 2');
  assert.equal((await h.run(shell + '?v=4')).status, 504);
});

test('HTTP failure does not replace the last successful offline copy', async () => {
  const h = harness({ status: 503 });
  h.values.set(shell, new Response('last good copy'));
  assert.equal((await h.run(shell)).status, 503);
  assert.equal(await h.values.get(shell).text(), 'last good copy');
  assert.equal(h.calls.length, 1);
});

test('cache write failure still serves fresh online shell', async () => {
  const h = harness({ cacheWriteFails: true });
  assert.equal(await (await h.run(shell)).text(), 'fresh');
  assert.equal(h.warnings.length, 1);
});

test('unrelated scripts and cross-origin matching paths retain cache-first behavior', async () => {
  const h = harness();
  for (const url of [
    origin + '/coaches/_ui/coach-shell.css',
    origin + '/coaches/team/index.js',
    origin + '/coaches/_ui/coach-shell.js.map',
    'https://other.example/coaches/_ui/coach-shell.js'
  ]) {
    h.values.set(url, new Response('cached'));
    assert.equal(await (await h.run(url)).text(), 'cached');
  }
  assert.equal(h.calls.length, 0);
});

test('HTML remains network-first and PDFs remain uncached', async () => {
  const h = harness();
  const page = origin + '/coaches/team/';
  const pdf = origin + '/forms/example.pdf';
  h.values.set(page, new Response('cached HTML'));
  assert.equal(await (await h.run(page, { destination: 'document', accept: 'text/html' })).text(), 'fresh');
  assert.deepEqual(h.calls[0], { fetch: page, cache: 'no-store' });
  h.values.set(pdf, new Response('cached PDF'));
  assert.equal(await (await h.run(pdf)).text(), 'fresh');
  assert.deepEqual(h.calls.at(-1), { fetch: pdf, cache: undefined });
});

test('non-GET requests remain untouched', () => {
  const h = harness();
  assert.equal(h.run(shell, { method: 'POST' }), undefined);
  assert.equal(h.calls.length, 0);
});
