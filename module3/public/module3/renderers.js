import { money, safeSourceUrl } from './financial-core.js';

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}
export function message(target, title, text, state = 'available') {
  target.hidden = false;
  target.dataset.state = state;
  target.replaceChildren(element('strong', title), element('p', text));
}
export function detail(title, parent) {
  const box = element('details', null, 'm3-details');
  box.append(element('summary', title));
  parent.append(box);
  return box;
}
export function renderSources(target, sources = []) {
  for (const source of sources) {
    const row = element('div', null, 'm3-source-row');
    const url = safeSourceUrl(source.url);
    if (url) {
      const link = element('a', source.title || source.sourceId || 'Supporting source');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.append(link);
    } else row.append(element('span', 'Source URL unavailable'));
    for (const [label, value] of [['Last checked', source.checkedAt], ['Collected', source.collectedAt]]) {
      const parsed = value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' }) : 'Unavailable';
      row.append(element('p', label + ': ' + parsed));
    }
    row.append(element('p', 'Applicable scope: ' + (typeof source.effectivePeriod === 'string' ? source.effectivePeriod : 'Unconfirmed')));
    target.append(row);
  }
  if (!sources.length) target.append(element('p', 'Supporting source and verification date unavailable.'));
}
export function renderMetadata(target, response) {
  target.append(element('p', 'Classification: ' + response.classification + (response.modelVersion ? ' · Model: ' + response.modelVersion : '') + ' · Official publication: unconfirmed'));
  for (const text of response.limitations ?? []) target.append(element('p', text));
  renderSources(target, response.referenceSources ?? response.information?.evidence ?? []);
}
export function renderOfficial(target, result, resource = 'programme-information') {
  const labels = { 'programme-information':'Programme fee information', scholarships:'Scholarship information', 'financial-assistance':'Financial assistance' };
  const label = labels[resource];
  if (!label) throw new Error('Unsupported official information resource.');
  if (result.status === 'unavailable') {
    message(target, label + ' is currently unavailable', 'Approved applicable information has not been supplied. Confirm the relevant conditions with UTAR. No synthetic information has been substituted.', 'unavailable');
    return;
  }
  if (result.classification !== 'published_official_observation' || !result.information) throw new Error('Published information cannot be displayed.');
  // Only the current programme observation contract defines a published payload.
  // Do not infer scholarship or funding schemas from a programme amount.
  if (resource !== 'programme-information' || result.information.kind !== 'indicative_programme_fee') {
    message(target, label, 'The current frontend does not support this published resource schema. Confirm the details with UTAR.', 'unavailable');
    return;
  }
  message(target, 'Published programme information', 'Published indicative information. Check applicability and limitations before using it.');
  target.append(element('p', money(result.information.amount)));
  for (const limitation of result.information.limitations ?? []) target.append(element('p', limitation));
  renderSources(target, result.information.evidence);
}

