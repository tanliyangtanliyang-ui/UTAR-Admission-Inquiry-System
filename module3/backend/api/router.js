'use strict';

const express = require('express');
const { createFinancialService } = require('../finance/service');
const validate = require('./validation');
const { ApiError, CATEGORIES } = validate;
const { createInformationRouter } = require('./information');

const { resolveProgramme, programmeCapabilities } = require('../finance/programme-registry');
const simulationLimit = 'Financial amounts and study-plan placements are modelled for academic simulation.';
const referenceLimit = 'Published fee references are indicative and have unconfirmed intake applicability.';

function simulationMeta(model, status = 'available') {
  return { status, mode: 'simulation', classification: 'synthetic_simulation', modelVersion: model.modelVersion,
    programmeId: model.programme.id, variantId: model.programme.variantId, limitations: [simulationLimit, referenceLimit] };
}

function publishedLinks(model, ids) {
  return model.references.sources.filter(source => ids.includes(source.sourceId))
    .map(({ sourceId, url, collectedAt, effectivePeriod }) => ({ sourceId, url, collectedAt, effectivePeriod }));
}

function courseView(model, course) {
  const term = model.terms.find(row => row.term === course.modelledCoreTerm);
  return { courseCode: course.code, name: course.name, credits: course.credits, category: course.category,
    academicClassification: 'academic_source_observation', placementClassification: 'synthetic_simulation',
    officialRequiredStatus: course.officialRequiredStatus, electiveGroup: course.electiveGroup,
    modelledCorePlacement: term ? { term: term.term, year: term.modelledYear, trimesterInYear: term.trimesterInYear } : null,
    modelledElectiveTerms: course.modelledElectiveTerms,
    observedTimetableMentions: course.observedTimetableMentions,
    evidence: { observationId: course.academicEvidence.id, formUrl: course.academicEvidence.officialFormUrl,
      timetable: publishedLinks(model, [course.academicEvidence.timetableSourceId])[0] ?? null } };
}

function electiveOptions(model) {
  return Object.entries(model.electiveGroups).map(([id, { count, codes, defaultCodes }]) => ({
    id, requiredChoicesInModel: count, courseCodes: codes, defaultCourseCodes: defaultCodes
  }));
}

function requireCourses(model, codes) {
  if (codes.some(code => !Object.hasOwn(model.courses, code))) {
    throw new ApiError(404, 'COURSE_NOT_FOUND', 'A requested course is outside the Module 3 catalogue.');
  }
}

function checkModelChoices(check) {
  try {
    return check();
  } catch (error) {
    if (error instanceof RangeError) validate.invalid(error.message);
    throw error;
  }
}

function officialUnavailable(params, reason = 'approved_information_unavailable') {
  return { status: 'unavailable', mode: params.mode, classification: 'information_unavailable',
    programmeId: params.programmeId, studentCategory: params.studentCategory ?? params.facts?.studentCategory ?? null,
    ...(params.scope ? { scope: params.scope } : {}), reason, information: null };
}

const chargeFields = ['term', 'feeCode', 'category', 'amount', 'assumptionIds', 'courseCode', 'courseName', 'basis',
  'courseCredits', 'registeredCredits', 'transferredCredits', 'chargeableCredits', 'grossTuition', 'transferReduction',
  'replacesCourseCode', 'frequency', 'taxableBase', 'percent', 'bases'];

function estimateView(model, result) {
  return { ...simulationMeta(model, result.status), label: result.label, currency: result.currency,
    studentCategory: result.studentCategory, scope: result.scope, financialIdentity: result.financialIdentity, rounding: result.rounding, scenarioOptions: result.scenarioOptions,
    credits: result.credits, displayedBaseRate: result.displayedBaseRate, programmeReference: result.programmeReference,
    lines: result.lines.map(line => ({ ...Object.fromEntries(chargeFields.filter(field => Object.hasOwn(line, field))
      .map(field => [field, line[field]])), classification: 'synthetic_simulation',
      ...(line.academicEvidence ? { academicObservationId: line.academicEvidence.id } : {}) })),
    adjustments: result.adjustments, assumptions: result.assumptions, timeline: result.timeline,
    totals: result.totals, totalsStage: 'before_scholarships',
    scholarships: result.scholarships ? { ...result.scholarships, totalsStage: 'after_scholarships' } : null,
    referenceSources: publishedLinks(model, result.referenceSources.map(source => source.sourceId)) };
}

