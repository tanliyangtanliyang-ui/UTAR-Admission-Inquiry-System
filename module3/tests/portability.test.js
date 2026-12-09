'use strict';
const { browserFile } = require('../config/frontend-assets');

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { createModule3Router, createApp } = require('../backend/app');
const { readConfig } = require('../backend/config');
const { createRuntime } = require('../backend/runtime');
const { createSharedAdministrator } = require('../backend/admin/auth');
const { projectModel } = require('../scripts/prepare-portable-model');
const fs = require('node:fs');
const path = require('node:path');

// Module-1 4f2d47eb: POST /api/chat carries {message}; its current router only
// returns an external module_handoff link. This isolated feasibility harness
// exercises our provider with that envelope; it does not execute teammate code.
function module1ProviderModule(name, cache = new Map()) {
  if (cache.has(name)) return cache.get(name);
  let code = fs.readFileSync(browserFile(name), 'utf8');
  code = code.replace(/from '(\.\/[^']+\.js)'/g, (_match, dependency) =>
    'from ' + JSON.stringify(module1ProviderModule(dependency.slice(2), cache)));
  const url = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
  cache.set(name, url);
  return url;
}
async function module1Harness(context, options) {
  const base = await serve(createApp(options), context);
  const original = globalThis.fetch;
  context.mock.method(globalThis, 'fetch', (url, init) => original(new URL(url, base), init));
  return import(module1ProviderModule('admission-provider.js'));
}
test('Module 1 message envelope preserves SE official unavailable results without ISE substitution', async context => {
  const { createAdmissionProvider } = await module1Harness(context);
  const body = { message: 'Malaysian Software Engineering fees' };
  const provider = createAdmissionProvider();
  const response = await provider.sendText(body.message);
  const record = response.messages.find(message => message.type === 'official');
  assert.equal(record.data.status, 'unavailable');
  assert.equal(record.data.mode, 'official');
  assert.equal(provider.snapshot().context.programmeId, 'utar-se-sungai-long');
  assert.equal(provider.snapshot().consent, false);
  assert(!response.messages.some(message => message.type === 'estimate'));
});
test('Module 1 message envelope needs server-owned conversation continuity for explicit consent', async context => {
  const { createAdmissionProvider } = await module1Harness(context);
  const provider = createAdmissionProvider();
  await provider.sendText({ message: 'ISE Malaysian UCCA3053 course fees' }.message);
  assert.equal(provider.snapshot().consent, false);
  const response = await provider.sendText({ message: 'yes' }.message);
  const estimate = response.messages.find(message => message.type === 'estimate');
  assert.equal(estimate.data.classification, 'synthetic_simulation');
  assert.equal(estimate.data.totals.educationalLiability, '1373.23');
  assert.equal(typeof estimate.data.totals.educationalLiability, 'string');
  const separateConversation = createAdmissionProvider();
  assert(!(await separateConversation.sendText('yes')).messages.some(message => message.type === 'estimate'));
  await provider.sendText('withdraw simulation');
  assert.equal(provider.snapshot().consent, false);
});
test('Module 1 follow-up category corrections retain the selected course and invalidate old consent', async context => {
  const { createAdmissionProvider } = await module1Harness(context);
  const provider = createAdmissionProvider();
  await provider.sendText('ISE Malaysian UCCA3053 course fees');
  await provider.sendText('Actually international');
  assert.equal(provider.snapshot().consent, false);
  const response = await provider.sendText('yes');
  const estimate = response.messages.find(message => message.type === 'estimate');
  assert.equal(estimate.data.studentCategory, 'international');
  assert.equal(estimate.data.totals.educationalLiability, '1635.73');
});
test('Module 1 format can carry fixture information but cannot promote its classification', async context => {
  const { createFixtureReader } = require('./fixtures/information');
  const { createAdmissionProvider } = await module1Harness(context, { officialReader: createFixtureReader() });
  const provider = createAdmissionProvider();
  const response = await provider.sendText({ message: 'Official Computer Science international fees' }.message);
  const information = response.messages.find(message => message.type === 'official' && message.resource === 'information/programme-fees');
  assert.equal(information.data.status, 'available');
  assert.equal(information.data.classification, 'engineering_test_fixture');
  assert.equal(information.data.records[0].data.amount, '22000.03');
  assert.equal(provider.snapshot().consent, false);
  assert(!response.messages.some(message => message.type === 'estimate'));
});