export function renderEstimate(target, data) {
  const totals = data.totals;
  const award = data.scholarships;
  message(target, award ? 'Your integrated academic estimate' : 'Your academic fee estimate', 'Synthetic simulation · Planning estimate, subject to model assumptions.');
  target.append(element('p', 'Scenario options — period charges: ' + (data.scenarioOptions.includePeriodCharges ? 'included' : 'excluded') + '; deposit: ' + (data.scenarioOptions.includeDeposit ? 'included' : 'excluded') + '; synthetic tax: ' + (data.scenarioOptions.includeTax ? 'included' : 'excluded')));
  const rows = [
    ['Tuition', totals.tuition], ['Other mandatory charges', totals.mandatoryOther],
    ['Transfer processing', totals.processing], ['Synthetic tax', totals.tax],
    ['Gross educational liability', totals.educationalLiability]
  ];
  if (award) rows.push(['Permitted scholarship reduction', award.discount], ['Remaining educational liability', award.educationalLiability]);
  rows.push(['Refundable deposit', totals.refundableDeposit], ['Total cash required', award ? award.cashRequired : totals.cashRequired]);
  const list = element('dl', null, 'm3-money-list');
  for (const [label, value] of rows) list.append(element('dt', label), element('dd', money(value)));
  target.append(list);
  if (award && award.status !== 'estimated') target.append(element('p', 'The benefit is unresolved (' + (award.reason || award.status).replaceAll('_', ' ') + '). A missing benefit is not a zero-value award.'));
  target.append(element('p', 'Refundable deposits are separate from educational liability. Cash required already includes the deposit.'));
  const lines = detail('Itemized fees and adjustments', target);
  const wrap = element('div', null, 'm3-table-wrap');
  const table = element('table');
  const caption = element('caption', 'Backend-calculated charges in MYR');
  const head = element('tr');
  for (const title of ['Trimester', 'Course / charge', 'Basis / credits', 'Amount']) {
    const cell = element('th', title); cell.scope = 'col'; head.append(cell);
  }
  const thead = element('thead'); thead.append(head);
  const tbody = element('tbody');
  for (const line of data.lines) {
    const row = element('tr');
    for (const text of [line.term ?? 'Unspecified', [line.courseCode, line.courseName || line.feeCode.replaceAll('_', ' ')].filter(Boolean).join(' · '),
      line.chargeableCredits === undefined ? line.frequency || line.category : line.chargeableCredits + ' credits · ' + line.basis, money(line.amount)]) row.append(element('td', text));
    tbody.append(row);
  }
  table.append(caption, thead, tbody); wrap.append(table); lines.append(wrap);
  for (const adjustment of data.adjustments ?? []) lines.append(element('p', adjustment.type === 'transfer'
    ? adjustment.courseCode + ': ' + adjustment.credits + ' hypothetical transfer credits; tuition reduction ' + money(adjustment.tuitionReduction)
    : adjustment.exemptCourseCode + ' replaced by ' + adjustment.replacementCourseCode + '; exemption discount ' + money(adjustment.exemptionDiscount)));
  if (award) {
    const awards = detail('Applied awards, comparisons and coverage', target);
    for (const item of award.awards ?? []) awards.append(element('p', item.awardId + ' · ' + item.coverage + ' · ' + item.durationTerms + ' modelled term(s) · ' + money(item.discount)));
    for (const item of award.comparisons ?? []) awards.append(element('p', item.awardId + ': ' + item.status.replaceAll('_', ' ') + ' · ' + money(item.discount)));
  }
  const assumptions = detail('Assumptions, model and supporting references', target);
  assumptions.append(element('p', 'Modelled unassigned credits: ' + data.credits.unassigned + '. Official cohort plan is unverified.'));
  for (const text of Object.values(data.assumptions ?? {})) assumptions.append(element('p', text));
  renderMetadata(assumptions, data);
}

const fieldNames = { studentCategory: 'Student category', programmeId: 'Programme', intakeId: 'Synthetic cohort', admitted: 'Hypothetical admission', applicationDate: 'Application date', qualification: 'Qualification', gradeACount: 'Grade A count', cgpa: 'CGPA' };
export function renderRules(target, groups) {
  for (const [i, group] of (groups ?? []).entries()) {
    const list = element('ul');
    target.append(element('p', 'Alternative ' + (i + 1) + ' — all listed conditions'));
    for (const rule of group.conditions ?? group) {
      let value = rule.value;
      if (value === 'utar-ise-kampar') value = 'Information Systems Engineering, Kampar';
      if (value === 'simulation-cohort') value = 'Synthetic cohort';
      list.append(element('li', (fieldNames[rule.field] || rule.field) + ' ' + ({ eq: 'equals', gte: 'on or above', lte: 'on or below', gt: 'above', lt: 'below', in: 'among' }[rule.op] || rule.op) + ' ' + value + (rule.status ? ' — ' + rule.status.replaceAll('_', ' ') : '')));
    }
    target.append(list);
  }
}
export function renderMatches(target, response, catalogue) {
  message(target, 'Preliminary fictional award matches', 'UTAR or the sponsor makes the final decision on genuine awards. These results use fictional academic fixtures.');
  for (const match of response.matches) {
    const box = detail(match.name + ' — ' + match.status.replaceAll('_', ' '), target);
    box.append(element('p', 'Selected tier: ' + (match.tierId || 'Unresolved') + '. Matching alone does not determine the monetary reduction; calculate the integrated estimate.'));
    renderRules(box, match.general.groups);
    for (const tier of match.tiers) {
      const tierBox = detail('Tier ' + tier.tierId + ' — ' + tier.status.replaceAll('_', ' '), box);
      renderRules(tierBox, tier.groups);
      const config = catalogue.find(item => item.id === match.awardId);
      const benefit = config?.benefits[tier.benefitId];
      if (benefit) tierBox.append(element('p', benefitText(benefit)));
    }
  }
  renderMetadata(target, response);
}
export function benefitText(benefit) {
  if (benefit.valueStatus !== 'defined_simulation') return 'Advertised maximum only. A financial reduction cannot be determined.';
  return (benefit.kind === 'fixed' ? money(benefit.amount) : benefit.percent + '%') + ' · Coverage: ' + benefit.coverage +
    (benefit.feeCode ? ' (' + benefit.feeCode.replaceAll('_', ' ') + ')' : '') + ' · From term ' + benefit.startsInTerm +
    ' for ' + benefit.durationTerms + ' term(s)' + (benefit.cap ? ' · Per-term cap ' + money(benefit.cap) : '');
}
