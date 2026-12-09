'use strict';
const { browserFile } = require('../config/frontend-assets');

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createApp } = require('../backend/app');
let base, server, clientModule, core, renderers, courses, plan;
const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
before(async () => {

  const coreSource = await fs.readFile(browserFile('financial-core.js'), 'utf8');
  core = await import(moduleUrl(coreSource));
  clientModule = await import(moduleUrl(await fs.readFile(browserFile('api.js'), 'utf8')));
  renderers = await import(moduleUrl((await fs.readFile(browserFile('renderers.js'), 'utf8')).replace("'./financial-core.js'", JSON.stringify(moduleUrl(coreSource))).replace("'./reference-core.js'", JSON.stringify('data:text/javascript;base64,' + Buffer.from(await fs.readFile(browserFile('reference-core.js'), 'utf8')).toString('base64')))));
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
function request(values = {}, category = 'Malaysian') { return core.buildEstimate(form(values), courses, plan.electiveGroups, category, require('../backend/finance/programme-registry').resolveProgramme().descriptor); }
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
  assert.throws(() => clientModule.createFinancialApi('https://example.tests/api'), /same-origin/);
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
  assert.equal(core.safeSourceUrl('https://user:pass@example.tests/'), null);
  assert.equal(core.safeSourceUrl('http://example.tests/'), null);
  assert.equal(core.safeSourceUrl('https://study.utar.edu.my/'), 'https://study.utar.edu.my/');
  assert.equal(core.money('9007199254740993.01'), 'RM9,007,199,254,740,993.01');
});

test('funding conditions split dash-delimited requirements and nest programme lists', t => {
  fakeDocument(t);
  const root=new NodeView();
  renderers.renderFundingConditions(root,['- - Open to Malaysian citizen from age 17-25 years old - Academic requirements: Minimum 3As or CGPA 3.33 in STPM/Matriculation/A-Level/Foundation/Diploma The student shall obtain CGPA of at least 3.33 for 1st semester degree result Enrolled into the programme of study as first degree on full time basis at UTAR Active participation in extracurricular/sport activities - Applicant must not be in receipt of financial aid from other Foundation/other state government/Corporation scholarship or study loan - Monthly household income of RM5,000 and below (B40) - Good track records with no previous alleged/actual criminal case - Preferred programme of study: a) Engineering (Chemical Engineering, Electrical and Electronic Engineering, Electronics Engineering, Industrial Engineering, Materials Engineering, Mechanical Engineering, Mechatronic Engineering) b) Information Technology (Business Information Systems, Computer Engineering, Software Engineering)']);
  const list=root.children[0],academic=list.children[1],preferred=list.children[5],facultyList=preferred.children[1];
  assert.equal(list.tag,'ul');
  assert.equal(list.children.length,6);
  assert.match(list.children[0].textContent,/Open to Malaysian citizen from age 17[–-]25/);
  assert.match(academic.textContent,/Academic requirements:/);
  assert.match(academic.textContent,/3As or CGPA 3.33/);
  assert.equal(academic.children[1].tag,'ul');
  assert.equal(academic.children[1].children.length,4);
  assert.match(preferred.children[0].textContent,/Preferred programme of study:/);
  assert.equal(facultyList.tag,'ul');
  assert.equal(facultyList.children.length,2);
  assert.equal(facultyList.children[0].children[1].children.length,7);
  assert.equal(facultyList.children[1].children[1].children.length,3);
  assert.doesNotMatch(root.textContent,/^- -| - Applicant/);
});

