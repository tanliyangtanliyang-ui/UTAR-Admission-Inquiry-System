'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const model = require('../data/simulation/ig-model.json');
const fixtures = require('../data/simulation/award-fixtures');
const { estimateSimulation } = require('../backend/finance/estimator');
const { createFinancialService, getFinancialAssistanceReview } = require('../backend/finance/service');
const { matchAward } = require('../backend/finance/scholarships');

const defaults = { mode: 'simulation', studentCategory: 'Malaysian', scope: 'programme' };
const estimate = (options = {}) => estimateSimulation({ ...defaults, ...options });
const term = (options = {}) => estimate({ scope: 'trimester', term: 1, ...options });
const courses = (courseCodes, options) => estimate({ scope: 'courses', courseCodes, ...options });
const service = createFinancialService();
const facts = { qualification: 'STPM', gradeACount: 4, programmeId: 'utar-ise-kampar', intakeId: 'simulation-cohort',
  studentCategory: 'Malaysian', admitted: true, applicationDate: '2026-01-01' };
const merit = fixtures.awards.find(award => award.id === 'sim-merit');
const withAid = (awardIds, options = {}) => service({ ...defaults, action: 'estimate', scope: 'trimester', term: 1,
  scholarships: { facts, awardIds }, ...options });

test('Malaysian programme baseline reconciles to reference within eight sen', () => {
  assert.deepEqual(estimate().totals, { tuition: '56760.08', mandatoryOther: '1690.00', processing: '0.00', tax: '0.00',
    refundableDeposit: '300.00', educationalLiability: '58450.08', cashRequired: '58750.08' });
});

test('international programme baseline keeps tax and refundable deposit outside reference calibration', () => {
  assert.deepEqual(estimate({ studentCategory: 'international' }).totals, { tuition: '67610.08', mandatoryOther: '14340.00',
    processing: '0.00', tax: '0.00', refundableDeposit: '500.00', educationalLiability: '81950.08', cashRequired: '82450.08' });
});

test('the representative pathway reconciles selected and unassigned credits', () => {
  const result = estimate();
  assert.deepEqual(result.credits, { planned: 124, registered: 124, transferred: 0, chargeable: 124, exemptions: 0, unassigned: 36 });
  const selected = result.lines.filter(row => row.courseCode);
  assert.equal(selected.length, 27);
  assert.equal(new Set(selected.map(row => row.courseCode)).size, 27);
  assert.equal(Object.keys(model.courses).length, 45);
});

test('a three-credit course uses the exact calibrated ratio instead of the displayed rate', () => {
  const result = courses(['UCCA3053']);
  assert.equal(result.displayedBaseRate, '457.74');
  assert.equal(result.lines[0].amount, '1373.23');
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].academicEvidence.id, 'UCCA3053');
});

test('mixed per-credit and fixed course tuition uses the configured course price', () => {
  const result = courses(['UCCD2323', 'UCCD1004']);
  assert.deepEqual(result.lines.map(({ basis, amount }) => [basis, amount]), [['per_course', '1403.23'], ['per_credit', '1830.97']]);
  assert.equal(result.totals.tuition, '3234.20');
});

test('trimester one includes priced unassigned credits and the first-cycle charges', () => {
  const result = term();
  assert.equal(result.totals.tuition, '5492.91');
  assert.equal(result.totals.mandatoryOther, '710.00');
  assert.equal(result.totals.cashRequired, '6502.91');
  assert.equal(result.lines.find(line => line.feeCode === 'unassigned_academic_tuition').courseCode, null);
});

