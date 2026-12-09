export class FinancialApiError extends Error {
  constructor(message, code = 'INVALID_RESPONSE', status = 0) {
    super(message);
    this.name = 'FinancialApiError';
    this.code = code;
    this.status = status;
  }
}


function validateBudgetResponse(data, values, postgraduate=false) {
  const invalid = () => {
    throw new FinancialApiError(
      'Unexpected programme budget response.'
    );
  };

  const isObject = value =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value);

  const isMoney = value =>
    typeof value === 'string' &&
    /^\d+\.\d{2}$/.test(value);

  const moneyFields = [
    'monthlyLivingExpenses',
    'additionalExpenses',
    'personalBudget',
    'hypotheticalScholarship',
    'hypotheticalLoan'
  ];

  const totalFields = [
    'indicativeProgrammeFee',
    'livingExpenses',
    'additionalExpenses',
    'grossPlanningCost',
    'hypotheticalScholarship',
    'netPlanningCost',
    'personalBudget',
    'hypotheticalLoan',
    'availableFunding',
    'fundingShortfall',
    'fundingSurplus'
  ];

  if (
    !isObject(data) ||
    data.schemaVersion !== 1 ||
    data.plannerVersion !== (postgraduate?'postgraduate-total-budget-v1':'programme-budget-v1') ||
    data.classification !== 'academic_budget_planning' ||
    data.officialCalculationsEnabled !== false ||
    !['available', 'unavailable'].includes(data.status)
  ) {
    invalid();
  }

  if (data.status === 'unavailable') {
    if (
      data.totals !== null ||
      typeof data.reason !== 'string' ||
      !data.reason ||
      (
        data.detailedSimulationAuthorized !== undefined &&
        data.detailedSimulationAuthorized !== false
      )
    ) {
      invalid();
    }

    return data;
  }

  if (
    data.currency !== 'MYR' ||
    data.detailedSimulationAuthorized !== false ||
    data.eligibilityDetermination !== 'not_evaluated' ||
    !isObject(data.coverage) || !Number.isFinite(data.coverage.barPercent) || data.coverage.barPercent<0 || data.coverage.barPercent>100 || !['shortfall','surplus','exactly_funded','zero_cost'].includes(data.coverage.status) || (data.coverage.status==='zero_cost'?data.coverage.percentage!==null:typeof data.coverage.percentage!=='string'||!/^\d+\.\d$/.test(data.coverage.percentage)) ||
    !isObject(data.programme) ||
    !isObject(data.assumptions) ||
    !isObject(data.totals) ||
    !isObject(data.reference)
  ) {
    invalid();
  }
  if(postgraduate){
    const s=data.financialStructure;
    if(data.programme.qualificationLevel!=='postgraduate'||!isObject(s)||!['coursework','mixed_mode','research_masters','doctoral'].includes(s.type)||s.planningPath!==(['doctoral','research_masters'].includes(s.type)?'research_total_budget':'programme_total_budget')||s.candidatureConfirmed!==false||!['paymentSchedule','annualCharges','semesterCharges','milestoneCharges','extensionFees','thesisExaminationFees','internationalAdditionalCharges','deposit','taxAmount'].every(k=>s[k]===null))invalid();
  }

  if (
    data.programme.offeringId !== values.offeringId ||
    data.programme.studentCategory !== values.studentCategory ||
    (
      values.studyMode !== undefined &&
      data.programme.feeStudyVariant !== values.studyMode
    ) ||
    data.assumptions.planningMonths !== values.planningMonths
  ) {
    invalid();
  }

  if (
    !moneyFields.every(key =>
      isMoney(data.assumptions[key])
    ) ||
    !totalFields.every(key =>
      isMoney(data.totals[key])
    )
  ) {
    invalid();
  }

  // Compare exact cents without floating-point arithmetic.
  const asCents = value => {
    if (
      typeof value !== 'string' ||
      !/^\d+(?:\.\d{1,2})?$/.test(value)
    ) {
      invalid();
    }

    const [whole, fraction = ''] = value.split('.');

    return BigInt(whole) * 100n +
      BigInt(fraction.padEnd(2, '0'));
  };

  for (const key of moneyFields) {
    if (
      asCents(data.assumptions[key]) !==
      asCents(values[key])
    ) {
      invalid();
    }
  }

  if (
    !Array.isArray(data.reference.sources) ||
    data.reference.sources.length === 0 ||
    !data.reference.sources.every(source =>
      isObject(source) &&
      typeof source.url === 'string' &&
      /^https:\/\//i.test(source.url)
    ) ||
    !Array.isArray(data.limitations) ||
    data.limitations.length === 0 ||
    !data.limitations.every(value =>
      typeof value === 'string'
    )
  ) {
    invalid();
  }

  return data;
}


