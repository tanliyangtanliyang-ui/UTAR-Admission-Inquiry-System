import { createFinancialApi } from './api.js';
import { createRequestSlot } from './financial-core.js';
import { interpret } from './chat-interpret.js';

const text = (value, actions = []) => ({ type: 'text', text: value, actions });
const action = (label, value) => ({ label, ...value });
const inquiryAction = (label, inquiry) => action(label, { type: 'inquiry', inquiry });
const choices = [
  inquiryAction('Tuition fees', 'fees'), inquiryAction('Scholarships', 'scholarships'),
  inquiryAction('Financial assistance', 'assistance')
];
const factKeys = ['qualification', 'gradeACount', 'cgpa', 'intakeId', 'admitted', 'applicationDate'];
const initial = () => ({ inquiry: null, context: {}, facts: {}, consent: false, pendingOffer: null, lastResult: null, factsReviewed: false });

// Contract: start(), sendText(text), act(action), cancel(), reset(), snapshot().
// Async operations return { messages, clearSynthetic?, stale? }; results are API data.
// Actions are semantic allowlisted values, never endpoint paths. Each instance owns its client.
export function createSimulatedProvider({ api = createFinancialApi(), interpreter = interpret } = {}) {
  let state = initial();
  let cache = null;
  let capabilities = null;
  const activeCapability = () => capabilities?.find(p=>p.programmeId===state.context.programmeId&&p.simulationAvailable&&(!state.context.variantId||p.variantId===state.context.variantId));
  async function loadCapabilities(signal){if(capabilities===null)capabilities=await api.readCapabilities(signal);}
  const selection=()=>({programmeId:state.context.programmeId,...(activeCapability()?{variantId:activeCapability().variantId,modelVersion:activeCapability().modelVersion}:{})});
  let sequence = 0;
  let revision = 0;
  let retryable = false;
  let configId = null;
  let awardSelectionId = null;
  let comparisonId = null;
  let scholarshipAvailabilityChecked = false;
  const slot = createRequestSlot();
  const packet = (messages, clearSynthetic = false) => ({ messages, clearSynthetic });
  const welcome = () => packet([text('Hello! I can help with Module 3 tuition fees, scholarships and financial assistance. I am a rule-based academic prototype, not a trained NLP model. Official information comes first.', choices),
  text('Active conversation context resets when you reload or navigate. The history notice below explains whether completed results can be restored. Please do not enter identity-card numbers, bank details or supporting documents.')]);
  function invalidate(revoke = false) {
    configId = null;
    awardSelectionId = null;
    comparisonId = null;
    revision++;
    slot.cancel();
    state.lastResult = null;
    state.pendingOffer = null;
    retryable = false;
    if (revoke) { state.consent = false; cache = null; scholarshipAvailabilityChecked = false; api.setSimulationConsent(false); }
  }
  function stop(message) {
    invalidate(true);
    return { ...packet([text(message, choices)], true), purgeSyntheticHistory: true };
  }
  function reset() {
    invalidate(true);
    state = initial();
    return { ...welcome(), reset: true, clearSynthetic: true };
  }
  function offer(result, resource, academicReference = null) {
    const offerId = String(++sequence);

    state.pendingOffer = {
      id: offerId,
      inquiry: state.inquiry,
      context: JSON.stringify(state.context)
    };

    const messages = [];

    if (academicReference) {
      messages.push({
        type: 'official',
        resource: 'information/programme-fees',
        data: academicReference
      });

      messages.push(text(
        'The amount above is an indicative full-programme fee, ' +
        'not an exact intake-specific quotation. ' +
        'Approved calculation rules for your requested study scope ' +
        'are not available. I can help you prepare a separate ' +
        'academic estimate.'
      ));
    } else {
      messages.push({
        type: 'official',
        resource,
        data: result
      });
    }

    messages.push(text(
      'Would you like an academic simulation for this inquiry? ' +
      'Fees and the representative study plan are synthetic, ' +
      'not an official UTAR quotation. Scholarships are fictional. ' +
      'You may withdraw at any time.',
      [
        action(
          academicReference
            ? 'Calculate academic estimate'
            : 'I choose academic simulation',
          { type: 'accept', offerId }
        ),
        action(
          academicReference
            ? 'Keep reference information'
            : 'Keep official information',
          { type: 'reject' }
        )
      ]
    ));

    return messages;
  }
  async function readFeeReference(ticket) {
    const c = state.context;

    if (
      api.academicReference !== true ||
      typeof api.readInformation !== 'function' ||
      !activeCapability() ||
      !['Malaysian', 'international'].includes(c.studentCategory)
    ) {
      return null;
    }

    try {
      const result = await api.readInformation(
        'information/programme-fees',
        {
          programmeId: c.programmeId,
          studentCategory: c.studentCategory
        },
        ticket.signal
      );

      if (!ticket.current()) return null;

      if (
        result?.status !== 'available' ||
        result.mode !== 'academic_reference' ||
        result.classification !==
        'academic_reference_information' ||
        result.schemaVersion !== 1 ||
        !Array.isArray(result.records)
      ) {
        return null;
      }

      const records = result.records.filter(record =>
        record.kind === 'indicative_fee' &&
        record.classification ===
        'academic_reference_information' &&
        record.scope?.programmeId === c.programmeId &&
        record.scope?.studentCategory === c.studentCategory
      );

      if (!records.length) return null;

      return {
        ...result,
        records,
        selection: 'fees'
      };

    } catch {
      // Reference retrieval is optional.
      // Preserve the original official-first fallback.
      return null;
    }
  }
  function ask(message, actions) { return [text(message, actions)]; }
  function clarify() {
    const c = state.context;
    if (!c.programmeId) return ask('Which programme are you asking about? Choose an enabled academic simulation.', (capabilities||[]).filter(p=>p.simulationAvailable).map(p=>action(p.programmeName+' · '+p.campus,{type:'set',field:'programmeId',value:p.programmeId})));
    if (!c.studentCategory) return ask('Are you a Malaysian or international student?', [
      action('Malaysian', { type: 'set', field: 'studentCategory', value: 'Malaysian' }),
      action('International', { type: 'set', field: 'studentCategory', value: 'international' })
    ]);
    if (['fees', 'net'].includes(state.inquiry)) {
      if (!c.scope) return ask('Would you like selected courses, one modelled trimester, or the full modelled programme?', [
        ...[['Selected courses', 'courses'], ['One modelled trimester', 'trimester'], ['Full modelled programme', 'programme']].map(([label, value]) => action(label, { type: 'set', field: 'scope', value }))
      ]);
      if (c.scope === 'courses' && !c.courseCodes?.length) return ask('Which course code would you like to estimate? You can type a course code or browse the courses inside this chat.', [inquiryAction('Browse and select courses', 'advanced')]);
      if ((c.scope === 'trimester' || (c.scope === 'courses' && state.inquiry === 'net')) && !c.term) return ask('Which modelled trimester? Course-based scholarship benefits need a trimester. These are modelled periods, not a verified official intake plan.', [
        ...[1, 2, 3].map(value => action('Trimester ' + value, { type: 'set', field: 'term', value })), action('Choose another trimester', { type: 'promptTerm' })
      ]);
    }
    return null;
  }
  async function discover(ticket) {
    if (cache) return;
    const c = state.context;
    const [programmes, courses, plan, model, awards] = await Promise.all([
      api.readSimulation('programmes', selection(), ticket.signal),
      api.readSimulation('courses', selection(), ticket.signal),
      api.readSimulation('study-plan', selection(), ticket.signal),
      api.readSimulation('model', { ...selection(), studentCategory: c.studentCategory }, ticket.signal),
      api.readSimulation('scholarships', { ...selection(), studentCategory: c.studentCategory }, ticket.signal)
    ]);
    if (!ticket.current()) return;
    if (!programmes.programmes.some(row => row.id === c.programmeId)) throw new Error('This programme is outside the available prototype.');
    cache = { programmes, courses: courses.courses, plan, model, awards: awards.awards, catalogue: awards };
  }
  function facts() {
    const result = { ...state.facts, programmeId: state.context.programmeId, studentCategory: state.context.studentCategory };
    if (!['STPM', 'A-Level', 'UEC'].includes(result.qualification)) delete result.gradeACount;
    if (result.qualification !== 'Foundation') delete result.cgpa;
    return result;
  }
  function factPrompt() {
    const f = state.facts;
    const needed = [];
    if (!f.qualification) needed.push('Academic qualification');
    if (['STPM', 'A-Level', 'UEC'].includes(f.qualification) && f.gradeACount === undefined) needed.push('Number of A grades');
    if (f.qualification === 'Foundation' && f.cgpa === undefined) needed.push('Foundation CGPA');
    if (f.intakeId === undefined) needed.push('Whether this fictional scenario uses the synthetic cohort');
    if (f.admitted === undefined) needed.push('Hypothetical admission status');
    if (f.applicationDate === undefined) needed.push('Hypothetical application date');
    const intakeIds=[...new Set(cache.awards.flatMap(a=>(a.conditions||a.groups||[]).flat().filter(r=>r.field==='intakeId'&&r.op==='eq').map(r=>r.value)))];
    return { type: 'facts', synthetic: true, intakeIds, facts: { ...f }, needed, text: 'For a preliminary fictional scholarship check, complete the missing details below. Your existing answers are retained. Leave anything unknown blank; it will remain undetermined, not a failed criterion. Cohort and admission choices describe this simulation only.' };
  }
  function estimateRequest() {
    const c = state.context;
    const request = {
      ...selection(), studentCategory: c.studentCategory, scope: c.scope,
      includePeriodCharges: c.scope !== 'courses', includeDeposit: c.scope !== 'courses', includeTax: false
    };
    if (c.scope === 'courses') {
      if (c.courseCodes.some(code => !cache.courses.some(course => course.courseCode === code))) throw new Error('A requested course is outside the supported catalogue. Check the code or use the financial tools.');
      request.courseCodes = c.courseCodes;
      if (c.term) request.term = c.term;
    } else if (c.scope === 'trimester') request.term = c.term;
    return { ...request, ...(c.financialOptions || {}) };
  }
  function configurationCard() {
    configId = String(++sequence);
    return { type: 'financialConfig', synthetic: true, configId, context: structuredClone(state.context), courses: cache.courses, plan: cache.plan, transfer: cache.model.transfer, model: cache.model, programme: cache.programmes.programmes.find(p=>p.id===state.context.programmeId), text: 'Customize your academic simulation. All adjustments are hypothetical; no official approval is implied.' };
  }
  function awardSelectionCard() {
    awardSelectionId = String(++sequence);
    return { type:'awardSelection', synthetic:true, selectionId:awardSelectionId,
      awards:cache.awards, selected:state.context.awardIds||[], mode:state.context.awardMode||'automatic',
      text:'Choose a fictional award scenario. Automatic selection compares single awards only; combinations require explicit selection and backend authorization.' };
  }
  async function execute(ticket, evaluate = false) {
    const c = state.context;
    if (state.inquiry === 'assistance') {
      return [{ type: 'official', resource: 'financial-assistance', data: await api.readOfficial('financial-assistance', c.studentCategory ? { studentCategory: c.studentCategory } : {}, ticket.signal) }];
    }
    if (state.inquiry === 'sources' && state.lastResult) return [{ type: 'sources', data: state.lastResult, synthetic: state.lastResult.mode === 'simulation' }];
    if(state.inquiry==='timeline'&&c.scope!=='programme')return [text('The timeline uses one full-programme estimate. Choose Full modelled programme in Customize estimate; your current course or trimester scenario has not been replaced.',[inquiryAction('Customize estimate','advanced')])];
    if(!c.programmeId){await loadCapabilities(ticket.signal);if(!ticket.current())return [];}
    const question = clarify();
    if (question) return question;
    if (!state.consent) {
      const resource = ['scholarships', 'match', 'deadlines'].includes(state.inquiry) ? 'scholarships' : 'programme-information';
      const result = await api.readOfficial(resource, { programmeId: c.programmeId, studentCategory: c.studentCategory }, ticket.signal);
      if (!ticket.current()) return [];
      await loadCapabilities(ticket.signal);
      if(!ticket.current())return [];
      if(!activeCapability())return [text('This programme or variant is reference-only. No financial simulation is available.')];
      if (resource === 'scholarships') scholarshipAvailabilityChecked = true;
      if (state.inquiry === 'sources') return [{ type: 'official', resource, data: result }, text('A collection timestamp is not verification. Missing last-checked dates remain unavailable. No private evidence is exposed.')];
      if (result.status !== 'unavailable') return [{ type: 'official', resource, data: result }, text('Official personalized calculations still need applicable published calculation rules.')];
      let academicReference = null;

      if (
        resource === 'programme-information' &&
        ['fees', 'advanced'].includes(state.inquiry)
      ) {
        academicReference = await readFeeReference(ticket);

        if (!ticket.current()) return [];
      }

      return offer(result, resource, academicReference);
    }
    // An existing consented fee scenario can continue into fictional awards, but
    // the award journey still checks its own official resource first.
    if (['scholarships', 'deadlines', 'match', 'net', 'compare'].includes(state.inquiry) && !scholarshipAvailabilityChecked) {
      await api.readOfficial('scholarships', { programmeId: c.programmeId, studentCategory: c.studentCategory }, ticket.signal);
      if (!ticket.current()) return [];
      scholarshipAvailabilityChecked = true;
    }
    await loadCapabilities(ticket.signal);
    if(!activeCapability())throw new Error('No simulation model for the selected programme or variant.');
    await discover(ticket);
    if (!ticket.current()) return [];
    if (state.inquiry === 'advanced') return [configurationCard()];
    if (state.inquiry === 'awards') return [awardSelectionCard()];
    if (['scholarships', 'deadlines'].includes(state.inquiry)) return [
      { type: 'catalogue', data: cache.catalogue, synthetic: true },
      text(state.inquiry === 'deadlines' ? 'These are fictional application conditions and dates, not genuine scholarship deadlines.' : 'These awards are fictional. Preliminary matching is not an award decision.', [
        inquiryAction('Check preliminary eligibility', 'match'), inquiryAction('Estimate tuition', 'fees')
      ])
    ];
    if (['match', 'net', 'compare'].includes(state.inquiry) && !(state.inquiry==='net'&&c.awardMode==='none') && !evaluate && factPrompt().needed.length) return [factPrompt()];
    if (state.inquiry === 'match') {
      const result = await api.writeSimulation('scholarships/match', { ...selection(), studentCategory: c.studentCategory, facts: facts() }, ticket.signal);
      if (!ticket.current()) return [];
      state.lastResult = result;
      return [{ type: 'matches', data: result, catalogue: cache.awards, synthetic: true },
      text('Review any missing or unmet conditions. A preliminary match is not an award decision.', [
        inquiryAction('Calculate integrated net cost', 'net'), action('Update scholarship facts', { type: 'showFacts' })
      ])];
    }
    const request = estimateRequest();
    if (state.inquiry === 'compare' || (['net','timeline'].includes(state.inquiry) && c.awardMode !== 'none' && (state.inquiry==='net'||c.awardIds?.length||state.lastResult?.scholarships))) request.scholarships = { facts: facts(), ...(state.inquiry !== 'compare' && c.awardIds?.length ? { awardIds: c.awardIds } : {}) };
    const result = await api.writeSimulation('estimate', request, ticket.signal);
    if (!ticket.current()) return [];
    state.lastResult = result;
    if(state.inquiry==='timeline')return [{type:'timeline',synthetic:true,data:result},text('These are modelled costs, not invoice dates or an official payment schedule.',[inquiryAction('Choose awards','awards'),inquiryAction('Compare scholarships','compare'),inquiryAction('Customize estimate','advanced')])];
    if(state.inquiry==='compare'){comparisonId=String(++sequence);return [{type:'comparison',synthetic:true,data:result,comparisonId},text('Compare synthetic criteria and benefits, then calculate the scenario you choose. No genuine award is promised.',[inquiryAction('Choose awards','awards'),inquiryAction('Update financial configuration','advanced'),action('Update scholarship facts',{type:'showFacts'})])];}
    return [text((cache.programmes.programmes.find(p=>p.id===c.programmeId)?.name||c.programmeId)+' · '+(cache.programmes.programmes.find(p=>p.id===c.programmeId)?.campus||'')+' · ' + c.studentCategory + ' · ' + ({ courses: 'Selected courses', trimester: 'Modelled trimester', programme: 'Modelled programme' }[c.scope]) +
      (c.term ? ' ' + c.term : '') + (c.scope === 'courses' ? ' · ' + c.courseCodes.join(', ') : '') + (c.studentCategory === 'international' ? '. Synthetic tax is ' + (request.includeTax ? 'included' : 'excluded') + ' in this scenario.' : '')),
    { type: 'estimate', data: result, synthetic: true },
    text('What would you like to explore next?', [
      inquiryAction('Customize estimate', 'advanced'), inquiryAction('Choose awards', 'awards'), inquiryAction('Compare scholarships', 'compare'), ...(c.scope==='programme'?[inquiryAction('Modelled costs by trimester','timeline')]:[]), inquiryAction('Check preliminary eligibility', 'match'), inquiryAction('Calculate integrated net cost', 'net'), inquiryAction('Show sources', 'sources')
    ])];
  }
  async function run(clearSynthetic = false, evaluate = false) {
    const ticket = slot.start();
    try {
      const messages = await execute(ticket, evaluate);
      if (!ticket.current()) return { messages: [], stale: true };
      retryable = false;
      return packet(messages, clearSynthetic);
    } catch (error) {
      if (!ticket.current()) return { messages: [], stale: true };
      retryable = true;
      return packet([text('I could not complete that request. ' + (error?.name === 'TimeoutError' ? 'The service timed out.' : error.message || 'Please retry.'), [
        action('Retry current inquiry', { type: 'retry' }), ...(state.consent && ['fees', 'net', 'advanced'].includes(state.inquiry) ? [inquiryAction('Customize estimate', 'advanced')] : [])
      ])], clearSynthetic);
    }
  }

  function updateContext(patch) {
    const changedFields = [];

    for (const [key, value] of Object.entries(patch)) {
      if (
        JSON.stringify(state.context[key]) !==
        JSON.stringify(value)
      ) {
        state.context[key] = value;
        changedFields.push(key);
      }
    }

    if(changedFields.includes('programmeId')||changedFields.includes('variantId')){state.facts={};state.factsReviewed=false;for(const key of ['financialOptions','courseCodes','term','awardIds','awardMode','modelVersion'])if(!Object.hasOwn(patch,key))delete state.context[key];}
    if(changedFields.includes('studentCategory')){delete state.context.awardIds;delete state.context.awardMode;}

    if (changedFields.includes('scope')) {
      const scope = state.context.scope;

      if (scope !== 'courses') {
        delete state.context.courseCodes;
      }

      if (scope === 'programme') {
        delete state.context.term;
      }
    }

    if (changedFields.length) {
      if (
        changedFields.some(
          key =>
            key !== 'awardIds' &&
            !(key === 'term' && state.context.scope === 'courses')
        )
      ) {
        delete state.context.financialOptions;
      }

      if (changedFields.includes('awardIds')) state.context.awardMode = 'selected';
      invalidate(true);
    }

    return changedFields.length > 0;
  }

async function act(input) {
  if (!input || typeof input !== 'object') return packet([text('That action is not supported.')]);
  const { type } = input;
  if(type!=='selectComparison')comparisonId=null;
  if(type!=='selectAwards')awardSelectionId=null;
  if (type === 'selectComparison') {
    const row=state.lastResult?.scholarships?.comparisonScenarios?.find(r=>r.scenarioId===input.scenarioId);
    if(!state.consent||!comparisonId||input.comparisonId!==comparisonId||!row)return packet([text('That comparison is no longer active. Open Compare scholarships again.')]);
    invalidate(false);state.context.awardMode=row.awardIds.length?'selected':'none';
    if(row.awardIds.length)state.context.awardIds=[...row.awardIds];else delete state.context.awardIds;
    state.inquiry='net';return run(true);
  }
  if (type === 'selectAwards') {
    if (!state.consent || !cache || !awardSelectionId || input.selectionId!==awardSelectionId) return packet([text('That award selection is no longer active. Open Choose awards again.')]);
    if (!['automatic','none','selected'].includes(input.mode)) return packet([text('Choose an award selection mode.')]);
    const ids=input.awardIds;
    if (input.mode==='selected' && (!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!cache.awards.some(a=>a.id===id)))) return packet([text('Choose supported fictional awards before calculating.')]);
    invalidate(false);
    state.context.awardMode=input.mode;
    if(input.mode==='selected')state.context.awardIds=[...ids];else delete state.context.awardIds;
    state.inquiry='net';
    return run(true);
  }
  if (type === 'financialConfig') {
    if (!state.consent || !cache || !configId || input.configId !== configId) return packet([text('This configuration is no longer active. Open Customize estimate again.', [inquiryAction('Customize estimate', 'advanced')])]);
    const v = input.configuration;
    const allowed = ['scope', 'term', 'courseCodes', 'electives', 'transfers', 'exemptions', 'includePeriodCharges', 'includeDeposit', 'includeTax'];
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => !allowed.includes(k)) || !['courses', 'trimester', 'programme'].includes(v.scope) ||
      ['includePeriodCharges', 'includeDeposit', 'includeTax'].some(k => typeof v[k] !== 'boolean') || (v.includeTax && state.context.studentCategory !== 'international') ||
      (v.term !== undefined && (!Number.isInteger(v.term) || v.term < 1 || !cache.plan.terms.some(t=>t.term===v.term))) || (v.scope === 'trimester' && v.term === undefined) || (v.scope === 'programme' && v.term !== undefined) ||
      (v.scope === 'courses' && (!Array.isArray(v.courseCodes) || !v.courseCodes.length || v.courseCodes.some(code => !cache.courses.some(c => c.courseCode === code)) || v.electives !== undefined)) ||
      (v.scope !== 'courses' && v.courseCodes !== undefined) || (v.scope === 'courses' && v.term === undefined && (v.includePeriodCharges || v.includeDeposit))) return packet([text('Please review your study scope and charge options.', [inquiryAction('Customize estimate', 'advanced')])]);
    // The existing estimate API validates elective choices, approval flags,
    // credit limits, replacements, selected courses and all monetary inputs.
    const { scope, term, courseCodes, ...options } = structuredClone(v);
    invalidate(false);
    state.context.scope = scope;
    delete state.context.term; delete state.context.courseCodes;
    if (term !== undefined) state.context.term = term;
    if (courseCodes !== undefined) state.context.courseCodes = courseCodes;
    state.context.financialOptions = options;
    state.inquiry = 'fees';
    return run(true);
  }
  configId = null;
  if (type === 'reset') return reset();
  if (type === 'withdraw') return stop('Simulation consent withdrawn. Synthetic results and catalogues have been cleared. Official information remains available.');
  if (type === 'reject') return stop('Official information retained. No simulation is authorized.');
  if (type === 'cancel') { invalidate(false); return packet([text('The active request and any pending offer were cancelled.')]); }
  if (type === 'accept') {
    const offer = state.pendingOffer;
    if (!offer || (input.offerId !== undefined && input.offerId !== offer.id) || offer.inquiry !== state.inquiry || offer.context !== JSON.stringify(state.context)) {
      return packet([text('There is no current simulation offer to accept. Ask a financial question first.')]);
    }
    state.pendingOffer = null; state.consent = true; api.setSimulationConsent(true);
    return run();
  }
  if (type === 'retry') return retryable ? run() : packet([text('There is no failed request to retry.')]);
  if (type === 'promptTerm') return packet([text('Choose a modelled trimester'+(cache?' from '+cache.plan.terms.map(t=>t.term).join(', '):' from the selected programme study plan')+'.')]);
  if (type === 'showFacts') return state.consent ? packet([factPrompt()]) : packet([text('Choose simulation for a current scholarship inquiry first.')]);
  if (type === 'facts') {
    if (!state.consent) return packet([text('Choose simulation before using fictional scholarship facts.')]);
    const values = input.facts;
    if (!values || Object.keys(values).some(key => !factKeys.includes(key))) return packet([text('Unsupported scholarship facts.')]);
    if ((values.qualification && !['STPM', 'A-Level', 'UEC', 'Foundation', 'Matriculation', 'Diploma'].includes(values.qualification)) ||
      (values.gradeACount !== undefined && (!Number.isInteger(values.gradeACount) || values.gradeACount < 0 || values.gradeACount > 20)) ||
      (values.cgpa !== undefined && !/^(?:[0-3](?:\.\d{1,4})?|4(?:\.0{1,4})?)$/.test(values.cgpa)) ||
      (values.intakeId !== undefined && !cache?.awards.some(a=>(a.conditions||a.groups||[]).some(g=>g.some(r=>r.field==='intakeId'&&r.op==='eq'&&r.value===values.intakeId)))) ||
      (values.admitted !== undefined && typeof values.admitted !== 'boolean') ||
      (values.applicationDate !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(values.applicationDate) || !Number.isFinite(Date.parse(values.applicationDate)) || new Date(values.applicationDate).toISOString().slice(0, 10) !== values.applicationDate))) return packet([text('Please check the scholarship fact formats.')]);
    invalidate(false); state.facts = { ...values }; state.factsReviewed = true;
    if (!['net', 'match', 'compare'].includes(state.inquiry)) state.inquiry = 'match';
    return run(true, true);
  }
  if (type === 'set') {
    if(input.field==='programmeId'){await loadCapabilities();}
    const valid = { programmeId: (capabilities||[]).filter(p=>p.simulationAvailable).map(p=>p.programmeId), studentCategory: cache?.model.categoriesSupported||['Malaysian','international'], scope: activeCapability()?.operations.filter(o=>['courses','trimester','programme'].includes(o))||['courses','trimester','programme'], term: cache?.plan.terms.map(t=>t.term)||[] };
    if (!valid[input.field]?.includes(input.value)) { if(input.field==='programmeId'){invalidate(true);state.facts={};state.context={programmeId:input.value};return packet([text('This programme is reference-only or unknown. Previous simulation consent and financial controls have been cleared.')],true);} return packet([text('Choose one of the supported study details.')]); }
    const changed = updateContext({ [input.field]: input.value });
    return run(changed);
  }
  if (type === 'inquiry' && ['fees', 'scholarships', 'match', 'net', 'deadlines', 'assistance', 'sources', 'advanced', 'awards', 'compare', 'timeline'].includes(input.inquiry)) {
    const changed = state.inquiry !== input.inquiry;
    // An existing explicit simulation session can continue to related financial services.
    // Unaccepted offers cannot authorize another inquiry.
    if (changed) { slot.cancel(); state.pendingOffer = null; retryable = false; }
    state.inquiry = input.inquiry;
    return run();
  }
  return packet([text('That action is outside Module 3. No operation was performed.')]);
}
async function sendText(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 600) return packet([text('Please enter a question from 1 to 600 characters.')]);
  configId = null;
  comparisonId=null;awardSelectionId=null;
  const parsed = interpreter(value);
  if(parsed.unresolvedAwardSelection){invalidate(false);return packet([text('I could not resolve every award in that combination. No partial selection was calculated. Please choose the exact awards.',[inquiryAction('Choose awards','awards')])]);}
  if (parsed.command) return act({ type: parsed.command });
  if (parsed.ambiguous) {
    invalidate(true); return packet([text('You mentioned both student categories. Choose one scenario.', [
      action('Malaysian', { type: 'set', field: 'studentCategory', value: 'Malaysian' }), action('International', { type: 'set', field: 'studentCategory', value: 'international' })
    ])], true);
  }
  if (parsed.unsupportedProgramme) {
    invalidate(true); state.context={};state.facts={};await loadCapabilities();return packet([text('That programme or campus has no enabled simulation. No financial model was substituted.',(capabilities||[]).filter(p=>p.simulationAvailable).map(p=>action(p.programmeName+' · '+p.campus,{type:'set',field:'programmeId',value:p.programmeId})))],true);
  }
  if (parsed.realIntake) { invalidate(true); delete state.facts.intakeId; return packet([text('The estimate API has no genuine intake field. I cannot apply that real intake or treat it as the synthetic cohort. You can continue with an unconfirmed-intake simulation or keep official information.', choices)], true); }
  if (parsed.entities.term && (!Number.isSafeInteger(parsed.entities.term)||parsed.entities.term < 1 || (cache&&!cache.plan.terms.some(t=>t.term===parsed.entities.term)))) return packet([text('Choose a trimester in the selected model study plan.')]);
  const hasEntities = Object.keys(parsed.entities).length > 0;
  const hasFacts = Object.keys(parsed.facts).length > 0;
  if (!parsed.inquiry && !hasEntities && !hasFacts) {
    // An unrelated turn invalidates an unaccepted offer.
    slot.cancel(); state.pendingOffer = null;
    return packet([text(parsed.greeting ? 'I can help with Module 3 financial inquiries.' : 'I could not identify a supported financial inquiry. I cover Module 3 only. For programme admissions, facilities or application status, return to the relevant team module.', choices)]);
  }
  const changed = updateContext(parsed.entities);
  if (hasFacts) {
    invalidate(false);
    if (parsed.facts.qualification && parsed.facts.qualification !== state.facts.qualification) {
      delete state.facts.gradeACount; delete state.facts.cgpa;
    }
    Object.assign(state.facts, parsed.facts); state.factsReviewed = true;
  }
  if (parsed.inquiry) {
    if (parsed.inquiry !== state.inquiry) state.pendingOffer = null;
    state.inquiry = parsed.inquiry;
  }
  if (!state.inquiry) state.inquiry = hasFacts ? 'match' : 'fees';
  return run(changed || hasFacts);
}
return {
  start: welcome, sendText, act, reset,
  cancel: () => act({ type: 'cancel' }),
  snapshot: () => structuredClone({ ...state, revision })
};
}
