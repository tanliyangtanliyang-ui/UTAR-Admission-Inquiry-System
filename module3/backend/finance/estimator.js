'use strict';

const { resolveProgramme } = require('./programme-registry');
const { cents, decimal, percentage, round } = require('./money');

function createEstimator(model) {
function readTerm(term) {
  if (!Number.isInteger(term) || term < 1 || term > model.terms.length) throw new RangeError('Invalid modelled term');
  return term;
}

function courseFor(code) {
  if (typeof code !== 'string' || !Object.hasOwn(model.courses, code)) throw new RangeError('Unknown course code');
  return model.courses[code];
}

function distinct(values) {
  if (new Set(values).size !== values.length) throw new RangeError('Duplicate course or choice');
}

function resolvePathway(electives = {}) {
  if (!electives || typeof electives !== 'object' || Array.isArray(electives)) throw new TypeError('Elective choices must be grouped');
  if (Object.keys(electives).some(group => !Object.hasOwn(model.electiveGroups, group))) throw new RangeError('Unknown elective group');
  const selections = {};
  for (const [group, config] of Object.entries(model.electiveGroups)) {
    const picked = Object.hasOwn(electives, group) ? electives[group] : config.defaultCodes;
    if (!Array.isArray(picked) || picked.length !== config.count || picked.some(code => !config.codes.includes(code))) {
      throw new RangeError(`Choose ${config.count} from elective group ${group}`);
    }
    distinct(picked);
    selections[group] = picked;
  }
  return model.terms.map(term => ({ ...term, codes: term.slots.map(slot => {
    if (!slot.includes(':')) return slot;
    const [group, index] = slot.split(':');
    return selections[group][Number(index)];
  }) }));
}

function courseSelection(request) {
  if (request.scope === 'courses') {
    if (!Array.isArray(request.courseCodes) || request.courseCodes.length === 0) throw new RangeError('Select at least one course');
    distinct(request.courseCodes);
    const courses = request.courseCodes.map(courseFor);
    for (const [group, { count }] of Object.entries(model.electiveGroups)) {
      if (courses.filter(course => course.electiveGroup === group).length > count) throw new RangeError(`Too many selections for ${group}`);
    }
    if (request.electives !== undefined) throw new RangeError('Elective pathway choices apply only to programme or trimester scopes');
    return [{ term: request.term === undefined ? null : readTerm(request.term), codes: request.courseCodes, unassignedCredits: 0 }];
  }
  if (request.courseCodes !== undefined) throw new RangeError('Custom courses require course scope');
  const plan = resolvePathway(request.electives);
  if (request.scope === 'trimester') return [plan[readTerm(request.term) - 1]];
  if (request.scope === 'programme' && request.term === undefined) return plan;
  throw new RangeError('Invalid estimation scope or term');
}

function readAdjustments(request, selection) {
  const selected = new Set(selection.flatMap(term => term.codes));
  const transfers = new Map();
  const replacementByCourse = new Map();
  const usedReplacements = new Set();
  let transferredCredits = 0;
  for (const [field, value] of [['transfers', request.transfers], ['exemptions', request.exemptions]]) {
    if (value !== undefined && !Array.isArray(value)) throw new TypeError(`${field} must be an array`);
  }
  for (const { courseCode, approvedCredits, approved } of request.transfers ?? []) {
    const course = courseFor(courseCode);
    if (!selected.has(courseCode) || transfers.has(courseCode) || approved !== true ||
        !Number.isInteger(approvedCredits) || approvedCredits <= 0 || approvedCredits > course.credits) {
      throw new RangeError('Transfer needs explicit hypothetical approval, a selected course and a valid credit quantity');
    }
    transfers.set(courseCode, approvedCredits);
    transferredCredits += approvedCredits;
  }
  if (transferredCredits > model.transfer.maxCredits) throw new RangeError('Transfer exceeds the scenario limit');
  for (const { courseCode, replacementCode, approved } of request.exemptions ?? []) {
    const original = courseFor(courseCode);
    const replacement = courseFor(replacementCode);
    if (!selected.has(courseCode) || transfers.has(courseCode) || replacementByCourse.has(courseCode) || approved !== true ||
        selected.has(replacementCode) || usedReplacements.has(replacementCode) || original.credits !== replacement.credits ||
        original.electiveGroup !== replacement.electiveGroup) {
      throw new RangeError('Exemption needs an unused, equal-credit replacement in the same course group and explicit hypothetical approval');
    }
    replacementByCourse.set(courseCode, replacementCode);
    usedReplacements.add(replacementCode);
  }
  return { transfers, replacementByCourse, transferredCredits };
}

function programmeChargeApplies(frequency, term) {
  switch (frequency) {
    case 'programme': return term === model.terms[0].term;
    case 'year': return term === model.terms.find(t => t.modelledYear === model.terms.find(row => row.term === term)?.modelledYear)?.term;
    case 'term': return true;
    default: throw new RangeError('Unknown charge frequency');
  }
}


function estimateSimulation(request) {
  if (request?.mode !== 'simulation') {
    throw new RangeError('Select simulation mode explicitly');
  }

  if (
    request.programmeId !== undefined &&
    request.programmeId !== model.programme.id
  ) {
    throw new RangeError(
      'Programme outside selected financial model'
    );
  }

  if (!Object.hasOwn(model.categories, request.studentCategory)) {
    throw new RangeError('Unknown student category');
  }

  for (const flag of ['includePeriodCharges', 'includeDeposit', 'includeTax']) {
    if (request[flag] !== undefined && typeof request[flag] !== 'boolean') throw new TypeError(`${flag} must be boolean`);
  }
  const selection = courseSelection(request);
  const { transfers, replacementByCourse, transferredCredits } = readAdjustments(request, selection);
  const { pricing, programmeReference } = model.categories[request.studentCategory];
  const includePeriodCharges = request.includePeriodCharges ?? request.scope !== 'courses';
  const includeDeposit = request.includeDeposit ?? includePeriodCharges;
  if (selection.some(t => t.term === null) && (includePeriodCharges || includeDeposit)) {
    throw new RangeError('Specify a modelled term for calendar charges or deposits');
  }
  const lines = [];
  const addLine = (term, feeCode, category, amount, assumptionIds, details = {}) => {
    lines.push({ term, feeCode, category, amount: decimal(amount), assumptionIds, ...details });
  };
  const fromCredits = count => round(cents(pricing.tuitionPool) * BigInt(count), BigInt(pricing.creditDenominator));
  let plannedCredits = 0;
  let registeredCredits = 0;
  let chargeableCredits = 0;
  const adjustments = [];
  for (const { term, codes, unassignedCredits } of selection) {
    const termStart = lines.length;
    for (const code of codes) {
      const replacement = replacementByCourse.get(code);
      const course = courseFor(replacement ?? code);
      const price = course.prices[request.studentCategory];
      const transferred = transfers.get(code) ?? 0;
      const billable = course.credits - transferred;
      const base = price.basis === 'per_course' ? cents(price.suggestedCourseTuition) : fromCredits(course.credits);
      const amount = price.basis === 'per_course'
        ? round(base * BigInt(billable), BigInt(course.credits)) : fromCredits(billable);
      plannedCredits += course.credits;
      registeredCredits += course.credits;
      chargeableCredits += billable;
      addLine(term, 'course_tuition', 'tuition', amount, [...price.assumptionIds,
        ...(transferred ? ['A-TRANSFER'] : []), ...(replacement ? ['A-EXEMPTION'] : [])],
      { courseCode: course.code, courseName: course.name, basis: price.basis, courseCredits: course.credits,
        registeredCredits: course.credits, transferredCredits: transferred, chargeableCredits: billable,
        grossTuition: decimal(base), transferReduction: decimal(base - amount), replacesCourseCode: replacement ? code : null,
        academicEvidence: course.academicEvidence, classification: 'synthetic_simulation' });
      if (replacement) adjustments.push({ type: 'exemption_with_replacement', exemptCourseCode: code, replacementCourseCode: replacement,
        exemptionDiscount: '0.00', replacedCredits: course.credits, assumptionId: 'A-EXEMPTION' });
      if (transferred) {
        adjustments.push({ type: 'transfer', courseCode: code, credits: transferred, tuitionReduction: decimal(base - amount), assumptionId: 'A-TRANSFER' });
        addLine(term, 'transfer_processing', 'processing', cents(model.transfer.processingPerCourse), ['A-TRANSFER'], { courseCode: code });
      }
      if (billable > 0) for (const charge of price.additionalCharges) {
        addLine(term, charge.id, charge.category, cents(charge.amount), [charge.assumptionId], { courseCode: course.code });
      }
    }
    if (unassignedCredits) {
      const amount = fromCredits(unassignedCredits);
      plannedCredits += unassignedCredits;
      registeredCredits += unassignedCredits;
      chargeableCredits += unassignedCredits;
      addLine(term, 'unassigned_academic_tuition', 'tuition', amount, ['A-PLAN', 'A-RATES', 'A-ROUNDING'],
        { courseCode: null, chargeableCredits: unassignedCredits, basis: 'per_credit' });
    }
    for (const charge of pricing.charges) {
      const enabled = charge.category === 'refundable_deposit' ? includeDeposit : includePeriodCharges;
      if (enabled && programmeChargeApplies(charge.frequency, term)) {
        addLine(term, charge.id, charge.category, cents(charge.amount), [charge.assumptionId, 'A-RECURRENCE'], { frequency: charge.frequency });
      }
    }
    if (request.includeTax && !pricing.optionalTax) throw new RangeError('No optional tax configured for this student category');
    if (request.includeTax) {
      const { percent, baseCategories } = pricing.optionalTax;
      const chargeCategories = ['tuition', 'mandatory_other', 'processing'];
      if (!baseCategories?.length || !baseCategories.every(category => chargeCategories.includes(category))) {
        throw new RangeError('Unsupported simulation tax base');
      }
      const taxBase = lines.slice(termStart).filter(line => baseCategories.includes(line.category))
        .reduce((sum, line) => sum + cents(line.amount), 0n);
      addLine(term, 'simulated_service_tax', 'tax', round(taxBase * percentage(percent), 10000n), ['A-TAX', 'A-ROUNDING'],
        { taxableBase: decimal(taxBase), percent, bases: baseCategories });
    }
  }
  const totals = { tuition: 0n, mandatory_other: 0n, processing: 0n, tax: 0n, refundable_deposit: 0n };
  for (const line of lines) totals[line.category] += cents(line.amount);
  const liability = totals.tuition + totals.mandatory_other + totals.processing + totals.tax;
  const used = new Set(['A-RATES', 'A-ROUNDING', ...lines.flatMap(line => line.assumptionIds)]);
  if (request.scope !== 'courses') for (const id of ['A-PLAN', 'A-ELECTIVES']) used.add(id);
  const sourceIds = new Set([programmeReference.sourceId, ...model.programme.referenceSourceIds]);
  return {
    status: 'estimated', mode: 'simulation', classification: 'synthetic_simulation', modelVersion: model.modelVersion,
    label: 'Academic simulation', currency: model.currency, studentCategory: request.studentCategory, scope: request.scope,
    rounding: model.rounding, programmeReference, displayedBaseRate: pricing.displayedBaseRate,
    scenarioOptions: { includePeriodCharges, includeDeposit, includeTax: request.includeTax === true },
    credits: { planned: plannedCredits, registered: registeredCredits, transferred: transferredCredits, chargeable: chargeableCredits,
      exemptions: replacementByCourse.size, unassigned: selection.reduce((sum, t) => sum + t.unassignedCredits, 0) },
    adjustments, lines, totals: { tuition: decimal(totals.tuition), mandatoryOther: decimal(totals.mandatory_other),
      processing: decimal(totals.processing), tax: decimal(totals.tax), refundableDeposit: decimal(totals.refundable_deposit),
      educationalLiability: decimal(liability), cashRequired: decimal(liability + totals.refundable_deposit) },
    assumptions: Object.fromEntries([...used].map(id => [id, model.assumptions[id]])),
    referenceSources: model.references.sources.filter(source => sourceIds.has(source.sourceId))
  };
}

function validateSimulationSelection(request) {
  readAdjustments(request, courseSelection(request));
}

return { estimateSimulation, resolvePathway, validateSimulationSelection };
}
function estimateSimulation(request) { const {model}=resolveProgramme(request); return createEstimator(model).estimateSimulation(request); }
function resolvePathway(electives, selection) { return createEstimator(resolveProgramme(selection).model).resolvePathway(electives); }
function validateSimulationSelection(request) { return createEstimator(resolveProgramme(request).model).validateSimulationSelection(request); }
module.exports = { createEstimator, estimateSimulation, resolvePathway, validateSimulationSelection };
