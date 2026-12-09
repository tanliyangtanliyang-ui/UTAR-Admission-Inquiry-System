'use strict';
const { browserFile } = require('../config/frontend-assets');

const { once } = require('node:events');
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createApp } = require('../backend/app');

let server;
let base;
before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test('admission pages and allowlisted assets load with local content policy', async () => {
  for (const route of ['/module3/', '/module3/fees', '/module3/assets/styles.css', '/module3/assets/page.js', '/module3/assets/api.js']) {
    const response = await fetch(base + route);
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/);
    assert(response.headers.get('content-type'));
    await response.text();
  }
  const html = await (await fetch(base + '/module3/fees')).text();
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /Academic prototype/);
  assert.match(html, /data-m3-chat-host hidden/);
});

test('frontend allowlist withholds source, dependencies, private files and traversal paths', async () => {
  for (const resource of ['README.md', '.env', 'backend/config.js', 'database/local/credentials.json', 'database/evidence/test.pdf',
    'node_modules/express/package.json', 'assets/../README.md', 'assets/%2e%2e%2fREADME.md', 'assets/%2e%2e%5cREADME.md']) {
    const response = await fetch(base + '/module3/' + resource);
    assert.equal(response.status, 404, resource);
    assert.deepEqual(await response.json(), { error: { code: 'NOT_FOUND', message: 'The requested endpoint is unavailable.' } });
  }
  const response = await fetch(base + '/api/module3/programme-information?mode=official&studentCategory=Malaysian');
  const data = await response.json();
  assert.equal(data.mode, 'official');
  assert.equal(data.status, 'unavailable');
  assert.equal(data.information, null);
});

test('frontend API client forces official mode and propagates service and network failures', async t => {
  const source = await fs.readFile(browserFile('api.js'), 'utf8');
  const { createFinancialApi } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  let requested;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requested = new URL(url, base);
    assert.equal(options.cache, 'no-store');
    return Response.json({ mode: 'official', status: 'unavailable', information: null });
  });
  const client = createFinancialApi();
  assert.equal((await client.readOfficial('scholarships', { mode: 'simulation' })).status, 'unavailable');
  assert.equal(requested.searchParams.get('mode'), 'official');
  await assert.rejects(() => client.readOfficial('admin/sources'), /Unsupported/);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({ error: { message: 'Service unavailable' } }, { status: 503 }));
  await assert.rejects(() => client.readOfficial('scholarships'), /Service unavailable/);
  globalThis.fetch.mock.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(() => client.readOfficial('scholarships'), /Could not reach the financial service/);
});
