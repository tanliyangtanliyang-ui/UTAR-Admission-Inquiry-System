import {element,detail} from '/module3/assets/renderers.js';
// Private builders extracted from frozen Module3 chat-ui.js; source SHA256 d16e92a034944488c1c0612dac3e2c8be8ab490a9a9ac9e527431a383516d7bc
export function createForms(dispatch,{isBusy=()=>false}={}){
 const provider={act:dispatch};const deliver=operation=>operation();
 const button=(label,cls)=>{const b=element('button',label,cls);b.type='button';return b;};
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
      event.preventDefault(); if (isBusy() || !card.reportValidity()) return;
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
    form.addEventListener('submit',event=>{event.preventDefault();if(isBusy())return;const ids=checks.filter(c=>c.checked).map(c=>c.value);if(selectedMode()==='selected'&&!ids.length){error.textContent='Select at least one award.';return;}deliver(()=>provider.act({type:'selectAwards',selectionId:message.selectionId,mode:selectedMode(),awardIds:ids}),preview.textContent);});
    update();parent.append(form);
  }

 return{factsForm,financialConfigForm,awardSelectionForm};
}
