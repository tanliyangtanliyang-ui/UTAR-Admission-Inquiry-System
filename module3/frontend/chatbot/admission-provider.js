import { createFinancialApi } from './api.js';
import { createBudgetDialogue } from './budget-dialogue.js';
import { createReferenceDialogue } from './reference-dialogue.js';
import { analyseProgrammeRequest, programmeLabel } from './reference-core.js';
import { createSimulatedProvider } from './chat-provider.js';
import { createRequestSlot } from './financial-core.js';
import { interpretHybrid as interpret } from './nlp-runtime.js';
const ISE = 'utar-ise-kampar';
const programmeReferences = { 'utar-ise-kampar': 'https://study.utar.edu.my/information-systems-engineering.php', 'utar-cs-kampar': 'https://study.utar.edu.my/computer-science.php', 'utar-se-sungai-long': 'https://study.utar.edu.my/software-engineering.php' };
const text = (value, actions = []) => ({ type: 'text', text: value, actions });
const known = [['utar-ise-kampar', 'Information Systems Engineering · Kampar', /\b(?:ig|ise|information systems engineering)\b/i], ['utar-se-sungai-long', 'Software Engineering · Sungai Long', /\b(?:se|software engineering)\b/i], ['utar-cs-kampar', 'Computer Science · Kampar', /\b(?:cs|computer science)\b/i]];
const normalize = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function interpretAdmission(value) {
  const parsed = interpret(value);
  // Resolve conversational period wording after the existing NLP/domain guards;
  // do not let an ordinal mention change the classifier's global input routing.
  if (!parsed.command && parsed.nlp?.path !== 'rejected' && parsed.inquiry === 'fees') {
    const ordinal = value.toLowerCase().match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|[1-9](?:st|nd|rd|th))\s+(?:trimester|semester|term)\b/);
    if (ordinal) { parsed.entities.term = /^\d/.test(ordinal[1]) ? Number(ordinal[1][0]) : ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'].indexOf(ordinal[1]) + 1; if (!parsed.entities.courseCodes?.length) parsed.entities.scope = 'trimester'; }
  }
  if (!parsed.command && parsed.nlp?.path !== 'rejected' && /\bscholarships?\b/i.test(value) &&
    (Object.keys(parsed.facts || {}).length || /\b(?:can i (?:get|apply for)|am i eligible for)\b/i.test(value))) parsed.inquiry = 'match';
  return parsed;
}

