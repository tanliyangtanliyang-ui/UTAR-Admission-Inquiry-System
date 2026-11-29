'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { test } = require('node:test');
const express = require('express');
const { createModule3Router, createApp } = require('../src/app');
const { readConfig } = require('../src/config');
const { createRuntime } = require('../src/runtime');
const { createSharedAdministrator } = require('../src/admin/auth');
const { projectModel } = require('../scripts/prepare-portable-model');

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
  `, require.resolve('../src/finance/service')], { encoding: 'utf8' });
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
