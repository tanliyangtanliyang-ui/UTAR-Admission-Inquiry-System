'use strict';
const { cents, percentage, scaled } = require('./money');
function validateModel(model, catalogue, descriptor) {
  const fail = reason => { throw new TypeError('Invalid programme model: ' + reason); };
  const integer = n => Number.isSafeInteger(n) && n > 0;
  const list = (xs, label) => { if (!Array.isArray(xs)) fail(label); return xs; };
  const unique = (xs, label) => { if (new Set(xs).size !== xs.length) fail('duplicate ' + label); };
  const money = value => { try { if (cents(value) < 0n || !/^\d+\.\d{2}$/.test(value)) fail('money'); } catch { fail('money'); } };
  if (!model || model.classification !== 'synthetic_simulation' || model.currency !== 'MYR' || model.rounding !== 'half_up_per_line' ||
      !model.programme?.id || !model.programme.name || !model.programme.campus || !integer(model.programme.credits) || !model.modelVersion) fail('identity or rounding');
  if (descriptor && (descriptor.programmeId !== model.programme.id || descriptor.modelVersion !== model.modelVersion || descriptor.classification !== model.classification || descriptor.programmeName !== model.programme.name || descriptor.campus !== model.programme.campus)) fail('descriptor identity');
  if (!model.assumptions || !Array.isArray(model.references?.sources)) fail('provenance');
  const sourceIds=model.references.sources.map(s=>s.sourceId); unique(sourceIds,'source');
  if (model.references.sources.some(s=>!s.sourceId || !/^https:\/\//.test(s.url)) || !model.programme.referenceSourceIds.every(id=>sourceIds.includes(id))) fail('source reference');
  const assumption = id => { if (typeof model.assumptions[id] !== 'string' || !model.assumptions[id]) fail('assumption reference'); };
  const courses=Object.values(model.courses || {}); if (!courses.length) fail('courses'); unique(courses.map(c=>c.code),'course');
  const categories=Object.keys(model.categories || {}); if (!categories.length) fail('categories');
  for (const [code,c] of Object.entries(model.courses)) {
    if (!c.academicEvidence?.id || !Array.isArray(c.observedTimetableMentions) || c.code!==code || !c.name || !integer(c.credits) || (c.electiveGroup!==null && !model.electiveGroups[c.electiveGroup])) fail('course identity or credits');
    for(const cat of categories) { const price=c.prices?.[cat];
      if (!price || !['per_credit','per_course'].includes(price.basis) || price.modelVersion!==model.modelVersion || price.classification!=='synthetic_simulation') fail('course price');
      money(price.suggestedCourseTuition); list(price.assumptionIds,'price assumptions').forEach(assumption);
      for(const a of list(price.additionalCharges,'additional charges')) { if(a.category!=='mandatory_other'||!a.id)fail('additional charge'); money(a.amount);assumption(a.assumptionId); }
    }
  }
  const groups=model.electiveGroups || {}; const expectedSlots=[];
  for(const [id,g]of Object.entries(groups)) {
    if(!integer(g.count)||g.count>list(g.codes,'elective codes').length||list(g.defaultCodes,'default choices').length!==g.count)fail('elective count');
    unique(g.codes,'elective code');unique(g.defaultCodes,'default choice');
    if(g.codes.some(code=>model.courses[code]?.electiveGroup!==id)||g.defaultCodes.some(code=>!g.codes.includes(code)))fail('elective reference');
    for(let i=0;i<g.count;i++)expectedSlots.push(id+':'+i);
    // Credit totals must remain valid for every allowed choice, not just defaults.
    if(new Set(g.codes.map(code=>model.courses[code].credits)).size!==1)fail('inconsistent elective credits');
  }
  const terms=list(model.terms,'periods');if(!terms.length)fail('periods');const used=[],seenSlots=[];let total=0;
  for(let i=0;i<terms.length;i++) { const t=terms[i];
    if(t.term!==i+1||!integer(t.modelledYear)||!integer(t.trimesterInYear)||!Number.isSafeInteger(t.unassignedCredits)||t.unassignedCredits<0)fail('period identity');
    if(i>0&&(t.modelledYear<terms[i-1].modelledYear||(t.modelledYear===terms[i-1].modelledYear&&t.trimesterInYear<=terms[i-1].trimesterInYear)))fail('period calendar order');
    let credits=t.unassignedCredits;
    for(const slot of list(t.slots,'period slots')) {
      if(expectedSlots.includes(slot)){seenSlots.push(slot);const [g,n]=slot.split(':');credits+=model.courses[groups[g].defaultCodes[Number(n)]].credits;}
      else {const c=model.courses[slot];if(!c||c.electiveGroup!==null)fail('pathway course');used.push(slot);credits+=c.credits;}
    }
    if(credits!==t.targetCredits)fail('period credit total');total+=credits;
  }
  unique(used,'pathway course');unique(seenSlots,'elective slot');
  if(seenSlots.length!==expectedSlots.length||total!==model.programme.credits)fail('programme credit total or slots');
  for(const c of courses) if((c.modelledCoreTerm!==null&&!terms.some(t=>t.term===c.modelledCoreTerm)) || !list(c.modelledElectiveTerms,'course periods').every(n=>terms.some(t=>t.term===n)))fail('course period');
  if(!Number.isSafeInteger(model.transfer?.maxCredits)||model.transfer.maxCredits<0||model.transfer.maxCredits>model.programme.credits)fail('transfer limit');
  money(model.transfer.processingPerCourse);assumption(model.transfer.assumptionId);
  for(const {pricing,programmeReference}of Object.values(model.categories)) {
    if(pricing?.classification!=='synthetic_simulation'||!integer(pricing.creditDenominator)||pricing.creditDenominator!==model.programme.credits)fail('pricing denominator');
    money(pricing.tuitionPool);money(pricing.displayedBaseRate);money(programmeReference.amount);
    if(!sourceIds.includes(programmeReference.sourceId))fail('fee reference');
    const charges=list(pricing.charges,'charges');unique(charges.map(c=>c.id),'charge');
    for(const c of charges){if(!c.id||!['term','year','programme'].includes(c.frequency)||!['mandatory_other','refundable_deposit'].includes(c.category))fail('charge recurrence');money(c.amount);assumption(c.assumptionId);}
    if(pricing.optionalTax){const tax=pricing.optionalTax;if(percentage(tax.percent)<0n||percentage(tax.percent)>10000n||!tax.baseCategories?.length||!tax.baseCategories.every(c=>['tuition','mandatory_other','processing'].includes(c)))fail('tax');assumption(tax.assumptionId);}
  }
  if(catalogue?.classification!=='synthetic_simulation'||catalogue.modelVersion!==model.modelVersion)fail('award catalogue identity');
  const awards=list(catalogue.awards,'awards');unique(awards.map(a=>a.id),'award');
  const ruleTypes={programmeId:'text',studentCategory:'text',qualification:'text',gradeACount:'integer',cgpa:'decimal',intakeId:'text',admitted:'boolean',applicationDate:'date'};
  const conditions=groups=>list(groups,'award groups').flatMap(g=>list(g,'award group')).map(r=>{
    if(!r||ruleTypes[r.field]!==r.type||!['eq','in','gt','gte','lt','lte'].includes(r.op))fail('award condition');
    const values=r.op==='in'?list(r.value,'condition values'):[r.value];if(!values.length)fail('condition values');
    for(const value of values){
      if(r.type==='text'&&(typeof value!=='string'||!value.trim())||r.type==='integer'&&(!Number.isSafeInteger(value)||value<0)||r.type==='boolean'&&typeof value!=='boolean')fail('condition value');
      if(r.type==='decimal')try{scaled(value,4);}catch{fail('condition decimal');}
      if(r.type==='date'&&(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value))fail('condition date');
    }return r;
  });
  for(const a of awards){
    if(!a.id||!['non_stackable','explicit_only'].includes(a.stacking))fail('award identity');
    const rules=conditions(a.groups);
    if(!a.groups.length||a.groups.some(g=>!g.some(r=>r.field==='programmeId'&&((r.op==='eq'&&r.value===model.programme.id)||(r.op==='in'&&r.value.includes(model.programme.id))))))fail('award programme applicability');
    for(const r of rules)if(r.field==='studentCategory'&&!(r.op==='in'?r.value:[r.value]).every(v=>categories.includes(v)))fail('award category');
    for(const t of list(a.tiers,'tiers')){conditions(t.groups);if(!Object.hasOwn(a.benefits,t.benefitId))fail('benefit reference');}
    for(const b of Object.values(a.benefits)){
      if(b.valueStatus==='advertised_maximum_only'){money(b.cap);continue;}
      if(b.valueStatus!=='defined_simulation'||!integer(b.startsInTerm)||!integer(b.durationTerms)||b.startsInTerm+b.durationTerms-1>terms.length)fail('benefit duration');
      if(b.cap!==null)money(b.cap);
      if(b.kind==='fixed')money(b.amount);else if(b.kind!=='percentage'||percentage(b.percent)<0n||percentage(b.percent)>10000n)fail('benefit value');
      if(b.coverage!=='tuition'&&(b.coverage!=='fee_category'||!Object.values(model.categories).some(c=>c.pricing.charges.some(ch=>ch.id===b.feeCode&&ch.category==='mandatory_other'))))fail('benefit coverage');
    }
  }
  for(const s of list(catalogue.stackSets,'stack sets')){unique(s.awardIds,'stack award');if(s.authorized!==true||s.awardIds.length<2||s.awardIds.some(id=>!awards.some(a=>a.id===id&&a.stacking==='explicit_only')))fail('stack reference');}
  return true;
}
module.exports={validateModel};
