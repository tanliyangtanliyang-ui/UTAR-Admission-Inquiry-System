import { createFinancialApi } from './api.js';
import { createRequestSlot, buildEstimate, buildFacts } from './financial-core.js';
import { element, detail, message, renderEstimate, renderMatches, renderMetadata, renderRules, benefitText } from './renderers.js';

export function initFinancialTools(root) {
  const host = root.querySelector('[data-m3-financial-tools]');
  if (!host) return;
  const find = selector => host.querySelector(selector);
  const api = createFinancialApi();
  const estimateForm = find('[data-m3-estimate-form]');
  const matchForm = find('[data-m3-match-form]');
  const simulation = find('[data-m3-simulation]');
  const status = find('[data-m3-consent-status]');
  const discoveryResult = find('[data-m3-discovery-result]');
  const estimateResult = find('[data-m3-estimate-result]');
  const matchResult = find('[data-m3-match-result]');
  const selectionResult = find('[data-m3-selection-result]');
  const accept = find('[data-m3-consent="accept"]');
  const withdraw = find('[data-m3-consent="withdraw"]');
  const integrate = find('[data-m3-integrate]');
  let courses = [];
  let groups = [];
  let awards = [];
  let gross = null;
  let estimateRequest = null;
  let selectedCategory = 'Malaysian';
  let accepted = false;
  const slots = new Map();
  function task(name, button, target) {
    if (!slots.has(name)) {
      const state = { button, target };
      state.slot = createRequestSlot(() => {
        state.button.disabled = false;
        state.target.removeAttribute('aria-busy');
      });
      slots.set(name, state);
    }
    const state = slots.get(name);
    state.slot.cancel();
    state.button = button;
    state.target = target;
    return state.slot;
  }
  async function run(name, button, target, operation, render) {
    const slot = task(name, button, target);
    const ticket = slot.start();
    button.disabled = true;
    target.setAttribute('aria-busy', 'true');
    message(target, 'Working on your scenario…', 'Please wait.', 'loading');
    try {
      const result = await operation(ticket.signal);
      if (ticket.current() && accepted) render(result);
    } catch (error) {
      if (ticket.current() && accepted) message(target, 'Your request needs attention', error.message + ' Review your inputs and retry.', 'error');
    } finally {
      if (ticket.current()) { button.disabled = false; target.removeAttribute('aria-busy'); }
    }
  }
  function clear(target) { target.replaceChildren(); target.hidden = true; target.removeAttribute('aria-busy'); }
  function cancel(name) { slots.get(name)?.slot.cancel(); }
  function revoke(text) {
    accepted = false;
    api.setSimulationConsent(false);
    for (const state of slots.values()) state.slot.cancel();
    gross = null;
    estimateRequest = null;
    simulation.hidden = true;
    accept.hidden = false;
    withdraw.hidden = true;
    for (const target of [estimateResult, matchResult, selectionResult, discoveryResult]) clear(target);
    status.textContent = text;
  }
  find('[data-m3-consent="reject"]').addEventListener('click', () => revoke('Official mode selected. No simulation results are retained.'));
  withdraw.addEventListener('click', () => revoke('Simulation consent withdrawn. Choose simulation again to start a new scenario.'));
  function option(value, label) {
    const row = element('option', label); row.value = value; return row;
  }
  function checkbox(name, value, label, checked = false) {
    const row = element('label', null, 'm3-check');
    const input = element('input');
    input.type = 'checkbox'; input.name = name; input.value = value; input.checked = checked;
    row.append(input, document.createTextNode(label));
    return row;
  }
  function courseLabel(course) { return course.courseCode + ' · ' + course.name + ' · ' + course.credits + ' credits'; }

  let selectedCapability = null;
  function populate(data) {
    const [programmes, catalogue, plan, model, scholarship] = data;
    selectedCapability = programmes.programmes.find(p=>p.id===model.programmeId)?.capabilities;
    courses = catalogue.courses;
    groups = plan.electiveGroups;
    awards = scholarship.awards;
    const programme = estimateForm.elements.programmeId;
    programme.replaceChildren(...programmes.programmes.map(item => option(item.id, item.name + ' · ' + item.campus)));
    estimateForm.elements.studentCategory.value = selectedCategory;
    const term = estimateForm.elements.term;
    term.replaceChildren(option('', 'Unspecified (course tuition only)'), ...plan.terms.map(item => option(item.term, 'Modelled trimester ' + item.term)));
    find('[data-m3-course-list]').replaceChildren(...courses.map(course =>
      checkbox('courseCodes', course.courseCode, courseLabel(course) + ' · ' + (course.electiveGroup || 'core'))));
    const electives = find('[data-m3-electives]');
    electives.replaceChildren();
    for (const group of groups) {
      const fieldset = element('fieldset');
      fieldset.append(element('legend', group.id + ' · choose ' + group.requiredChoicesInModel));
      for (const code of group.courseCodes) {
        const course = courses.find(item => item.courseCode === code);
        fieldset.append(checkbox('elective-' + group.id, code, courseLabel(course), group.defaultCourseCodes.includes(code)));
      }
      electives.append(fieldset);
    }
    const adjustments = find('[data-m3-adjustments]');
    adjustments.replaceChildren();
    for (const course of courses) {
      const row = detail(course.courseCode + ' adjustments', adjustments);
      const transferLabel = element('label', 'Hypothetically approved transfer credits for ' + course.courseCode);
      const transfer = element('input');
      transfer.name = 'transfer-' + course.courseCode; transfer.type = 'number'; transfer.min = '0'; transfer.max = String(Math.min(course.credits,model.transfer.maxCredits)); transfer.step = '1'; transfer.value = '0';
      transferLabel.append(transfer); row.append(transferLabel);
      const replacementLabel = element('label', 'Hypothetically approved replacement for ' + course.courseCode);
      const replacement = element('select'); replacement.name = 'replacement-' + course.courseCode;
      replacement.append(option('', 'No exemption / replacement'));
      for (const other of courses.filter(item => item.courseCode !== course.courseCode && item.credits === course.credits && item.electiveGroup === course.electiveGroup)) replacement.append(option(other.courseCode, courseLabel(other)));
      replacementLabel.append(replacement); row.append(replacementLabel);
    }
    const planBox = find('[data-m3-plan]');
    planBox.replaceChildren(element('p', 'Default representative simulation pathway. Your estimate uses your selected electives. Official cohort plan is unverified. Programme credits: ' + plan.programmeCredits + '; unassigned: ' + plan.unassignedProgrammeCredits + '.'));
    for (const term of plan.terms) {
      const box = detail('Trimester ' + term.term + ' · ' + term.targetCredits + ' target credits', planBox);
      box.append(element('p', 'Unassigned credits: ' + term.unassignedCredits));
      for (const course of term.selectedCourses) box.append(element('p', courseLabel(course)));
    }
    const modelBox = find('[data-m3-model]');
    modelBox.replaceChildren();
    for (const text of Object.values(model.assumptions ?? {})) modelBox.append(element('p', text));
    renderMetadata(modelBox, model);
    const catalogueBox = find('[data-m3-catalogue]');
    const choices = find('[data-m3-award-choices]');
    catalogueBox.replaceChildren(); choices.replaceChildren();
    for (const award of awards) {
      choices.append(checkbox('awardIds', award.id, award.name));
      const box = detail(award.name + ' · Fictional award', catalogueBox);
      box.append(element('p', 'Stacking: ' + award.stacking.replaceAll('_', ' ')));
      renderRules(box, award.conditions);
      for (const benefit of Object.values(award.benefits)) box.append(element('p', benefitText(benefit)));
    }
    renderMetadata(catalogueBox, scholarship);
    simulation.hidden = false;
    accept.hidden = true;
    withdraw.hidden = false;
    clear(discoveryResult);
    updateScope();
    updateQualification();
  }
  accept.addEventListener('click', () => {
    accepted = true;
    api.setSimulationConsent(true);
    status.textContent = 'Academic simulation selected. You can withdraw consent at any time.';
    withdraw.hidden = false;
    run('discovery', accept, discoveryResult, signal => Promise.all([
      api.readSimulation('programmes', {}, signal), api.readSimulation('courses', {}, signal),
      api.readSimulation('study-plan', {}, signal), api.readSimulation('model', { studentCategory: selectedCategory }, signal),
      api.readSimulation('scholarships', { studentCategory: selectedCategory }, signal)
    ]), populate);
  });
  function invalidateEstimate() {
    cancel('estimate'); cancel('integrated'); cancel('match');
    gross = null; estimateRequest = null;
    clear(estimateResult); clear(matchResult);
    message(selectionResult, 'Study details changed', 'Calculate a new gross estimate for this selection.');
  }
  function updateScope() {
    const scope = estimateForm.elements.scope.value;
    const term = estimateForm.elements.term;
    find('[data-m3-course-control]').hidden = scope !== 'courses';
    find('[data-m3-elective-control]').hidden = scope === 'courses';
    find('[data-m3-term-control]').hidden = scope === 'programme';
    term.required = scope === 'trimester';
    if (scope === 'trimester' && !term.value) term.value = '1';
    find('[data-m3-tax-control]').hidden = selectedCategory !== 'international';
  }
  estimateForm.addEventListener('input', invalidateEstimate);
  estimateForm.addEventListener('change', event => {
    if (event.target.name === 'studentCategory') {
      selectedCategory = event.target.value;
      revoke('Student category changed. Choose simulation again to load the applicable fictional catalogue.');
      return;
    }
    if (event.target.name === 'programmeId') {
      revoke('Programme changed. Confirm the supported scope before choosing simulation again.');
      return;
    }
    if (event.target.name === 'scope') {
      const include = estimateForm.elements.scope.value !== 'courses';
      estimateForm.elements.includePeriodCharges.checked = include;
      estimateForm.elements.includeDeposit.checked = include;
    }
    invalidateEstimate(); updateScope();
  });
  estimateForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!accepted || !estimateForm.reportValidity()) return;
    let request;
    try { request = buildEstimate(new FormData(estimateForm), courses, groups, selectedCategory, selectedCapability); }
    catch (error) { message(selectionResult, 'Check your study selection', error.message, 'error'); return; }
    clear(selectionResult);
    cancel('integrated');
    gross = null;
    estimateRequest = null;

    run('estimate', estimateForm.querySelector('button[type="submit"]'), estimateResult,
      signal => api.writeSimulation('estimate', request, signal), result => {
        if (result.status !== 'estimated') throw new Error('The estimate is unavailable.');
        gross = result; estimateRequest = request; renderEstimate(estimateResult, result);
      });
  });
  function updateQualification() {
    const value = matchForm.elements.qualification.value;
    find('[data-m3-grade-control]').hidden = !['STPM', 'A-Level', 'UEC'].includes(value);
    find('[data-m3-cgpa-control]').hidden = value !== 'Foundation';
    matchForm.elements.gradeACount.disabled = !['STPM', 'A-Level', 'UEC'].includes(value);
    matchForm.elements.cgpa.disabled = value !== 'Foundation';
  }
  function invalidateMatch() {
    cancel('match'); cancel('integrated'); clear(matchResult);
    if (gross) renderEstimate(estimateResult, gross);
  }
  matchForm.addEventListener('input', invalidateMatch);
  matchForm.addEventListener('change', () => { invalidateMatch(); updateQualification(); });
  function facts() { return buildFacts(new FormData(matchForm), estimateForm.elements.programmeId.value, selectedCategory); }
  matchForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!accepted || !matchForm.reportValidity()) return;
    run('match', matchForm.querySelector('button[type="submit"]'), matchResult,
      signal => api.writeSimulation('scholarships/match', { programmeId: estimateForm.elements.programmeId.value, variantId:selectedCapability.variantId, modelVersion:selectedCapability.modelVersion, studentCategory: selectedCategory, facts: facts() }, signal),
      result => renderMatches(matchResult, result, awards));
  });
  integrate.addEventListener('click', () => {
    if (!accepted || !matchForm.reportValidity()) return;
    if (!gross || !estimateRequest) { message(matchResult, 'Calculate your gross fees first', 'Choose your study details and calculate a gross estimate before applying fictional support.', 'error'); return; }
    cancel('estimate');
    const awardIds = new FormData(matchForm).getAll('awardIds');
    const scholarships = { facts: facts(), ...(awardIds.length ? { awardIds } : {}) };
    run('integrated', integrate, estimateResult,
      signal => api.writeSimulation('estimate', { ...estimateRequest, scholarships }, signal), result => {
        renderEstimate(estimateResult, result);
        renderMatches(matchResult, { ...result, matches: result.scholarships.matches }, awards);
        estimateResult.scrollIntoView({ block: 'start' });
      });
  });
}
