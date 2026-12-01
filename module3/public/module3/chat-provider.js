import { createFinancialApi } from './api.js';
import { createRequestSlot } from './financial-core.js';
import { interpret } from './chat-interpret.js';

const PROGRAMME = 'utar-ise-kampar';
const text = (value, actions = []) => ({ type: 'text', text: value, actions });
const action = (label, value) => ({ label, ...value });
const inquiryAction = (label, inquiry) => action(label, { type: 'inquiry', inquiry });
const choices = [
  inquiryAction('Tuition fees', 'fees'), inquiryAction('Scholarships', 'scholarships'),
  inquiryAction('Financial assistance', 'assistance')
];
const factKeys = ['qualification','gradeACount','cgpa','intakeId','admitted','applicationDate'];
const initial = () => ({ inquiry: null, context: {}, facts: {}, consent: false, pendingOffer: null, lastResult: null, factsReviewed: false });

// Contract: start(), sendText(text), act(action), cancel(), reset(), snapshot().
// Async operations return { messages, clearSynthetic?, stale? }; results are API data.
// Actions are semantic allowlisted values, never endpoint paths. Each instance owns its client.
export function createSimulatedProvider({ api = createFinancialApi() } = {}) {
  let state = initial();
  let cache = null;
  let sequence = 0;
  let revision = 0;
  let retryable = false;
  let scholarshipAvailabilityChecked = false;
  const slot = createRequestSlot();
  const packet = (messages, clearSynthetic = false) => ({ messages, clearSynthetic });
  const welcome = () => packet([text('Hello! I can help with Module 3 tuition fees, scholarships and financial assistance. I am a rule-based academic prototype, not a trained NLP model. Official information comes first.', choices),
    text('Your conversation stays in memory on this page. Navigating to another page or reloading resets it. Please do not enter identity-card numbers, bank details or supporting documents.')]);
  function invalidate(revoke = false) {
    revision++;
    slot.cancel();
    state.lastResult = null;
    state.pendingOffer = null;
    retryable = false;
    if (revoke) { state.consent = false; cache = null; scholarshipAvailabilityChecked = false; api.setSimulationConsent(false); }
  }
  function stop(message) {
    invalidate(true);
    return packet([text(message, choices)], true);
  }
  function reset() {
    invalidate(true);
    state = initial();
    return { ...welcome(), reset: true, clearSynthetic: true };
  }
  function offer(result, resource) {
    const offerId = String(++sequence);
    state.pendingOffer = { id: offerId, inquiry: state.inquiry, context: JSON.stringify(state.context) };
    return [
      { type: 'official', resource, data: result },
      text('Would you like an academic simulation for this inquiry? Fees and the representative study plan are synthetic, not an official UTAR quotation. Scholarships are fictional. You may withdraw at any time.', [
        action('I choose academic simulation', { type: 'accept', offerId }),
        action('Keep official information', { type: 'reject' })
      ])
    ];
  }
  function ask(message, actions) { return [text(message, actions)]; }
  function clarify() {
    const c = state.context;
    if (!c.programmeId) return ask('Which programme are you asking about? This prototype currently supports Information Systems Engineering at Kampar only.', [
      action('Information Systems Engineering · Kampar', { type: 'set', field: 'programmeId', value: PROGRAMME })
    ]);
    if (!c.studentCategory) return ask('Are you a Malaysian or international student?', [
      action('Malaysian', { type: 'set', field: 'studentCategory', value: 'Malaysian' }),
      action('International', { type: 'set', field: 'studentCategory', value: 'international' })
    ]);
    if (['fees','net'].includes(state.inquiry)) {
      if (!c.scope) return ask('Would you like selected courses, one modelled trimester, or the full modelled programme?', [
        ...[['Selected courses','courses'],['One modelled trimester','trimester'],['Full modelled programme','programme']].map(([label,value]) => action(label,{type:'set',field:'scope',value}))
      ]);
      if (c.scope === 'courses' && !c.courseCodes?.length) return ask('Which course code would you like to estimate? You can type a course code, or use the financial tools to browse courses after choosing simulation.');
      if ((c.scope === 'trimester' || (c.scope === 'courses' && state.inquiry === 'net')) && !c.term) return ask('Which modelled trimester (1–9)? Course-based scholarship benefits need a trimester. These are modelled periods, not a verified official intake plan.', [
        ...[1,2,3].map(value => action('Trimester ' + value,{type:'set',field:'term',value})), action('Choose another trimester',{type:'promptTerm'})
      ]);
    }
    return null;
  }
  async function discover(ticket) {
    if (cache) return;
    const c = state.context;
    const [programmes,courses,plan,model,awards] = await Promise.all([
      api.readSimulation('programmes',{},ticket.signal),
      api.readSimulation('courses',{},ticket.signal),
      api.readSimulation('study-plan',{},ticket.signal),
      api.readSimulation('model',{studentCategory:c.studentCategory},ticket.signal),
      api.readSimulation('scholarships',{studentCategory:c.studentCategory},ticket.signal)
    ]);
    if (!ticket.current()) return;
    if (!programmes.programmes.some(row => row.id === c.programmeId)) throw new Error('This programme is outside the available prototype.');
    cache = { programmes, courses:courses.courses, plan, model, awards:awards.awards, catalogue:awards };
  }
  function facts() {
    const result = { ...state.facts, programmeId: state.context.programmeId, studentCategory: state.context.studentCategory };
    if (!['STPM','A-Level','UEC'].includes(result.qualification)) delete result.gradeACount;
    if (result.qualification !== 'Foundation') delete result.cgpa;
    return result;
  }
  function factPrompt() {
    return { type:'facts', synthetic:true, facts:{...state.facts}, text:'Optional fictional scholarship facts. Leave unknown details blank. The synthetic cohort and hypothetical admission are separate choices, not real UTAR approvals.' };
  }
  function estimateRequest() {
    const c = state.context;
    const request = { programmeId:c.programmeId, studentCategory:c.studentCategory, scope:c.scope,
      includePeriodCharges:c.scope !== 'courses', includeDeposit:c.scope !== 'courses', includeTax:false };
    if (c.scope === 'courses') {
      if (c.courseCodes.some(code => !cache.courses.some(course => course.courseCode === code))) throw new Error('A requested course is outside the supported catalogue. Check the code or use the financial tools.');
      request.courseCodes = c.courseCodes;
      if (c.term) request.term = c.term;
    } else if (c.scope === 'trimester') request.term = c.term;
    return request;
  }
  async function execute(ticket, evaluate = false) {
    const c = state.context;
    if (state.inquiry === 'assistance') {
      return [{type:'official',resource:'financial-assistance',data:await api.readOfficial('financial-assistance', c.studentCategory ? {studentCategory:c.studentCategory} : {},ticket.signal)}];
    }
    if (state.inquiry === 'advanced') return [text('Transfers and exemptions require a hypothetical approval and eligible course selection. Exemptions do not automatically reduce fees. Use the existing financial tools for elective pathways, replacements, period charges, deposits or international synthetic tax.'), {type:'handoff',href:'/module3/fees#financial-tools',label:'Open financial tools'}];
    if (state.inquiry === 'sources' && state.lastResult) return [{type:'sources',data:state.lastResult,synthetic:state.lastResult.mode === 'simulation'}];
    const question = clarify();
    if (question) return question;
    if (!state.consent) {
      const resource = ['scholarships','match','deadlines'].includes(state.inquiry) ? 'scholarships' : 'programme-information';
      const result = await api.readOfficial(resource,{programmeId:c.programmeId,studentCategory:c.studentCategory},ticket.signal);
      if (!ticket.current()) return [];
      if (resource === 'scholarships') scholarshipAvailabilityChecked = true;
      if (state.inquiry === 'sources') return [{type:'official',resource,data:result},text('A collection timestamp is not verification. Missing last-checked dates remain unavailable. No private evidence is exposed.')];
      if (result.status !== 'unavailable') return [{type:'official',resource,data:result},text('Official personalized calculations still need applicable published calculation rules.')];
      return offer(result,resource);
    }
    // An existing consented fee scenario can continue into fictional awards, but
    // the award journey still checks its own official resource first.
    if (['scholarships','deadlines','match','net'].includes(state.inquiry) && !scholarshipAvailabilityChecked) {
      await api.readOfficial('scholarships',{programmeId:c.programmeId,studentCategory:c.studentCategory},ticket.signal);
      if (!ticket.current()) return [];
      scholarshipAvailabilityChecked = true;
    }
    await discover(ticket);
    if (!ticket.current()) return [];
    if (['scholarships','deadlines'].includes(state.inquiry)) return [
      {type:'catalogue',data:cache.catalogue,synthetic:true},
      text(state.inquiry === 'deadlines' ? 'These are fictional application conditions and dates, not genuine scholarship deadlines.' : 'These awards are fictional. Preliminary matching is not an award decision.',[
        inquiryAction('Check preliminary eligibility','match'), inquiryAction('Estimate tuition','fees')
      ])
    ];
    if (['match','net'].includes(state.inquiry) && !evaluate && !state.factsReviewed && !Object.keys(state.facts).length) return [factPrompt()];
    if (state.inquiry === 'match') {
      const result = await api.writeSimulation('scholarships/match',{programmeId:c.programmeId,studentCategory:c.studentCategory,facts:facts()},ticket.signal);
      if (!ticket.current()) return [];
      state.lastResult = result;
      return [{type:'matches',data:result,catalogue:cache.awards,synthetic:true},
        text('Missing conditions remain unresolved. Matching alone does not determine the reduction.',[
          inquiryAction('Calculate integrated net cost','net'),action('Update scholarship facts',{type:'showFacts'})
        ])];
    }
    const request = estimateRequest();
    if (state.inquiry === 'net') request.scholarships = { facts:facts(), ...(c.awardIds?.length ? {awardIds:c.awardIds} : {}) };
    const result = await api.writeSimulation('estimate',request,ticket.signal);
    if (!ticket.current()) return [];
    state.lastResult = result;
    return [text('Academic simulation for Information Systems Engineering · Kampar, ' + c.studentCategory + ', ' + c.scope +
      (c.term ? ', modelled trimester ' + c.term : '') + '. Default representative electives apply to pathway estimates. Genuine intake applicability is unconfirmed. International synthetic tax is excluded; use the financial tools to configure advanced options.'),
      {type:'estimate',data:result,synthetic:true},
      text('You can correct your details, ask for sources, or continue with fictional scholarship matching.',[
        inquiryAction('Check preliminary eligibility','match'), inquiryAction('Calculate integrated net cost','net'),inquiryAction('Show sources','sources')
      ])];
  }
  async function run(clearSynthetic = false, evaluate = false) {
    const ticket = slot.start();
    try {
      const messages = await execute(ticket,evaluate);
      if (!ticket.current()) return {messages:[],stale:true};
      retryable = false;
      return packet(messages,clearSynthetic);
    } catch (error) {
      if (!ticket.current()) return {messages:[],stale:true};
      retryable = true;
      return packet([text('I could not complete that request. ' + (error?.name === 'TimeoutError' ? 'The service timed out.' : error.message || 'Please retry.'),[
        action('Retry current inquiry',{type:'retry'})
      ])],clearSynthetic);
    }
  }
  function updateContext(patch) {
    let changed = false;
    for (const [key,value] of Object.entries(patch)) if (JSON.stringify(state.context[key]) !== JSON.stringify(value)) {
      state.context[key] = value; changed = true;
    }
    if (changed) invalidate(true);
    return changed;
  }
  async function act(input) {
    if (!input || typeof input !== 'object') return packet([text('That action is not supported.')]);
    const { type } = input;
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
    if (type === 'promptTerm') return packet([text('Type a modelled trimester from 1 to 9, for example “trimester 4”.')]);
    if (type === 'showFacts') return state.consent ? packet([factPrompt()]) : packet([text('Choose simulation for a current scholarship inquiry first.')]);
    if (type === 'facts') {
      if (!state.consent) return packet([text('Choose simulation before using fictional scholarship facts.')]);
      const values = input.facts;
      if (!values || Object.keys(values).some(key => !factKeys.includes(key))) return packet([text('Unsupported scholarship facts.')]);
      if ((values.qualification && !['STPM','A-Level','UEC','Foundation','Matriculation','Diploma'].includes(values.qualification)) ||
          (values.gradeACount !== undefined && (!Number.isInteger(values.gradeACount) || values.gradeACount < 0 || values.gradeACount > 20)) ||
          (values.cgpa !== undefined && !/^(?:[0-3](?:\.\d{1,4})?|4(?:\.0{1,4})?)$/.test(values.cgpa)) ||
          (values.intakeId !== undefined && values.intakeId !== 'simulation-cohort') ||
          (values.admitted !== undefined && typeof values.admitted !== 'boolean') ||
          (values.applicationDate !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(values.applicationDate) || !Number.isFinite(Date.parse(values.applicationDate)) || new Date(values.applicationDate).toISOString().slice(0,10) !== values.applicationDate))) return packet([text('Please check the scholarship fact formats.')]);
      invalidate(false); state.facts = {...values}; state.factsReviewed = true;
      if (!['net','match'].includes(state.inquiry)) state.inquiry = 'match';
      return run(true,true);
    }
    if (type === 'set') {
      const valid = {programmeId:[PROGRAMME],studentCategory:['Malaysian','international'],scope:['courses','trimester','programme'],term:[1,2,3,4,5,6,7,8,9]};
      if (!valid[input.field]?.includes(input.value)) return packet([text('Choose one of the supported study details.')]);
      const changed = updateContext({[input.field]:input.value});
      return run(changed);
    }
    if (type === 'inquiry' && ['fees','scholarships','match','net','deadlines','assistance','sources','advanced'].includes(input.inquiry)) {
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
    const parsed = interpret(value);
    if (parsed.command) return act({type:parsed.command});
    if (parsed.ambiguous) { invalidate(true); return packet([text('You mentioned both student categories. Choose one scenario.',[
      action('Malaysian',{type:'set',field:'studentCategory',value:'Malaysian'}),action('International',{type:'set',field:'studentCategory',value:'international'})
    ])],true); }
    if (parsed.unsupportedProgramme) { invalidate(true); state.context.programmeId = undefined; return packet([text('That programme or campus is outside this prototype. I have not substituted Information Systems Engineering. You may select ISE at Kampar for a new scenario.',[
      action('Information Systems Engineering · Kampar',{type:'set',field:'programmeId',value:PROGRAMME})
    ])],true); }
    if (parsed.realIntake) { invalidate(true); delete state.facts.intakeId; return packet([text('The estimate API has no genuine intake field. I cannot apply that real intake or treat it as the synthetic cohort. You can continue with an unconfirmed-intake simulation or keep official information.',choices)],true); }
    if (parsed.entities.term && (parsed.entities.term < 1 || parsed.entities.term > 9)) return packet([text('Choose a modelled trimester from 1 to 9.')]);
    const hasEntities = Object.keys(parsed.entities).length > 0;
    const hasFacts = Object.keys(parsed.facts).length > 0;
    if (!parsed.inquiry && !hasEntities && !hasFacts) {
      // An unrelated turn invalidates an unaccepted offer.
      slot.cancel(); state.pendingOffer = null;
      return packet([text(parsed.greeting ? 'I can help with Module 3 financial inquiries.' : 'I could not identify a supported financial inquiry. I cover Module 3 only. For programme admissions, facilities or application status, return to the relevant team module.',choices)]);
    }
    const changed = updateContext(parsed.entities);
    if (hasFacts) {
      invalidate(false);
      if (parsed.facts.qualification && parsed.facts.qualification !== state.facts.qualification) {
        delete state.facts.gradeACount; delete state.facts.cgpa;
      }
      Object.assign(state.facts,parsed.facts); state.factsReviewed = true;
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
    cancel: () => act({type:'cancel'}),
    snapshot: () => structuredClone({ ...state, revision })
  };
}
