'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createApp } = require('../src/app');
let base, server, clientModule, core, renderers, courses, plan;
const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
before(async () => {
  const folder = path.join(__dirname, '../public/module3');
  const coreSource = await fs.readFile(path.join(folder, 'financial-core.js'), 'utf8');
  core = await import(moduleUrl(coreSource));
  clientModule = await import(moduleUrl(await fs.readFile(path.join(folder, 'api.js'), 'utf8')));
  renderers = await import(moduleUrl((await fs.readFile(path.join(folder, 'renderers.js'), 'utf8')).replace("'./financial-core.js'", JSON.stringify(moduleUrl(coreSource)))));
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
  courses = (await read('courses')).courses;
  plan = await read('study-plan');
});
after(async () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
async function read(route) { return (await fetch(base + '/api/module3/' + route + '?mode=simulation')).json(); }
async function post(route, body, status = 200) {
  const response = await fetch(base + '/api/module3/' + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, mode: 'simulation' }) });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  return result;
}
function form(values = {}) {
  const result = new FormData();
  for (const [key, value] of Object.entries({ programmeId: 'utar-ise-kampar', scope: 'courses', courseCodes: ['UCCA3053'], ...values })) {
    for (const item of Array.isArray(value) ? value : [value]) result.append(key, item);
  }
  return result;
}
function request(values = {}, category = 'Malaysian') { return core.buildEstimate(form(values), courses, plan.electiveGroups, category); }
const facts = { qualification: 'STPM', gradeACount: 4, admitted: true, intakeId: 'simulation-cohort', applicationDate: '2026-11-28' };
function pathway(scope) {
  return { scope, courseCodes: [], ...Object.fromEntries(plan.electiveGroups.map(group => ['elective-' + group.id, group.defaultCourseCodes])) };
}

test('simulation reads and writes are blocked before choice and after withdrawal', async t => {
  let count = 0;
  t.mock.method(globalThis, 'fetch', async () => { count++; return Response.json({ mode: 'simulation', status: 'available', classification: 'synthetic_simulation', modelVersion: 'ig-hybrid-v1', courses: [] }); });
  const api = clientModule.createFinancialApi();
  await assert.rejects(() => api.readSimulation('courses'), { code: 'CONSENT_REQUIRED' });
  await assert.rejects(() => api.writeSimulation('estimate', {}), { code: 'CONSENT_REQUIRED' });
  assert.equal(count, 0);
  api.setSimulationConsent(true);
  await api.readSimulation('courses');
  api.setSimulationConsent(false);
  await assert.rejects(() => api.readSimulation('courses'), { code: 'CONSENT_REQUIRED' });
  assert.equal(count, 1);
});

test('request generations reject stale completions and consent aborts active requests', async t => {
  const slot = core.createRequestSlot();
  const first = slot.start();
  const second = slot.start();
  assert.equal(first.current(), false);
  assert.equal(first.signal.aborted, true);
  assert.equal(second.current(), true);
  slot.cancel();
  assert.equal(second.current(), false);
  t.mock.method(globalThis, 'fetch', (_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })));
  const api = clientModule.createFinancialApi();
  api.setSimulationConsent(true);
  const pending = api.readSimulation('courses');
  api.setSimulationConsent(false);
  await assert.rejects(pending, { name: 'AbortError' });
});

test('allowlists prohibit administrative paths, external bases and inconsistent operation modes', async () => {
  assert.throws(() => clientModule.createFinancialApi('https://example.test/api'), /same-origin/);
  const api = clientModule.createFinancialApi();
  api.setSimulationConsent(true);
  await assert.rejects(() => api.readSimulation('admin/sources'), /Unsupported/);
  await assert.rejects(() => api.writeSimulation('admin/login'), /Unsupported/);
  await assert.rejects(() => api.writeSimulation('estimate', { mode: 'official' }), /explicitly/);
});

