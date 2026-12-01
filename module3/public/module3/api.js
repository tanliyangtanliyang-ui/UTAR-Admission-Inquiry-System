export class FinancialApiError extends Error {
  constructor(message, code = 'INVALID_RESPONSE', status = 0) {
    super(message);
    this.name = 'FinancialApiError';
    this.code = code;
    this.status = status;
  }
}

export function createFinancialApi(baseUrl = '/api/module3') {
  if (baseUrl !== '/api/module3') throw new Error('Use a same-origin API path.');
  let consent = false;
  let consentController = new AbortController();
  const official = ['programme-information', 'scholarships', 'financial-assistance'];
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
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.mode !== mode ||
        !['available', 'unavailable', 'estimated', 'evaluated'].includes(data.status)) throw new FinancialApiError('Unexpected financial information response.');
    if (data.status === 'unavailable') {
      if (data.information !== null) throw new FinancialApiError('Unexpected unavailable response.');
      return data;
    }
    if (mode === 'simulation') {
      if (data.classification !== 'synthetic_simulation' || typeof data.modelVersion !== 'string') throw new FinancialApiError('Simulation classification is missing.');
      const arrays = { programmes: 'programmes', courses: 'courses', 'study-plan': 'terms', scholarships: 'awards', 'scholarships/match': 'matches', estimate: 'lines' };
      if (arrays[resource] && !Array.isArray(data[arrays[resource]])) throw new FinancialApiError('Incomplete financial response.');
      if (resource === 'estimate' && (!data.totals || data.currency !== 'MYR')) throw new FinancialApiError('Incomplete estimate response.');
    }
    return data;
  }
  return {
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