// Replaceable provider contract is unchanged. Official information is a distinct
// journey; the established consented simulation provider remains the sole caller
// of financial calculation/matching operations.
export function createAdmissionProvider({ api = createFinancialApi() } = {}) {
  const simulation = createSimulatedProvider({ api, interpreter: interpretAdmission }); const slot = createRequestSlot();
  let capabilities = null;
  async function loadCapabilities(signal) { if(capabilities===null)capabilities=await api.readCapabilities(signal); }
  let context = {}, inquiry = 'fees', catalogue = null, lastResult = null, pending = null, sequence = 0, selectionVersion = 0, inSimulationJourney = false, scholarshipCatalogue = [], selectedScholarship = null, unresolvedEntities = {}, applicantFacts = {}, personalized = false;
  const reference = api.academicReference ? createReferenceDialogue({ api, getContext: () => context, setContext: value => { context = value; }, supportsSimulation: () => supportsSimulation(), onProgrammeChange: async () => { selectionVersion++; pending = null; if(context.programmeId)applicantFacts = {}; selectedScholarship = null; inSimulationJourney = false; simulation.reset(); } }) : null;
  const budget = api.academicReference ? createBudgetDialogue({api,getContext:()=>context,onStart:()=>{clear();reference?.reset();applicantFacts={};selectedScholarship=null;inSimulationJourney=false;},onScopeChange:scope=>{if(simulation.snapshot().consent&&scope.programmeId&&(scope.programmeId!==context.programmeId||scope.studentCategory!==context.studentCategory||scope.studyMode&&scope.studyMode!==context.studyMode)){simulation.reset();applicantFacts={};pending=null;inSimulationJourney=false;}},onExitScope:scope=>{clear();context=scope;applicantFacts={};reference?.reset();if(simulation.snapshot().consent)simulation.reset();}}) : null;
  const packet = (messages, clearSynthetic = false) => ({ messages, clearSynthetic });
  function clear() { selectionVersion++; slot.cancel(); lastResult = null; pending = null; }
  function reset() { budget?.reset(); reference?.reset(); clear(); context = {}; catalogue = null; scholarshipCatalogue = []; selectedScholarship = null; unresolvedEntities = {}; applicantFacts = {}; personalized = false; inquiry = 'fees'; inSimulationJourney = false; return welcome(simulation.reset()); }
  function welcome(result = simulation.start()) {
    if (api.academicReference) { result.messages[0].actions=[{label:'Explore programme fees',type:'inquiry',inquiry:'fees'},{label:'Find scholarships',type:'inquiry',inquiry:'scholarships'},{label:'Explore financial assistance',type:'inquiry',inquiry:'assistance'},{label:'Plan my study budget',type:'startBudget',selectionVersion}]; result.messages[0].text = 'Hi! How can I help you plan your studies at UTAR? Choose a task or ask in your own words.'; result.messages=result.messages.filter((m,i)=>i===0||!m.text?.startsWith('Active conversation context')); return result; }
    result.messages[0].text = 'Hello! Ask me about programme fees, scholarships or financial assistance. Tell me your programme and whether you are a Malaysian or international student when relevant. Published information comes first; simulated estimates are always a separate choice.'; return result;
  }
  function supportsSimulation() {
    return context.studyMode!=='part_time'&&capabilities?.some(p=>p.programmeId===context.programmeId&&p.simulationAvailable&&(!context.studyVariant||p.variantId===context.studyVariant))===true;
  }
  function unavailable() { return { status: 'unavailable', mode: 'official', classification: 'information_unavailable', information: null, records: [] }; }
  function resource() { return ['scholarships', 'match', 'deadlines'].includes(inquiry) ? 'scholarships' : inquiry === 'assistance' ? 'financial-assistance' : 'programme-fees'; }
  async function load(ticket) {
    await loadCapabilities(ticket.signal);
    if (catalogue !== null) return;
    const data = await (api.readInformation || api.readOfficial).call(api, 'information/programmes', {}, ticket.signal);
    if (ticket.current()) catalogue = data.status === 'available' ? data.records : [];
  }
  function programmeChoices(candidates = null) {
    const source=candidates||(catalogue||[]),rows = new Map(source.map(r => [r.scope.programmeId, programmeLabel(r,catalogue||[])]));
    if(candidates===null)for (const [id, label] of known) if (!rows.has(id)) rows.set(id, label);
    const all=[...rows],limit=api.academicReference?12:80;
    return [...all.slice(0,limit).map(([value,label])=>({label,type:'officialSet',field:'programmeId',value,selectionVersion})),...(api.academicReference&&all.length>limit?[{label:'More programmes',type:'referenceBrowse',offset:limit,ids:all.map(([id])=>id),selectionVersion}]:[])];
  }
  function resolve(value) {
    if(api.academicReference){const lookup=analyseProgrammeRequest(value,catalogue||[]);if(catalogue!==null||lookup.explicitQualification){const ids=[...new Set(lookup.matches.map(r=>r.scope.programmeId))];return ids.length===1?{id:ids[0]}:ids.length>1?{ambiguous:true,rows:lookup.matches}:{incompatible:lookup.explicitQualification,wrongCampus:lookup.campusMismatch};}}
    const candidates = known.filter(([, , pattern]) => pattern.test(value));
    if (candidates.length > 1) return { ambiguous: true };
    if (candidates.length) {
      const row = candidates[0]; if (row[0] === ISE && /sungai long/i.test(value)) return { wrongCampus: true };
      if (row[0] === 'utar-se-sungai-long' && /kampar/i.test(value)) return { wrongCampus: true };
      if (row[0] === 'utar-cs-kampar' && /sungai long/i.test(value)) return { wrongCampus: true };
      const observed = (catalogue || []).find(r => [r.data.name, ...(r.data.aliases || [])].some(n => row[2].test(n)));
      return { id: observed?.scope.programmeId || row[0] };
    }
    const t = ' ' + normalize(value) + ' ';
    const matches = (catalogue || []).filter(r => [r.data.name, ...(r.data.aliases || [])].some(n => {
      const alias = normalize(n).replace(/^bachelor (?:of |in )?/, '').replace(/\bhonours\b/g, '').replace(/\s+/g, ' ').trim();
      return alias.length > 3 && t.includes(' ' + alias + ' ');
    }));
    const ids = [...new Set(matches.map(r => r.scope.programmeId))]; return ids.length === 1 ? { id: ids[0] } : ids.length > 1 ? { ambiguous: true } : {};
  }
  async function run() {
    const ticket = slot.start(); pending = null;
    try {
      await load(ticket); if (!ticket.current()) return { stale: true, messages: [] };
      const specific = ['fees', 'match', 'net', 'advanced', 'compare', 'timeline', 'awards'].includes(inquiry);
      if (!context.programmeId && specific) return packet([text('Which programme are you interested in?', programmeChoices())]);
      if (!context.studentCategory && specific) return packet([text('Are you a Malaysian or international student?', [{ label: 'Malaysian', type: 'officialSet', field: 'studentCategory', value: 'Malaysian', selectionVersion }, { label: 'International', type: 'officialSet', field: 'studentCategory', value: 'international', selectionVersion }])]);
      let data = await (api.readInformation || api.readOfficial).call(api, 'information/' + resource(), { ...context }, ticket.signal);
      if (!ticket.current()) return { stale: true, messages: [] };
      if(reference&&data.reason==='ambiguous_study_mode')return reference.act({type:'referenceProgramme',id:context.programmeId},{signal:ticket.signal});
      if (resource() === 'scholarships' && data.status === 'available') {
        scholarshipCatalogue = data.records;
        if (selectedScholarship) { const records = data.records.filter(r => r.id === selectedScholarship); data = records.length ? { ...data, records } : unavailable(); }
      }
      lastResult = data;
      const programme = (catalogue || []).find(r => r.scope.programmeId === context.programmeId && r.scope.studentCategory === context.studentCategory && r.classification === data.classification);
      const messages = [{ type: 'official', resource: 'information/' + resource(), data, ...(programme ? { programme } : {}) }];
      if (data.status === 'unavailable' && inquiry === 'fees' && programmeReferences[context.programmeId]) messages.push({ type: 'handoff', href: programmeReferences[context.programmeId], label: 'Check UTAR’s programme page' });
      if (inquiry === 'fees') {
        const group = await (api.readInformation || api.readOfficial).call(api, 'information/fee-groups', { ...context }, ticket.signal);
        if (!ticket.current()) return { stale: true, messages: [] };
        if (group.status === 'available' && group.records.length) messages.push({ type: 'official', resource: 'information/fee-groups', data: group });
      }
      if (['match', 'net', 'advanced'].includes(inquiry) || personalized) messages.push(text(inquiry === 'match' ? 'Published scholarship criteria can help you explore options. An official eligibility decision needs complete approved rules; I cannot determine it from these informational records.' : 'An exact personalized calculation needs applicable approved fee and award rules. Indicative totals remain useful general references.'));
      if (supportsSimulation() && !context.intakeId && ['fees', 'scholarships', 'match', 'net', 'deadlines', 'advanced', 'compare', 'timeline', 'awards'].includes(inquiry) && (personalized || data.status === 'unavailable' || ['match', 'net'].includes(inquiry))) {
        pending = { id: String(++sequence), context: JSON.stringify(context), inquiry };
        messages.push(text('You may separately choose the detailed ISE academic simulation. Its fees, study plan and awards are synthetic.', [{ label: 'I choose ISE academic simulation', type: 'informationAccept', offerId: pending.id }, { label: 'Keep official information', type: 'informationReject' }]));
      }
      else messages.push(text('What would you like to explore next?', [{ label: 'Explore scholarships', type: 'inquiry', inquiry: 'scholarships' }, ...(supportsSimulation() ? [{ label: 'Estimate study costs', type: 'planCosts' }] : []), { label: 'Financial assistance', type: 'inquiry', inquiry: 'assistance' }]));
      return packet(messages, true);
    } catch (error) { if (!ticket.current()) return { stale: true, messages: [] }; return packet([text('I could not retrieve the selected source information. ' + error.message, [{ label: 'Retry official inquiry', type: 'officialRetry' }])]); }
  }
  async function accept(offerId) {
    if (!pending || (offerId !== undefined && offerId !== pending.id) || pending.context !== JSON.stringify(context) || pending.inquiry !== inquiry) return packet([text('There is no current simulation offer to accept.')]);
    pending = null; slot.cancel(); simulation.reset(); inSimulationJourney = true;
    const phrase = (inquiry === 'scholarships' || inquiry === 'deadlines' ? 'scholarships' : inquiry === 'match' ? 'scholarship eligibility' : inquiry === 'net' ? 'full programme integrated net cost' : 'full programme tuition fees');
    const f = applicantFacts;
    const factsText = [f.qualification, f.gradeACount !== undefined ? f.gradeACount + ' As' : null, f.cgpa ? 'CGPA ' + f.cgpa : null, f.intakeId === 'simulation-cohort' ? 'synthetic cohort' : null, f.admitted === true ? 'admitted' : f.admitted === false ? 'not admitted' : null, f.applicationDate ? 'application date ' + f.applicationDate : null].filter(Boolean).join(' ');
    await simulation.act({type:'set',field:'programmeId',value:context.programmeId});
    await simulation.sendText(context.programmeId + ' ' + context.studentCategory + ' ' + phrase + ' ' + factsText);
    if (['advanced','compare','timeline','awards'].includes(inquiry)) await simulation.act({ type: 'inquiry', inquiry });
    return simulation.act({ type: 'accept' });
  }
  async function act(action) {
    if(action?.type?.startsWith('budget'))return budget?budget.act(action):packet([text('Budget planning requires academic reference mode.')]);
    if(action?.selectionVersion!==undefined&&action.selectionVersion!==selectionVersion)return packet([text('That selection is stale. Please request the current programme or category choices again.')]);
    if(!['reset','withdraw','cancel'].includes(action?.type)){try{await loadCapabilities();}catch{return packet([text('Programme capabilities could not be reached. No simulation has been selected.')]);}}
    if(budget?.snapshot().active&&(action?.type?.startsWith('reference')||['inquiry','planCosts','officialSet','informationAccept'].includes(action?.type)))budget.exit();
    if(action?.type==='startBudget'&&budget)return budget.turn('Start a new budget plan');
    if (reference && action?.type?.startsWith('reference')) { const ticket = slot.start(); const r = await reference.act(action, { signal: ticket.signal }); return ticket.current() ? r : { stale: true, messages: [] }; }
    if (reference && action?.type === 'inquiry' && !simulation.snapshot().consent && ['fees', 'scholarships', 'assistance', 'sources'].includes(action.inquiry)) { const ticket = slot.start(); const r = await reference.turn(action.inquiry === 'assistance' ? 'financial assistance' : action.inquiry, { signal: ticket.signal }); if (r) { pending = null; return ticket.current() ? r : { stale: true, messages: [] }; } }
    if (action?.type === 'reset') return reset();
    if (['withdraw', 'reject'].includes(action?.type)) { clear(); applicantFacts = {}; inSimulationJourney = false; return simulation.act(action); }
    if (action?.type === 'cancel') { if(budget?.snapshot().active){budget.cancel();return packet([text('Pending budget planning cancelled.')]);} clear(); return simulation.cancel(); }
    if (action?.type === 'informationAccept') return accept(action.offerId);
    if (action?.type === 'informationReject') { clear(); inSimulationJourney = false; return packet([text('Official information retained. No simulation has been authorized.')], true); }
    if (action?.type === 'officialRetry') return run();
    if (action?.type === 'planCosts') {
      if (context.programmeId && !supportsSimulation()) {
        return packet([
          text(
            'Detailed financial simulation is currently available ' +
            'only for Information Systems Engineering at Kampar. ' +
            'You can still explore academic fee references, ' +
            'scholarships and financial assistance for your selected programme.'
          )
        ]);
      }

      if (simulation.snapshot().consent) {
        return simulation.act({
          type: 'inquiry',
          inquiry: 'advanced'
        });
      }

      clear();
      inquiry = 'advanced';
      personalized = true;

      return run();
    }
    if (action?.type === 'officialSet') {
      const valid = action.field === 'programmeId' ? ((catalogue||[]).some(r=>r.scope.programmeId===action.value)||known.some(([id])=>id===action.value)) : action.field === 'studentCategory' ? ['Malaysian', 'international'].includes(action.value) : false;
      if (!valid) return packet([text('Choose an available programme or student category.')]);
      selectionVersion++;
      clear(); inSimulationJourney = false; await simulation.act({ type: 'withdraw' }); reference?.reset(); if (action.field === 'programmeId') {selectedScholarship = null;if(context.programmeId&&context.programmeId!==action.value)applicantFacts={};simulation.reset();const category=context.studentCategory;context={...(category?{studentCategory:category}:{})};const row=(catalogue||[]).find(r=>r.scope.programmeId===action.value);if(row?.academicOffering)context.offeringId=row.academicOffering.offeringId;} context[action.field] = action.value; return run();
    }
    if (action?.type === 'inquiry' && !simulation.snapshot().consent) {
      if (!['fees', 'scholarships', 'match', 'net', 'deadlines', 'assistance', 'sources', 'advanced', 'compare', 'timeline', 'awards'].includes(action.inquiry)) return packet([text('That inquiry is outside Module 3.')]);
      clear(); inquiry = action.inquiry; personalized = ['match', 'net', 'advanced', 'compare', 'timeline', 'awards'].includes(inquiry); if (['advanced','compare','timeline','awards'].includes(inquiry) && !supportsSimulation() && context.programmeId) return packet([text('Detailed financial configuration currently supports ISE at Kampar only. Your selected programme has not been replaced.')]); if (inquiry === 'scholarships') selectedScholarship = null; return run();
    }
    if (action?.type === 'set' && action.field === 'studentCategory') { const result = await simulation.act(action); const category = simulation.snapshot().context.studentCategory; if (!result.stale && category) context.studentCategory = category; return result; }
    return simulation.act(action);
  }
  async function sendText(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 600) return packet([text('Please enter a question from 1 to 600 characters.')]);
    selectionVersion++;
    try { await loadCapabilities(); } catch { return packet([text('Programme capabilities could not be reached. Please retry.')]); }
    if(budget){const b=await budget.turn(value);if(b)return b;}
    if(reference&&simulation.snapshot().consent&&await reference.wouldChange(value)){clear();inSimulationJourney=false;applicantFacts={};simulation.reset();}
    if(/^(?:show (?:my |the )?)?(?:modelled costs by trimester|cost timeline|trimester timeline)[.!?]?$/i.test(value.trim()))return act({type:'inquiry',inquiry:'timeline'});
    if(/^compare (?:my |fictional )?scholarships[.!?]?$/i.test(value.trim()))return act({type:'inquiry',inquiry:'compare'});
    if (/^(?:customize|customise) (?:my |the |your )?(?:(?:financial|study|fee|tuition) )?estimate[.!?]?$/i.test(value.trim())) return act({ type: 'inquiry', inquiry: 'advanced' });
    if (reference && !simulation.snapshot().consent) { const ticket = slot.start(); const result = await reference.turn(value, { signal: ticket.signal }); if (result) { pending = null; inSimulationJourney = false; return ticket.current() ? result : { stale: true, messages: [] }; } }
    if (/\b(?:switch|change|choose)\s+(?:my\s+)?programme\s*[.!?]?$/i.test(value)) { clear(); inSimulationJourney = false; applicantFacts={};simulation.reset(); return packet([text('Which programme would you like to switch to?', programmeChoices())], true); }
    if (/\bwhat\s+(?:information|details|facts)\b.*\b(?:need|eligibility|scholarship)\b/i.test(value)) {
      if (simulation.snapshot().consent) return simulation.act({ type: 'showFacts' });
      return packet([text('A preliminary check may need your qualification and grades, plus the award’s programme, category, cohort, admission and date conditions. Unknown details stay undetermined. Published criteria can be explored without a simulated application.', [{ label: 'Explore scholarships', type: 'inquiry', inquiry: 'scholarships' }])]);
    }
    // Names are identity metadata from the existing portable ISE model, never
    // prices or an official study plan. Recognition cannot select financial mode.
    const namedCourses = (capabilities.filter(p=>p.simulationAvailable).flatMap(p=>p.courseIdentities||[])).filter(([, name]) => (' ' + normalize(value) + ' ').includes(' ' + normalize(name) + ' '));
    if (namedCourses.length && !/\b[A-Z]{4}\d{4}\b/i.test(value)) {
      const codeText = namedCourses.map(([code]) => code).join(' ');
      if (value.length + codeText.length + 1 > 600) return packet([text('Please shorten the question or use the course codes.')]);
      value += ' ' + codeText;
    }
    const programmeText = namedCourses.reduce((question, [, name]) => question.replaceAll(normalize(name), ' '), normalize(value));
    const parsed = interpretAdmission(namedCourses.length ? programmeText : value);
    if (!parsed.command && Object.keys(parsed.facts || {}).length) {
      if (parsed.facts.qualification && parsed.facts.qualification !== applicantFacts.qualification) { delete applicantFacts.gradeACount; delete applicantFacts.cgpa; }
      Object.assign(applicantFacts, parsed.facts);
    }
    if (parsed.inquiry) personalized = ['match', 'net', 'advanced'].includes(parsed.inquiry) || ['courses', 'trimester'].includes(parsed.entities.scope) || /\b(?:estimate|personalized|exact|per[- ]credit)\b/i.test(value);
    if (/\bwhere\b.*\b(?:information|figures?|fees?|answer)\b.*\bfrom\b/i.test(value)) {
      parsed.inquiry = 'sources'; parsed.nlp = { path: 'deterministic_provenance_request' };
    }
    const namedAwards = scholarshipCatalogue.filter(r => normalize(value).includes(normalize(r.data.name || r.data.title)));
    const awardIds = [...new Set(namedAwards.map(r => r.id))];
    if (!parsed.command && awardIds.length === 1) { parsed.inquiry = 'scholarships'; parsed.nlp = { path: 'deterministic_approved_entity' }; selectedScholarship = awardIds[0]; }
    else if (!parsed.command && awardIds.length > 1) { clear(); return packet([text('Please ask about one published scholarship identity at a time.')]); }
    else if (parsed.inquiry === 'scholarships') selectedScholarship = null;
    const unknownAward = value.match(/\bscholarship\s+(?:called|named)\s+(.+)/i);
    if (!parsed.command && unknownAward && !awardIds.length) { clear(); await simulation.cancel(); unresolvedEntities.scholarshipName = unknownAward[1]; return packet([text('That scholarship name has not been resolved to a published record. Browse scholarship information first, then use the displayed name. No benefit has been inferred.')]); }
    if (parsed.nlp?.path === 'rejected') {
      clear(); await simulation.cancel();
      return packet([text(parsed.nlp.reason === 'multiple_goals' ? 'Please ask one financial question at a time: fees, scholarships, eligibility, deadlines, net cost or funding.' : 'I could not safely resolve that Module 3 inquiry. Please rephrase it or use the financial tools. Programme admission, campus services and application status belong to the relevant team module. No pending simulation offer remains active.')]);
    }
    const intakeMention = parsed.realIntake || /\b(?:january|february|june|october|november)\s+20\d{2}\b/i.test(value);
    const variantMention = /\b(?:part[- ]time|full[- ]time|work[- ]based|non[- ]work[- ]based)\b/i.test(value);
    if (parsed.command === 'accept') return pending ? accept() : simulation.sendText(value);
    if (parsed.command) return act({ type: parsed.command });
    if (parsed.ambiguous) { clear(); inSimulationJourney = false; await simulation.act({ type: 'withdraw' }); return packet([text('Please select one student category.', [{ label: 'Malaysian', type: 'officialSet', field: 'studentCategory', value: 'Malaysian', selectionVersion }, { label: 'International', type: 'officialSet', field: 'studentCategory', value: 'international', selectionVersion }])], true); }
    const match = resolve(programmeText);
    if (match.incompatible) {clear();inSimulationJourney=false;applicantFacts={};simulation.reset();context=context.studentCategory?{studentCategory:context.studentCategory}:{};return packet([text('No compatible offering has been identified for that qualification and programme. I have not substituted an undergraduate or ISE model.')],true);}
    if (match.ambiguous || match.wrongCampus) { clear(); inSimulationJourney = false; await simulation.act({ type: 'withdraw' }); return packet([text('Please clarify the programme and campus. I have not substituted another programme.', programmeChoices(match.rows||null))], true); }
    if (capabilities.some(p=>p.programmeId===match.id&&p.simulationAvailable) && ['courses', 'trimester'].includes(parsed.entities.scope) && context.programmeId !== match.id) {
      if(context.programmeId)applicantFacts={};simulation.reset();context.programmeId = match.id; delete context.intakeId; delete context.studyVariant; delete context.offeringId; delete context.studyMode; selectedScholarship = null;
    }
    if (!match.id && context.programmeId && !supportsSimulation() && ['courses', 'trimester'].includes(parsed.entities.scope)) {
      clear(); inSimulationJourney = false; await simulation.act({ type: 'withdraw' });
      return packet([text('Detailed course and trimester simulation is available only for ISE. Your selected programme has been retained; no ISE model has been substituted.')], true);
    }
    if (parsed.inquiry === 'sources' && !/\bofficial\b/i.test(value) && simulation.snapshot().consent) return simulation.act({ type: 'inquiry', inquiry: 'sources' });
    if (parsed.inquiry !== 'assistance' && !/\bofficial\b/i.test(value) && (!match.id || capabilities.some(p=>p.programmeId===match.id&&p.simulationAvailable)) && !parsed.realIntake && (simulation.snapshot().consent || inSimulationJourney || ['courses', 'trimester'].includes(parsed.entities.scope))) {
      if (context.intakeId) return packet([text('The ISE simulation cannot apply your genuine intake selection. Keep official information, or use the separately labelled financial tools for an unconfirmed-intake simulation.')]);
      // Reuse selections the student already supplied during official discovery.
      // The simulation provider still owns clarification, validation and consent.
      let question = namedCourses.length ? programmeText : value;
      if (supportsSimulation() && !parsed.entities.programmeId) question += ' '+context.programmeId;
      if (context.studentCategory && !parsed.entities.studentCategory) question += ' ' + context.studentCategory;
      inSimulationJourney = true; const result = await simulation.sendText(question);
      const category = simulation.snapshot().context.studentCategory; if (category) context.studentCategory = category;
      return result;
    }
    if (parsed.inquiry === 'sources' && lastResult) return packet([{ type: 'sources', data: lastResult }]);
    if (!parsed.inquiry && !match.id && !Object.keys(parsed.entities).length && !intakeMention && !variantMention) { clear(); return packet([text('I cover Module 3 fees, scholarships and financial assistance. Other admission topics belong to the relevant team module. No unaccepted offer remains active.')]); }
    clear(); inSimulationJourney = false; await simulation.act({ type: 'withdraw' });
    const ticket = slot.start();
    try { await load(ticket); } catch { return packet([text('Published programme information could not be reached. Please retry.')]); }
    if (!ticket.current()) return { stale: true, messages: [] };
    const resolved = resolve(programmeText);
    if (resolved.id) { if (context.programmeId !== resolved.id) { if(context.programmeId)applicantFacts={};simulation.reset();delete context.intakeId; delete context.studyVariant; delete context.offeringId; delete context.studyMode; } context.programmeId = resolved.id; const offering=(catalogue||[]).find(r=>r.scope.programmeId===resolved.id)?.academicOffering;if(offering)context.offeringId=offering.offeringId; }
    else if (parsed.unsupportedProgramme) { unresolvedEntities.programme = value; return packet([text('That programme is not resolved to an approved catalogue entry. I have not substituted ISE.', programmeChoices())], true); }
    if (resolved.id) delete unresolvedEntities.programme;
    const namedCampus = /\bsungai long\b/i.test(value) ? 'sungai long' : /\bkampar\b/i.test(value) ? 'kampar' : null;
    const programmeRows = (catalogue || []).filter(r => r.scope.programmeId === context.programmeId);
    if (namedCampus && programmeRows.length && !programmeRows.some(r => normalize(r.data.campus) === namedCampus)) { unresolvedEntities.campus = namedCampus; return packet([text('That campus does not match the selected published programme. Please clarify the programme and campus before continuing.')], true); }
    if (namedCampus) delete unresolvedEntities.campus;
    if (parsed.entities.studentCategory) context.studentCategory = parsed.entities.studentCategory;
    if (intakeMention) {
      const selected = (catalogue || []).filter(r => r.scope.programmeId === context.programmeId).flatMap(r => r.data.intakes || []).find(i => normalize(value).includes(normalize(i.label)));
      if (!selected) { delete context.intakeId; return packet([text('No approved mapping establishes that genuine intake for this programme. I cannot apply an unknown intake or treat it as the synthetic cohort.')], true); }
      context.intakeId = selected.id;
    }
    const selectedVariant = (catalogue || []).filter(r => r.scope.programmeId === context.programmeId).flatMap(r => r.data.studyVariants || []).find(v => normalize(value).includes(normalize(v.label)));
    if (selectedVariant) context.studyVariant = selectedVariant.id;
    else if (variantMention) { delete context.studyVariant; return packet([text('No approved study variant matches that selection. Please choose a published variant on the Fees & Scholarships page.')], true); }
    if (parsed.inquiry) inquiry = parsed.inquiry;
    return run();
  }
  return { recordPresented: (data, ids) => reference?.recordPresented(data, ids), description: 'Module 3 · hybrid JavaScript NLP prototype', start: () => welcome(), sendText, act, reset, cancel: () => act({ type: 'cancel' }), snapshot: () => ({ ...simulation.snapshot(), academicReference: api.academicReference === true, referenceContext: reference?.snapshot(), budget: budget?.snapshot(), context: { ...simulation.snapshot().context, ...context }, officialContext: { ...context }, officialInquiry: inquiry, officialScholarshipId: selectedScholarship, unresolvedEntities: { ...unresolvedEntities } }) };
}