test('malformed JSON, classification crossover and incomplete estimates fail safely', async t => {
  const api = clientModule.createFinancialApi();
  api.setSimulationConsent(true);
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>Error</html>'));
  await assert.rejects(() => api.readOfficial('scholarships'), /unreadable/);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({ mode: 'official', status: 'available', programmes: [] }));
  await assert.rejects(() => api.readSimulation('programmes'), /Unexpected/);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({ mode: 'simulation', status: 'estimated', classification: 'synthetic_simulation', modelVersion: 'ig-hybrid-v1', lines: [] }));
  await assert.rejects(() => api.writeSimulation('estimate', {}), /Incomplete estimate/);
});

test('request builder retains unknown scholarship facts and excludes irrelevant grades', () => {
  const values = new FormData();
  for (const key of ['qualification', 'gradeACount', 'cgpa', 'admitted', 'intakeId', 'applicationDate']) values.set(key, '');
  assert.deepEqual(core.buildFacts(values, 'utar-ise-kampar', 'Malaysian'), { programmeId: 'utar-ise-kampar', studentCategory: 'Malaysian' });
  values.set('qualification', 'STPM'); values.delete('gradeACount');
  assert(!Object.hasOwn(core.buildFacts(values, 'utar-ise-kampar', 'Malaysian'), 'gradeACount'));
  values.set('qualification', 'Foundation'); values.set('cgpa', '3.6500'); values.set('gradeACount', '4'); values.set('admitted', 'false');
  const parsed = core.buildFacts(values, 'utar-ise-kampar', 'international');
  assert.equal(parsed.cgpa, '3.6500');
  assert.equal(parsed.admitted, false);
  assert(!Object.hasOwn(parsed, 'gradeACount'));
});

test('course builder sends supported category and exact API estimate renders without arithmetic', async () => {
  const result = await post('estimate', request());
  assert.equal(result.totals.educationalLiability, '1373.23');
  assert.equal(core.money(result.totals.tuition), 'RM1,373.23');
  assert.equal(core.money(null), 'Unavailable');
});

test('trimester and programme builders preserve backend gross, tax and deposit results', async () => {
  const one = await post('estimate', request({ ...pathway('trimester'), term: '1', includePeriodCharges: 'on', includeDeposit: 'on', includeTax: 'on' }, 'international'));
  assert.equal(one.totals.educationalLiability, '17595.48');
  assert.equal(one.totals.refundableDeposit, '500.00');
  assert.equal(one.totals.cashRequired, '18095.48');
  const full = await post('estimate', request({ ...pathway('programme'), includePeriodCharges: 'on' }));
  assert.equal(full.totals.educationalLiability, '58450.08');
});

test('invalid courses, programme and elective selections are rejected', () => {
  assert.throws(() => request({ courseCodes: [] }), /Select at least/);
  assert.throws(() => request({ courseCodes: ['UNKNOWN'] }), /supported course/);
  assert.throws(() => request({ programmeId: 'computer-science' }), /outside/);
  assert.throws(() => request({ scope: 'programme' }), /Choose exactly/);
});

test('transfer and replacement builders use hypothetical approval and backend billing', async () => {
  const transferred = await post('estimate', request({ ...pathway('trimester'), term: '1', 'transfer-UCCD1004': '2' }));
  assert.equal(transferred.credits.chargeable, 10);
  assert.equal(transferred.totals.processing, '100.00');
  const replacement = await post('estimate', request({ courseCodes: ['UCCD2303'], 'replacement-UCCD2303': 'UCCD2323' }));
  assert.equal(replacement.lines[0].courseCode, 'UCCD2323');
  assert.equal(replacement.adjustments[0].exemptionDiscount, '0.00');
});

