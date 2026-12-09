'use strict';

const { cents } = require('./money');

function simulationFacts(programmeId, facts = {}, studentCategory) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) throw new TypeError('Facts must be an object');
  if (facts.programmeId !== undefined && facts.programmeId !== programmeId) throw new RangeError('Programme outside model');
  if (studentCategory !== undefined && facts.studentCategory !== undefined && facts.studentCategory !== studentCategory) {
    throw new RangeError('Student category differs from estimate');
  }
  return { ...facts, programmeId, ...(studentCategory === undefined ? {} : { studentCategory }) };
}

const aidTypes = [
  ['scholarships', 'award', 'UTAR scholarship opportunities', 'utar-scholarship-catalogue', 'https://dsfa.utar.edu.my/Scholarship-Opportunity-%40-UTAR.php'],
  ['grants_rebates', 'grant_and_rebate', 'Grants and rebates', 'utar-financial-aid', 'https://study.utar.edu.my/financial-aid.php'],
  ['internal_study_loan', 'loan', 'UTAR student loans', 'review-dsfa-internal-loans', 'https://dsfa.utar.edu.my/internal-study-loans.php'],
  ['bridging_loan', 'loan', 'UTAR bridging loans', 'review-dsfa-bridging', 'https://dsfa.utar.edu.my/internal-study-loans.php'],
  ['ptptn', 'loan', 'PTPTN', 'review-dsfa-ptptn', 'https://dsfa.utar.edu.my/PTPTN.php'],
  ['mara_tesp', 'loan', 'MARA TESP', 'review-dsfa-mara', 'https://dsfa.utar.edu.my/MARA_Loan.php'],
  ['epf', 'withdrawal', 'EPF education withdrawal', 'review-dsfa-epf', 'https://dsfa.utar.edu.my/EPF_Withdraw.php']
];

function getFinancialAssistanceReview() {
  return { status: 'review_only', classification: 'evidence_review_preview',
    options: aidTypes.map(([id, type, label, sourceId, url]) => ({ id, type, label, evidence: { sourceId, url } })) };
}

function approvedInformation(record, request) {
  if (!record || record.classification !== 'published_official_observation' || record.publicationStatus !== 'published' ||
      record.approval?.decision !== 'approved' || typeof record.approval.reviewerId !== 'string' || !record.approval.reviewerId ||
      !Array.isArray(record.contributorIds) || record.contributorIds.length === 0 || record.contributorIds.includes(record.approval.reviewerId) ||
      record.programmeId !== request.programmeId || record.studentCategory !== request.studentCategory || record.kind !== 'indicative_programme_fee' ||
      record.currency !== 'MYR' || !Array.isArray(record.evidence) || record.evidence.length === 0 ||
      !record.evidence.every(item => typeof item.sourceId === 'string' && item.sourceId && typeof item.url === 'string' && /^https:\/\//.test(item.url) &&
        typeof item.checkedAt === 'string' && Number.isFinite(Date.parse(item.checkedAt))) ||
      !Array.isArray(record.limitations) || record.limitations.length === 0 || !record.limitations.every(item => typeof item === 'string' && item.trim())) return null;
  cents(record.amount);
  return { kind: record.kind, amount: record.amount, currency: record.currency, limitations: record.limitations,
    evidence: record.evidence.map(({ sourceId, url, checkedAt }) => ({ sourceId, url, checkedAt })) };
}

/**
 * Service request: { mode: 'official' | 'simulation', action, ...actionFields }.
 * Official programme_information reads a trusted repository responsible for
 * publication, freshness and applicability. Request fields cannot provide facts.
 * Simulation supports estimate and scholarship_match. No transport or database access here.
 */
function createFinancialService({ readPublishedProgrammeObservation, resolveModel = require('./programme-registry').resolveProgramme } = {}) {
  return async function run(request) {
    if (request?.mode === 'official') {
      const unavailable = reason => ({ mode: 'official', status: 'unavailable', reason, information: null });
      if (request.action === 'estimate') return unavailable('applicable_official_calculation_rules_unavailable');
      if (request.action !== 'programme_information' || !readPublishedProgrammeObservation) return unavailable('approved_information_unavailable');
      const query = { programmeId: request.programmeId, studentCategory: request.studentCategory };
      if (typeof query.programmeId !== 'string' || !query.programmeId.trim() || !['Malaysian', 'international'].includes(query.studentCategory)) {
        return unavailable('approved_information_unavailable');
      }
      try {
        const record = await readPublishedProgrammeObservation(query);
        const information = approvedInformation(record, query);
        return information ? { mode: 'official', status: 'available', classification: 'published_official_observation', information }
          : unavailable('approved_information_unavailable');
      } catch {
        return unavailable('approved_information_unavailable');
      }
    }
    if (request?.mode !== 'simulation') throw new RangeError('Select official or simulation mode explicitly');
    const { model, catalogue, descriptor } = resolveModel(request);
    const requireOperation = op => { if(!descriptor.operations.includes(op)) throw new RangeError('Operation unavailable for selected programme: '+op); };
    const timelineFor = estimate => descriptor.operations.includes('timeline') ? require('./timeline').buildTimeline(estimate,model) : {status:'unavailable',reason:'operation_not_supported'};
    const { estimateSimulation } = require('./estimator').createEstimator(model);
    const { matchAward, calculateAwards } = require('./scholarships');
    if (model.classification !== 'synthetic_simulation' || catalogue.classification !== 'synthetic_simulation' ||
        model.modelVersion !== catalogue.modelVersion) throw new Error('Simulation configuration mismatch');
    if (request.action === 'scholarship_match') {
      requireOperation('scholarships');
      const facts = simulationFacts(model.programme.id, request.facts, request.studentCategory);
      return { mode: 'simulation', status: 'evaluated', classification: 'synthetic_simulation', modelVersion: model.modelVersion,
        assumptionId: 'A-SCHOLARSHIP', matches: catalogue.awards.map(award => matchAward(award, facts)) };
    }
    if (request.action !== 'estimate') throw new RangeError('Unknown simulation action');
    requireOperation(request.scope);
    if(request.transfers?.length)requireOperation('transfers');
    if(request.exemptions?.length)requireOperation('exemptions');
    if(request.scholarships!==undefined)requireOperation('scholarships');
    const estimate = { ...estimateSimulation(request), financialIdentity: { variantId:descriptor.variantId, programmeId:model.programme.id, programmeName:model.programme.name, campus:model.programme.campus, studentCategory:request.studentCategory, scope:request.scope, term:request.term??null, modelVersion:model.modelVersion } };
    if (request.scholarships === undefined) return {...estimate,timeline:timelineFor(estimate)};
    const scenario = request.scholarships;
    if (!scenario || typeof scenario !== 'object' || Array.isArray(scenario)) throw new TypeError('Scholarship scenario must be an object');
    const facts = simulationFacts(model.programme.id, scenario.facts, request.studentCategory);
    if (scenario.awardIds?.some(id => !catalogue.awards.some(a => a.id === id))) throw new RangeError('Award outside selected programme model');
    const matches = catalogue.awards.map(award => matchAward(award, facts));
    const integrated = { ...estimate, assumptions: { ...estimate.assumptions, 'A-SCHOLARSHIP': model.assumptions['A-SCHOLARSHIP'] },
      scholarships: { matches, ...calculateAwards(estimate, matches, catalogue, scenario.awardIds) } };
    return {...integrated,timeline:timelineFor(integrated)};
  };
}

module.exports = { createFinancialService, getFinancialAssistanceReview };
