'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { cents, decimal, round, percentage } = require('../backend/finance/money');

const academic = require('../database/staging/academic.json');
const fees = require('../database/staging/fees.json');
const review = require('../database/staging/phase-2d-a-review.json');
const sources = require('../database/staging/sources.json').sources;
const supplement = require('../database/staging/review-source-supplement.json');
const root = path.resolve(__dirname, '..');
const destination = path.join(root, 'data', 'simulation', 'ig-model.json');
const publishedCredits = academic.programme.published_total_credits;
const version = 'ig-hybrid-v1';
const sourceMap = new Map([...sources, ...supplement].map(source => [source.source_id, source]));

function checkEvidence(relative, hash) {
  assert(!path.isAbsolute(relative));
  const file = fs.realpathSync(path.join(root, relative));
  assert(file.startsWith(root + path.sep));
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash);
}

function evidence(sourceId) {
  const source = sourceMap.get(sourceId);
  assert(source?.evidence_file && source.url_check.accessible);
  checkEvidence(source.evidence_file, source.sha256);
  return { sourceId, url: source.url_check.final_url, file: source.evidence_file, sha256: source.sha256,
    collectedAt: source.collected_at, effectivePeriod: source.effective_period };
}

const assumptions = {
  'A-PLAN': 'Nine modelled billing periods over three years. Year folders are evidence of grouping only. Unassigned academic credits are priced in plan estimates and have no official course codes.',
  'A-ELECTIVES': 'Representative pathway chooses three general IT electives, one Option 1 and one Option 2. Choices may change without changing pathway credit totals.',
  'A-MY-ALLOCATION': 'RM1,690 for synthetic registration, annual resources and trimester services. Allocation uses a modest domestic charge pattern and the illustration target.',
  'A-INT-ALLOCATION': 'RM14,340 model budget uses the separate grouped other-fee figure as a calibration cue. The individual simulated charges and their tax basis are independently assumed.',
  'A-RATES': 'Tuition reference less modelled non-tuition, divided by 124 credits. Display rate is rounded for display only. Final line values use the exact ratio.',
  'A-COURSE-PRICE': 'Two fixed course prices derived from baseline are shifted by opposite RM30 amounts to demonstrate course-specific pricing while preserving the reference pathway total. The graphics option has a conditional RM25 simulated equipment charge.',
  'A-RECURRENCE': 'Fixed charges occur in term 1, annual charges in terms 1, 4 and 7, and term charges once per term.',
  'A-DEPOSIT': 'Refundable deposits are assumed cash requirements outside the calibration total and educational liability.',
  'A-TAX': 'Tax is off by default. The optional international scenario adds a 6% synthetic charge on net-of-transfer tuition before scholarship deductions. Tax excludes other charges, deposits and external funding. All model amounts are pre-tax.',
  'A-ROUNDING': 'Half up to the nearest sen per tuition line and per term tax line. An independent whole-programme reference comparison tolerates up to RM0.20 of line rounding.',
  'A-TRANSFER': 'Hypothetically approved transfers reduce the selected course charge proportionally, with a 12-credit scenario limit and a separate RM100 charge per affected course. Registered credits in the simulator are selected credits before any transfer adjustment.',
  'A-EXEMPTION': 'A hypothetical exemption requires a distinct comparable-credit replacement. The replacement is billed at its configured price. Exemption itself gives no discount or transfer credits.',
  'A-SCHOLARSHIP': 'Named simulated award fixtures are hypothetical. Duration, caps, qualification tiers and stacking permission are configured in the fixture catalogue.'
};

const termSpecs = [
  [12, 'UCCD1004', 'UCCD1203', 'UCCT1013'],
  [16, 'UCCD1024', 'UCCN1004', 'UCCD1133'],
  [15, 'UCCA2403', 'UCCD2103'],
  [15, 'UCCD2003', 'UCCD2044', 'UCCD2043'],
  [15, 'UCCD2303', 'UCCD2323', 'UCCN1223'],
  [12, 'UCCA2513', 'UCCD2502'],
  [15, 'UCCA3583', 'UCCD2213', 'UCCD3053', 'general:0', 'option1:0'],
  [14, 'UCCA3596', 'UCCA2103', 'general:1'],
  [10, 'UCCD3023', 'general:2', 'option2:0']
];
const groupByFolder = { 'Elective Courses': 'general', 'Option 1': 'option1', 'Option 2': 'option2' };
const groups = {
  general: { count: 3, defaultCodes: ['UCCA3053', 'UCCD2063', 'UCCD3253'] },
  option1: { count: 1, defaultCodes: ['UCCA3123'] },
  option2: { count: 1, defaultCodes: ['UCCA3224'] }
};