function simulationModel(selection) { return resolveProgramme(selection).model; }
function simulationAwards(selection) { return resolveProgramme(selection).catalogue; }

function createModuleRouter(officialReader) {
  const router = express.Router();
  const service = createFinancialService(officialReader);
  router.use('/information', createInformationRouter(officialReader));
  const json = express.json({ limit: '16kb', strict: true, inflate: false });
  const expectJSON = (request, _response, next) => {
    const contentType = request.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') return next(new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use Content-Type: application/json.'));
    return next();
  };

  // Stable compatibility response. Only Express liveness is asserted.
  router.get('/capabilities', (request, response) => { if(Object.keys(request.query).length) validate.invalid('Capabilities do not accept financial inputs.'); response.json({status:'available',classification:'programme_capabilities',programmes:programmeCapabilities().map(p=>({...p,courseIdentities:p.simulationAvailable?Object.values(resolveProgramme(p).model.courses).map(c=>[c.code,c.name]):[]}))}); });

  router.get('/health', (_request, response) => response.json({ module: 'module3', status: 'foundation' }));

  function discover(route, fields, view) {
    router.get(route, (request, response) => {
      const params = validate.query(request.query, fields);
      if (params.mode === 'official') return response.json(officialUnavailable(params));
      const model = simulationModel(params);
      return response.json({ ...simulationMeta(model), ...view(model, params) });
    });
  }

  discover('/programmes', [], model => ({ programmes: [{
    id: model.programme.id, alias: model.programme.alias, name: model.programme.name, campus: model.programme.campus,
    years: model.programme.years, credits: model.programme.credits, studentCategories: Object.keys(model.categories), capabilities: resolveProgramme({programmeId:model.programme.id,variantId:model.programme.variantId}).descriptor,
    academicClassification: 'academic_source_observation', financialClassification: 'synthetic_simulation',
    sources: publishedLinks(model, model.programme.referenceSourceIds)
  }] }));

  discover('/courses', ['term', 'group'], (model, params) => ({
    courses: Object.values(model.courses).filter(course =>
      (params.group === undefined || (course.electiveGroup ?? 'core') === params.group) &&
      (params.term === undefined || course.modelledCoreTerm === params.term || course.modelledElectiveTerms.includes(params.term)))
      .map(course => courseView(model, course)), electiveGroups: electiveOptions(model)
  }));

  discover('/study-plan', ['term', 'electives'], (model, params) => {
    const electives = validate.queryElectives(params);
    requireCourses(model, Object.values(electives).flat());
    const { resolvePathway } = require('../finance/estimator');
    const pathway = checkModelChoices(() => resolvePathway(electives, params));
    return { pathwayClassification: 'representative_simulation_pathway', officialCohortPlanVerified: false,
      programmeCredits: model.programme.credits, unassignedProgrammeCredits: model.terms.reduce((total, term) => total + term.unassignedCredits, 0),
      electiveGroups: electiveOptions(model), terms: pathway.filter(term => params.term === undefined || params.term === term.term)
        .map(term => ({ term: term.term, year: term.modelledYear, trimesterInYear: term.trimesterInYear,
          targetCredits: term.targetCredits, unassignedCredits: term.unassignedCredits,
          selectedCourses: term.codes.map(code => courseView(model, model.courses[code])) })) };
  });

  discover('/model', ['studentCategory'], (model, params) => ({
    capabilities: resolveProgramme(params).descriptor, programme: model.programme, studyPeriods: model.terms.map(({term,modelledYear,trimesterInYear})=>({term,year:modelledYear,trimesterInYear})), categoriesSupported:Object.keys(model.categories), applicability:{officialCohortPlanVerified:false,requiresExplicitSimulationConsent:true}, provenance:{classification:model.classification,modelVersion:model.modelVersion,assumptionIds:Object.keys(model.assumptions)}, currency: model.currency, rounding: model.rounding, assumptions: model.assumptions, transfer: model.transfer,
    categories: Object.entries(model.categories).filter(([name]) => params.studentCategory === undefined || name === params.studentCategory)
      .map(([studentCategory, { programmeReference, pricing, reconciliation }]) => ({ studentCategory, programmeReference, pricing, reconciliation })),
    referenceSources: publishedLinks(model, model.references.sources.map(source => source.sourceId))
  }));

  discover('/scholarships', ['studentCategory'], (_model, params) => ({
    intakeId: [...new Set(simulationAwards(params).awards.flatMap(a=>a.groups.flat().filter(r=>r.field==='intakeId'&&r.op==='eq').map(r=>r.value)))][0]??null, awards: simulationAwards(params).awards.map(award => {
      const studentCategory = award.groups[0].find(condition => condition.field === 'studentCategory').value;
      return { id: award.id, name: award.name, classification: 'fictional_award', studentCategory, stacking: award.stacking,
        conditions: award.groups, tiers: award.tiers, benefits: award.benefits };
    }).filter(award => params.studentCategory === undefined || award.studentCategory === params.studentCategory)
  }));

  router.post('/estimate', expectJSON, json, async (request, response) => {
    const params = validate.estimate(request.body);
    if (params.mode === 'official') {
      const result = await service({ ...params, action: 'estimate' });
      return response.json(officialUnavailable(params, result.reason));
    }
    const model = simulationModel(params);
    requireCourses(model, [...(params.courseCodes ?? []), ...Object.values(params.electives ?? {}).flat(),
      ...(params.transfers ?? []).map(row => row.courseCode), ...(params.exemptions ?? []).flatMap(row => [row.courseCode, row.replacementCode])]);
    if (params.scholarships?.awardIds?.some(id => !simulationAwards(params).awards.some(award => award.id === id))) {
      throw new ApiError(404, 'AWARD_NOT_FOUND', 'A requested award is outside the simulation catalogue.');
    }
    const { validateSimulationSelection } = require('../finance/estimator');
    checkModelChoices(() => validateSimulationSelection(params));
    const result = await service({ ...params, action: 'estimate' });
    return response.json(estimateView(model, result));
  });

  router.post('/scholarships/match', expectJSON, json, async (request, response) => {
    const params = validate.match(request.body);
    const result = await service({ ...params, action: 'scholarship_match' });
    if (params.mode === 'official') return response.json(officialUnavailable(params, result.reason));
    const studentCategory = params.studentCategory ?? params.facts.studentCategory ?? null;
    return response.json({ ...simulationMeta(simulationModel(params), result.status), studentCategory,
      assumptionId: result.assumptionId, matches: result.matches });
  });

  router.get('/financial-assistance', (request, response) => {
    const params = validate.query(request.query, ['studentCategory']);
    return response.json(officialUnavailable(params, 'financial_assistance_pending_publication'));
  });

  router.get('/programme-information', async (request, response) => {
    const params = validate.query(request.query, ['studentCategory']);
    validate.category(params.studentCategory);
    if (params.mode !== 'official') validate.invalid('Use official mode for programme information, or /model for simulation references.');
    const result = await service({ ...params, action: 'programme_information' });
    if (result.status === 'available') return response.json({ ...result, programmeId: params.programmeId, studentCategory: params.studentCategory });
    return response.json(officialUnavailable(params, result.reason));
  });

  return router;
}

module.exports = { createModuleRouter };
