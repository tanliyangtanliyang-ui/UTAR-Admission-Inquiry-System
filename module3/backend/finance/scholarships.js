'use strict';

const { cents, decimal, percentage, round, scaled } = require('./money');

const SATISFIED = 'satisfied';
const NOT_SATISFIED = 'not_satisfied';
const UNKNOWN = 'insufficient_information';

function conditionValue(type, value) {
  if (type === 'integer' && Number.isSafeInteger(value) && value >= 0) return value;
  if (type === 'decimal') return scaled(value, 4);
  if (type === 'boolean' && typeof value === 'boolean') return value;
  if (type === 'text' && typeof value === 'string' && value.trim()) return value;
  if (type === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
  }
  throw new TypeError('Invalid condition value');
}

function evaluateCondition(condition, facts) {
  if (!Object.hasOwn(facts, condition.field) || facts[condition.field] == null) return UNKNOWN;
  try {
    const actual = conditionValue(condition.type, facts[condition.field]);
    const expected = condition.op === 'in' ? condition.value.map(value => conditionValue(condition.type, value))
      : conditionValue(condition.type, condition.value);
    switch (condition.op) {
      case 'eq': return actual === expected ? SATISFIED : NOT_SATISFIED;
      case 'in': return expected.includes(actual) ? SATISFIED : NOT_SATISFIED;
      case 'gt': return actual > expected ? SATISFIED : NOT_SATISFIED;
      case 'gte': return actual >= expected ? SATISFIED : NOT_SATISFIED;
      case 'lt': return actual < expected ? SATISFIED : NOT_SATISFIED;
      case 'lte': return actual <= expected ? SATISFIED : NOT_SATISFIED;
      default: return UNKNOWN;
    }
  } catch (error) {
    if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
    return UNKNOWN;
  }
}

function evaluateGroups(groups, facts) {
  if (!groups?.length) return { status: UNKNOWN, groups: [] };
  const traces = groups.map(group => ({
    conditions: group.map(condition => ({ ...condition, status: evaluateCondition(condition, facts) }))
  }));
  for (const trace of traces) {
    const statuses = trace.conditions.map(condition => condition.status);
    trace.status = statuses.includes(NOT_SATISFIED) ? NOT_SATISFIED
      : statuses.length && statuses.every(status => status === SATISFIED) ? SATISFIED : UNKNOWN;
  }
  const statuses = traces.map(trace => trace.status);
  return { status: statuses.includes(SATISFIED) ? SATISFIED : statuses.every(status => status === NOT_SATISFIED) ? NOT_SATISFIED : UNKNOWN,
    groups: traces };
}

function matchAward(award, facts = {}) {
  const general = evaluateGroups(award.groups, facts);
  const tiers = (award.tiers ?? []).map(tier => ({ tierId: tier.id, benefitId: tier.benefitId, ...evaluateGroups(tier.groups, facts) }));
  // Tiers are explicitly ordered. A missing higher-tier fact leaves the benefit unresolved.
  const firstPotential = tiers.find(tier => tier.status !== NOT_SATISFIED);
  const status = general.status === NOT_SATISFIED || (tiers.length > 0 && !firstPotential) ? NOT_SATISFIED
    : general.status === SATISFIED && firstPotential?.status === SATISFIED ? SATISFIED : UNKNOWN;
  return { awardId: award.id, name: award.name, status, general, tiers,
    tierId: status === SATISFIED ? firstPotential.tierId : null,
    benefitId: status === SATISFIED ? firstPotential.benefitId : null };
}

function validTerm(term) {
  return Number.isSafeInteger(term) && term > 0;
}

function benefitFor(benefit, balances) {
  if (!benefit || benefit.valueStatus !== 'defined_simulation' || !validTerm(benefit.startsInTerm) || !validTerm(benefit.durationTerms)) return null;
  const matched = balances.filter(line => (benefit.coverage === 'tuition' && line.category === 'tuition') ||
    (benefit.coverage === 'fee_category' && line.category === 'mandatory_other' && line.feeCode === benefit.feeCode));
  if (matched.some(line => line.term === null)) return null;
  const cap = benefit.cap === null ? null : cents(benefit.cap);
  const endsBefore = benefit.startsInTerm + benefit.durationTerms;
  const candidates = matched.filter(line => line.term >= benefit.startsInTerm && line.term < endsBefore);
  const amountPerTerm = benefit.kind === 'fixed' ? cents(benefit.amount) : null;
  const pct = benefit.kind === 'percentage' ? percentage(benefit.percent) : null;
  if (amountPerTerm === null && pct === null) return null;
  if (benefit.coverage !== 'tuition' && (benefit.coverage !== 'fee_category' || !benefit.feeCode)) return null;
  const allocations = [];
  for (const term of new Set(candidates.map(row => row.term))) {
    const lines = candidates.filter(line => line.term === term);
    const base = lines.reduce((sum, line) => sum + line.balance, 0n);
    const uncapped = amountPerTerm ?? round(base * pct, 10000n);
    const allowed = [uncapped, base, ...(cap === null ? [] : [cap])].reduce((least, number) => number < least ? number : least);
    let remainder = allowed;
    for (const line of lines) {
      const discount = remainder < line.balance ? remainder : line.balance;
      line.balance -= discount;
      remainder -= discount;
    }
    allocations.push({ term, coveredBase: decimal(base), discount: decimal(allowed) });
  }
  return { durationTerms: benefit.durationTerms, startsInTerm: benefit.startsInTerm,
    accountingPeriod: 'per_term', coverage: benefit.coverage, feeCode: benefit.feeCode ?? null,
    kind: benefit.kind, amountPerTerm: benefit.amount ?? null, percent: benefit.percent ?? null, capPerTerm: benefit.cap,
    allocations, discount: decimal(allocations.reduce((sum, row) => sum + cents(row.discount), 0n)) };
}

