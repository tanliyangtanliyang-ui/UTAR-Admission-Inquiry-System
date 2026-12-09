
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  planProgrammeBudget
} = require('../backend/finance/budget-planner');

const catalogue = require(
  '../data/reference/academic-catalogue.json'
);

function offeringId(programmeId) {
  const offering = catalogue.offerings.find(
    item => item.referenceProgrammeId === programmeId
  );

  assert.ok(offering, 'Expected catalogue offering');
  return offering.offeringId;
}

const baseline = {
  mode: 'academic_reference',
  offeringId: offeringId('utar-cs-kampar'),
  studentCategory: 'Malaysian',
  planningMonths: 36,
  monthlyLivingExpenses: '800.00',
  additionalExpenses: '0.00',
  personalBudget: '5000.00',
  hypotheticalScholarship: '0.00',
  hypotheticalLoan: '0.00'
};

function plan(overrides = {}) {
  return planProgrammeBudget({
    ...baseline,
    ...overrides
  });
}

test('coverage is backend-derived, rounded exactly and visually capped without hiding surplus',()=>{
 let d=plan({personalBudget:'80000.00'});assert.equal(d.coverage.percentage,'91.6');assert.equal(d.coverage.barPercent,91.6);d=plan({personalBudget:'100000.00'});assert.equal(d.coverage.barPercent,100);assert.equal(d.coverage.percentage,'114.5');assert.equal(d.totals.fundingSurplus,'12700.00');d=plan({personalBudget:'0.00'});assert.equal(d.coverage.percentage,'0.0');
});
test('zero net planning cost has no invented percentage or division-by-zero result',()=>{
 const d=plan({monthlyLivingExpenses:'0.00',hypotheticalScholarship:'58500.00',personalBudget:'100.00'});assert.equal(d.totals.netPlanningCost,'0.00');assert.equal(d.coverage.status,'zero_cost');assert.equal(d.coverage.percentage,null);assert.equal(d.coverage.barPercent,0);assert.equal(d.totals.fundingSurplus,'100.00');
});

test('CS baseline uses retained programme fees', () => {
  const result = plan();

  assert.equal(result.status, 'available');
  assert.equal(
    result.classification,
    'academic_budget_planning'
  );
  assert.equal(
    result.totals.indicativeProgrammeFee,
    '58500.00'
  );
  assert.equal(result.totals.livingExpenses, '28800.00');
  assert.equal(result.totals.grossPlanningCost, '87300.00');
  assert.equal(result.totals.netPlanningCost, '87300.00');
  assert.equal(result.totals.fundingShortfall, '82300.00');
  assert.equal(result.totals.fundingSurplus, '0.00');
  assert.equal(result.programme.feeStudyVariant, 'unspecified');
});

test('hypothetical scholarship reduces planning cost', () => {
  const result = plan({
    hypotheticalScholarship: '10000.00'
  });

  assert.equal(result.totals.netPlanningCost, '77300.00');
  assert.equal(result.totals.fundingShortfall, '72300.00');
});

test('loan increases funding without reducing cost', () => {
  const result = plan({
    hypotheticalLoan: '30000.00'
  });

  assert.equal(result.totals.netPlanningCost, '87300.00');
  assert.equal(result.totals.availableFunding, '35000.00');
  assert.equal(result.totals.fundingShortfall, '52300.00');
});

test('additional expenses increase planning cost', () => {
  const result = plan({
    additionalExpenses: '1500.00'
  });

  assert.equal(result.totals.grossPlanningCost, '88800.00');
});

test('surplus is separated from shortfall', () => {
  const result = plan({
    personalBudget: '100000.00'
  });

  assert.equal(result.totals.fundingShortfall, '0.00');
  assert.equal(result.totals.fundingSurplus, '12700.00');
});

test('exactly funded scenario has zero balance', () => {
  const result = plan({
    personalBudget: '87300.00'
  });

  assert.equal(result.totals.fundingShortfall, '0.00');
  assert.equal(result.totals.fundingSurplus, '0.00');
});

test('monetary arithmetic preserves exact cents', () => {
  const result = plan({
    monthlyLivingExpenses: '800.01',
    additionalExpenses: '0.01'
  });

  assert.equal(result.totals.livingExpenses, '28800.36');
  assert.equal(result.totals.grossPlanningCost, '87300.37');
});

test('ISE uses indicative reference, not synthetic model', () => {
  const result = plan({
    offeringId: offeringId('utar-ise-kampar')
  });

  assert.equal(result.status, 'available');
  assert.equal(
    result.totals.indicativeProgrammeFee,
    '58450.00'
  );
  assert.equal(result.detailedSimulationAuthorized, false);
});

test('international CS retains its own fee and tax note', () => {
  const result = plan({
    studentCategory: 'international'
  });

  assert.equal(result.status, 'available');
  assert.equal(
    result.totals.indicativeProgrammeFee,
    '82050.00'
  );
  assert.match(result.reference.taxNote, /6% SST/);
});

test('unknown offering never becomes a zero-fee plan', () => {
  const result = plan({
    offeringId: 'unknown-offering'
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.totals, null);
});

test('unverified CS study mode is not substituted', () => {
  const result = plan({
    studyMode: 'full_time'
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.totals, null);
});

test('legacy undergraduate budget path rejects postgraduate scope', () => {
  const postgraduate = catalogue.offerings.find(
    item =>
      item.qualificationLevel === 'postgraduate' &&
      /Doctor of Philosophy.*Computer Science/i
        .test(item.displayLabel)
  );

  assert.ok(postgraduate);

  const result = plan({
    offeringId: postgraduate.offeringId,
    studentCategory: 'international',
    studyMode: 'full_time'
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.totals, null);
});

const invalidCases = [
  ['negative expenses', { monthlyLivingExpenses: '-1' }],
  ['fractional cents', { additionalExpenses: '0.001' }],
  ['numeric money', { personalBudget: 5000 }],
  ['negative loan', { hypotheticalLoan: '-1000' }],
  ['excess scholarship', { hypotheticalScholarship: '58500.01' }],
  ['zero duration', { planningMonths: 0 }],
  ['fractional duration', { planningMonths: 36.5 }],
  ['excess duration', { planningMonths: 241 }],
  ['invalid category', { studentCategory: 'unknown' }],
  ['invalid study mode', { studyMode: 'unknown' }],
  ['official mode', { mode: 'official' }],
  ['simulation mode', { mode: 'simulation' }],
  ['client fee override', { programmeFee: '1.00' }],
  ['unsupported intake', { intakeId: '2027-01' }],
  ['invented eligibility', { eligible: true }]
];

for (const [name, overrides] of invalidCases) {
  test(`rejects ${name}`, () => {
    assert.throws(() => plan(overrides));
  });
}

test('missing assumptions are not silently zeroed', () => {
  const input = { ...baseline };
  delete input.hypotheticalLoan;

  assert.throws(() => planProgrammeBudget(input));
});

test('planning does not authorize official calculations', () => {
  const result = plan();

  assert.equal(result.officialCalculationsEnabled, false);
  assert.equal(result.detailedSimulationAuthorized, false);
  assert.equal(result.eligibilityDetermination, 'not_evaluated');
  assert.ok(result.reference.sources.length > 0);
});