export function createFinancialApi(baseUrl = '/api/module3', { academicReference = globalThis.location?.search ? new URLSearchParams(globalThis.location.search).get('reference') === 'academic' : false } = {}) {
  if (baseUrl !== '/api/module3') throw new Error('Use a same-origin API path.');
  let consent = false;
  let consentController = new AbortController();
  const official = ['programme-information', 'scholarships', 'financial-assistance',
    ...['programmes', 'programme-fees', 'fee-groups', 'scholarships', 'financial-assistance'].map(name => 'information/' + name)];
  const discovery = ['programmes', 'courses', 'study-plan', 'model', 'scholarships'];
  const actions = ['estimate', 'scholarships/match'];

  async function request(resource, mode, method, values, signal) {
    if (mode === 'simulation' && !consent) throw new FinancialApiError('Choose academic simulation first.', 'CONSENT_REQUIRED');
    const signals = [AbortSignal.timeout(8000)];
    if (signal) signals.push(signal);
    if (mode === 'simulation') signals.push(consentController.signal);
    const options = { method, cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.any(signals) };
    let url = baseUrl + '/' + resource;
    if (method === 'GET') url += '?' + new URLSearchParams({ ...values, mode });
    else {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify({ ...values, mode });
    }
    let response;
    try { response = await fetch(url, options); }
    catch (error) {
      if (options.signal.aborted) throw options.signal.reason;
      throw new FinancialApiError('Could not reach the financial service. Please retry.', 'NETWORK_ERROR');
    }
    let data;
    try { data = await response.json(); }
    catch { throw new FinancialApiError('The service returned an unreadable response. Please retry.'); }
    if (!response.ok) throw new FinancialApiError(data?.error?.message || 'The request failed. Please retry.', data?.error?.code || 'HTTP_ERROR', response.status);
    if (['reference/programme-budget','reference/postgraduate-budget'].includes(resource)) {
      return validateBudgetResponse(data, values,resource==='reference/postgraduate-budget');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.mode !== mode ||
      !['available', 'unavailable', 'estimated', 'evaluated'].includes(data.status)) throw new FinancialApiError('Unexpected financial information response.');
    if (data.status === 'unavailable') {
      if (data.information !== null) throw new FinancialApiError('Unexpected unavailable response.');
      return data;
    }
    if (mode === 'simulation') {
      for (const key of ['programmeId', 'variantId', 'modelVersion']) if (values[key] !== undefined && data[key] !== values[key]) throw new FinancialApiError('The financial response does not match the selected programme model.');
      if (data.classification !== 'synthetic_simulation' || typeof data.modelVersion !== 'string') throw new FinancialApiError('Simulation classification is missing.');
      const arrays = { programmes: 'programmes', courses: 'courses', 'study-plan': 'terms', scholarships: 'awards', 'scholarships/match': 'matches', estimate: 'lines' };
      if (arrays[resource] && !Array.isArray(data[arrays[resource]])) throw new FinancialApiError('Incomplete financial response.');
      if (resource === 'estimate' && (!data.totals || data.currency !== 'MYR')) throw new FinancialApiError('Incomplete estimate response.');
    }
    if (mode === 'academic_reference' && (data.classification !== 'academic_reference_information' || data.schemaVersion !== 1 || !Array.isArray(data.records) || data.records.some(r => r.classification !== data.classification || r.independentHumanApproval !== false))) throw new FinancialApiError('Academic reference classification is missing.');
    return data;
  }
  return {
    academicReference,
    async planPostgraduateBudget(body={},signal){
      if(academicReference!==true)throw new FinancialApiError('Budget planning is available only in academic reference mode.','ACADEMIC_REFERENCE_REQUIRED');
      if(!body||typeof body!=='object'||Array.isArray(body)||body.mode!==undefined&&body.mode!=='academic_reference')throw new FinancialApiError('Invalid postgraduate planning input.','INVALID_INPUT');
      return request('reference/postgraduate-budget','academic_reference','POST',body,signal);
    },

    async planBudget(body = {}, signal) {
      if (academicReference !== true) {
        throw new FinancialApiError(
          'Budget planning is available only in academic reference mode.',
          'ACADEMIC_REFERENCE_REQUIRED'
        );
      }

      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body)
      ) {
        throw new FinancialApiError(
          'Invalid budget planning input.',
          'INVALID_INPUT'
        );
      }

      if (
        body.mode !== undefined &&
        body.mode !== 'academic_reference'
      ) {
        throw new FinancialApiError(
          'Budget planning requires academic reference mode.',
          'INVALID_INPUT'
        );
      }

      return request(
        'reference/programme-budget',
        'academic_reference',
        'POST',
        body,
        signal
      );
    },

    async readCapabilities(signal) {
      const response = await fetch(baseUrl + '/capabilities', { cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]) });
      if (!response.ok) throw new FinancialApiError('Programme capabilities unavailable.');
      const data = await response.json();
      if (data.classification !== 'programme_capabilities' || !Array.isArray(data.programmes) || data.programmes.some(p => typeof p.programmeId !== 'string' || typeof p.variantId !== 'string' || typeof p.simulationAvailable !== 'boolean' || !Array.isArray(p.operations))) throw new FinancialApiError('Invalid programme capabilities.');
      return data.programmes;
    },
    async readInformation(resource, parameters = {}, signal) {
      if (!resource.startsWith('information/') || !(official.includes(resource) || (academicReference && resource === 'information/curriculum-summaries'))) throw new Error('Unsupported reference resource.');
      if (academicReference && Object.keys(parameters).some(k => !['programmeId', 'programmeIdentityId', 'offeringId', 'campus', 'qualificationLevel', 'deliveryVariant', 'studyMode', 'studentCategory', 'studyVariant', 'intakeId', 'search'].includes(k))) throw new Error('Unsupported academic selector.');
      return academicReference ? request(resource.replace('information/', 'reference/'), 'academic_reference', 'GET', parameters, signal) : request(resource, 'official', 'GET', parameters, signal);
    },
    setSimulationConsent(accepted) {
      consentController.abort();
      consentController = new AbortController();
      consent = accepted === true;
    },
    async readOfficial(resource, parameters = {}, signal) {
      if (!official.includes(resource)) throw new Error('Unsupported financial information request.');
      return request(resource, 'official', 'GET', parameters, signal);
    },
    async readSimulation(resource, parameters = {}, signal) {
      if (!discovery.includes(resource)) throw new Error('Unsupported simulation resource.');
      return request(resource, 'simulation', 'GET', parameters, signal);
    },
    async writeSimulation(resource, body = {}, signal) {
      if (!actions.includes(resource)) throw new Error('Unsupported simulation operation.');
      if (body.mode !== undefined && body.mode !== 'simulation') throw new Error('Select simulation mode explicitly.');
      return request(resource, 'simulation', 'POST', body, signal);
    }
  };
}