test('funding renderer optimizes all scholarship and financial assistance records cleanly', t => {
  fakeDocument(t);
  const { readReference } = require('../backend/academic-reference');
  assert.equal(renderers.cleanFundingText('-'), '');
  assert.equal(renderers.cleanFundingText('RM30,000/=p.a. · CGPA 3. 0 00'), 'RM30,000 p.a. · CGPA 3.000');
  const trimmed=renderers.fundingPreviewText('- First benefit - Second benefit with more words to trim cleanly', 40);
  assert.doesNotMatch(trimmed, /^-/);
  assert.match(trimmed, /First benefit · Second benefit/);
  assert(trimmed.endsWith('…'));

  const scholarships = readReference('scholarship_information', {});
  const assistance = readReference('financial_assistance', {});
  for (const response of [scholarships, assistance]) {
    const root = new NodeView();
    renderers.renderOfficial(root, response, response.records[0].kind === 'scholarship_information' ? 'information/scholarships' : 'information/financial-assistance', null, 300);
    assert.doesNotMatch(root.textContent, /Selected Programmed:|3\. 0 00|\/=p\.a\.|Mala y sian|m onthly/);
  }

  // Multi-track deduplication and Option sections
  const tracks = new NodeView();
  renderers.renderFundingConditions(tracks, ['Track A | Track A']);
  assert.equal(tracks.children[0].tag, 'ul');
  const multi = new NodeView();
  renderers.renderFundingConditions(multi, ['1. First condition; and 2. Second condition | 1. Alt first; and 2. Alt second']);
  assert.equal(multi.children[0].className, 'm3-funding-tracks');
  assert.equal(multi.children[0].children.length, 2);

  // Source quirks: skipped/repeated enumeration markers and concatenated degree lists
  const quirks = new NodeView();
  renderers.renderFundingConditions(quirks, ['Fields: a) One b) Two d) Three']);
  assert.equal(quirks.children[0].children[0].children[1].children.length, 3);
  const degrees = new NodeView();
  renderers.renderFundingConditions(degrees, ['Selected Programmed: Bachelor of Accounting (Honours) Bachelor of Finance (Honours)']);
  assert.equal(degrees.children[0].children[0].children[1].children.length, 2);
});