const courseRows = {};
for (const row of review.it_course_observations) {
  assert(!Object.hasOwn(courseRows, row.course_code));
  assert(Number.isSafeInteger(row.credits_as_printed) && row.credits_as_printed > 0);
  checkEvidence(row.local_file, row.sha256);
  const group = groupByFolder[row.supplied_folder_group] ?? null;
  const position = termSpecs.findIndex(([, ...items]) => items.includes(row.course_code));
  courseRows[row.course_code] = {
    code: row.course_code, name: row.name, credits: row.credits_as_printed,
    category: group ? 'modelled_elective' : 'modelled_core', electiveGroup: group,
    officialRequiredStatus: null, modelledCoreTerm: position < 0 ? null : position + 1,
    modelledElectiveTerms: group ? termSpecs.flatMap(([, ...items], i) => items.some(x => x.startsWith(`${group}:`)) ? [i + 1] : []) : [],
    observedTimetableMentions: row.october_2026_timetable_code_mentions,
    academicEvidence: { id: row.record_id, classification: 'academic_source_observation', file: row.local_file, sha256: row.sha256, locator: row.field_locator,
      officialFormUrl: row.official_public_form_url, timetableSourceId: 'review-fict-ig-timetable' },
    prices: {}
  };
}
assert.equal(Object.keys(courseRows).length, 45);
for (const [id, group] of Object.entries(groups)) {
  group.codes = Object.values(courseRows).filter(c => c.electiveGroup === id).map(c => c.code);
  assert.equal(group.defaultCodes.length, group.count);
  assert(new Set(group.codes.map(code => courseRows[code].credits)).size === 1);
  assert(group.defaultCodes.every(code => group.codes.includes(code)));
}

function resolveDefault(item) {
  if (!item.includes(':')) return item;
  const [group, index] = item.split(':');
  return groups[group].defaultCodes[Number(index)];
}

const terms = termSpecs.map(([targetCredits, ...slots], i) => {
  const selectedCredits = slots.reduce((total, slot) => total + courseRows[resolveDefault(slot)].credits, 0);
  assert(selectedCredits <= targetCredits);
  return { term: i + 1, modelledYear: Math.floor(i / 3) + 1, trimesterInYear: i % 3 + 1, slots,
    unassignedCredits: targetCredits - selectedCredits, targetCredits };
});
assert.equal(terms.reduce((total, term) => total + term.targetCredits, 0), publishedCredits);
const defaults = terms.flatMap(term => term.slots.map(resolveDefault));
assert.equal(new Set(defaults).size, defaults.length);
for (const [id, group] of Object.entries(groups)) {
  const expectedSlots = Array.from({ length: group.count }, (_, index) => `${id}:${index}`);
  assert.deepEqual(terms.flatMap(term => term.slots).filter(slot => slot.startsWith(`${id}:`)).sort(), expectedSlots);
}