test('once, annual and trimester charges occur independently and only once in each period', () => {
  const rows = estimate().lines;
  assert.deepEqual(rows.filter(row => row.feeCode === 'registration').map(row => row.term), [1]);
  assert.deepEqual(rows.filter(row => row.feeCode === 'annual_resources').map(row => row.term), [1, 4, 7]);
  assert.deepEqual(rows.filter(row => row.feeCode === 'trimester_services').map(row => row.term), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(term({ term: 2 }).totals.educationalLiability, '7383.88');
});

test('deposits change cash required independently of educational liability', () => {
  const result = term({ includeDeposit: false });
  assert.equal(result.totals.refundableDeposit, '0.00');
  assert.equal(result.totals.educationalLiability, '6202.91');
  assert.equal(result.totals.cashRequired, '6202.91');
});

test('calendar charges need an explicit term for a custom course selection', () => {
  assert.throws(() => courses(['UCCA3053'], { includePeriodCharges: true }), /Specify a modelled term/);
  assert.equal(courses(['UCCA3053'], { term: 4, includeDeposit: false, includePeriodCharges: true }).totals.mandatoryOther, '310.00');
});

test('an alternative elective occupies its slot and incurs its own equipment charge', () => {
  const result = estimate({ electives: { option2: ['UCCD3084'] } });
  assert.equal(result.credits.planned, 124);
  assert.equal(result.lines.some(row => row.courseCode === 'UCCA3224'), false);
  assert.equal(result.lines.find(row => row.feeCode === 'graphics_equipment').amount, '25.00');
  assert.equal(result.totals.educationalLiability, '58475.08');
});

test('elective counts, eligibility by group and duplicate slots are enforced', () => {
  assert.throws(() => estimate({ electives: { option2: ['UCCA3224', 'UCCD3084'] } }), /Choose 1/);
  assert.throws(() => estimate({ electives: { option1: ['UCCA3224'] } }), /Choose 1/);
  assert.throws(() => estimate({ electives: { general: ['UCCA3053', 'UCCA3053', 'UCCD2063'] } }), /Duplicate/);
});

test('partial transfer reduces tuition and creates one distinct processing charge', () => {
  const result = term({ transfers: [{ courseCode: 'UCCD1004', approvedCredits: 2, approved: true }] });
  assert.equal(result.totals.tuition, '4577.42');
  assert.equal(result.totals.processing, '100.00');
  assert.equal(result.adjustments[0].tuitionReduction, '915.49');
  assert.equal(result.credits.registered, 12);
  assert.equal(result.credits.transferred, 2);
  assert.equal(result.credits.chargeable, 10);
});

test('the hypothetical twelve-credit limit permits exactly twelve credits', () => {
  const courseCodes = ['UCCD1004', 'UCCD1024', 'UCCN1004'];
  const result = courses(courseCodes, { transfers: courseCodes.map(courseCode => ({ courseCode, approvedCredits: 4, approved: true })) });
  assert.equal(result.credits.transferred, 12);
  assert.equal(result.credits.chargeable, 0);
  assert.equal(result.totals.tuition, '0.00');
  assert.equal(result.totals.processing, '300.00');
});

test('transfer credit cap and per-course validation reject invalid values', () => {
  const courseCodes = ['UCCD1004', 'UCCD1024', 'UCCN1004', 'UCCA3053'];
  assert.throws(() => courses(courseCodes, { transfers: courseCodes.map((courseCode, i) => ({ courseCode, approvedCredits: i === 3 ? 1 : 4, approved: true })) }), /scenario limit/);
  for (const approvedCredits of [0, -1, 4, 1.5, '2']) {
    assert.throws(() => courses(['UCCA3053'], { transfers: [{ courseCode: 'UCCA3053', approvedCredits, approved: true }] }), /valid credit quantity/);
  }
});

test('a transfer needs explicit approval for a selected course', () => {
  assert.throws(() => courses(['UCCD1004'], { transfers: [{ courseCode: 'UCCD1004', approvedCredits: 1 }] }), /explicit hypothetical approval/);
  assert.throws(() => courses(['UCCD1004'], { transfers: [{ courseCode: 'UCCA3053', approvedCredits: 1, approved: true }] }), /selected course/);
});

test('an exemption charges the replacement and gives no exemption discount', () => {
  const result = courses(['UCCD2303'], { exemptions: [{ courseCode: 'UCCD2303', replacementCode: 'UCCD2323', approved: true }] });
  assert.equal(result.credits.transferred, 0);
  assert.equal(result.credits.registered, 3);
  assert.equal(result.lines[0].courseCode, 'UCCD2323');
  assert.equal(result.totals.tuition, '1403.23');
  assert.equal(result.adjustments[0].exemptionDiscount, '0.00');
});

test('a replacement cannot reuse an existing course or have a different credit value', () => {
  assert.throws(() => courses(['UCCD2303', 'UCCD2323'], { exemptions: [{ courseCode: 'UCCD2303', replacementCode: 'UCCD2323', approved: true }] }), /unused, equal-credit/);
  assert.throws(() => courses(['UCCD2303'], { exemptions: [{ courseCode: 'UCCD2303', replacementCode: 'UCCD1004', approved: true }] }), /equal-credit/);
});

test('international optional tax applies only to modelled tuition and is rounded once per term', () => {
  const result = term({ studentCategory: 'international', includeTax: true });
  const tax = result.lines.filter(line => line.category === 'tax');
  assert.equal(tax.length, 1);
  assert.equal(tax[0].taxableBase, '6542.91');
  assert.equal(result.totals.tax, '392.57');
  assert.equal(result.totals.cashRequired, '18095.48');
});

test('tax uses tuition after transfer and excludes its processing charge', () => {
  const result = term({ studentCategory: 'international', includeTax: true,
    transfers: [{ courseCode: 'UCCD1004', approvedCredits: 2, approved: true }] });
  assert.equal(result.lines.find(line => line.category === 'tax').taxableBase, '5452.42');
  assert.equal(result.totals.tax, '327.15');
  assert.equal(result.totals.processing, '100.00');
});

test('invalid scope, term, category, mode, options and course inputs fail explicitly', () => {
  assert.throws(() => term({ term: 0 }), /Invalid modelled term/);
  assert.throws(() => estimate({ studentCategory: '__proto__' }), /Unknown student category/);
  assert.throws(() => estimate({ mode: 'official' }), /Select simulation/);
  assert.throws(() => courses(['UNAVAILABLE']), /Unknown course/);
  assert.throws(() => courses(['UCCA3053', 'UCCA3053']), /Duplicate/);
  assert.throws(() => estimate({ includeTax: 'false' }), /must be boolean/);
  assert.throws(() => term({ includeTax: true }), /No optional tax/);
});

test('STPM, A-Level and UEC rules select the correct explicitly mapped benefit', () => {
  assert.equal(matchAward(merit, facts).benefitId, 'merit-high');
  assert.equal(matchAward(merit, { ...facts, qualification: 'A-Level', gradeACount: 2 }).benefitId, 'merit-standard');
  assert.equal(matchAward(merit, { ...facts, qualification: 'UEC', gradeACount: 7 }).benefitId, 'merit-high');
  assert.equal(matchAward(merit, { ...facts, qualification: 'UEC', gradeACount: 4 }).status, 'not_satisfied');
});

test('CGPA boundary uses exact decimal precision', () => {
  assert.equal(matchAward(merit, { ...facts, qualification: 'Foundation', cgpa: '3.5500' }).benefitId, 'merit-cgpa');
  assert.equal(matchAward(merit, { ...facts, qualification: 'Foundation', cgpa: '3.5499' }).status, 'not_satisfied');
});

test('missing grades or nationality produce insufficient information', () => {
  for (const item of [{ ...facts, gradeACount: null }, { ...facts, studentCategory: null }]) {
    const result = matchAward(merit, item);
    assert.equal(result.status, 'insufficient_information');
    assert.equal(result.benefitId, null);
  }
});

test('programme, intake, category and admission restriction failures are definitive', () => {
  for (const field of ['programmeId', 'intakeId', 'studentCategory', 'admitted']) {
    assert.equal(matchAward(merit, { ...facts, [field]: field === 'admitted' ? false : 'different' }).status, 'not_satisfied');
  }
});

test('application period endpoints are inclusive and invalid calendar dates remain unknown', () => {
  assert.equal(matchAward(merit, { ...facts, applicationDate: '2026-12-31' }).status, 'satisfied');
  assert.equal(matchAward(merit, { ...facts, applicationDate: '2027-01-01' }).status, 'not_satisfied');
  assert.equal(matchAward(merit, { ...facts, applicationDate: '2026-02-30' }).status, 'insufficient_information');
});

test('tuition percentage waiver applies to tuition only, uses cap and honours duration', async () => {
  const result = await withAid(['sim-merit'], { scope: 'programme', term: undefined });
  const outcome = result.scholarships;
  assert.equal(outcome.discount, '4000.00');
  assert.deepEqual(outcome.awards[0].allocations.map(row => [row.term, row.discount]), [[1, '2000.00'], [2, '2000.00']]);
  assert.equal(outcome.educationalLiability, '54450.08');
  assert.equal(outcome.cashRequired, '54750.08');
});

test('fixed tuition award cannot exceed tuition owed even when deposits and fees exist', async () => {
  const result = await withAid(['sim-fixed'], { scope: 'courses', courseCodes: ['UCCD2502'], includePeriodCharges: true });
  assert.equal(result.scholarships.discount, '915.48');
  assert.equal(result.scholarships.educationalLiability, '710.00');
  assert.equal(result.scholarships.cashRequired, '1010.00');
});

test('ordinary comparison selects the highest individual amount without combining awards', async () => {
  const { scholarships } = await withAid(undefined);
  assert.equal(scholarships.discount, '2000.00');
  assert.deepEqual(scholarships.awards.map(award => award.awardId), ['sim-merit']);
  assert.equal(scholarships.comparisons.find(row => row.awardId === 'sim-fixed').discount, '1000.00');
});

test('an explicitly authorized pair applies tuition and fee-category discounts separately', async () => {
  const { scholarships } = await withAid(['sim-resource-partner', 'sim-tuition-partner']);
  assert.deepEqual(scholarships.awards.map(award => [award.coverage, award.discount]), [['tuition', '549.29'], ['fee_category', '100.00']]);
  assert.equal(scholarships.discount, '649.29');
  assert.equal(scholarships.educationalLiability, '5553.62');
});

test('non-stackable and larger unapproved combinations have unavailable benefits', async () => {
  for (const awardIds of [['sim-merit', 'sim-fixed'], ['sim-tuition-partner', 'sim-resource-partner', 'sim-fixed']]) {
    const { scholarships } = await withAid(awardIds);
    assert.equal(scholarships.reason, 'stacking_not_authorized');
    assert.equal(scholarships.discount, null);
  }
});

test('an advertised maximum and an absent term cannot produce guaranteed discounts', async () => {
  const max = await withAid(['sim-discretionary']);
  const undated = await withAid(['sim-fixed'], { scope: 'courses', term: undefined, courseCodes: ['UCCA3053'] });
  assert.equal(max.scholarships.discount, null);
  assert.equal(undated.scholarships.discount, null);
});

test('official personalized requests are unavailable even with valid simulation inputs', async () => {
  const response = await service({ ...defaults, action: 'estimate', mode: 'official', courseCodes: ['UCCA3053'] });
  assert.deepEqual(response, { mode: 'official', status: 'unavailable', reason: 'applicable_official_calculation_rules_unavailable', information: null });
  await assert.rejects(service({ action: 'estimate' }), /Select official or simulation/);
});

test('official observation service rejects unapproved and simulation data from its reader', async () => {
  const observations = require('../database/staging/fees.json').programme_estimate_observations;
  for (const supplied of [observations[0], model.categories.Malaysian.programmeReference, estimate(), null]) {
    const run = createFinancialService({ readPublishedProgrammeObservation: async () => supplied });
    assert.deepEqual(await run({ mode: 'official', action: 'programme_information', programmeId: model.programme.id, studentCategory: 'Malaysian' }),
      { mode: 'official', status: 'unavailable', reason: 'approved_information_unavailable', information: null });
  }
});

test('official mode has no runtime dependency on the simulation dataset', () => {
  const output = execFileSync(process.execPath, ['-e', `
    const entry = process.argv[1];
    const { createFinancialService } = require(entry);
    createFinancialService()({mode:'official', action:'estimate'}).then(result => {
      const simulationLoaded = Object.keys(require.cache).some(key => key.includes('ig-model.json') || key.includes('award-fixtures.js'));
      console.log(JSON.stringify({status: result.status, simulationLoaded}));
    });`, require.resolve('../backend/finance/service')], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), { status: 'unavailable', simulationLoaded: false });
});

test('scholarship finder and funding directory have explicit separate classifications', async () => {
  const result = await service({ mode: 'simulation', action: 'scholarship_match', facts });
  assert.equal(result.classification, 'synthetic_simulation');
  assert.equal(result.matches.find(match => match.awardId === 'sim-merit').tierId, 'high');
  const directory = getFinancialAssistanceReview();
  assert.equal(directory.classification, 'evidence_review_preview');
  assert.equal(directory.options.find(row => row.id === 'epf').type, 'withdrawal');
  assert.equal(directory.options.find(row => row.id === 'ptptn').type, 'loan');
  assert.equal((await service({ mode: 'official', action: 'scholarship_match', facts })).status, 'unavailable');
});
