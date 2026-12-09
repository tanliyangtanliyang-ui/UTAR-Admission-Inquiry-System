import { attachChatWindow } from './chat-window.js';
import { createSimulatedProvider } from './chat-provider.js';
import { element, detail, renderChatEstimate, renderFinancialComparison, renderFinancialTimeline, renderMatches, renderMetadata, renderOfficial, renderBudgetReview, renderBudgetDashboard, renderBudgetSources, referenceHistoryHeading, renderRules, benefitText } from './renderers.js';

// Session history is a read-only projection of completed result cards, never
// a serialized provider, raw API response, HTML string or applicant profile.
const HISTORY_KEY = 'm3.chat.history.v1.academic-reference';
const HISTORY_VERSION = 1;
const HISTORY_MAX_CHARS = 300000;
const HISTORY_MAX_RECORDS = 30;
const HISTORY_MAX_AGE = 12 * 60 * 60 * 1000;
const HISTORY_TAGS = new Set(['div','section','p','span','strong','small','dl','dt','dd','details','summary','ul','ol','li','table','caption','thead','tbody','tr','th','td','a']);
const HISTORY_CLASSES = new Set(['m3-result','m3-information-card','m3-simulation-label','m3-official-amount','m3-chat-financial-summary','m3-chat-disclaimer','m3-chat-amount-label','m3-chat-amount','m3-money-list','m3-chat-savings','m3-chat-cash-box','m3-chat-financial-notice','m3-details','m3-table-wrap','m3-reference-comparison','m3-source-row','m3-chat-classification','m3-funding-conditions','m3-funding-tracks','m3-funding-track','m3-funding-section-title','m3-funding-meta']);
function historyLink(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
function historyClasses(value) {
  return typeof value === 'string' ? value.split(/\s+/).filter(c => HISTORY_CLASSES.has(c)).join(' ') : '';
}
function captureHistoryTree(node, budget = { nodes: 0 }, depth = 0) {
  if (++budget.nodes > 3000 || depth > 24) throw new Error('History card too large');
  if (node.nodeType === 3) return { text: String(node.textContent).slice(0, 12000) };
  if (node.nodeType !== 1) return null;
  const tag = node.tagName.toLowerCase();
  if (!HISTORY_TAGS.has(tag) || node.hidden || node.classList.contains('m3-chat-replies')) return null;
  return {
    tag, classes: historyClasses(node.className),
    ...(tag === 'a' && historyLink(node.getAttribute('href')) ? { href: historyLink(node.getAttribute('href')) } : {}),
    ...(tag === 'details' && node.open ? { open: true } : {}),
    children: Array.from(node.childNodes, child => captureHistoryTree(child, budget, depth + 1)).filter(Boolean)
  };
}
function validateHistoryTree(tree, budget = { nodes: 0 }, depth = 0) {
  if (!tree || typeof tree !== 'object' || Array.isArray(tree) || ++budget.nodes > 3000 || depth > 24) return false;
  if (Object.hasOwn(tree, 'text')) return Object.keys(tree).length === 1 && typeof tree.text === 'string' && tree.text.length <= 12000;
  return HISTORY_TAGS.has(tree.tag) && typeof tree.classes === 'string' && tree.classes.length <= 300 &&
    Object.keys(tree).every(k => ['tag','classes','href','open','children'].includes(k)) &&
    (tree.href === undefined || (tree.tag === 'a' && !!historyLink(tree.href))) &&
    (tree.open === undefined || (tree.tag === 'details' && tree.open === true)) &&
    Array.isArray(tree.children) && tree.children.every(child => validateHistoryTree(child, budget, depth + 1));
}
function restoreHistoryTree(tree) {
  if (Object.hasOwn(tree, 'text')) return document.createTextNode(tree.text);
  const node = element(tree.tag, null, historyClasses(tree.classes));
  if (tree.tag === 'a') {
    const href = historyLink(tree.href);
    if (href) { node.href = href; node.target = '_blank'; node.rel = 'noopener noreferrer'; }
  }
  if (tree.tag === 'details') node.open = tree.open === true;
  if (tree.tag === 'th') node.scope = 'col';
  if(tree.tag==='div'&&historyClasses(tree.classes).split(' ').includes('m3-table-wrap')){node.tabIndex=0;node.setAttribute('aria-label','Historical reference table; scroll for all columns');}
  for (const child of tree.children) node.append(restoreHistoryTree(child));
  return node;
}
function validHistoryRecord(record) {
  return record && ['reference','sources','estimate'].includes(record.kind) &&
    typeof record.heading === 'string' && record.heading.length <= 400 &&
    Object.keys(record).every(k => ['kind','heading','tree'].includes(k)) && validateHistoryTree(record.tree);
}
function estimateHistoryHeading(data) {
  const category = data.studentCategory === 'international' ? 'International' : 'Malaysian';
  const scope = { courses:'Selected courses', trimester:'Modelled trimester', programme:'Full modelled programme' }[data.scope] || 'Modelled estimate';
  const periods = [...new Set((data.lines || []).map(line => line.term).filter(term => Number.isInteger(term) && term >= 1))];
  const periodLabel = data.scope === 'trimester' && periods.length === 1 ? ' ' + periods[0] : '';
  const identity=data.financialIdentity;
  return (identity?identity.programmeName+' · '+identity.campus+(identity.variantId?' · '+identity.variantId:''):(data.programmeId||'Legacy financial result'))+' · '+category+' · '+scope+periodLabel+' · '+data.modelVersion;
}

let instanceCount = 0;
export function initChatbot(host, { provider = createSimulatedProvider(), windowOptions = {}, embedded = false } = {}) {
  if (!host || host.dataset.m3ChatInitialized) return;
  host.dataset.m3ChatInitialized = 'true';
  host.hidden = false;
  host.classList.add('m3-chat');
  if(embedded)host.dataset.layout='embedded';
  const id = 'm3-chat-' + (++instanceCount);
  const button = (label, className = '') => {
    const item = element('button', label, className); item.type = 'button'; return item;
  };
  const launcher = button('Chat with admission assistant', 'm3-chat-launcher');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', id);
  const panel = element('section', null, 'm3-chat-panel');
  panel.id = id; panel.hidden = true; panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Module 3 admission assistant');
  // Nonmodal in both window sizes: the underlying admission page remains usable.
  panel.setAttribute('aria-modal', 'false');
  const header = element('header', null, 'm3-chat-header');
  const avatar = element('span', 'U', 'm3-chat-avatar'); avatar.setAttribute('aria-hidden', 'true');
  const title = element('div', null, 'm3-chat-title'); title.append(element('strong', 'Study assistant'), element('small', 'Fees & scholarships'));
  const controls = element('div', null, 'm3-chat-controls');
  const maximize = button('Maximize', 'm3-chat-window-button');
  const minimize = button('Minimize', 'm3-chat-window-button');
  controls.append(maximize, minimize); header.append(avatar, title, controls);
  const toolbar = element('div', null, 'm3-chat-toolbar');
  const reset = button('Reset conversation');
  const withdraw = button('Withdraw simulation');
  const cancel = button('Cancel request');
  cancel.hidden = true;
  toolbar.append(reset, withdraw, cancel);
  const dock=embedded?button('Float window'):null;
  if(dock){dock.setAttribute('aria-label','Open floating window');toolbar.append(dock);dock.addEventListener('click',()=>{const floating=host.dataset.layout==='embedded';host.dataset.layout=floating?'floating':'embedded';dock.textContent=floating?'Use page workspace':'Float window';dock.setAttribute('aria-label',floating?'Use page workspace':'Open floating window');windowControls.open();});}
  const referenceMode = provider.snapshot?.().academicReference === true;
  const mode = element('p', referenceMode ? 'Academic reference · simulation not selected' : 'Official first · simulation not selected', 'm3-chat-mode');
  mode.setAttribute('role', 'status');
  const history = element('div', null, 'm3-chat-history');
  history.setAttribute('role', 'log'); history.setAttribute('aria-label', 'Conversation');
  history.setAttribute('aria-live', 'polite'); history.setAttribute('aria-relevant', 'additions');
  history.tabIndex = 0;
  const loading = element('p', 'Checking your inquiry…', 'm3-chat-loading'); loading.hidden = true;
  loading.setAttribute('role', 'status');
  const form = element('form', null, 'm3-chat-compose');
  const label = element('label', 'Your financial question'); label.htmlFor = id + '-input';
  const input = element('textarea'); input.id = label.htmlFor; input.name = 'question'; input.rows = 2; input.maxLength = 600;
  input.placeholder = 'Ask about tuition fees or scholarships…'; input.required = true;
  const send = button('Send', 'm3-button'); send.type = 'submit';
  send.setAttribute('aria-label', 'Send');
  const retention = element('small', 'Your conversation clears when you reload or leave this page.');
  form.append(label, input, send);
  const privacy=element('details',null,'m3-chat-privacy');privacy.append(element('summary','Privacy & history'),retention);
  panel.append(header, toolbar, mode, history, loading, form, privacy); host.append(launcher, panel);
  const windowControls = attachChatWindow({ panel, maximize, toolbar, options: windowOptions });
  let generation = 0;
  let busy = false;
  let lastFocus = null;
  let scrollTarget=null;
  function scrollLatest(){history.scrollTop=scrollTarget?.offsetTop!==undefined?Math.max(0,scrollTarget.offsetTop):history.scrollHeight;}
  const quickButtons = new Set();
  const archiveRecords = new WeakMap();
  const liveRecords = new WeakMap();
  let storage = null;
  if (referenceMode) {
    try {
      storage = globalThis.sessionStorage || null;
      if (storage) {
        // Probe only this feature's storage key; failure must not break chat.
        const probe = HISTORY_KEY + '.probe';
        storage.setItem(probe, '1'); storage.removeItem(probe);
        retention.textContent = 'Personal budgets and messages are not saved. Reference and simulation results may remain read-only in this tab for 12 hours. Reload clears active details and consent; reset clears history. Do not enter bank or identity details.';
      }
    } catch { storage = null; }
  }
  function storageFailed() {
    try { storage?.removeItem(HISTORY_KEY); } catch { /* unavailable */ }
    storage = null;
    retention.textContent = 'Session history is unavailable in this browser. Results remain visible while this page is open.';
  }
  let restoredEntries=[],restoredGroup=null;
  function saveHistory() {
    if (!storage) return;
    restoredEntries=restoredEntries.filter(r=>r.parentElement);
    if(restoredGroup?.parentElement){if(!restoredEntries.length)restoredGroup.remove();else restoredGroup.children[0].textContent='Previous answers ('+restoredEntries.length+') · read-only history';}
    try {
      const records = [];
      for (const row of [...restoredEntries.filter(r=>r.parentElement),...Array.from(history.children)]) {
        const archived = archiveRecords.get(row);
        if (archived) { records.push(archived); continue; }
        const meta = liveRecords.get(row);
        if (!meta) continue;
        const card = row.querySelector('.m3-result');
        if (!card) continue;
        try {
          const tree = captureHistoryTree(card);
          const record = { ...meta, tree };
          if (validHistoryRecord(record)) records.push(record);
        } catch { /* An oversized individual result stays in the live conversation. */ }
      }
      const bounded = records.slice(-HISTORY_MAX_RECORDS);
      let raw = JSON.stringify({ version: HISTORY_VERSION, mode: 'academic_reference', savedAt: Date.now(), records: bounded });
      while (bounded.length && raw.length > HISTORY_MAX_CHARS) {
        bounded.shift();
        raw = JSON.stringify({ version: HISTORY_VERSION, mode: 'academic_reference', savedAt: Date.now(), records: bounded });
      }
      if (bounded.length) storage.setItem(HISTORY_KEY, raw);
      else storage.removeItem(HISTORY_KEY);
    } catch { storageFailed(); }
  }
  function restoreHistory() {
    if (!storage || provider.snapshot?.().consent !== false) return 0;
    try {
      const raw = storage.getItem(HISTORY_KEY);
      if (!raw) return 0;
      if (raw.length > HISTORY_MAX_CHARS) throw new Error('Oversized history');
      const saved = JSON.parse(raw), now = Date.now();
      if (saved?.version !== HISTORY_VERSION || saved.mode !== 'academic_reference' || !Number.isFinite(saved.savedAt) || saved.savedAt > now || now - saved.savedAt > HISTORY_MAX_AGE || !Array.isArray(saved.records) || saved.records.length > HISTORY_MAX_RECORDS || !saved.records.every(validHistoryRecord)) throw new Error('Invalid or expired history');
      const rows = saved.records.map(record => {
        const row = element('article', null, 'm3-chat-message m3-chat-assistant');
        row.dataset.restored = 'true';
        row.dataset.historical = 'true';
        row.dataset.messageType = record.kind === 'estimate' ? 'estimate' : record.kind === 'sources' ? 'sources' : 'official';
        if (record.kind === 'estimate') row.dataset.synthetic = 'true';
        const content=detail(record.heading||(record.kind==='estimate'?'Previous calculation · Academic simulation':'Previous academic reference'),row);
        content.append(restoreHistoryTree(record.tree));
        archiveRecords.set(row, record);
        return row;
      });
      const group=detail('Previous answers ('+rows.length+') · read-only history',history);group.dataset.restoredGroup='true';group.append(element('p','Restored history · saved results only. Active context, facts and consent are not restored.'));group.append(...rows);restoredEntries=rows;restoredGroup=group;
      return rows.length;
    } catch {
      try { storage.removeItem(HISTORY_KEY); } catch { storageFailed(); }
      return 0;
    }
  }
  function markHistorical(row) {
    if (row.dataset.historical === 'true') return;

    row.dataset.historical = 'true';

    const label = element(
      'p',
      'Previous calculation · Academic simulation',
      'm3-chat-disclaimer'
    );

    row.prepend(label);

    for (const control of row.querySelectorAll(
      'button, input, select, textarea'
    )) {
      control.disabled = true;
    }
  }

  function clearSynthetic({ preserveEstimates = false, preserveRestored = true } = {}) {
    for (const row of history.querySelectorAll(
      '[data-synthetic="true"]'
    )) {
      // Restored estimates are read-only history, not an active consented scenario.
      if (preserveRestored && row.dataset.restored === 'true') continue;
      if (
        preserveEstimates &&
        ['estimate','comparison','timeline'].includes(row.dataset.messageType)
      ) {
        markHistorical(row);
      } else {
        row.remove();
      }
    }

    for (const row of history.querySelectorAll('[data-offer]')) {
      row.remove();
    }
  }
  function syncMode() {
    const snapshot = provider.snapshot?.();
    withdraw.hidden=snapshot?.consent!==true;
    mode.textContent = snapshot?.budget?.active ? (snapshot.budget.status==='complete'?'Academic budget planning · confirmed scenario · session only':'Academic budget planning · assumptions require confirmation') : snapshot?.consent ? 'Academic simulation selected · synthetic figures and fictional awards' : referenceMode ? 'Academic reference · simulation not selected' : 'Official first · simulation not selected';
  }
  function factsForm(parent, message) {
    const facts = element('form', null, 'm3-chat-facts');
    const initial = message.facts || {};
    if (message.needed?.length) { const list = element('ul', null, 'm3-chat-needed'); for (const item of message.needed) list.append(element('li', item)); facts.append(element('strong', 'Still needed'), list); }
    const field = (name, labelText, values) => {
      const label = element('label', labelText);
      const control = element(values ? 'select' : 'input');
      control.name = name;
      control.setAttribute('aria-label', labelText);
      if (values) for (const [value, text] of values) {
        const item = element('option', text); item.value = value; control.append(item);
      }
      if (initial[name] !== undefined) control.value = String(initial[name]);
      label.append(control); facts.append(label); return control;
    };
    const qualification = field('qualification', 'Qualification', [['', 'Unknown'], ...['STPM', 'A-Level', 'UEC', 'Foundation', 'Matriculation', 'Diploma'].map(value => [value, value])]);
    const grade = field('gradeACount', 'Grade A count (optional)'); grade.type = 'number'; grade.min = '0'; grade.max = '20'; grade.step = '1';
    const cgpa = field('cgpa', 'CGPA (optional)'); cgpa.type = 'number'; cgpa.min = '0'; cgpa.max = '4'; cgpa.step = '0.0001';
    const optional = detail('Optional fictional cohort, admission and application date', facts);
    optional.open = !!initial.qualification;
    const cohort = field('intakeId', 'Cohort', [['', 'Unknown'], ...(message.intakeIds||[]).map(id=>[id,'Synthetic cohort — not a UTAR intake'])]);
    const admitted = field('admitted', 'Hypothetical admission', [['', 'Unknown'], ['true', 'Admitted in this scenario'], ['false', 'Not admitted in this scenario']]);
    const date = field('applicationDate', 'Application date (optional)'); date.type = 'date';
    for (const control of [cohort, admitted, date]) optional.append(control.parentElement);
    const update = () => {
      grade.parentElement.hidden = !['STPM', 'A-Level', 'UEC'].includes(qualification.value);
      cgpa.parentElement.hidden = qualification.value !== 'Foundation';
    };
    qualification.addEventListener('change', update); update();
    const submit = button('Evaluate with these facts', 'm3-outline-button'); submit.type = 'submit'; facts.append(submit);
    facts.addEventListener('submit', event => {
      event.preventDefault(); if (!facts.reportValidity()) return;
      const values = {};
      for (const name of ['qualification', 'intakeId', 'applicationDate']) if (facts.elements[name].value) values[name] = facts.elements[name].value;
      if (admitted.value) values.admitted = admitted.value === 'true';
      if (['STPM', 'A-Level', 'UEC'].includes(values.qualification) && grade.value !== '') values.gradeACount = Number(grade.value);
      if (values.qualification === 'Foundation' && cgpa.value) values.cgpa = cgpa.value;
      deliver(() => provider.act({ type: 'facts', facts: values }), 'Evaluate my optional scholarship facts');
    });
    parent.append(facts);
  }
  function financialConfigForm(parent, message) {
    const card = element('form', null, 'm3-chat-financial-config');
    const c = message.context || {};
    const options = c.financialOptions || {};
    const courses = message.courses;
    const groups = message.plan.electiveGroups;
    const byCode = new Map(courses.map(course => [course.courseCode, course]));
    const title = course => course.courseCode + ' · ' + course.name + ' · ' + course.credits + ' credits';
    const make = (tag, name, label, choices, initial, host = card) => {
      const row = element('label', label), control = element(tag);
      control.name = name;
      if (choices) for (const [value, caption] of choices) { const item = element('option', caption); item.value = String(value); control.append(item); }
      if (initial !== undefined) control.value = String(initial);
      row.append(control); host.append(row); return control;
    };
    const check = (name, label, checked, host = card) => {
      const row = element('label', null, 'm3-check'), control = element('input');
      control.type = 'checkbox'; control.name = name; control.checked = checked; row.append(control, document.createTextNode(label)); host.append(row); return control;
    };
    card.append(element('strong', 'Customize your estimate'), element('p', (message.programme?.name||c.programmeId)+' · '+(message.programme?.campus||'')+' · ' + c.studentCategory + ' · Synthetic simulation'));
    const changeCategory = button('Switch to ' + (c.studentCategory === 'Malaysian' ? 'international' : 'Malaysian') + ' student (new consent)', 'm3-outline-button');
    changeCategory.addEventListener('click', () => deliver(() => provider.act({ type: 'set', field: 'studentCategory', value: c.studentCategory === 'Malaysian' ? 'international' : 'Malaysian' }), 'Change student category and review consent'));
    card.append(changeCategory);
    const scope = make('select', 'scope', 'Estimate for', [['courses', 'Selected courses'], ['trimester', 'One modelled trimester'], ['programme', 'Full modelled programme']].filter(([id])=>!message.model?.capabilities||message.model.capabilities.operations.includes(id)), c.scope || 'programme');
    const term = make('select', 'term', 'Study period', [['', 'Unspecified (course tuition only)'], ...message.plan.terms.map(t => [t.term, 'Year ' + t.year + ' · Trimester ' + t.trimesterInYear + ' (period ' + t.term + ')'])], c.term || '');
    const courseBox = element('div', null, 'm3-config-courses'); card.append(courseBox);
    const search = make('input', 'courseSearch', 'Find a course', null, '', courseBox); search.type = 'search'; search.placeholder = 'Course name or code';
    const courseList = element('div', null, 'm3-config-course-list'); courseBox.append(courseList);
    const chosen = new Set(c.courseCodes || []);
    const courseInputs = new Map();
    for (const course of courses) { const input = check('courseCodes', title(course), chosen.has(course.courseCode), courseList); input.value = course.courseCode; courseInputs.set(course.courseCode, input); }
    search.addEventListener('input', () => { const query = search.value.trim().toLowerCase(); for (const course of courses) courseInputs.get(course.courseCode).parentElement.hidden = !title(course).toLowerCase().includes(query); });
    const electiveBox = detail('Customize elective pathway', card), groupInputs = new Map();
    for (const group of groups) {
      const set = element('fieldset'); set.append(element('legend', group.id + ' · choose ' + group.requiredChoicesInModel)); electiveBox.append(set);
      const controls = []; const selected = options.electives?.[group.id] || group.defaultCourseCodes;
      // Preserve slot order: current choices appear first, followed by remaining options.
      const ordered = [...selected, ...group.courseCodes.filter(code => !selected.includes(code))];
      for (const code of ordered) { const input = check('elective-' + group.id, title(byCode.get(code)), selected.includes(code), set); input.value = code; controls.push(input); }
      groupInputs.set(group.id, controls);
    }
    const charges = check('includePeriodCharges', 'Include modelled period charges', options.includePeriodCharges ?? scope.value !== 'courses');
    const deposit = check('includeDeposit', 'Include refundable deposit', options.includeDeposit ?? scope.value !== 'courses');
    const taxConfig=message.model?.categories?.find(row=>row.studentCategory===c.studentCategory)?.pricing?.optionalTax;
    const tax = check('includeTax', 'Include optional synthetic tax'+(taxConfig?' ('+taxConfig.percent+'% of configured '+taxConfig.baseCategories.join(', ')+' base)':''), options.includeTax === true); tax.parentElement.hidden = !taxConfig;
    const advanced = detail('Credit transfers and exemption replacements', card);
    advanced.append(element('p', 'Hypothetical approvals only. Transfers reduce chargeable credits and incur a modelled processing fee. Exemptions require a replacement and do not themselves grant a discount.'));
    const approval = check('hypotheticalApproval', 'Treat selected adjustments as hypothetically approved for this simulation', Boolean(options.transfers?.length || options.exemptions?.length), advanced);
    const adjustmentBox = element('div'); advanced.append(adjustmentBox);
    const adjustmentValues = new Map();
    for (const a of options.transfers || []) adjustmentValues.set(a.courseCode, { credits: a.approvedCredits, replacement: '' });
    for (const a of options.exemptions || []) adjustmentValues.set(a.courseCode, { credits: 0, replacement: a.replacementCode });
    const adjustmentInputs = new Map();
    function electiveChoices() { return Object.fromEntries(groups.map(g => [g.id, groupInputs.get(g.id).filter(x => x.checked).map(x => x.value)])); }
    function selectedCodes() {
      if (scope.value === 'courses') return [...courseInputs].filter(([, input]) => input.checked).map(([code]) => code);
      const picked = electiveChoices();
      return message.plan.terms.filter(t => scope.value === 'programme' || t.term === Number(term.value)).flatMap(t => t.selectedCourses.map(course => {
        const group = groups.find(g => g.id === course.electiveGroup);
        return group ? picked[group.id][group.defaultCourseCodes.indexOf(course.courseCode)] : course.courseCode;
      })).filter(Boolean);
    }
    function refreshAdjustments() {
      const selected = new Set(selectedCodes());
      for (const [code, fields] of adjustmentInputs) { if (selected.has(code)) adjustmentValues.set(code, { credits: Number(fields.credit.value), replacement: fields.replacement.value }); }
      for (const code of adjustmentValues.keys()) if (!selected.has(code)) adjustmentValues.delete(code);
      adjustmentInputs.clear(); adjustmentBox.replaceChildren();
      if (!selected.size) { adjustmentBox.append(element('p', 'Select courses or a study period first.')); return; }
      for (const code of selected) {
        const course = byCode.get(code); if (!course) continue;
        const row = detail(title(course), adjustmentBox), values = adjustmentValues.get(code) || {};
        const credit = make('input', 'transfer-' + code, 'Transfer credits', null, values.credits || 0, row); credit.type = 'number'; credit.min = '0'; credit.max = String(Math.min(course.credits,message.transfer.maxCredits)); credit.disabled=message.model?.capabilities&&!message.model.capabilities.operations.includes('transfers'); credit.step = '1';
        const candidates = courses.filter(x => !selected.has(x.courseCode) && x.credits === course.credits && x.electiveGroup === course.electiveGroup);
        const replacement = make('select', 'replacement-' + code, 'Exemption replacement', [['', 'No replacement'], ...candidates.map(x => [x.courseCode, title(x)])], values.replacement || '', row);
        replacement.disabled=message.model?.capabilities&&!message.model.capabilities.operations.includes('exemptions');
        if (credit.value !== '0' || replacement.value) row.open = true;
        adjustmentInputs.set(code, { credit, replacement });
      }
    }
    function update(resetCharges = false) {
      courseBox.hidden = scope.value !== 'courses'; electiveBox.hidden = scope.value === 'courses'; term.parentElement.hidden = scope.value === 'programme';
      if (scope.value === 'trimester' && !term.value) term.value = '1';
      term.required = scope.value === 'trimester';
      if (resetCharges) { charges.checked = scope.value !== 'courses'; deposit.checked = scope.value !== 'courses'; }
      const noTerm = scope.value === 'courses' && !term.value;
      charges.disabled = noTerm; deposit.disabled = noTerm;
      if (noTerm) { charges.checked = false; deposit.checked = false; }
      refreshAdjustments();
    }
    scope.addEventListener('change', () => update(true)); term.addEventListener('change', () => update());
    for (const input of [...courseInputs.values(), ...Array.from(groupInputs.values()).flat()]) input.addEventListener('change', () => update());
    const error = element('p', null, 'm3-config-error'); error.setAttribute('role', 'alert'); card.append(error);
    const submit = button('Calculate updated estimate', 'm3-button'); submit.type = 'submit'; card.append(submit);
    card.addEventListener('submit', event => {
      event.preventDefault(); if (busy || !card.reportValidity()) return;
      error.textContent = '';
      const v = { scope: scope.value, includePeriodCharges: charges.checked, includeDeposit: deposit.checked, includeTax: c.studentCategory === 'international' && tax.checked };
      if (scope.value !== 'programme' && term.value) v.term = Number(term.value);
      if (scope.value === 'courses') {
        v.courseCodes = selectedCodes(); if (!v.courseCodes.length) { error.textContent = 'Select at least one course.'; return; }
      } else {
        v.electives = electiveChoices();
        for (const group of groups) if (v.electives[group.id].length !== group.requiredChoicesInModel) { error.textContent = 'Choose exactly ' + group.requiredChoicesInModel + ' course(s) for ' + group.id + '.'; return; }
      }
      v.transfers = []; v.exemptions = [];
      for (const [code, { credit, replacement }] of adjustmentInputs) {
        const count = Number(credit.value);
        if (count > 0 && replacement.value) { error.textContent = 'A course cannot have both a transfer and an exemption replacement.'; return; }
        if (count > 0) v.transfers.push({ courseCode: code, approvedCredits: count, approved: true });
        if (replacement.value) v.exemptions.push({ courseCode: code, replacementCode: replacement.value, approved: true });
      }
      if ((v.transfers.length || v.exemptions.length) && !approval.checked) { error.textContent = 'Confirm hypothetical approval before applying adjustments.'; return; }
      if (message.transfer?.maxCredits !== undefined && v.transfers.reduce((sum, a) => sum + a.approvedCredits, 0) > message.transfer.maxCredits) { error.textContent = 'The hypothetical transfer limit is ' + message.transfer.maxCredits + ' credits.'; return; }
      if (new Set(v.exemptions.map(x => x.replacementCode)).size !== v.exemptions.length) { error.textContent = 'Choose distinct replacement courses.'; return; }
      deliver(() => provider.act({ type: 'financialConfig', configId: message.configId, configuration: v }), 'Calculate my updated financial estimate');
    });
    update(); parent.append(card);
  }
  function awardSelectionForm(parent, message) {
    const form=element('form',null,'m3-chat-award-selection');
    const modes=[['automatic','Automatic best calculable single award'],['none','No-scholarship baseline'],['selected','Select one award or an explicit combination']];
    const radios=[],checks=[];
    form.append(element('strong','Select your fictional scholarship scenario'));
    for(const [value,label] of modes){
      const row=element('label',label,'m3-check'),input=element('input');input.type='radio';input.name='awardMode';input.value=value;input.checked=message.mode===value;row.prepend(input);form.append(row);radios.push(input);
    }
    const set=element('fieldset');set.append(element('legend','Fictional awards'));
    for(const award of message.awards){
      const row=element('label',award.name+' · '+award.stacking.replaceAll('_',' '),'m3-check'),input=element('input');input.type='checkbox';input.name='awardIds';input.value=award.id;input.checked=message.selected.includes(award.id);row.prepend(input);set.append(row);checks.push(input);
    }
    form.append(set,element('p','Combinations are evaluated only when explicitly authorized. Eligibility and benefit limits still apply.'));
    const preview=element('p'),error=element('p');error.setAttribute('role','alert');
    const selectedMode=()=>radios.find(r=>r.checked)?.value||'automatic';
    const update=()=>{for(const c of checks)c.disabled=selectedMode()!=='selected';preview.textContent='Selected scenario: '+(selectedMode()==='selected'?checks.filter(c=>c.checked).map(c=>message.awards.find(a=>a.id===c.value).name).join(' + ')||'Choose an award':modes.find(m=>m[0]===selectedMode())[1]);};
    for(const c of [...radios,...checks])c.addEventListener('change',update);
    const submit=button('Calculate selected award scenario','m3-button');submit.type='submit';form.append(preview,error,submit);
    form.addEventListener('submit',event=>{event.preventDefault();if(busy)return;const ids=checks.filter(c=>c.checked).map(c=>c.value);if(selectedMode()==='selected'&&!ids.length){error.textContent='Select at least one award.';return;}deliver(()=>provider.act({type:'selectAwards',selectionId:message.selectionId,mode:selectedMode(),awardIds:ids}),preview.textContent);});
    update();parent.append(form);
  }
  function appendResponse(message) {
    const row = element('article', null, 'm3-chat-message m3-chat-assistant');
    row.dataset.messageType = message.type || 'text';

    if (['estimate','comparison','timeline'].includes(message.type)) {
      for (const previous of history.querySelectorAll(
        '[data-message-type="estimate"][data-synthetic="true"],[data-message-type="comparison"][data-synthetic="true"],[data-message-type="timeline"][data-synthetic="true"]'
      )) {
        markHistorical(previous);
      }
    }
    const classification = message.data?.classification;
    if (classification) {
      row.dataset.classification = classification;
      const labels = { academic_reference_information: 'Academic reference', synthetic_simulation: 'Academic simulation', engineering_test_fixture: 'Fictional engineering fixture', information_unavailable: message.data?.mode==='academic_reference'?'Academic reference unavailable':'Official information unavailable', published_official_information: 'Published official information', published_official_observation: 'Published official observation' };
      if (labels[classification] && !(classification==='academic_reference_information'&&message.type==='official') && !(classification==='synthetic_simulation'&&message.type==='estimate')) row.append(element('span', labels[classification], 'm3-chat-classification'));
    }
    if (message.synthetic || message.data?.mode === 'simulation') row.dataset.synthetic = 'true';
    if (message.actions?.some(value => ['accept', 'informationAccept'].includes(value.type))) row.dataset.offer = 'true';
    if (message.text) row.append(element('p', message.text));
    if(['budgetReview','budgetResult','budgetSources'].includes(message.type)){
      if(message.type!=='budgetSources')for(const old of history.querySelectorAll('[data-budget-card]'))old.remove();
      const budget=provider.snapshot?.().budget;row.dataset.budgetCard='true';row.dataset.budgetId=String(budget?.budgetId);row.dataset.budgetRevision=String(budget?.revision);row.dataset.budgetPhase=message.type==='budgetReview'?'review':message.type==='budgetResult'?'complete':'sources';
      const card=element('div',null,'m3-result');
      if(message.type==='budgetReview')renderBudgetReview(card,message);
      else if(message.type==='budgetSources')renderBudgetSources(card,message.data);
      else renderBudgetDashboard(card,message,values=>deliver(()=>provider.act({type:'budgetEdit',budgetId:message.budgetId,revision:message.revision,values}),'Review budget adjustments'));
      row.append(card);
    }
    else if(message.type==='timeline'){const card=element('div',null,'m3-result');renderFinancialTimeline(card,message.data);row.append(card);liveRecords.set(row,{kind:'estimate',heading:estimateHistoryHeading(message.data)});}
    else if (message.type === 'comparison') {
      const card=element('div',null,'m3-result');renderFinancialComparison(card,message.data,id=>deliver(()=>provider.act({type:'selectComparison',comparisonId:message.comparisonId,scenarioId:id}),'Calculate selected comparison scenario'));row.append(card);
      liveRecords.set(row,{kind:'estimate',heading:estimateHistoryHeading(message.data)});
    } else if (message.type === 'estimate') {
      const card = element('div', null, 'm3-result'); renderChatEstimate(card, message.data); row.append(card);
      if (message.data?.classification === 'synthetic_simulation') liveRecords.set(row, { kind: 'estimate', heading: estimateHistoryHeading(message.data) });
    } else if (message.type === 'matches') {
      const card = element('div', null, 'm3-result'); renderMatches(card, message.data, message.catalogue); row.append(card);
    } else if (message.type === 'official') {
      const card = element('div', null, 'm3-result');
      renderOfficial(card, message.data, message.resource, message.programme, 4, (data, ids) => {
        provider.recordPresented?.(data, ids);
        // The renderer invokes this again after Show more; save displayed cards only.
        saveHistory();
      });
      row.append(card);
      if (message.data?.classification === 'academic_reference_information' && message.data.status === 'available') liveRecords.set(row, { kind: 'reference', heading: referenceHistoryHeading(message.data,message.resource) });
    } else if (message.type === 'sources') {
      row.append(element('strong', message.synthetic ? 'Simulation supporting references — not verified fee rules' : message.data?.classification === 'academic_reference_information' ? 'Sources for this answer' : 'Official supporting references'));
      if (message.data?.classification === 'academic_reference_information') {
        const card = element('div', null, 'm3-result'); renderMetadata(card, message.data); row.append(card);
        liveRecords.set(row, { kind: 'sources', heading: 'Sources for a previous answer' });
      } else renderMetadata(row, message.data);
    } else if (message.type === 'catalogue') {
      row.append(element('strong', 'Fictional scholarship catalogue'));
      for (const award of message.data.awards) {
        const box = detail(award.name + ' · Fictional award', row);
        renderRules(box, award.conditions);
        box.append(element('p', 'Stacking restriction: ' + award.stacking.replaceAll('_', ' ')));
        for (const benefit of Object.values(award.benefits)) box.append(element('p', benefitText(benefit)));
        const choose = button('Use ' + award.name, 'm3-outline-button');
        choose.addEventListener('click', () => deliver(() => provider.sendText('Apply ' + award.id), 'Apply ' + award.name));
        box.append(choose);
      }
      const references = detail('Information status and references', row); renderMetadata(references, message.data);
    } else if (message.type === 'awardSelection') awardSelectionForm(row,message);
    else if (message.type === 'financialConfig') financialConfigForm(row, message);
    else if (message.type === 'facts') factsForm(row, message);
    else if (message.type === 'handoff') {
      const link = element('a', message.label, 'm3-text-link');
      // A fixed local handoff, never an arbitrary provider-supplied URL.
      if (message.href === '/module3/fees#financial-tools') link.href = message.href;
      const references = ['https://study.utar.edu.my/information-systems-engineering.php', 'https://study.utar.edu.my/computer-science.php', 'https://study.utar.edu.my/software-engineering.php'];
      if (references.includes(message.href)) { link.href = message.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; }
      row.append(link);
      row.append(element('p', references.includes(message.href) ? 'External UTAR reference. This link is not an approved financial answer from this application.' : 'The financial tools have separate consent. Navigation resets active conversation context.'));
    }
    if (message.actions?.length) {
      const replies = element('div', null, 'm3-chat-replies');
      for (const value of message.actions) {
        const item = button(value.label, 'm3-chat-reply');
        quickButtons.add(item);
        item.addEventListener('click', () => {if(!busy&&!item.disabled)deliver(() => provider.act(value), value.label);});
        replies.append(item);
      }
      row.append(replies);
    }
    history.append(row);
    if(['budgetResult','budgetReview','estimate','official','sources','budgetSources','comparison','timeline','financialConfig','matches'].includes(message.type))scrollTarget=row;
  }
  function syncBudgetControls(){
    const b=provider.snapshot?.().budget;
    for(const row of history.querySelectorAll('[data-budget-card]')){
      if(!b?.active){row.remove();continue;}
      if(row.dataset.budgetRevision!==String(b.revision)){row.remove();continue;}
      const current=!busy&&row.dataset.budgetId===String(b.budgetId)&&row.dataset.budgetRevision===String(b.revision)&&row.dataset.budgetPhase===b.status;
      for(const control of row.querySelectorAll('button,input,select,textarea'))control.disabled=!current;
    }
  }
  function apply(result) {
    if (!result || result.stale) return;

    if (result.reset) {
      history.replaceChildren(); restoredEntries=[];restoredGroup=null;
      quickButtons.clear();
    }

    const snapshot = provider.snapshot?.();

    if (result.purgeSyntheticHistory) {
      clearSynthetic({ preserveRestored: false });
    } else if (snapshot?.consent === false) {
      clearSynthetic();
    } else if (result.clearSynthetic) {
      clearSynthetic({
        preserveEstimates: snapshot?.consent === true
      });
    }

    for (const message of result.messages || []) {
      appendResponse(message);
    }

    syncMode();
    syncBudgetControls();
    saveHistory();
    scrollLatest();
  }
  async function deliver(operation, utterance, { purgeSynthetic = false, purgeAll = false } = {}) {
    scrollTarget=null;
    const version = ++generation;
    if (purgeAll) { history.replaceChildren(); restoredEntries=[];restoredGroup=null; quickButtons.clear(); saveHistory(); }
    else if (purgeSynthetic) { clearSynthetic({ preserveRestored: false }); saveHistory(); }
    const consentBefore = provider.snapshot?.().consent === true;
    for (const control of history.querySelectorAll(
      '[data-synthetic="true"] input, ' +
      '[data-synthetic="true"] select, ' +
      '[data-synthetic="true"] textarea, ' +
      '[data-synthetic="true"] button'
    )) {
      control.disabled = true;
    }
    // Old quick replies are single-turn controls; they cannot accept a stale offer.
    for (const item of quickButtons) item.disabled = true;
    quickButtons.clear();
    if (utterance) history.append(element('article', utterance, 'm3-chat-message m3-chat-user'));
    busy = true; send.disabled = true; input.disabled = true; loading.hidden = false; cancel.hidden = false;
    history.setAttribute('aria-busy', 'true');
    try {
      const revision = provider.snapshot?.().revision;
      const promise = operation();
      const current = provider.snapshot?.();
      if (current?.consent === false) {
        clearSynthetic({ preserveRestored: !consentBefore && !purgeSynthetic });
      } else if (current?.revision !== revision) {
        clearSynthetic({
          preserveEstimates: current?.consent === true
        });
      }
      syncMode();
      saveHistory();
      const result = await promise;
      if (version !== generation) return;

      if (provider.snapshot?.().consent === false) {
        clearSynthetic({ preserveRestored: !consentBefore && !purgeSynthetic && !result?.purgeSyntheticHistory });
      }

      apply(result);
    } catch {
      if (version === generation) {
        if (provider.snapshot?.().consent === false && (consentBefore || purgeSynthetic)) clearSynthetic({ preserveRestored: false });
        appendResponse({ type: 'text', text: 'The conversation provider could not complete this request. Try your question again or reset the conversation.' });
      }
    } finally {
      if (version === generation) {
        busy = false; syncBudgetControls(); send.disabled = false; input.disabled = false; loading.hidden = true; cancel.hidden = true; history.removeAttribute('aria-busy');
        if (!panel.hidden) input.focus({preventScroll:true});
        saveHistory();
        scrollLatest();
      }
    }
  }
  function show() {
    lastFocus = document.activeElement;
    windowControls.open(); launcher.hidden = true; launcher.setAttribute('aria-expanded', 'true'); if (!input.disabled) input.focus(); else maximize.focus();
  }
  function hide() {
    windowControls.minimize(); launcher.hidden = false; launcher.setAttribute('aria-expanded', 'false');
    (lastFocus?.isConnected ? lastFocus : launcher).focus();
  }
  launcher.addEventListener('click', show);
  minimize.addEventListener('click', hide);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (windowControls.cancelResize()) return;
      if (windowControls.isMaximized()) windowControls.restore();
      else hide();
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault(); if (busy || !input.value.trim() || !form.reportValidity()) return;
    const value = input.value.trim(); input.value = '';
    // Exact reset/withdraw commands mirror the existing provider commands.
    // Purge the archive immediately rather than waiting for an asynchronous reply.
    const resetCommand = /^(?:reset|start over|new conversation|clear conversation)[.!?]?$/i.test(value);
    const withdrawCommand = /^(?:withdraw|revoke|stop|cancel)\s+(?:my\s+)?(?:academic\s+)?(?:simulation|consent)(?:\s+consent)?[.!?]?$/i.test(value);
    if (resetCommand) deliver(() => provider.reset(), value, { purgeAll: true });
    else if (withdrawCommand) deliver(() => provider.act({ type: 'withdraw' }), value, { purgeSynthetic: true });
    else deliver(() => provider.sendText(value), value);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  reset.addEventListener('click', () => deliver(() => provider.reset(), undefined, { purgeAll: true }));
  withdraw.addEventListener('click', () => deliver(() => provider.act({ type: 'withdraw' }), 'Withdraw simulation consent', { purgeSynthetic: true }));
  cancel.addEventListener('click', () => deliver(() => provider.cancel(), 'Cancel request'));
  const restoredCount = restoreHistory();
  apply(provider.start());
  if(embedded){windowControls.open();launcher.hidden=true;launcher.setAttribute('aria-expanded','true');}
  if (restoredCount) appendResponse({ type: 'text', text: 'Previous financial and reference results were restored as read-only history. Active study details and scholarship facts were not restored. Choose academic simulation again before making a new calculation.' });
  return { provider, destroy() { generation++; windowControls.destroy(); provider.cancel(); host.replaceChildren(); delete host.dataset.m3ChatInitialized; } };
}
