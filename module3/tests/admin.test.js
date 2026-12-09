'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { Readable } = require('node:stream');
const { createApp } = require('../backend/app');
const { createAuthenticator, hashPassword } = require('../backend/admin/auth');
const { verifyObservation } = require('../backend/admin/evidence');
const { createSourceVerifier, safeDestination } = require('../backend/admin/source-verification');
const { createOfficialRepository } = require('../backend/official/repository');
const { bytesHash, hashValue, normalizeEvidence } = require('../scripts/controlled-import-batch');

const password = 'Synthetic test login passphrase';
const salt = Buffer.alloc(32, 7);
const curator = { id: '51', displayName: 'Test curator', roles: ['CURATOR'] };
let verifier;
let server;
let base;
let currentActor = curator;
let clock = 10000;

const observation = { id: '1', observationKey: 'observed:example', kind: 'indicative_fee', title: 'Example',
  expectedEvidence: 1, observedAt: '2026-03-18 12:10:00.000000', recordedAt: '2026-03-18 12:10:01.000000',
  effectiveFrom: null, effectiveTo: null, offeringId: null, intakeId: null, categoryId: null,
  payload: { data: { classification: 'official_observation', observation: { amount: '12.3400', intake: null, local_file: 'C:\\Users\\private.pdf' },
    limitations: ['Example test only'], reviewContext: [] }, kind: 'indicative_fee', observedAt: '2026-03-18T12:10:00.000Z',
  effectiveFrom: null, effectiveTo: null, offeringId: null, intakeId: null, categoryId: null } };
observation.payloadHash = hashValue(observation.payload);
const proof = Buffer.from('Synthetic form contents');
const [entry] = normalizeEvidence([{ snapshotKey: null, privateArtifactKey: 'course-form:SYNTH_01', sha256: bytesHash(proof),
  fieldPaths: ['$.data.observation.amount'], locator: 'p. 1' }]);
observation.evidenceHash = hashValue([entry]);
const link = { position: 1, evidenceKey: entry.key, snapshotId: null, privateArtifactKey: entry.privateArtifactKey,
  sha256: entry.sha256, fieldPaths: entry.fieldPaths, locator: entry.locator };