test('matching distinguishes satisfied, failed and missing conditions and unsupported intake', async () => {
  const query = { programmeId: 'utar-ise-kampar', studentCategory: 'Malaysian' };
  const satisfied = await post('scholarships/match', { ...query, facts });
  assert.equal(satisfied.matches.find(item => item.awardId === 'sim-merit').status, 'satisfied');
  const unknown = await post('scholarships/match', { ...query, facts: {} });
  assert.equal(unknown.matches[0].status, 'insufficient_information');
  const wrong = await post('scholarships/match', { ...query, facts: { ...facts, intakeId: 'unconfirmed-intake' } });
  assert.equal(wrong.matches[0].status, 'not_satisfied');
  const closed = await post('scholarships/match', { ...query, facts: { ...facts, applicationDate: '2027-01-01' } });
  assert.equal(closed.matches[0].status, 'not_satisfied');
});

test('integrated request preserves backend reduction, unknown benefit and stacking restrictions', async () => {
  const estimate = { ...request(), term: 1 };
  const result = await post('estimate', { ...estimate, scholarships: { facts } });
  assert.equal(result.totals.educationalLiability, '1373.23');
  assert.equal(result.scholarships.discount, '1000.00');
  assert.equal(result.scholarships.educationalLiability, '373.23');
  const unknown = await post('estimate', { ...estimate, scholarships: { facts, awardIds: ['sim-discretionary'] } });
  assert.equal(unknown.scholarships.discount, null);
  const prohibited = await post('estimate', { ...estimate, scholarships: { facts, awardIds: ['sim-merit', 'sim-fixed'] } });
  assert.equal(prohibited.scholarships.reason, 'stacking_not_authorized');
  const permitted = await post('estimate', { ...request({ ...pathway('trimester'), term: '1', includePeriodCharges: 'on' }), scholarships: { facts, awardIds: ['sim-tuition-partner', 'sim-resource-partner'] } });
  assert.equal(permitted.scholarships.discount, '649.29');
});

test('source URL and money formatting preserve exact strings and reject unsafe values', () => {
  assert.equal(core.safeSourceUrl('javascript:alert(1)'), null);
  assert.equal(core.safeSourceUrl('https://user:pass@example.test/'), null);
  assert.equal(core.safeSourceUrl('http://example.test/'), null);
  assert.equal(core.safeSourceUrl('https://study.utar.edu.my/'), 'https://study.utar.edu.my/');
  assert.equal(core.money('9007199254740993.01'), 'RM9,007,199,254,740,993.01');
});

class NodeView {
  constructor(tag = '', text = '') { this.tag = tag; this.value = text; this.children = []; this.dataset = {}; }
  set textContent(value) { this.value = String(value); this.children = []; }
  get textContent() { return this.value + this.children.map(child => typeof child === 'string' ? child : child.textContent).join(' '); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.value = ''; this.children = children; }
}
function fakeDocument(t) {
  const previous = globalThis.document;
  globalThis.document = { createElement: tag => new NodeView(tag) };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
}
test('result renderer displays exact gross and net, and separates refundable deposits', async t => {
  fakeDocument(t);
  const result = await post('estimate', { ...request({ ...pathway('programme'), includePeriodCharges: 'on', includeDeposit: 'on' }), scholarships: { facts } });
  const root = new NodeView();
  renderers.renderEstimate(root, result);
  assert.match(root.textContent, /RM58,450.08/);
  assert.match(root.textContent, /RM4,000.00/);
  assert.match(root.textContent, /RM54,450.08/);
  assert.match(root.textContent, /RM300.00/);
  assert.match(root.textContent, /RM54,750.08/);
});
test('source renderer separates collection from absent verification and never inserts HTML', t => {
  fakeDocument(t);
  const target = new NodeView();
  renderers.renderSources(target, [{ title: '<img src=x>', url: 'javascript:alert(1)', collectedAt: '2026-11-01T12:00:00Z' }]);
  assert.match(target.textContent, /Last checked: Unavailable/);
  assert.match(target.textContent, /Collected:/);
  assert.equal(target.children[0].children[0].tag, 'span');
});
