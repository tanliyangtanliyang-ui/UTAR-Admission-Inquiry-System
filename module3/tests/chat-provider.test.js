'use strict';
const { browserFile } = require('../config/frontend-assets');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createApp } = require('../backend/app');
const url = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
let createSimulatedProvider, interpret, createFinancialApi, server, base, renderers;
before(async () => {

  const core = url(await fs.readFile(browserFile('financial-core.js'), 'utf8'));
  const client = url(await fs.readFile(browserFile('api.js'), 'utf8'));
  const grammar = url(await fs.readFile(browserFile('chat-interpret.js'), 'utf8'));
  ({ interpret } = await import(grammar));
  ({ createFinancialApi } = await import(client));
  const provider = (await fs.readFile(browserFile('chat-provider.js'), 'utf8')).replace("'./api.js'", JSON.stringify(client)).replace("'./financial-core.js'", JSON.stringify(core)).replace("'./chat-interpret.js'", JSON.stringify(grammar));
  ({ createSimulatedProvider } = await import(url(provider)));
  renderers = await import(url((await fs.readFile(browserFile('renderers.js'), 'utf8')).replace("'./financial-core.js'", JSON.stringify(core)).replace("'./reference-core.js'", JSON.stringify('data:text/javascript;base64,' + Buffer.from(await fs.readFile(browserFile('reference-core.js'), 'utf8')).toString('base64')))));
  server = createApp().listen(0, '127.0.0.1'); await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => new Promise(resolve => server.close(resolve)));
function setup(t) {
  const original = globalThis.fetch;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (resource, options) => {
    calls.push({ url: resource, body: options.body && JSON.parse(options.body) });
    return original(new URL(resource, base), options);
  });
  return { p: createSimulatedProvider(), calls };
}
const fullQuestion = 'What are the full programme tuition fees for IG?';
async function offered(p, question = fullQuestion, category = 'Malaysian') {
  await p.sendText(question);
  return p.sendText(category);
}
async function accepted(p, question = fullQuestion, category = 'Malaysian') {
  const offer = await offered(p, question, category);
  assert(offer.messages.some(message => message.actions?.some(item => item.type === 'accept')));
  return p.sendText('yes');
}
const resultOf = (response, type) => response.messages.find(message => message.type === type)?.data;
const content = response => JSON.stringify(response.messages);
const facts = { qualification: 'STPM', gradeACount: 4, intakeId: 'simulation-cohort', admitted: true, applicationDate: '2026-11-28' };
test('provider contract starts without requests and exposes no invented confidence', t => {
  const { p, calls } = setup(t);
  for (const method of ['start', 'sendText', 'act', 'reset', 'cancel', 'snapshot']) assert.equal(typeof p[method], 'function');
  assert.match(content(p.start()), /rule-based academic prototype/);
  assert.equal(calls.filter(call=>!call.url.endsWith('/capabilities')).length, 0);
  assert.equal(p.snapshot().consent, false);
  assert(!('confidence' in interpret(fullQuestion)));
});
test('phrase variations recognize IG, ISE, full name, courses, qualifications and exact CGPA', () => {
  for (const alias of ['IG', 'ISE', 'Information Systems Engineering']) assert.equal(interpret('fees for ' + alias).entities.programmeId, 'utar-ise-kampar');
  const parsed = interpret('International ISE UCCA3053 trimester 2 Foundation CGPA 3.6500');
  assert.equal(parsed.entities.studentCategory, 'international');
  assert.deepEqual(parsed.entities.courseCodes, ['UCCA3053']);
  assert.equal(parsed.entities.term, 2);
  assert.equal(parsed.facts.cgpa, '3.6500');
  assert.equal(interpret('STPM 4 As').facts.gradeACount, 4);
  assert.equal(interpret('Course exemptions').inquiry, 'advanced');
  assert.equal(interpret('Show sources').inquiry, 'sources');
});
test('free-text tuition inquiry clarifies programme, category and scope instead of guessing', async t => {
  const { p, calls } = setup(t);
  assert.match(content(await p.sendText('How much are tuition fees?')), /Which programme/);
  assert.match(content(await p.sendText('ISE')), /Malaysian or international/);
  assert.match(content(await p.sendText('Malaysian')), /selected courses/);
  assert.equal(calls.filter(call=>!call.url.endsWith('/capabilities')).length, 0);
  const offer = await p.act({ type: 'set', field: 'scope', value: 'programme' });
  assert.equal(resultOf(offer, 'official').status, 'unavailable');
  assert(calls.every(call => call.url.includes('mode=official') || call.url.endsWith('/capabilities')));
});
test('valid pending offer acceptance produces exact backend programme data and synthetic labels', async t => {
  const { p, calls } = setup(t);
  await offered(p);
  assert(calls.every(call => !call.url.includes('mode=simulation')));
  const response = await p.sendText('yes please');
  const result = resultOf(response, 'estimate');
  assert.equal(result.classification, 'synthetic_simulation');
  assert.equal(result.totals.educationalLiability, '58450.08');
  assert.equal(result.totals.refundableDeposit, '300.00');
  assert.equal(result.totals.cashRequired, '58750.08');
  assert.equal(calls.filter(call => call.url.includes('mode=simulation')).length, 5);
  assert.equal(calls.at(-1).body.mode, 'simulation');
});
test('international course journey recognizes code and retains exact API monetary strings', async t => {
  const { p, calls } = setup(t);
  const response = await accepted(p, 'Estimate ISE UCCA3053 tuition fees', 'international');
  const data = resultOf(response, 'estimate');
  assert.equal(data.studentCategory, 'international');
  assert.equal(data.scope, 'courses');
  assert.equal(data.lines[0].courseCode, 'UCCA3053');
  assert.equal(data.totals.refundableDeposit, '0.00');
  const request = calls.at(-1).body;
  const actual = await (await fetch(base + '/api/module3/estimate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) })).json();
  assert.deepEqual(data, actual);
});
test('trimester journey discovers the representative pathway and uses its real backend contract', async t => {
  const { p, calls } = setup(t);
  const data = resultOf(await accepted(p, 'ISE trimester 1 fees'), 'estimate');
  assert.equal(data.scope, 'trimester');
  assert.equal(calls.at(-1).body.term, 1);
  assert(data.lines.every(line => line.term === 1));
  assert.match(content({ messages: [{ text: data.assumptions['A-PLAN'] }] }), /./);
  assert(calls.some(call => call.url.includes('/study-plan?')));
});
test('unsupported programmes, campus and real intake are not silently mapped', async t => {
  const { p, calls } = setup(t);
  assert.match(content(await p.sendText('Fees for computer science')), /no enabled simulation/);
  assert.equal(p.snapshot().context.programmeId, undefined);
  assert.match(content(await p.sendText('ISE Sungai Long fees')), /no enabled simulation/);
  assert.match(content(await p.sendText('ISE intake January 2026')), /no genuine intake field/);
  assert.equal(calls.filter(call=>!call.url.endsWith('/capabilities')).length, 0);
});
test('unrelated yes cannot authorize simulation and a rejected offer stays official', async t => {
  const { p, calls } = setup(t);
  assert.match(content(await p.sendText('yes')), /no current simulation offer/);
  await offered(p);
  await p.sendText('no thanks');
  await p.sendText('yes');
  assert.equal(p.snapshot().consent, false);
  assert(calls.every(call => call.url.includes('mode=official') || call.url.endsWith('/capabilities')));
});
test('changed scenario, unrelated turn and stale structured accept invalidate pending offers', async t => {
  const { p } = setup(t);
  await offered(p);
  const id = p.snapshot().pendingOffer.id;
  await p.sendText('international');
  const response = await p.act({ type: 'accept', offerId: id });
  assert.match(content(response), /no current simulation offer/);
  assert.equal(p.snapshot().consent, false);
  await p.sendText('How is the weather?');
  await p.sendText('yes');
  assert.equal(p.snapshot().consent, false);
});
test('material correction clears dependent results, revokes consent and rechecks official mode', async t => {
  const { p } = setup(t);
  await accepted(p);
  const response = await p.sendText('Actually I am international');
  assert.equal(response.clearSynthetic, true);
  assert.equal(p.snapshot().consent, false);
  assert.equal(p.snapshot().lastResult, null);
  assert.equal(resultOf(response, 'official').mode, 'official');
  assert.equal(p.snapshot().context.studentCategory, 'international');
});
test('context reuse supports integrated net cost and backend-permitted reduction', async t => {
  const { p, calls } = setup(t);
  await accepted(p);
  const prompt = await p.sendText('What is my net cost after scholarship?');
  assert(prompt.messages.some(message => message.type === 'facts'));
  const response = await p.act({ type: 'facts', facts });
  const data = resultOf(response, 'estimate');
  assert.equal(calls.at(-1).body.scope, 'programme');
  assert(calls.some(call => call.url.includes('/scholarships?') && call.url.includes('mode=official')));
  assert.deepEqual(calls.at(-1).body.scholarships.facts, { ...facts, programmeId: 'utar-ise-kampar', studentCategory: 'Malaysian' });
  assert.equal(data.scholarships.discount, '4000.00');
  assert.equal(data.scholarships.educationalLiability, '54450.08');
  assert.equal(data.scholarships.cashRequired, '54750.08');
  assert.equal(data.totals.refundableDeposit, '300.00');
});
test('scholarship discovery and deadlines return only the API fictional catalogue after consent', async t => {
  const { p, calls } = setup(t);
  const response = await accepted(p, 'Which scholarships are available for ISE?');
  assert.equal(resultOf(response, 'catalogue').awards[0].classification, 'fictional_award');
  assert.match(content(response), /fictional/);
  const deadlines = await p.sendText('What are scholarship deadlines?');
  assert.match(content(deadlines), /not genuine scholarship deadlines/);
  assert(resultOf(deadlines, 'catalogue').awards.every(award => award.conditions.length));
  assert(calls.every(call => !call.url.includes('/admin')));
});
test('matching with unknown facts preserves insufficient information and qualification facts', async t => {
  const { p } = setup(t);
  await accepted(p, 'Match my ISE scholarship eligibility');
  const response = await p.act({ type: 'facts', facts: { qualification: 'STPM' } });
  const data = resultOf(response, 'matches');
  assert(data.matches.some(match => match.status === 'insufficient_information'));
  assert.equal(p.snapshot().facts.gradeACount, undefined);
  assert.equal(p.snapshot().facts.intakeId, undefined);
  const full = await p.act({ type: 'facts', facts });
  assert(resultOf(full, 'matches').matches.some(match => match.status === 'satisfied'));
});
test('unknown benefits remain null and non-stackable awards follow backend restrictions', async t => {
  const { p } = setup(t);
  await accepted(p);
  await p.sendText('Net cost');
  await p.act({ type: 'facts', facts });
  await p.sendText('Apply sim-discretionary');
  let data = resultOf(await p.sendText('yes'), 'estimate');
  assert.equal(data.scholarships.discount, null);
  assert.equal(data.scholarships.educationalLiability, null);
  // Selecting an award changes material request context and requires a fresh offer.
  await p.sendText('Apply sim-merit and sim-fixed');
  data = resultOf(await p.sendText('yes'), 'estimate');
  assert.equal(data.scholarships.discount, null);
  assert.equal(data.scholarships.educationalLiability, null);
});
test('course net journey requires modelled term before applying duration-based benefits', async t => {
  const { p } = setup(t);
  await accepted(p, 'ISE UCCA3053 fee');
  const response = await p.sendText('Calculate net cost');
  assert.match(content(response), /benefits need a trimester/);
  assert.equal(p.snapshot().context.term, undefined);
});

test('advanced scenarios clarify study details without redirecting or granting consent', async t => {
  const { p, calls } = setup(t);

  const response = await p.sendText(
    'I have a credit transfer and course exemption'
  );

  assert(
    !response.messages.some(
      message => message.type === 'handoff'
    )
  );

  assert.match(content(response), /Which programme/);

  assert.equal(p.snapshot().consent, false);
  assert.equal(calls.filter(call=>!call.url.endsWith('/capabilities')).length, 0);
});

test('financial assistance always uses official availability without synthetic funding', async t => {
  const { p, calls } = setup(t);
  const response = await p.sendText('Can I use PTPTN financial assistance?');
  assert.equal(resultOf(response, 'official').status, 'unavailable');
  assert(calls.every(call => call.url.includes('/financial-assistance?') && call.url.includes('mode=official')));
  assert.equal(p.snapshot().pendingOffer, null);
});
test('sources preserve actual collection dates and absent verification', async t => {
  const { p } = setup(t);
  await accepted(p);
  const response = await p.sendText('Show sources');
  const data = resultOf(response, 'sources');
  assert(data.referenceSources.length);
  assert(data.referenceSources.every(source => source.url.startsWith('https://') && source.collectedAt && !source.checkedAt));
  assert(!JSON.stringify(data).includes('database/local'));
});
test('withdrawal clears state and prevents an obsolete offer from authorizing simulation', async t => {
  const { p } = setup(t);
  await accepted(p);
  const response = await p.sendText('Withdraw simulation consent');
  assert.equal(response.clearSynthetic, true);
  assert.equal(p.snapshot().lastResult, null);
  assert.equal(p.snapshot().consent, false);
  assert.equal(p.snapshot().pendingOffer, null);
  await p.sendText('yes');
  assert.equal(p.snapshot().consent, false);
});
test('reset clears qualifications, consent and study context; instances stay isolated', async t => {
  const { p } = setup(t);
  const second = createSimulatedProvider();
  await accepted(p);
  await p.sendText('STPM 4 As');
  assert.equal(second.snapshot().consent, false);
  assert.deepEqual(second.snapshot().context, {});
  assert.equal(p.reset().reset, true);
  assert.deepEqual(p.snapshot().context, {});
  assert.deepEqual(p.snapshot().facts, {});
  assert.equal(p.snapshot().consent, false);
});
test('ambiguous categories and out-of-scope messages produce safe clarification and fallback', async t => {
  const { p, calls } = setup(t);
  assert.match(content(await p.sendText('I am local or international')), /both student categories/);
  assert.match(content(await p.sendText('Where is the library?')), /relevant team module/);
  assert.match(content(await p.sendText('fees')), /Which programme/);
  assert.equal(calls.filter(call=>!call.url.endsWith('/capabilities')).length, 0);
});
test('reasonable length limits and semantic action allowlist prevent arbitrary requests', async t => {
  const { p, calls } = setup(t);
  assert.match(content(await p.sendText('x'.repeat(601))), /600 characters/);
  await p.act({ type: 'inquiry', inquiry: 'admin/sources' });
  await p.act({ type: 'set', field: 'endpoint', value: '/admin' });
  assert.equal(calls.filter(call=>!call.url.endsWith('/capabilities')).length, 0);
});
test('cancellation and withdrawal prevent stale backend completion from returning results', async () => {
  let resolveOfficial, observedSignal;
  const api = {
    async readCapabilities() { return require('../backend/finance/programme-registry').programmeCapabilities(); }, setSimulationConsent() { },
    readOfficial(_resource, _params, signal) { observedSignal = signal; return new Promise(resolve => { resolveOfficial = resolve; }); }
  };
  const p = createSimulatedProvider({ api });
  const pending = p.sendText('Malaysian ISE full programme fees');
  assert(observedSignal);
  const withdrawal = await p.act({ type: 'withdraw' });
  assert.equal(withdrawal.clearSynthetic, true);
  assert.equal(observedSignal.aborted, true);
  resolveOfficial({ status: 'unavailable', mode: 'official', information: null });
  assert.equal((await pending).stale, true);
  assert.equal(p.snapshot().pendingOffer, null);
});
test('in-flight synthetic discovery is aborted and stale data cannot restore consent', async () => {
  const resolvers = []; let discoverySignal;
  const api = {
    async readCapabilities() { return require('../backend/finance/programme-registry').programmeCapabilities(); }, setSimulationConsent() { },
    async readOfficial() { return { status: 'unavailable', mode: 'official', information: null }; },
    readSimulation(_resource, _params, signal) { discoverySignal = signal; return new Promise(resolve => { resolvers.push(resolve); }); }
  };
  const p = createSimulatedProvider({ api });
  await p.sendText('Malaysian ISE full programme fees');
  const pending = p.sendText('yes');
  await p.act({ type: 'withdraw' });
  assert.equal(discoverySignal.aborted, true);
  for (const resolve of resolvers) resolve({});
  assert.equal((await pending).stale, true);
  assert.equal(p.snapshot().consent, false);
  assert.equal(p.snapshot().lastResult, null);

});
test('backend failure offers retry and successful retry uses current state only', async () => {
  let fail = true;
  const api = { async readCapabilities() { return require('../backend/finance/programme-registry').programmeCapabilities(); }, setSimulationConsent() { }, async readOfficial() { if (fail) throw new Error('Service unavailable'); return { mode: 'official', status: 'unavailable', information: null }; } };
  const p = createSimulatedProvider({ api });
  const failed = await p.sendText('Malaysian ISE full programme fees');
  assert.match(content(failed), /Service unavailable/);
  assert(failed.messages[0].actions.some(action => action.type === 'retry'));
  fail = false;
  const retry = await p.act({ type: 'retry' });
  assert.equal(resultOf(retry, 'official').status, 'unavailable');
  assert.equal(p.snapshot().consent, false);
});
test('API boundary rejects protocol-relative, absolute, traversal, credentials and alternate paths', () => {
  for (const value of ['//evil.example', '//api/module3', 'https://evil.example/api/module3', '/api/module3/../admin', '/api/module3%2f..', '/api/module3\\admin', '/api/module3/admin', '/api/module3?url=x', '/api/module3#x', '///api/module3', '/api/module3/', '/other']) assert.throws(() => createFinancialApi(value), /same-origin/);
});
test('only intended chatbot assets are public and existing private paths stay blocked', async () => {
  for (const file of ['chat-ui.js', 'chat-provider.js', 'chat-interpret.js', 'chat-window.js', 'chat.css']) {
    const response = await fetch(base + '/module3/assets/' + file); assert.equal(response.status, 200); assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/); await response.text();
  }
  for (const file of ['chat-provider.test.js', 'README.md', 'assets/README.md', 'database/local/credentials.json']) {
    const response = await fetch(base + '/module3/' + file); assert.equal(response.status, 404); await response.text();
  }
});

class NodeView {
  constructor(tag = '', text = '') { this.tag = tag; this.value = text; this.children = []; this.dataset = {}; }
  set textContent(value) { this.value = String(value); this.children = []; }
  get textContent() { return this.value + this.children.map(child => child.textContent).join(' '); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.value = ''; this.children = children; }
}
test('official availability labels are resource-specific and do not invent published schemas', t => {
  const previous = globalThis.document;
  globalThis.document = { createElement: tag => new NodeView(tag) };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  for (const [resource, label] of [['programme-information', 'Programme fee'], ['scholarships', 'Scholarship'], ['financial-assistance', 'Financial assistance']]) {
    const target = new NodeView();
    renderers.renderOfficial(target, { status: 'unavailable', mode: 'official', information: null }, resource);
    assert.match(target.textContent, new RegExp(label));
    assert(!target.textContent.includes('RM'));
  }
  const target = new NodeView();
  renderers.renderOfficial(target, { status: 'available', classification: 'published_official_observation', information: { kind: 'indicative_programme_fee', amount: '123.45', evidence: [] } }, 'scholarships');
  assert.match(target.textContent, /does not support/);
  assert(!target.textContent.includes('123.45'));
});
test('changing qualification does not carry old grade counts into a different qualification', async t => {
  const { p } = setup(t);
  await accepted(p, 'ISE scholarship eligibility');
  await p.act({ type: 'facts', facts });
  await p.sendText('Actually my qualification is UEC');
  assert.equal(p.snapshot().facts.qualification, 'UEC');
  assert.equal(p.snapshot().facts.gradeACount, undefined);
});
test('correcting or cancelling a pending official request cannot create a stale consent offer', async () => {
  const resolvers = [];
  const api = { async readCapabilities() { return require('../backend/finance/programme-registry').programmeCapabilities(); }, setSimulationConsent() { }, readOfficial(_r, _p, signal) { return new Promise(resolve => resolvers.push({ resolve, signal })); } };
  const p = createSimulatedProvider({ api });
  const first = p.sendText('Malaysian ISE full programme fees');
  const second = p.sendText('Actually international');
  assert.equal(resolvers[0].signal.aborted, true);
  resolvers[0].resolve({ mode: 'official', status: 'unavailable', information: null });
  assert.equal((await first).stale, true);
  resolvers[1].resolve({ mode: 'official', status: 'unavailable', information: null });
  await second;
  assert.equal(p.snapshot().context.studentCategory, 'international');
  assert(p.snapshot().pendingOffer);
});
