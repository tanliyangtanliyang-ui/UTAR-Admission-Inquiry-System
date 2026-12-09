import { interpretBudget, normalizeBudgetMoney, BUDGET_FIELDS } from './budget-intelligence.js';
import { analyseProgrammeRequest, programmeLabel, programmeName } from './reference-core.js';
import { categoryOf, modeOf } from './reference-intelligence.js';
import { outsideDomain } from './nlp-runtime.js';

const labels = { planningMonths: 'Planning duration (months)', monthlyLivingExpenses: 'Monthly living expenses (RM)', additionalExpenses: 'Additional expenses (RM)', personalBudget: 'Personal budget (RM)', hypotheticalScholarship: 'Hypothetical scholarship (RM)', hypotheticalLoan: 'Hypothetical loan (RM)' };
const general = ['personalBudget', 'monthlyLivingExpenses', 'additionalExpenses'];
let instance = 0;

// A session-only planning state machine. Only a revision-bound confirmation can
// submit assumptions. It has no simulation-consent or scholarship-match API.
export function createBudgetDialogue({ api, getContext = () => ({}), onScopeChange = () => { }, onExitScope = () => { }, onStart = () => { } }) {
    const owner = ++instance; let programmes = null, state = null, revision = 0, controller = null;
    const text = (value, actions = []) => ({ type: 'text', text: value, actions });
    const packet = messages => ({ messages, budgetActive: !!state });
    const unique = rows => [...new Map(rows.map(p => [p.academicOffering.offeringId, p])).values()];
    const action = (label, type, extra = {}) => ({ label, type, budgetId: owner, revision, ...extra });
    const stale = () => packet([text('That budget action is stale. Review the current plan before confirming or changing it.')]);
    function abort() { revision++; controller?.abort(); controller = null; }
    function reset() { abort(); state = null; }
    function context() { return state?.programme ? { programmeId: state.programme.scope.programmeId, offeringId: state.programme.academicOffering.offeringId, ...(state.category ? { studentCategory: state.category } : {}), ...(state.mode ? { studyMode: state.mode } : {}) } : {}; }
    function leave() { const scope = context(); reset(); if (scope.programmeId) onExitScope(scope); }
    function fresh() { state = { programme: null, choices: [], category: null, mode: null, values: {}, issues: {}, status: 'collecting', expected: null, confirmed: false, latest: null, reuse: null }; }
    async function load(signal) { if (!programmes) { const d = await api.readInformation('information/programmes', {}, signal); programmes = unique(d.records || []); } return programmes; }
    const fields = () => BUDGET_FIELDS.map(key => ({ key, label: labels[key], value: state.values[key] }));
    function scopeChanged(next, category, mode) {
        const old = state.programme, changed = old && (old.academicOffering.offeringId !== next?.academicOffering.offeringId || state.category && state.category !== category || state.mode && state.mode !== mode || state.status === 'complete' && state.mode !== mode);
        if (changed) { state.reuse = Object.fromEntries(general.filter(k => Object.hasOwn(state.values, k)).map(k => [k, state.values[k]])); state.values = {}; state.issues = {}; state.confirmed = false; state.latest = null; }
        state.programme = next; state.category = category; state.mode = mode;
        if (changed || next) onScopeChange(context());
    }
    function review() {
        state.expected = null;
        if (!state.programme) { state.status = 'collecting'; return packet([text(state.choices.length ? 'Choose the exact qualification, campus and delivery variant for your budget.' : 'Which programme would you like to budget for? Give its qualification and campus.', state.choices.slice(0, 12).map(p => action(programmeLabel(p, programmes), 'budgetProgramme', { offeringId: p.academicOffering.offeringId })))]); }
        if (!state.category) return packet([text('For ' + programmeLabel(state.programme, programmes) + ': are you a Malaysian or international student?', [action('Malaysian', 'budgetCategory', { value: 'Malaysian' }), action('International', 'budgetCategory', { value: 'international' })])]);
        if (state.programme.academicOffering.feeStudyModes.length > 1 && !state.mode) return packet([text('Choose the fee study mode for ' + programmeName(state.programme.data) + '. No mode will be substituted.', [action('Full-time', 'budgetMode', { value: 'full_time' }), action('Part-time', 'budgetMode', { value: 'part_time' })])]);
        if (state.reuse && Object.keys(state.reuse).length) { return packet([text('The programme scope changed. Duration and funding assumptions were cleared. Would you like to reuse the previous personal budget, living costs and additional expenses as drafts? They will require confirmation again.', [action('Reuse general assumptions', 'budgetReuse'), action('Enter fresh assumptions', 'budgetDiscardReuse')])]); }
        state.reuse = null;
        if (state.issues.unresolvedAdjustment) {
            state.status = 'collecting';
            state.expected = null;

            return packet([
                text(
                    'Please specify which financial assumption you want ' +
                    'to change and provide its new value before confirming.'
                )
            ]);
        }
        const issue = Object.keys(state.issues)[0];
        if (issue) { state.expected = issue; const why = { percentage_basis_required: 'Give an explicit hypothetical RM amount; a percentage has no established calculation basis.', conflicting_values: 'Choose one exact value, rather than alternatives or a range.', unsupported_currency: 'Only RM/MYR assumptions are supported; no currency conversion is inferred.', hypothetical_confirmation_required: 'Actual funding is not automatically a hypothetical assumption. Explicitly say “assume”, or use zero.', negated_assumption: 'The negated value was not applied. Give the intended assumption explicitly.', repayment_not_funding: 'Loan repayments are not new funding or living expenses.', unresolved_adjustment:'Enter the replacement amount before confirming your plan.' }; return packet([text(labels[issue] + ': ' + (why[state.issues[issue]] || 'Give a valid non-negative value within the supported bounds.'))]); }
        const missing = BUDGET_FIELDS.filter(k => !Object.hasOwn(state.values, k));
        if (missing.length) { state.expected = missing[0]; const prompts = { planningMonths: 'How many months should this budget cover? This is your planning assumption, not confirmed candidature.', monthlyLivingExpenses: 'What monthly living expenses should I use in RM? Enter an explicit amount, including zero if appropriate.', additionalExpenses: 'What total additional expenses should I include in RM?', personalBudget: 'What personal budget is available in RM?', hypotheticalScholarship: 'What hypothetical scholarship amount should I use in RM? This is not an eligibility or award decision.', hypotheticalLoan: 'What hypothetical loan amount should I use in RM? A loan adds funding; it does not reduce study costs.' }; return packet([text(prompts[missing[0]], ['additionalExpenses', 'hypotheticalScholarship', 'hypotheticalLoan'].includes(missing[0]) ? [action('No additional expenses, scholarship or loan', 'budgetZeroExtras')] : [])]); }
        state.status = 'review'; return packet([{ type: 'budgetReview', programme: state.programme, studentCategory: state.category, studyMode: state.mode, fields: fields(), changeNotice:state.changeNotice, actions: [action('Confirm these planning assumptions', 'budgetConfirm'), action('Cancel budget planning', 'budgetCancel')] }]);
    }
    function update(parsed) {
        state.changeNotice=BUDGET_FIELDS.some(k=>Object.hasOwn(parsed.entities,k)&&Object.hasOwn(state.values,k)&&parsed.entities[k]!==state.values[k])?'Your changes are ready. Review and confirm the updated assumptions.':null;
        if (
            Object.keys(parsed.entities).length > 0 &&
            parsed.issues.length === 0
        ) {
            delete state.issues.unresolvedAdjustment;
        }

        for (const [key, value] of Object.entries(parsed.entities)) { state.values[key] = value; delete state.issues[key]; if (state.reuse) delete state.reuse[key]; }
        for (const issue of parsed.issues) if (BUDGET_FIELDS.includes(issue.field)) { state.issues[issue.field] = issue.code; delete state.values[issue.field]; }
        state.confirmed = false; state.latest = null; state.status = 'collecting';
    }
    async function turn(raw) {
        if (/^(?:show|restore|recover|view)(?: me)? my (?:previous|last|old) (?:study )?budget[.!?]*$/i.test(raw.trim())) return packet([text('Previous personal budget assumptions and dashboards are not saved. '+(state?'Your current plan is available while this page stays open.':'After a reload, start a new plan to enter your assumptions again.'),state?[action('Review current plan','budgetReview')]:[action('Start a new plan','budgetNew')])]);
        const parsed = interpretBudget(raw, { active: !!state, expectedField: state?.expected }), n = raw.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
        if (parsed.intent === 'cancel_budget') { reset(); return packet([text('Budget planning cancelled. Pending assumptions and confirmation were cleared; detailed simulation consent was not changed.')]); }
        if (state && /^(?:view |show )?sources[.!?]*$/.test(raw.trim().toLowerCase()) && state.latest) return packet([{ type: 'budgetSources', data: state.latest }]);
        const startNew = /\b(?:start|new|restart)\b.*\bbudget (?:plan|planning)\b/.test(n);
        const explicitOther = /\b(?:curriculum|study structure|eligib\w*|requirements?|deadlines?|academic simulation|synthetic|simulate|trimester|course fees?|programme fees?|tuition fees?)\b/.test(n) || /\b(?:scholarships?|financial assistance|funding|loans?)\b/.test(n) && !parsed.intent;
        if (!parsed.intent && !startNew && (!state || explicitOther)) { if (state) leave(); return null; }
        if (outsideDomain(raw)) { return packet([text('Please keep this plan to programme costs, living costs and hypothetical funding assumptions.')]); }
        if (!state || startNew) onStart();
        abort(); const ticket = revision; controller = new AbortController();
        let rows; try { rows = await load(controller.signal); } catch (error) { if (ticket !== revision) return { stale: true, messages: [] }; return packet([text('Programme references could not be reached. Retry before confirming a budget.')]); }
        if (ticket !== revision) return { stale: true, messages: [] };
        const lookup = analyseProgrammeRequest(raw, rows), category = categoryOf(raw), mode = modeOf(raw);
        if (!parsed.intent && !startNew && state && !lookup.matches.length && !lookup.explicitQualification && !category && !mode && !/recalculate|confirm|zero|remove|change|adjust/.test(n)) { leave(); return null; }
        const unknownTarget = !lookup.matches.length && !category && !mode && (/\b(?:afford|budget for|plan for)\s+(?!(?:it|this|that|my|the|with|a|an|rm|myr)\b)[a-z]/i.test(raw) || /^\s*(?:switch|change)\s+(?:my programme )?to\s+[a-z]/i.test(raw));
        if (startNew || !state) { fresh(); const c = getContext(); if (!lookup.matches.length && !lookup.explicitQualification && !unknownTarget) { state.programme = rows.find(p => p.academicOffering.offeringId === c.offeringId || p.scope.programmeId === c.programmeId) || null; state.mode = c.studyMode || null; } state.category = c.studentCategory || null; }
        if (unknownTarget) { scopeChanged(null, category || state.category, null); state.choices = []; update(parsed); return packet([text('That programme could not be resolved for this budget. No previous programme has been reused.'), ...review().messages]); }
        let matches = unique(lookup.matches);
        if (!matches.length && state.programme && (/\b(?:kampar|sungai long|2u2i|conventional|wbl)\b/.test(n))) { matches = unique(analyseProgrammeRequest(state.programme.data.name + ' ' + raw, rows).matches); }
        if (lookup.campusMismatch || lookup.explicitQualification && !matches.length) { scopeChanged(null, category || state.category, null); state.choices = unique(lookup.compatibleCampusChoices || []); state.latest = null; return packet([text('The requested offering could not be resolved for this budget. No previous programme or ISE model was substituted.'), ...review().messages]); }
        if (matches.length > 1) { scopeChanged(null, category || state.category, null); state.choices = matches; update(parsed); return review(); }
        const selected = matches[0] || state.programme, same = selected?.academicOffering.offeringId === state.programme?.academicOffering.offeringId;


        // Do not silently reconfirm previous assumptions when
        // an explicit financial adjustment contains no usable value.
        if (
            state &&
            parsed.intent === 'update_budget' &&
            !matches.length &&
            !category &&
            !mode &&
            /\b(?:change|adjust|update|modify|increase|decrease|reduce|set)\b/.test(n) &&
            Object.keys(parsed.entities).length === 0 &&
            parsed.issues.length === 0
        ) {
            const targets = [
                ['monthlyLivingExpenses', /\b(?:living expenses?|living costs?)\b/],
                ['additionalExpenses', /\b(?:additional|extra|other)\s+(?:expenses?|costs?)\b/],
                ['hypotheticalScholarship', /\bscholarships?\b/],
                ['hypotheticalLoan', /\b(?:loans?|ptptn)\b/],
                ['planningMonths', /\b(?:duration|months?|years?)\b/],
                ['personalBudget', /\b(?:personal budget|my budget|budget)\b/]
            ];

            const target = targets.find(([, pattern]) => pattern.test(n));

            state.confirmed = false;
            state.latest = null;
            state.status = 'collecting';

            if (target) {
                const field = target[0];

                delete state.values[field];
                state.issues[field] = 'unresolved_adjustment';
                state.expected = field;
            } else {
                state.issues.unresolvedAdjustment = 'unresolved_adjustment';
                state.expected = null;
            }

            return packet([
                text(
                    'I could not identify the new financial assumption. ' +
                    'Please specify the field and its new value, ' +
                    'for example: Change my budget to RM100,000.'
                )
            ]);
        }

        scopeChanged(selected, category || state.category, mode || (same ? state.mode : null)); state.choices = []; update(parsed);
        if (!parsed.intent && !matches.length && /\b(?:yes|confirm)\b/.test(n)) { const current=review(); return state.status==='review'?packet([text('Review the assumptions below, then confirm this plan.'),...current.messages]):current; }
        return review();
    }
    async function act(a) {
        if (a.budgetId !== owner || a.revision !== revision) return stale();
        if (a.type === 'budgetCancel') { reset(); return packet([text('Budget planning cancelled. Detailed simulation consent was not changed.')]); }
        if (a.type === 'budgetNew') { reset(); onStart(); fresh(); return review(); }
        if (!state) return stale();
        if (a.type === 'budgetConfirm') {
            if (state.status !== 'review' || state.confirmed || Object.keys(state.issues).length || BUDGET_FIELDS.some(k => !Object.hasOwn(state.values, k))) return stale();
            state.confirmed = true; state.status = 'calculating'; const ticket = revision, payload = { offeringId: state.programme.academicOffering.offeringId, studentCategory: state.category, ...state.values, ...(state.mode ? { studyMode: state.mode } : {}) }; controller = new AbortController();
            try {
                const data = await (state.programme.academicOffering.qualificationLevel === 'postgraduate' ? api.planPostgraduateBudget(payload, controller.signal) : api.planBudget(payload, controller.signal)); if (ticket !== revision || !state) return { stale: true, messages: [] }; state.confirmed = false;
                if (data.status !== 'available') { state.status = 'unavailable'; state.latest = null; return packet([text(data.detail?.message || 'Budget planning is unavailable for this exact offering/category/mode. ' + data.reason), text('No alternative fee or zero-cost budget was substituted.', [action('Start a new plan', 'budgetNew')])]); }
                state.status = 'complete'; state.latest = data; return packet([{ type: 'budgetResult', data, budgetId: owner, revision, fields: fields(), actions: [action('Review / recalculate', 'budgetReview'), action('View sources', 'budgetSources'), action('Start new plan', 'budgetNew'), action('Cancel plan', 'budgetCancel')] }]);
            } catch (error) { if (ticket !== revision || !state) return { stale: true, messages: [] }; state.confirmed = false; state.status = 'review'; return packet([text(error.code === 'INVALID_INPUT' ? 'Some assumptions are invalid for this fee reference. Adjust them and confirm again.' : 'The planning service could not complete this request. No result was supplied. Review and explicitly confirm before retrying.'), ...review().messages]); }
        }
        if (a.type === 'budgetSources' && state.latest) return packet([{ type: 'budgetSources', data: state.latest }]);
        abort();
        if (a.type === 'budgetProgramme') { const p = programmes.find(p => p.academicOffering.offeringId === a.offeringId); if (!p) return stale(); scopeChanged(p, state.category, null); state.choices = []; }
        else if (a.type === 'budgetCategory' && ['Malaysian', 'international'].includes(a.value)) scopeChanged(state.programme, a.value, state.mode);
        else if (a.type === 'budgetMode' && ['full_time', 'part_time'].includes(a.value)) scopeChanged(state.programme, state.category, a.value);
        else if (a.type === 'budgetReuse') { Object.assign(state.values, state.reuse); state.reuse = null; }
        else if (a.type === 'budgetDiscardReuse') state.reuse = null;
        else if (a.type === 'budgetZeroExtras') { for (const k of ['additionalExpenses', 'hypotheticalScholarship', 'hypotheticalLoan']) { state.values[k] = '0.00'; delete state.issues[k]; } }
        else if (a.type === 'budgetEdit') {
            if (!a.values || Object.keys(a.values).some(k => !BUDGET_FIELDS.includes(k))) return stale();
            for (const [key, raw] of Object.entries(a.values)) { const value = key === 'planningMonths' ? (/^[0-9]{1,3}$/.test(String(raw)) && Number(raw) >= 1 && Number(raw) <= 240 ? Number(raw) : null) : normalizeBudgetMoney(raw); if (value === null) { delete state.values[key]; state.issues[key] = 'invalid_value'; } else { state.values[key] = value; delete state.issues[key]; } }
        }
        else if (a.type === 'budgetSources' && state.latest) return packet([{ type: 'budgetSources', data: state.latest }]);
        else if (a.type !== 'budgetReview') return stale();
        state.confirmed = false; state.latest = null; return review();
    }
    return { turn, act, reset, exit: leave, cancel: reset, snapshot: () => ({ active: !!state, revision, budgetId: owner, status: state?.status || 'idle', offeringId: state?.programme?.academicOffering.offeringId || null, missing: state ? BUDGET_FIELDS.filter(k => !Object.hasOwn(state.values, k)) : [], issues: state ? Object.keys(state.issues) : [], confirmed: state?.confirmed === true }) };
}