async function serve(app, context) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('portable projection keeps provenance identifiers and excludes retained artifact metadata', () => {
  const model = require('../data/simulation/ig-model.portable.json');
  assert.equal(model.modelVersion, 'ig-hybrid-v1');
  assert.equal(Object.keys(model.courses).length, 45);
  assert(model.references.sources.every(source => /^https:\/\//.test(source.url) && /^[0-9a-f]{64}$/.test(source.sha256)));
  assert.doesNotMatch(JSON.stringify(model), /"(?:file|locator)"\s*:/);
  assert(Object.values(model.courses).every(course => !Object.hasOwn(course.academicEvidence, 'sha256')));
  assert.deepEqual(projectModel(model), model);
});

test('official service remains independent of both simulation model variants', () => {
  const result = execFileSync(process.execPath, ['-e', `
    const { createFinancialService } = require(process.argv[1]);
    createFinancialService()({ mode: 'official', action: 'programme_information', programmeId: 'utar-ise-kampar', studentCategory: 'Malaysian' })
      .then(response => console.log(JSON.stringify({ status: response.status, loaded: Object.keys(require.cache)
        .some(key => ['ig-model.json', 'ig-model.portable.json', 'award-fixtures.js'].some(file => key.endsWith(file))) })));
  `, require.resolve('../backend/finance/service')], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result), { status: 'unavailable', loaded: false });
});

test('local defaults and team reader settings stay distinct and reject remote or test targets', () => {
  const local = readConfig({});
  assert.deepEqual([local.host, local.port, local.runtime, local.teamReader], ['127.0.0.1', 3000, 'local', null]);
  const vars = { MODULE3_RUNTIME: 'team', MODULE3_READER_DATABASE: 'team_finance', MODULE3_READER_USER: 'finance_reader', MODULE3_READER_PASSWORD: 'synthetic' };
  assert.equal(readConfig(vars).teamReader.database, 'team_finance');
  assert.throws(() => readConfig({ ...vars, MODULE3_READER_HOST: '203.0.113.10' }).teamReader, /restricted local non-test/);
  assert.throws(() => readConfig({ ...vars, MODULE3_READER_DATABASE: 'UTAR_MODULE3_TEST' }).teamReader, /restricted local non-test/);
  assert.throws(() => readConfig({ ...vars, MODULE3_READER_USER: 'root' }).teamReader, /restricted local non-test/);
  assert.throws(() => readConfig({ ...vars, MODULE3_READER_USER: 'm3_dev_owner' }).teamReader, /restricted local non-test/);
});

test('the unprovisioned team runtime serves simulation and returns safe official and admin responses', async context => {
  const runtime = createRuntime(readConfig({ MODULE3_RUNTIME: 'team' }));
  context.after(() => runtime.end());
  const base = `${await serve(createApp(runtime), context)}/api/module3`;
  assert.equal((await (await fetch(`${base}/health`)).json()).status, 'foundation');
  assert.equal((await (await fetch(`${base}/model?mode=simulation`)).json()).modelVersion, 'ig-hybrid-v1');
  const official = await fetch(`${base}/programme-information?mode=official&studentCategory=Malaysian`);
  assert.equal((await official.json()).status, 'unavailable');
  const login = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"password":"synthetic"}' });
  assert.equal(login.status, 503);
  assert.equal((await login.json()).error.code, 'ADMIN_LOGIN_DISABLED');
  assert.equal((await fetch(`${base}/admin/dashboard`)).status, 401);
});

test('a shared Express host mounts both namespaces with Module 3 validation and error responses', async context => {
  const host = express();
  host.get('/another-module', (_request, response) => response.json({ active: true }));
  host.use('/api/module3', createModule3Router());
  const base = await serve(host, context);
  assert.equal((await (await fetch(`${base}/another-module`)).json()).active, true);
  const estimate = await fetch(`${base}/api/module3/estimate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(estimate.status, 400);
  assert.equal((await estimate.json()).error.code, 'INVALID_JSON');
  const oversized = await fetch(`${base}/api/module3/programmes?mode=official&padding=${'a'.repeat(4100)}`);
  assert.equal(oversized.status, 413);
});

test('shared administrator identity maps only a verified subject to current server-side roles', async context => {
  const issuer = 'https://issuer.example.invalid';
  const subject = 'opaque-identity-8';
  const expected = `shared:team:${Buffer.from(subject).toString('base64url')}`;
  let identity;
  let lookedUp;
  const resolveAdministrator = createSharedAdministrator({ issuer, issuerKey: 'team', readVerifiedIdentity: async () => identity,
    actorForSubject: async key => {
      lookedUp = key;
      return key === expected ? { id: '42', displayName: 'Team test reviewer', roles: ['REVIEWER'] } : null;
    } });
  const base = `${await serve(createApp({ admin: { resolveAdministrator, repository: { dashboard: async () => ({ available: true }) } } }), context)}/api/module3/admin`;
  assert.equal((await fetch(`${base}/me`, { headers: { 'X-Actor': '42', 'X-Role': 'CURATOR' } })).status, 401);
  identity = { issuer: 'https://other.example.invalid', subject };
  assert.equal((await fetch(`${base}/me`)).status, 401);
  assert.equal(lookedUp, undefined);
  identity = { issuer, subject, actorId: '1', roles: ['CURATOR'] };
  assert.deepEqual(await (await fetch(`${base}/me`)).json(), { displayName: 'Team test reviewer', roles: ['REVIEWER'] });
  assert.equal(lookedUp, expected);
  assert.equal((await fetch(`${base}/sources/1/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/logout`, { method: 'POST' })).status, 409);
});