before(async () => {
  verifier = (await hashPassword(password, salt)).toString('hex');
  const repository = { dashboard: async () => ({ ok: true }), source: async id => ({ id }), observation: async () => observation,
    observations: async options => ({ items: [observation], nextOffset: options.offset + options.limit }), evidence: async () => [link] };
  const auth = authenticator({ actorForSubject: async () => currentActor, now: () => clock, sessionMs: 1000 });
  server = createApp({ admin: { auth, repository, readArtifact: () => proof } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api/module3/admin`;
});

after(async () => { if (server?.listening) await new Promise(resolve => server.close(resolve)); });

function authenticator(settings) {
  return createAuthenticator({ credential: { subject: 'synthetic:curator', actorId: curator.id, salt: salt.toString('hex'), verifier },
    actorForSubject: async () => curator, ...settings });
}

function request(route, token, body) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${base}${route}`, { headers, method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
}

async function login() {
  currentActor = curator;
  const response = await request('/login', null, { password });
  assert.equal(response.status, 200);
  return (await response.json()).token;
}

test('requires authenticated bearer access even with browser-supplied role headers', async () => {
  const response = await fetch(`${base}/dashboard`, { headers: { 'X-Role': 'CURATOR', 'X-Actor': '51', Cookie: 'session=test' } });
  assert.equal(response.status, 401);
});

test('valid login yields a bounded session and the server-derived identity', async () => {
  const response = await request('/login', null, { password });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
  const { token, expiresAt } = await response.json();
  assert.equal(Date.parse(expiresAt), clock + 1000);
  assert.deepEqual(await (await request('/me', token)).json(), { displayName: curator.displayName, roles: curator.roles });
});

test('rejects a verified password when the server identity binding differs', async () => {
  const auth = authenticator({ actorForSubject: async () => ({ ...curator, id: '99' }) });
  assert.equal(await auth.login(password), null);
});

test('applies fresh database roles and rejects an unauthorized role', async () => {
  const token = await login();
  currentActor = { ...curator, roles: ['REVIEWER'] };
  assert.equal((await request('/sources/1/verify', token, {})).status, 403);
  assert.equal((await request('/governance/versions/1/publish', token, { reason: 'Test' })).status, 403);
});

test('actor claims and arbitrary verification URLs fail strict request validation', async () => {
  assert.equal((await request('/login', null, { password, actorId: '1' })).status, 400);
  const token = await login();
  assert.equal((await request('/sources/1/verify', token, { url: 'https://study.utar.edu.my/' })).status, 400);
});

test('expires sessions and invalidates them on logout', async () => {
  let token = await login();
  clock += 1000;
  assert.equal((await request('/dashboard', token)).status, 401);
  token = await login();
  assert.equal((await request('/logout', token, {})).status, 204);
  assert.equal((await request('/dashboard', token)).status, 401);
});

test('bounds failed login attempts in the configured window', async () => {
  let now = 10000;
  const auth = authenticator({ now: () => now, maxAttempts: 2, attemptWindowMs: 1000 });
  assert.equal(await auth.login('wrong'), null);
  assert.equal(await auth.login('wrong'), null);
  assert.deepEqual(await auth.login(password), { limited: true });
  now += 1001;
  assert.ok((await auth.login(password)).token);
});

test('admin observation routes preserve decimal strings and nulls while omitting private paths', async () => {
  const token = await login();
  const body = await (await request('/observations/1', token)).json();
  assert.deepEqual(body.facts, { amount: '12.3400', intake: null });
  const evidence = await (await request('/observations/1/evidence', token)).json();
  assert.equal(evidence.items[0].type, 'private_course_form');
  assert.equal(Object.hasOwn(evidence.items[0], 'privateArtifactKey'), false);
  assert.equal((await request('/observations?limit=501', token)).status, 400);
  assert.equal((await request('/observations?category=toString', token)).status, 400);
});

test('reports integrity without implying readiness for publication', async () => {
  const token = await login();
  const report = await (await request('/observations/1/readiness', token)).json();
  assert.deepEqual(report.integrity, { complete: true, expectedLinks: 1, actualLinks: 1, issues: [] });
  assert.equal(report.readiness.promotable, false);
});

test('write endpoints cannot mutate an ordinary administrator runtime', async () => {
  const token = await login();
  const response = await request('/governance/versions/1/submit', token, { reason: 'Test' });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'GOVERNANCE_READ_ONLY');
});

test('incomplete and tampered observation evidence fails closed', async () => {
  const missing = await verifyObservation(observation, [], () => proof);
  assert(missing.issues.includes('evidence_count_mismatch'));
  const altered = await verifyObservation({ ...observation, payloadHash: '0'.repeat(64) },
    [{ ...link, fieldPaths: ['$.data.observation.unknown'], position: 2 }], () => Buffer.from('wrong'));
  for (const issue of ['payload_mismatch','field_path_mismatch','evidence_order_mismatch','retained_bytes_mismatch','evidence_identifier_mismatch','evidence_digest_mismatch']) {
    assert(altered.issues.includes(issue), issue);
  }
});

const content = Buffer.from('<html>Mock official source</html>');
const url = 'https://study.utar.edu.my/test';
function mockResponse(statusCode, headers = {}, bytes = content) {
  return Object.assign(Readable.from([bytes]), { statusCode, headers });
}

function verifierFor(transport, options = {}) {
  return createSourceVerifier({ repository: { source: async id => id === '1' ? { id, url, latestHash: options.latestHash } : null },
    resolve: async () => [{ address: '8.8.8.8', family: 4 }], transport, ...options });
}

test('source retrieval requires a registered identifier', async () => {
  const verify = verifierFor(() => assert.fail('Must not fetch'));
  assert.equal(await verify(url), null);
});

test('pins the checked address and distinguishes unchanged, changed and first retrieval', async () => {
  for (const [latestHash, outcome] of [[bytesHash(content), 'unchanged'], ['0'.repeat(64), 'changed'], [null, 'retrieved']]) {
    const verify = verifierFor(async (destination, lookup) => {
      assert.equal(destination.href, url);
      assert.deepEqual(lookup, { address: '8.8.8.8', family: 4 });
      return mockResponse(200, { 'content-type': 'text/html; charset=UTF-8' });
    }, { latestHash });
    const { result } = await verify('1');
    assert.equal(result.outcome, outcome);
    assert.equal(result.contentSha256, bytesHash(content));
    assert.equal(result.accessible, true);
    assert.equal(result.finalUrl, url);
    assert(Number.isFinite(Date.parse(result.checkedAt)));
  }
});

test('distinguishes permanent broken links from transient HTTP failures', async () => {
  for (const [status, accessible, outcome] of [[404, false, 'broken'], [410, false, 'broken'], [503, null, 'uncertain']]) {
    const { result } = await verifierFor(async () => mockResponse(status))('1');
    assert.deepEqual([result.httpStatus, result.accessible, result.outcome], [status, accessible, outcome]);
  }
});

test('checks and reports a trusted redirect, with a fresh DNS check on the redirected host', async () => {
  const resolved = [];
  const verify = verifierFor(async destination => destination.hostname === 'study.utar.edu.my'
    ? mockResponse(302, { location: 'https://dsfa.utar.edu.my/test' }) : mockResponse(200, { 'content-type': 'text/html' }),
  { resolve: async host => { resolved.push(host); return [{ address: '8.8.8.8', family: 4 }]; } });
  const { result } = await verify('1');
  assert.deepEqual(resolved, ['study.utar.edu.my','dsfa.utar.edu.my']);
  assert.equal(result.redirectCount, 1);
  assert.equal(result.finalUrl, 'https://dsfa.utar.edu.my/test');
});

test('rejects downgrade, off-list redirect and redirect exhaustion', async () => {
  for (const location of ['http://study.utar.edu.my/', 'https://utar.edu.my.invalid/']) {
    let calls = 0;
    const { result } = await verifierFor(async () => { calls++; return mockResponse(302, { location }); })('1');
    assert.equal(result.outcome, 'unsafe_destination');
    assert.equal(calls, 1);
  }
  const { result } = await verifierFor(async () => mockResponse(302, { location: '/redirect-loop' }), { maxRedirects: 1 })('1');
  assert.equal(result.outcome, 'redirect_limit_or_missing_location');
});

test('blocks private, local, reserved and mapped addresses and mixed DNS answers', async () => {
  for (const address of ['127.0.0.1','10.0.0.2','100.64.0.10','169.254.169.254','192.168.0.1','::1','fe80::3','::ffff:127.0.0.1','fd00::1','2001:db8::1']) {
    assert.equal(safeDestination(address), false, address);
  }
  assert.equal(safeDestination('2606:4700::1111'), true);
  const { result } = await verifierFor(() => assert.fail('Must not connect'), {
    resolve: async () => [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]
  })('1');
  assert.equal(result.outcome, 'unsafe_destination');
});

test('bounds DNS and response time', async () => {
  const lingering = new Promise(() => {});
  const keepAlive = setTimeout(() => {}, 250);
  try {
    const a = await verifierFor(() => assert.fail('Must not connect'), { resolve: () => lingering, deadlineMs: 15 })('1');
    const b = await verifierFor(() => lingering, { deadlineMs: 15 })('1');
    assert.equal(a.result.outcome, 'timeout');
    assert.equal(b.result.outcome, 'timeout');
  } finally { clearTimeout(keepAlive); }
});

test('rejects oversized streamed and declared responses and unsupported media', async () => {
  for (const [headers, outcome] of [[{ 'content-type': 'text/html', 'content-length': '999' }, 'oversized'],
    [{ 'content-type': 'text/html' }, 'oversized'], [{ 'content-type': 'application/zip' }, 'unsupported_content']]) {
    const verification = await verifierFor(async () => mockResponse(200, headers), { byteLimit: 8 })('1');
    assert.equal(verification.result.outcome, outcome);
    assert.equal(verification.result.contentSha256, null);
  }
});

test('trusted reader uses student views and rejects missing scope without querying', async () => {
  const reader = createOfficialRepository({ execute: async (sql, args) => {
    assert.match(sql, /v_student_fee_schedules/);
    assert.match(sql, /v_student_sources/);
    assert.doesNotMatch(sql, /official_observation/);
    assert.deepEqual(args, ['programme', 'KAMPAR', 'intake', 'malaysian']);
    return [[{ versionId: '1' }]];
  } });
  assert.deepEqual(await reader.readPublishedFeeSchedules({ programmeKey: 'programme' }), []);
  assert.deepEqual(await reader.readPublishedFeeSchedules({ programmeKey: 'programme', campusCode: 'KAMPAR', intakeCode: 'intake', categoryCode: 'malaysian' }), [{ versionId: '1' }]);
  assert.equal(await reader.readPublishedProgrammeObservation(), null);
});
