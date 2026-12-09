'use strict';

// Fictional academic scenarios. Qualification names are labels, not award terms.
const condition = (field, type, op, value) => ({ field, type, op, value });
const eq = (field, value) => condition(field, 'text', 'eq', value);
const groups = [[
  eq('studentCategory', 'Malaysian'), eq('programmeId', 'utar-ise-kampar'), eq('intakeId', 'simulation-cohort'),
  condition('admitted', 'boolean', 'eq', true), condition('applicationDate', 'date', 'gte', '2026-01-01'),
  condition('applicationDate', 'date', 'lte', '2026-12-31')
]];
const grades = (qualification, count) => [eq('qualification', qualification), condition('gradeACount', 'integer', 'gte', count)];
const cgpa = threshold => [eq('qualification', 'Foundation'), condition('cgpa', 'decimal', 'gte', threshold)];
const qualifyingGroups = [grades('STPM', 2), grades('A-Level', 2), grades('UEC', 5), cgpa('3.5500')];
const benefit = (kind, value, settings = {}) => ({
  valueStatus: 'defined_simulation', kind, [kind === 'fixed' ? 'amount' : 'percent']: value,
  coverage: 'tuition', cap: null, startsInTerm: 1, durationTerms: 1, ...settings
});

module.exports = {
  classification: 'synthetic_simulation', modelVersion: 'ig-hybrid-v1', assumptionId: 'A-SCHOLARSHIP',
  awards: [
    { id: 'sim-merit', name: 'Simulation Merit Award', stacking: 'non_stackable', groups,
      tiers: [
        { id: 'high', benefitId: 'merit-high', groups: [grades('STPM', 4), grades('A-Level', 4), grades('UEC', 7)] },
        { id: 'cgpa', benefitId: 'merit-cgpa', groups: [cgpa('3.5500')] },
        { id: 'standard', benefitId: 'merit-standard', groups: [grades('STPM', 2), grades('A-Level', 2), grades('UEC', 5)] }
      ], benefits: {
        'merit-high': benefit('percentage', '60.00', { durationTerms: 2, cap: '2000.00' }),
        'merit-cgpa': benefit('percentage', '35.00'),
        'merit-standard': benefit('percentage', '20.00')
      } },
    { id: 'sim-fixed', name: 'Simulation Fixed Tuition Award', stacking: 'non_stackable', groups,
      tiers: [{ id: 'fixed', benefitId: 'tuition-1000', groups: qualifyingGroups }],
      benefits: { 'tuition-1000': benefit('fixed', '1000.00') } },
    { id: 'sim-tuition-partner', name: 'Simulation Partner Tuition Award', stacking: 'explicit_only', groups,
      tiers: [{ id: 'partner', benefitId: 'tuition-10', groups: qualifyingGroups }],
      benefits: { 'tuition-10': benefit('percentage', '10.00') } },
    { id: 'sim-resource-partner', name: 'Simulation Partner Resource Award', stacking: 'explicit_only', groups,
      tiers: [{ id: 'resource', benefitId: 'resources-100', groups: qualifyingGroups }],
      benefits: { 'resources-100': benefit('fixed', '100.00', { coverage: 'fee_category', feeCode: 'annual_resources' }) } },
    { id: 'sim-discretionary', name: 'Simulation Discretionary Award', stacking: 'non_stackable', groups,
      tiers: [{ id: 'discretionary', benefitId: 'advertised-cap', groups: qualifyingGroups }],
      benefits: { 'advertised-cap': { valueStatus: 'advertised_maximum_only', cap: '9000.00', coverage: 'tuition' } } },
    { id: 'sim-international-merit', name: 'Simulation International Merit Award', stacking: 'non_stackable',
      groups: groups.map(group => group.map(rule => rule.field === 'studentCategory' ? eq('studentCategory', 'international') : rule)),
      tiers: [{ id: 'international-merit', benefitId: 'international-tuition', groups: [grades('A-Level', 3), cgpa('3.6500')] }],
      benefits: { 'international-tuition': benefit('percentage', '25.00', { durationTerms: 2, cap: '750.00' }) } }
  ],
  stackSets: [{ id: 'sim-approved-partner-pair', authorized: true, awardIds: ['sim-tuition-partner', 'sim-resource-partner'] }]
};