class NodeView {
  constructor(tag = '', text = '') { this.tag = tag; this.value = text; this.children = []; this.dataset = {}; }
  set textContent(value) { this.value = String(value); this.children = []; }
  get textContent() { return this.value + this.children.map(child => typeof child === 'string' ? child : child.textContent).join(' '); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.value = ''; this.children = children; }
  setAttribute(key,value) { (this.attributes??={})[key]=String(value); }
  getAttribute(key) { return this.attributes?.[key]??null; }
  removeAttribute(key) { if(this.attributes)delete this.attributes[key]; }
  addEventListener(type,listener) { (this.listeners??={})[type]=listener; }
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

test('compact chat result preserves exact net, separate deposit, and complete itemized metadata', async t => {
  fakeDocument(t);
  const result = await post('estimate', { ...request({ ...pathway('programme'), includePeriodCharges: 'on', includeDeposit: 'on' }), scholarships: { facts } });
  const before = JSON.stringify(result);
  const root = new NodeView();
  renderers.renderChatEstimate(root, result);
  const [summary, disclosure] = root.children;
  assert.match(summary.textContent, /not an official UTAR quotation/i);
  assert.match(summary.textContent, /RM54,450.08/);
  assert.match(summary.textContent, /Refundable deposit RM300.00/);
  assert.match(summary.textContent, /Total cash required RM54,750\.08/);
  assert.equal(disclosure.tag, 'details');
  assert.equal(disclosure.children[0].tag, 'summary');
  assert.equal(disclosure.children[0].textContent, 'Itemized calculation, awards and references');
  const complete = new NodeView();
  renderers.renderEstimate(complete, result);
  assert(disclosure.textContent.includes(complete.textContent));
  for (const line of result.lines) if (line.courseCode) assert(disclosure.textContent.includes(line.courseCode));
  assert.equal(JSON.stringify(result), before);
});


test('compact chat result discloses unresolved awards and never displays unknown net as zero', async t => {
  fakeDocument(t);

  const result = await post('estimate', {
    ...request({
      ...pathway('programme'),
      includePeriodCharges: 'on',
      includeDeposit: 'on'
    }),
    scholarships: {
      facts,
      awardIds: ['sim-discretionary']
    }
  });

  // Verify that unresolved scholarship values remain unknown.
  assert.notEqual(result.scholarships.status, 'estimated');
  assert.equal(result.scholarships.discount, null);
  assert.equal(result.scholarships.educationalLiability, null);
  assert.equal(result.scholarships.cashRequired, null);

  // Verify the known gross financial amounts.
  assert.equal(result.totals.educationalLiability, '58450.08');
  assert.equal(result.totals.refundableDeposit, '300.00');
  assert.equal(result.totals.cashRequired, '58750.08');

  const before = JSON.stringify(result);
  const root = new NodeView();

  renderers.renderChatEstimate(root, result);

  const [summary, disclosure] = root.children;

  // Gross costs must remain available and clearly labelled.
  assert.match(
    summary.textContent,
    /Estimated liability before scholarship/
  );

  assert.equal(
    summary.children.find(child => child.tag === 'strong').textContent,
    'RM58,450.08'
  );

  assert.match(
    summary.textContent,
    /Cash required before scholarship RM58,750\.08/
  );

  assert.match(
    summary.textContent,
    /Refundable deposit RM300\.00/
  );

  // Unknown benefits must not be presented as zero.
  assert.match(
    summary.textContent,
    /Scholarship reduction not yet determined/
  );

  assert.match(
    summary.textContent,
    /Your final cost after scholarship remains unknown/
  );

  assert.doesNotMatch(
    summary.textContent,
    /Scholarship reduction RM0\.00/
  );

  assert.doesNotMatch(
    summary.textContent,
    /Remaining educational liability RM0\.00/
  );

  // Preserve detailed financial transparency.
  assert.equal(disclosure.tag, 'details');

  assert.match(
    disclosure.textContent,
    /Permitted scholarship reduction Unavailable/
  );

  assert.match(
    disclosure.textContent,
    /Remaining educational liability Unavailable/
  );

  assert.match(
    disclosure.textContent,
    /Total cash required Unavailable/
  );

  // Rendering must not modify the financial response.
  assert.equal(JSON.stringify(result), before);
});


test('unavailable source follow-up never claims a published informational record', t => {
  fakeDocument(t); const root = new NodeView(); renderers.renderMetadata(root, { status: 'unavailable', records: [], information: null });
  assert.match(root.textContent, /No approved applicable information/); assert(!root.textContent.includes('Published official informational records'));
});
test('indicative card combines only matching published programme identity and exposes sources in disclosure', async t => {
  fakeDocument(t); const { createFixtureReader } = require('./fixtures/information'), { createInformationService } = require('../backend/official/information');
  const info = createInformationService(createFixtureReader()), query = { programmeId: 'utar-cs-kampar', studentCategory: 'international' };
  const fee = await info('indicative_fee', query), programme = (await info('programme', query)).records[0], root = new NodeView();
  renderers.renderOfficial(root, fee, 'information/programme-fees', programme);
  assert.match(root.textContent, /Computer Science · Kampar/); assert.match(root.textContent, /RM22,000.03/); assert.match(root.textContent, /not a guaranteed quotation/); assert.match(root.textContent, /Last checked:/); assert.match(root.textContent, /ENGINEERING FIXTURE/);
  const wrong = new NodeView(); renderers.renderOfficial(wrong, fee, 'information/programme-fees', { ...programme, scope: { ...programme.scope, programmeId: 'other' } }); assert(!wrong.textContent.includes('Computer Science · Kampar'));
});
test('scholarship presentation distinguishes unknowns and places unmet awards in a disclosure', async t => {
  fakeDocument(t); const data = await post('scholarships/match', { programmeId: 'utar-ise-kampar', studentCategory: 'Malaysian', facts: { qualification: 'STPM', gradeACount: 4 } });
  const before = JSON.stringify(data), root = new NodeView(); renderers.renderMatches(root, data, []);
  assert.match(root.textContent, /More information required/); assert.match(root.textContent, /Hypothetical admission/);
  assert(root.children.some(n => n.tag === 'details' && n.children[0].textContent === 'Other awards and unmet conditions'));
  assert.equal(JSON.stringify(data), before); assert.equal(data.matches.filter(m => m.status === 'insufficient_information').length, 5);
});


test('comparison renderer preserves authoritative money and unknown-benefit labels',async t=>{
 fakeDocument(t);const data=await post('estimate',{...request({...pathway('programme'),includePeriodCharges:'on',includeDeposit:'on'}),scholarships:{facts}});
 const target=new NodeView();renderers.renderFinancialComparison(target,data);
 assert.match(target.textContent,/Compare your scholarship options/);assert.match(target.textContent,/RM54,450.08/);assert.match(target.textContent,/RM57,800.79/);assert.match(target.textContent,/Benefit not yet calculable/);assert.match(target.textContent,/ig-hybrid-v1/);
 assert.equal(data.scholarships.comparisonScenarios.find(r=>r.scenarioId==='sim-discretionary').cashRequired,null);
});


test('timeline renderer shows backend period money and preserves unknown net costs',async t=>{
 fakeDocument(t);for(const awardIds of [['sim-merit'],['sim-discretionary']]){
 const d=await post('estimate',{...request({...pathway('programme'),includePeriodCharges:'on',includeDeposit:'on'}),scholarships:{facts,awardIds}}),target=new NodeView();renderers.renderFinancialTimeline(target,d);
 assert.match(target.textContent,/Modelled costs by trimester/);assert.match(target.textContent,/not an official university payment schedule/i);assert.match(target.textContent,/RM58,450.08/);assert.match(target.textContent,/Trimester 9/);
 if(awardIds[0]==='sim-merit')assert.match(target.textContent,/RM54,750.08/);else {assert.match(target.textContent,/final cash requirements remain unknown/);assert.equal(d.timeline.totals.cashRequired,null);}
 }
});


test('8A budget dashboard prioritizes backend totals and moves secondary assumptions into disclosures',t=>{
 fakeDocument(t);const d=require('../backend/finance/budget-planner').planProgrammeBudget({mode:'academic_reference',offeringId:'utar:offering:29969eb7e2eff76e',studentCategory:'Malaysian',planningMonths:12,monthlyLivingExpenses:'3000',additionalExpenses:'0',personalBudget:'100000',hypotheticalScholarship:'0',hypotheticalLoan:'0'}),before=JSON.stringify(d),root=new NodeView(),fields=Object.entries(d.assumptions).map(([key,value])=>({key,label:key,value}));renderers.renderBudgetDashboard(root,{data:d,fields,budgetId:1,revision:1},()=>{});const box=root.children[0],visible=box.children.filter(c=>c.tag!=='details').map(c=>c.textContent).join(' ');assert.match(visible,/Estimated net study cost/);for(const expected of ['RM94,450.00','RM100,000.00','105.9%','RM5,550.00','RM58,450.00','RM36,000.00'])assert(visible.includes(expected),expected);assert(!visible.includes('Hypothetical loan funding'));const details=box.children.filter(c=>c.tag==='details');assert.deepEqual(details.map(d=>d.children[0].textContent),['Full cost and funding breakdown','Adjust my plan','Planning assumptions','Sources and limitations']);assert(details.some(d=>d.textContent.includes('Hypothetical loan funding')));assert.equal(JSON.stringify(d),before);
});
test('8A simulation identity keeps model identifiers in technical details without changing exact values',async t=>{fakeDocument(t);const d=await post('estimate',request({...pathway('programme'),includePeriodCharges:'on',includeDeposit:'on'})),root=new NodeView();renderers.renderChatEstimate(root,d);assert(!root.children[0].textContent.includes(d.modelVersion));assert(root.children[1].textContent.includes(d.modelVersion));for(const line of d.lines)if(line.courseCode)assert(root.children[1].textContent.includes(line.courseCode));assert.match(root.children[0].textContent,/RM58,450.08/);});
test('8A source cards omit invented claim descriptions and describe absent independent review honestly',t=>{fakeDocument(t);const root=new NodeView();renderers.renderSources(root,[{sourceId:'test',url:'https://example.org/reference',collectedAt:'2026-12-01T00:00:00Z',checkedAt:null,reviewedAt:null}]);assert.doesNotMatch(root.textContent,/Supports: Supporting information|pending/i);assert.match(root.textContent,/Independent factual review: Unavailable/);assert.match(root.textContent,/Last checked: Unavailable/);});
