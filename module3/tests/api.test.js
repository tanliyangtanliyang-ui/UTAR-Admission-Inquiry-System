'use strict';

const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../backend/app');

let server;
let base;
before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api/module3`;
});
after(async () => {
  if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

const standard = { mode: 'simulation', studentCategory: 'Malaysian', scope: 'courses', courseCodes: ['UCCA3053'] };
const meritFacts = { qualification: 'STPM', gradeACount: 4, admitted: true, intakeId: 'simulation-cohort', applicationDate: '2026-11-28' };

async function request(route, { status = 200, body, raw, method, headers = {} } = {}) {
  const response = await fetch(base + route, { method: method ?? (body === undefined && raw === undefined ? 'GET' : 'POST'),
    headers: { ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), signal: AbortSignal.timeout(5000) });
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return { data, headers: response.headers };
}

const get = async (route, status) => (await request(route, { status })).data;
const post = async (route, body, status) => (await request(route, { body, status })).data;

test('the foundation health endpoint remains compatible and independent of database readiness', async () => {
  assert.deepEqual(await get('/health'), { module: 'module3', status: 'foundation' });
});

test('official HTTP requests leave the simulation model and staging data unloaded', async () => {
  assert.equal((await post('/estimate', { ...standard, mode: 'official' })).reason, 'applicable_official_calculation_rules_unavailable');
  assert.equal((await get('/programme-information?mode=official&studentCategory=Malaysian')).information, null);
  assert.equal((await post('/scholarships/match', { mode: 'official' })).status, 'unavailable');
  assert.equal((await get('/courses?mode=official')).status, 'unavailable');
  const loaded = Object.keys(require.cache).map(key => key.replaceAll('\\', '/'));
  assert(!loaded.some(key => /\/data\/simulation\/|\/database\/staging\//.test(key)));
});

test('HTTP-smoke confirms liveness and a course estimate without loading MySQL', async () => {
  assert.equal((await get('/health')).status, 'foundation');
  const result = await post('/estimate', standard);
  assert.equal(result.modelVersion, 'ig-hybrid-v1');
  assert.equal(result.totals.tuition, '1373.23');
  assert(!Object.keys(require.cache).some(key => /[\\/]mysql2[\\/]|[\\/]src[\\/]database\.js$/.test(key)));
});

test('programme discovery exposes IG identity, categories and academic references', async () => {
  const { programmes } = await get('/programmes?mode=simulation');
  assert.equal(programmes.length, 1);
  assert.equal(programmes[0].id, 'utar-ise-kampar');
  assert.equal(programmes[0].alias, 'IG');
  assert.equal(programmes[0].credits, 124);
  assert.deepEqual(programmes[0].studentCategories, ['Malaysian', 'international']);
  assert(programmes[0].sources.every(source => source.url.startsWith('https://')));
});

test('course discovery provides 45 observations and the elective choices', async () => {
  const result = await get('/courses?mode=simulation');
  assert.equal(result.courses.length, 45);
  const course = result.courses.find(row => row.courseCode === 'UCCA3053');
  assert.equal(course.credits, 3);
  assert.equal(course.electiveGroup, 'general');
  assert.equal(course.officialRequiredStatus, null);
  assert.equal(course.academicClassification, 'academic_source_observation');
  assert.equal(course.evidence.formUrl, null);
  assert.deepEqual(result.electiveGroups.map(group => group.requiredChoicesInModel), [3, 1, 1]);
});

test('course discovery can filter modelled trimester and elective group', async () => {
  assert.equal((await get('/courses?mode=simulation&term=9&group=option2')).courses.length, 6);
  assert.deepEqual((await get('/courses?mode=simulation&term=1&group=option2')).courses, []);
});

test('default study plan reports nine periods, 27 selected courses and 36 unassigned credits', async () => {
  const plan = await get('/study-plan?mode=simulation');
  assert.equal(plan.terms.length, 9);
  assert.equal(plan.programmeCredits, 124);
  assert.equal(plan.unassignedProgrammeCredits, 36);
  assert.equal(plan.officialCohortPlanVerified, false);
  assert.equal(plan.terms.flatMap(term => term.selectedCourses).length, 27);
});

test('study plan and estimation use the same alternate elective placement', async () => {
  const plan = await get('/study-plan?mode=simulation&term=9&option2=UCCD3084');
  assert(plan.terms[0].selectedCourses.some(row => row.courseCode === 'UCCD3084'));
  assert(!plan.terms[0].selectedCourses.some(row => row.courseCode === 'UCCA3224'));
  const result = await post('/estimate', { mode: 'simulation', scope: 'programme', studentCategory: 'Malaysian', electives: { option2: ['UCCD3084'] } });
  assert.equal(result.totals.educationalLiability, '58475.08');
  assert.equal(result.credits.planned, 124);
});

test('model endpoint returns version, assumptions, rounding and selected category references', async () => {
  const result = await get('/model?mode=simulation&studentCategory=international');
  assert.equal(result.modelVersion, 'ig-hybrid-v1');
  assert.equal(result.rounding, 'half_up_per_line');
  assert(result.assumptions['A-TRANSFER']);
  assert.equal(result.categories.length, 1);
  assert.equal(result.categories[0].programmeReference.amount, '81950.00');
  assert.equal(result.categories[0].pricing.optionalTax.percent, '6.00');
});

test('course estimate returns exact decimal strings and keeps synthetic charge and reference classifications', async () => {
  const result = await post('/estimate', standard);
  assert.equal(result.classification, 'synthetic_simulation');
  assert.equal(result.programmeId, 'utar-ise-kampar');
  assert.equal(result.lines[0].classification, 'synthetic_simulation');
  assert.equal(result.programmeReference.classification, 'published_reference_observation');
  assert.deepEqual(result.totals, { tuition: '1373.23', mandatoryOther: '0.00', processing: '0.00', tax: '0.00',
    refundableDeposit: '0.00', educationalLiability: '1373.23', cashRequired: '1373.23' });
  assert.equal(result.credits.chargeable, 3);
});

test('international trimester with modelled tax separates liability, deposit and cash', async () => {
  const result = await post('/estimate', { mode: 'simulation', studentCategory: 'international', scope: 'trimester', term: 1, includeTax: true });
  assert.equal(result.totals.tax, '392.57');
  assert.equal(result.totals.educationalLiability, '17595.48');
  assert.equal(result.totals.refundableDeposit, '500.00');
  assert.equal(result.totals.cashRequired, '18095.48');
});

test('programme estimates reproduce both calibrated liabilities', async () => {
  for (const [studentCategory, expected] of [['Malaysian', '58450.08'], ['international', '81950.08']]) {
    const result = await post('/estimate', { mode: 'simulation', scope: 'programme', studentCategory });
    assert.equal(result.totals.educationalLiability, expected);
  }
});

test('hypothetical transfer adjusts credits, tuition and processing independently', async () => {
  const result = await post('/estimate', { mode: 'simulation', studentCategory: 'Malaysian', scope: 'trimester', term: 1,
    transfers: [{ courseCode: 'UCCD1004', approved: true, approvedCredits: 2 }] });
  assert.equal(result.credits.registered, 12);
  assert.equal(result.credits.chargeable, 10);
  assert.equal(result.totals.tuition, '4577.42');
  assert.equal(result.totals.processing, '100.00');
});

test('a hypothetical exemption bills the replacement course', async () => {
  const result = await post('/estimate', { ...standard, courseCodes: ['UCCD2303'],
    exemptions: [{ courseCode: 'UCCD2303', replacementCode: 'UCCD2323', approved: true }] });
  assert.equal(result.lines[0].courseCode, 'UCCD2323');
  assert.equal(result.totals.tuition, '1403.23');
  assert.equal(result.adjustments[0].exemptionDiscount, '0.00');
});

test('fictional award catalogue has Malaysian and international entries and exposes the scenario intake', async () => {
  const result = await get('/scholarships?mode=simulation');
  assert.equal(result.intakeId, 'simulation-cohort');
  assert(result.awards.some(award => award.studentCategory === 'Malaysian' && award.id === 'sim-merit'));
  const international = await get('/scholarships?mode=simulation&studentCategory=international');
  assert.deepEqual(international.awards.map(award => award.id), ['sim-international-merit']);
  assert(international.awards.every(award => award.classification === 'fictional_award'));
});

test('Malaysian eligibility maps the existing merit tier and distinguishes missing facts', async () => {
  const result = await post('/scholarships/match', { mode: 'simulation', studentCategory: 'Malaysian', facts: meritFacts });
  assert.equal(result.matches.find(match => match.awardId === 'sim-merit').benefitId, 'merit-high');
  const partial = await post('/scholarships/match', { mode: 'simulation', studentCategory: 'Malaysian', facts: { ...meritFacts, gradeACount: null } });
  assert.equal(partial.matches.find(match => match.awardId === 'sim-merit').status, 'insufficient_information');
});

test('international scholarship qualifies separately and applies its fictional capped benefit', async () => {
  const facts = { ...meritFacts, qualification: 'Foundation', gradeACount: null, cgpa: '3.6500' };
  const match = await post('/scholarships/match', { mode: 'simulation', studentCategory: 'international', facts });
  assert.equal(match.matches.find(row => row.awardId === 'sim-international-merit').status, 'satisfied');
  assert.equal(match.matches.find(row => row.awardId === 'sim-merit').status, 'not_satisfied');
  const result = await post('/estimate', { mode: 'simulation', scope: 'trimester', term: 1, studentCategory: 'international',
    scholarships: { facts, awardIds: ['sim-international-merit'] } });
  assert.equal(result.totals.educationalLiability, '17202.91');
  assert.equal(result.scholarships.discount, '750.00');
  assert.equal(result.scholarships.educationalLiability, '16452.91');
});

test('unresolved benefit leaves post-scholarship values null and preserves pre-scholarship totals', async () => {
  const result = await post('/estimate', { ...standard, term: 1, scholarships: { facts: meritFacts, awardIds: ['sim-discretionary'] } });
  assert.equal(result.totalsStage, 'before_scholarships');
  assert.equal(result.totals.educationalLiability, '1373.23');
  assert.equal(result.scholarships.status, 'insufficient_information');
  assert.equal(result.scholarships.discount, null);
  assert.equal(result.scholarships.educationalLiability, null);
  assert.equal(result.scholarships.cashRequired, null);
});

test('missing or invalid mode is rejected for discovery and financial requests', async () => {
  assert.equal((await get('/model', 400)).error.code, 'INVALID_INPUT');
  const { mode, ...missing } = standard;
  assert.equal((await post('/estimate', missing, 400)).error.code, 'INVALID_INPUT');
  assert.equal((await post('/estimate', { ...missing, mode: 'auto' }, 400)).error.code, 'INVALID_INPUT');
});

test('unknown route, programme, course and award return 404', async () => {
  assert.equal((await get('/undeclared', 404)).error.code, 'NOT_FOUND');
  assert.equal((await get('/courses?mode=simulation&programmeId=unknown', 404)).error.code, 'PROGRAMME_NOT_FOUND');
  assert.equal((await post('/estimate', { ...standard, courseCodes: ['NOCOURSE'] }, 404)).error.code, 'COURSE_NOT_FOUND');
  assert.equal((await post('/estimate', { ...standard, scholarships: { awardIds: ['unknown'] } }, 404)).error.code, 'AWARD_NOT_FOUND');
});

test('request DTOs reject arbitrary rates and reviewer metadata including nested fields', async () => {
  for (const body of [{ ...standard, rate: '1.00' }, { ...standard, mode: 'official', publicationStatus: 'published' },
    { ...standard, scholarships: { facts: { approval: true } } }, { ...standard, scholarships: { rates: [] } }]) {
    assert.equal((await post('/estimate', body, 400)).error.code, 'INVALID_INPUT');
  }
});

test('invalid financial selection and adjustment quantities fail at HTTP boundary', async () => {
  for (const body of [{ ...standard, studentCategory: 'visitor' }, { ...standard, courseCodes: ['UCCA3053', 'UCCA3053'] },
    { ...standard, transfers: [1] }, { ...standard, transfers: [{ courseCode: 'UCCA3053', approved: true, approvedCredits: 4 }] },
    { ...standard, courseCodes: ['UCCA3224', 'UCCD3084'] }, { ...standard, includeDeposit: true }, { ...standard, includeTax: true },
    { ...standard, courseCodes: Array.from({ length: 46 }, (_, i) => `C${i}`) }]) {
    assert.equal((await post('/estimate', body, 400)).error.code, 'INVALID_INPUT');
  }
});

test('malformed dates, out-of-range academic results and overlong facts are invalid', async () => {
  for (const fields of [{ applicationDate: '2026-02-30' }, { cgpa: '4.0001' }, { cgpa: 3.5 }, { gradeACount: -1 },
    { gradeACount: 21 }, { admitted: 'true' }, { intakeId: 'x'.repeat(65) }, { studentName: 'private' }]) {
    assert.equal((await post('/scholarships/match', { mode: 'simulation', facts: { ...meritFacts, ...fields } }, 400)).error.code, 'INVALID_INPUT');
  }
});

test('oversized JSON and request URLs are bounded', async () => {
  assert.equal((await post('/estimate', { padding: 'x'.repeat(17000) }, 413)).error.code, 'REQUEST_TOO_LARGE');
  assert.equal((await get(`/model?mode=simulation&extra=${'x'.repeat(4100)}`, 413)).error.code, 'REQUEST_TOO_LARGE');
});

test('malformed JSON, top-level arrays and unsupported data formats return controlled errors', async () => {
  const invalid = await request('/estimate', { raw: '{', status: 400 });
  assert.equal(invalid.data.error.code, 'INVALID_JSON');
  assert.equal((await post('/estimate', [standard], 400)).error.code, 'INVALID_INPUT');
  assert.equal((await request('/estimate', { raw: 'abc', status: 415, headers: { 'content-type': 'text/plain' } })).data.error.code, 'UNSUPPORTED_MEDIA_TYPE');
  assert.equal((await request('/estimate', { raw: '{}', status: 415, headers: { 'content-encoding': 'gzip' } })).data.error.code, 'UNSUPPORTED_MEDIA_TYPE');
});

test('official mode stays unavailable after simulation was used and omits synthetic values', async () => {
  await post('/estimate', standard);
  const result = await post('/estimate', { ...standard, mode: 'official' });
  assert.equal(result.mode, 'official');
  assert.equal(result.status, 'unavailable');
  assert.equal(result.modelVersion, undefined);
  assert.equal(result.lines, undefined);
  assert.equal(result.totals, undefined);
});

test('public programme information and financial assistance respect publication gates', async () => {
  assert.equal((await get('/programme-information?mode=official&studentCategory=Malaysian')).reason, 'approved_information_unavailable');
  assert.equal((await get('/programme-information?mode=simulation&studentCategory=Malaysian', 400)).error.code, 'INVALID_INPUT');
  for (const mode of ['official', 'simulation']) {
    const result = await get(`/financial-assistance?mode=${mode}`);
    assert.equal(result.reason, 'financial_assistance_pending_publication');
    assert.equal(result.options, undefined);
  }
});

test('public responses omit evidence paths, credentials and sent academic profiles', async () => {
  const responses = [await get('/programmes?mode=simulation'), await get('/courses?mode=simulation'),
    await get('/study-plan?mode=simulation'), await get('/model?mode=simulation'), await post('/estimate', standard),
    await post('/scholarships/match', { mode: 'simulation', facts: { ...meritFacts, applicationDate: '2026-02-19' } })];
  const serialized = JSON.stringify(responses);
  assert.doesNotMatch(serialized, /[A-Za-z]+['’]s IG information|[A-Z]:\\\\Users|database\/(?:evidence|staging|local)|DB_PASSWORD|utar_module3_dev|sha256|2026-02-19/);
});

test('cross-origin responses do not grant CORS access or allow financial results to be cached', async () => {
  const result = await request('/estimate', { body: standard, headers: { origin: 'https://different.example' } });
  assert.equal(result.headers.get('access-control-allow-origin'), null);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.get('x-powered-by'), null);
});

test('normal server entry refuses a non-loopback host before binding', () => {
  const result = spawnSync(process.execPath, [require.resolve('../backend/server')], { encoding: 'utf8',
    env: { ...process.env, HOST: '0.0.0.0' }, timeout: 3000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires a loopback HOST/);
});