function calculateAwards(estimate, matches, catalogue, selection) {
  if (estimate.mode !== 'simulation' || estimate.classification !== 'synthetic_simulation') throw new RangeError('A simulation estimate is required');
  if (catalogue.classification !== 'synthetic_simulation' || catalogue.modelVersion !== estimate.modelVersion) throw new RangeError('A simulation award catalogue is required');
  const configById = new Map(catalogue.awards.map(award => [award.id, award]));
  const resultById = new Map(matches.map(match => [match.awardId, match]));
  const unavailable = reason => ({ status: UNKNOWN, reason, awards: [], discount: null, educationalLiability: null, cashRequired: null });
  const simulate = ids => {
    const balances = estimate.lines.map(line => ({ ...line, balance: cents(line.amount) }));
    const awards = [];
    for (const id of ids) {
      const match = resultById.get(id);
      const config = configById.get(id);
      if (match?.status !== SATISFIED || !config || !Object.hasOwn(config.benefits, match.benefitId)) return null;
      const benefit = benefitFor(config.benefits[match.benefitId], balances);
      if (!benefit) return null;
      awards.push({ awardId: id, tierId: match.tierId, benefitId: match.benefitId, ...benefit });
    }
    const discount = awards.reduce((sum, award) => sum + cents(award.discount), 0n);
    return { status: 'estimated', awards, discount: decimal(discount),
      educationalLiability: decimal(cents(estimate.totals.educationalLiability) - discount),
      cashRequired: decimal(cents(estimate.totals.cashRequired) - discount) };
  };

  const comparisons = catalogue.awards.map(({ id }) => {
    const single = simulate([id]);
    return { awardId: id, status: single ? 'estimated' : resultById.get(id)?.status === NOT_SATISFIED ? NOT_SATISFIED : UNKNOWN,
      discount: single?.discount ?? null };
  });
  // All scenario amounts reuse the same allocator as the selected result.
  const describeScenario = (id, ids, name, selectionType) => {
    const calculated = simulate(ids);
    const eligibility = ids.map(key => resultById.get(key)?.status ?? UNKNOWN);
    const eligibilityStatus = eligibility.includes(NOT_SATISFIED) ? NOT_SATISFIED : eligibility.every(value=>value===SATISFIED) ? SATISFIED : UNKNOWN;
    return { scenarioId:id, awardIds:ids, name, selectionType, eligibilityStatus,
      status:calculated?'estimated':eligibilityStatus===NOT_SATISFIED?NOT_SATISFIED:UNKNOWN,
      reason:calculated?null:eligibilityStatus===SATISFIED?'benefit_not_calculable':'eligibility_not_established',
      grossEducationalLiability:estimate.totals.educationalLiability, refundableDeposit:estimate.totals.refundableDeposit,
      discount:calculated?.discount??null, educationalLiability:calculated?.educationalLiability??null, cashRequired:calculated?.cashRequired??null,
      awards:calculated?.awards??[],
      conditions:ids.map(key=>({awardId:key,name:configById.get(key).name,groups:configById.get(key).groups,
        tiers:configById.get(key).tiers,benefits:Object.values(configById.get(key).benefits),stacking:configById.get(key).stacking})) };
  };
  const comparisonScenarios = [describeScenario('no-scholarship',[],'No-scholarship baseline','baseline'),
    ...catalogue.awards.map(award=>describeScenario(award.id,[award.id],award.name,'single')),
    ...catalogue.stackSets.filter(set=>set.authorized===true&&set.awardIds.every(id=>configById.get(id)?.stacking==='explicit_only'))
      .map(set=>describeScenario(set.id,set.awardIds,set.awardIds.map(id=>configById.get(id).name).join(' + '),'authorized_combination'))];
  let chosen;
  if (selection !== undefined) {
    if (!Array.isArray(selection) || selection.length === 0 || new Set(selection).size !== selection.length ||
        selection.some(id => !configById.has(id))) throw new RangeError('Invalid scholarship selection');
    if (selection.length > 1) {
      const exact = catalogue.stackSets.find(set => set.authorized === true && set.awardIds.length === selection.length &&
        selection.every(id => set.awardIds.includes(id)) && selection.every(id => configById.get(id).stacking === 'explicit_only'));
      if (!exact) return { ...unavailable('stacking_not_authorized'), comparisons, comparisonScenarios };
      chosen = simulate(exact.awardIds);
    } else {
      chosen = simulate(selection);
    }
  } else {
    const calculable = comparisons.filter(row => row.status === 'estimated').sort((a, b) => {
      const left = cents(a.discount), right = cents(b.discount);
      return left === right ? a.awardId.localeCompare(b.awardId) : left > right ? -1 : 1;
    });
    chosen = calculable.length ? simulate([calculable[0].awardId]) : null;
  }
  return { ...(chosen ?? unavailable('no_calculable_benefit')), comparisons, comparisonScenarios };
}

module.exports = { matchAward, calculateAwards };