const categories = {};
for (const studentCategory of ['Malaysian', 'international']) {
  const international = studentCategory === 'international';
  const observation = fees.programme_estimate_observations.find(row => row.student_category === studentCategory);
  assert.equal(observation.value_kind, 'published_programme_estimate');
  const allocations = international ? [900, 8100, 1600, 60, 500] : [400, 0, 250, 60, 300];
  const charge = (id, amount, frequency, category, assumptionId) => ({ id, amount: `${amount}.00`, frequency, category, assumptionId });
  const [registration, administration, annual, services, deposit] = allocations;
  const allocationAssumption = international ? 'A-INT-ALLOCATION' : 'A-MY-ALLOCATION';
  const charges = [
    charge('registration', registration, 'programme', 'mandatory_other', allocationAssumption),
    ...(administration ? [charge('administration', administration, 'programme', 'mandatory_other', allocationAssumption)] : []),
    charge('annual_resources', annual, 'year', 'mandatory_other', allocationAssumption),
    charge('trimester_services', services, 'term', 'mandatory_other', allocationAssumption),
    charge('refundable_deposit', deposit, 'programme', 'refundable_deposit', 'A-DEPOSIT')
  ];
  const units = { programme: 1n, year: 3n, term: 9n };
  const other = charges.filter(row => row.category === 'mandatory_other')
    .reduce((sum, row) => sum + cents(row.amount) * units[row.frequency], 0n);
  assert.equal(other, international ? 1434000n : 169000n);
  const tuition = cents(observation.amount) - other;
  assert(tuition > 0n);
  const tuitionFor = credits => round(tuition * BigInt(credits), BigInt(publishedCredits));
  const tax = international ? { percent: '6.00', baseCategories: ['tuition'], assumptionId: 'A-TAX' } : null;
  if (tax) assert.equal(percentage(tax.percent), 600n);
  for (const course of Object.values(courseRows)) {
    const fixedShift = { UCCD2323: 3000n, UCCD2303: -3000n }[course.code];
    const amount = tuitionFor(course.credits) + (fixedShift ?? 0n);
    assert(amount >= 0n);
    course.prices[studentCategory] = {
      classification: 'synthetic_simulation', modelVersion: version, basis: fixedShift === undefined ? 'per_credit' : 'per_course',
      suggestedCourseTuition: decimal(amount), assumptionIds: ['A-RATES', 'A-ROUNDING', ...(fixedShift === undefined ? [] : ['A-COURSE-PRICE'])],
      additionalCharges: course.code === 'UCCD3084' ? [charge('graphics_equipment', 25, 'course', 'mandatory_other', 'A-COURSE-PRICE')] : []
    };
  }
  const baseline = defaults.reduce((sum, code) => sum + cents(courseRows[code].prices[studentCategory].suggestedCourseTuition), 0n) +
    terms.reduce((sum, term) => sum + tuitionFor(term.unassignedCredits), 0n);
  const difference = baseline + other - cents(observation.amount);
  assert(difference >= -20n && difference <= 20n);
  categories[studentCategory] = {
    programmeReference: { recordId: observation.internal_id, amount: observation.amount, variationPercent: observation.variation_percent,
      taxNote: observation.tax_note, effectiveFrom: observation.effective_from, sourceId: 'utar-programme',
      classification: 'published_reference_observation', independentApproval: null },
    pricing: { classification: 'synthetic_simulation', tuitionPool: decimal(tuition), creditDenominator: publishedCredits, displayedBaseRate: decimal(round(tuition, BigInt(publishedCredits))),
      modelledMandatoryAllocation: decimal(other), charges, optionalTax: tax,
      assumptionIds: [allocationAssumption, 'A-RATES', 'A-ROUNDING', 'A-RECURRENCE', 'A-DEPOSIT', 'A-TAX'] },
    reconciliation: { roundedTuition: decimal(baseline), mandatoryOther: decimal(other), educationalCost: decimal(baseline + other),
      difference: decimal(difference), tolerance: '0.20', refundableDepositOutsideReference: `${deposit}.00` }
  };
}

const sourceIds = ['utar-programme', 'mqr-fa14998', 'utar-international-fees', 'utar-credit-transfer', 'utar-credit-policy-r20',
  'utar-top-achievers-current', 'utar-scholarship-faq', 'review-fict-ig-timetable', 'review-fict-oct-masterlist', 'review-fict-oct-action'];
const grouped = fees.international_2026_group_observation;
assert.equal(grouped.individual_ig_amount, null);
const model = {
  classification: 'synthetic_simulation', modelVersion: version, currency: 'MYR', independentlyApproved: false,
  programme: { id: academic.programme.internal_id, alias: 'IG', name: academic.programme.official_name, campus: academic.programme.campus,
    years: academic.programme.duration_years, credits: publishedCredits, referenceSourceIds: ['utar-programme', 'mqr-fa14998', 'review-fict-ig-timetable'] },
  references: { groupedInternational: { sourceId: 'utar-international-fees', recordId: grouped.internal_id, scope: grouped.value_kind,
    effectivePeriod: grouped.effective_period_text, otherFees: grouped.other_fees_amount,
    tuitionRange: [grouped.tuition_min_amount, grouped.tuition_max_amount], totalRange: [grouped.total_min_amount, grouped.total_max_amount],
    otherFeeObservations: fees.international_general_other_fees.map(row => ({ recordId: row.internal_id, name: row.fee_name, amount: row.amount,
      sourceScope: row.scope, timing: row.published_frequency, taxBasis: row.tax_basis_text })) },
  sources: sourceIds.map(evidence) },
  assumptions, rounding: 'half_up_per_line', transfer: { maxCredits: 12, processingPerCourse: '100.00', assumptionId: 'A-TRANSFER' },
  electiveGroups: groups, terms, courses: courseRows, categories
};
for (const category of Object.values(categories)) {
  assert.equal(category.programmeReference.independentApproval, null);
  assert(category.pricing.charges.every(row => Object.hasOwn(assumptions, row.assumptionId)));
}
assert.equal(model.classification, 'synthetic_simulation');
assert(!model.independentlyApproved);
const serialized = JSON.stringify(model, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert.equal(fs.readFileSync(destination, 'utf8'), serialized, 'Generated simulation model differs from current inputs');
} else {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, serialized);
}
console.log(JSON.stringify({ phase: '2E', result: 'PASS', modelVersion: version, courses: Object.keys(courseRows).length,
  planCourses: defaults.length, plannedCredits: publishedCredits, unassignedCredits: terms.reduce((sum, term) => sum + term.unassignedCredits, 0),
  reconciliation: Object.fromEntries(Object.entries(categories).map(([key, value]) => [key, value.reconciliation])), databaseAccess: false }, null, 2));
