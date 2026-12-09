import { qualificationType, analyseProgrammeRequest, programmeName, programmeLabel, normalizeReference } from './reference-core.js';

// Inquiry context, never an admissions profile or an eligibility determination.
export function referenceContext(rows, context, request, provided = {}, informationType = 'fees') {
  const unique = values => [...new Set(values.filter(v => v !== null && v !== undefined))];
  const programmes = [...new Map(rows.map(r => [r.scope.programmeId, r])).values()];
  const selected = programmes.find(r => r.scope.programmeId === context.programmeId && (!context.offeringId || r.academicOffering?.offeringId === context.offeringId));
  const candidates = selected ? [selected] : request?.rows || [];
  const shared = getter => { const values = unique(candidates.map(getter)); return values.length === 1 ? values[0] : null; };
  const field = (key, value, fallback = 'retained') => ({ value: value ?? null, origin: value === null || value === undefined ? 'unknown' : provided[key] || fallback });
  const modeNeeded = !!selected && (selected.academicOffering?.feeStudyModes || []).length > 1;
  const pending = [];
  if (request?.kind?.endsWith('choice')) pending.push('offering');
  if (informationType === 'fees' && candidates.length && !context.studentCategory) pending.push('studentCategory');
  if (informationType === 'fees' && modeNeeded && !context.studyMode) pending.push('studyMode');
  return {
    kind: 'inquiry_context_not_verified_student_profile', informationType,
    offeringSelected: !!selected, selectionComplete: !!selected && !pending.length,
    pendingFields: pending,
    fields: {
      programmeIdentityId: field('programme', shared(r => r.academicOffering?.programmeIdentityId)),
      offeringId: field('offering', selected?.academicOffering?.offeringId ?? null),
      programmeName: field('programme', shared(r => r.data.name)),
      qualificationLevel: field('qualification', shared(r => r.academicOffering?.qualificationLevel), 'reference'),
      qualificationType: field('qualification', shared(r => qualificationType(r.data.name)), 'reference'),
      campus: field('campus', selected?.data.campus ?? null, provided.programme?'reference':'retained'),
      deliveryVariant: field('deliveryVariant', selected?.academicOffering?.deliveryVariant ?? null, provided.programme?'reference':'retained'),
      studyMode: field('studyMode', context.studyMode ?? null),
      studentCategory: field('studentCategory', context.studentCategory ?? null)
    }
  };
}

const categoryOf = text => /\b(?:malaysian|local|domestic)\b/i.test(text) && !/\binternational\b/i.test(text) ? 'Malaysian' : /\b(?:international|foreign|overseas)\b/i.test(text) && !/\bmalaysian\b/i.test(text) ? 'international' : null;
const modeOf = text => /\bfull[- ]time\b/i.test(text) && !/\bpart[- ]time\b/i.test(text) ? 'full_time' : /\bpart[- ]time\b/i.test(text) && !/\bfull[- ]time\b/i.test(text) ? 'part_time' : null;
const escapePattern = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function comparisonRequest(text, rows, context = {}, previous = null) {
  const n = normalizeReference(text);
  if (!/\b(?:compare|comparison|difference|lowest|cheaper|least expensive)\b/.test(n) || /\b(?:scholarships?|awards?)\b/.test(n)) return null;
  const unique = [...new Map(rows.map(r => [r.scope.programmeId,r])).values()];
  if (previous && /\b(?:these|those|which|lowest)\b/.test(n) && !analyseProgrammeRequest(text,rows).matches.length) return { targets: previous.map(t=>({...t})), bounded: true, followup: true };
  let masked = text.replace(/^.*?\b(?:compare|comparison (?:of|between)|difference between)\s+/i,'');
  // Protect conjunctions inside actual programme names before separating targets.
  const names = unique.flatMap(r => [r.data.name,programmeName(r.data),r.data.name.replace(/^(?:Bachelor|Master|Foundation|Doctor of Philosophy|Postgraduate Diploma)\s+(?:(?:of|in)\s+)?/i,''),...(r.data.aliases||[])]).filter(s=>/\band\b/i.test(s)).sort((a,b)=>b.length-a.length);
  for (const name of new Set(names)) masked=masked.replace(new RegExp(escapePattern(name),'gi'),match=>match.replace(/\band\b/gi,'__inside_and__'));
  const parts=masked.split(/\s*,\s*|\s+(?:and|versus|vs\.?)\s+/i).filter(Boolean).map(s=>s.replaceAll('__inside_and__','and'));
  const globalCategory=categoryOf(text), globalMode=modeOf(text);
  const namedParts=parts.map(part=>({part,lookup:analyseProgrammeRequest(part,rows)}));
  const seed=namedParts.find(x=>x.lookup.matchStrategy==='named');
  const current=unique.find(r=>r.scope.programmeId===context.programmeId);
  const base=seed?.part.replace(/\b(?:full[- ]time|part[- ]time)\b/gi,' ') || (current?current.data.name+' '+current.data.campus:null);
  const targets=[];
  for(let i=0;i<namedParts.length;i++){
    const {part}=namedParts[i];let lookup=namedParts[i].lookup;
    const scopeOnly=part.replace(/\b(?:kampar|sungai long|full[- ]time|part[- ]time|fees?|at|in|for|the|malaysian|international|students?)\b/gi,'').replace(/[.?!]/g,'').trim()==='';
    if(lookup.matchStrategy!=='named'&&scopeOnly&&base)lookup=analyseProgrammeRequest((/\b(?:kampar|sungai long)\b/i.test(part)?base.replace(/\b(?:kampar|sungai long)\b/gi,' '):base)+' '+part,rows);
    let candidates=lookup.matchStrategy==='named'?lookup.matches:[];
    // A single phrase can explicitly request two campuses or delivery variants.
    const explicitMany=candidates.length>1&&(lookup.campuses.length>1||lookup.variants.length>1);
    const groups=explicitMany?candidates.map(r=>[r]):[candidates];
    for(const group of groups)targets.push({programme:group.length===1?group[0]:null,candidates:group,studentCategory:categoryOf(part)||globalCategory||context.studentCategory||null,studyMode:modeOf(part)||globalMode||null,ordinal:i+1});
  }
  const deduped=[];const keys=new Set();for(const target of targets){const key=(target.programme?.academicOffering?.offeringId||target.programme?.scope.programmeId||'unresolved-'+target.ordinal)+'|'+target.studyMode+'|'+target.studentCategory;if(!keys.has(key)){keys.add(key);deduped.push(target);}}
  return {targets:deduped,bounded:deduped.length<=4,followup:false};
}

export function referenceCents(value) {
  if(typeof value!=='string'||!/^\d{1,10}\.\d{2}$/.test(value))return null;
  const [whole,fraction]=value.split('.');return BigInt(whole)*100n+BigInt(fraction);
}
const decimal = cents => (cents/100n).toString()+'.'+(cents%100n).toString().padStart(2,'0');
// Conservative reference relevance from explicit retained wording. Unknown
// provider restrictions never become either eligibility or ineligibility.
const qualificationName = value => normalizeReference(value).replace(/\b(?:honours|hons|with|of|in)\b/g,' ').replace(/\s+/g,' ').trim();
// Extract bounded observations from retained conditions, never new eligibility
// configuration. Unresolved or abbreviated restrictive lists fail closed.
export function fundingRestrictions(record, programmes = []) {
 const unique=[...new Map(programmes.map(p=>[p.academicOffering?.programmeIdentityId||p.scope.programmeId,p])).values()];
 const observations=[];
 for(const condition of record.data.conditions||[])for(const clause of condition.split(/\s+-\s+(?=[A-Z])/)){
  const n=normalizeReference(clause),preferred=/\bpreferred programmes?|\bpriority (?:is )?given to (?:the )?following programmes?/.test(n);
  const restricted=!preferred&&(/\beligible programmes?\s*:/i.test(clause)||/\b(?:following|selected|restricted|limited)\b.{0,85}\b(?:programmes?|degrees?|studies)\b|\b(?:programmes?|degrees?)\b.{0,35}\b(?:listed below|selected)\b/.test(n)||/\b(?:enrolled|admitted|pursuing)\b.{0,100}\b(?:programme|degree)\b.{0,30}\bbachelor\b/.test(n));
  if(!preferred&&!restricted)continue;
  const canon=qualificationName(clause),hits=[];
  for(const p of unique){const formal=qualificationName(p.data.name),short=qualificationName(programmeName(p.data));for(const name of [formal,...(preferred?[short]:[])]){
   if(name.length<8)continue;const start=(' '+canon+' ').indexOf(' '+name+' ');if(start>=0)hits.push({p,start,end:start+name.length,length:name.length});
  }}
  const exact=hits.filter(h=>!hits.some(x=>x.start<=h.start&&x.end>h.end&&x.length>h.length));
  const mentions=[...new Set(exact.map(h=>h.p.academicOffering?.programmeIdentityId||h.p.scope.programmeId))];
  // Completeness is established only for enumerated, fully recognized formal
  // Bachelor names; broad disciplines or slash combinations remain unresolved.
  const formalCount=(canon.replace(/\bbachelor s degree programmes?\b/g,'programme').match(/\bbachelor\b/g)||[]).length;
  const complete=restricted&&formalCount>0&&new Set(exact.filter(h=>qualificationName(h.p.data.name).startsWith('bachelor')).map(h=>h.start)).size===formalCount&&!/\b(?:related|other|including|such as)\b|\//.test(clause);
  observations.push({kind:preferred?'preferred_programmes':'mandatory_programmes',evidence:clause,programmeIdentityIds:mentions,complete,foundationAlternative:restricted&&/\b(?:pursuing|pursue|admitted)\b.{0,70}\bfoundation\b.{0,35}\bor\b/.test(n)});
 }
 return observations;
}
export function fundingRelevance(record, profile = {}, academicFacts = {}, programmes = []) {
 const title=normalizeReference(record.data.title),conditions=normalizeReference((record.data.conditions||[]).join(' ')),known=profile.fields||{},level=known.qualificationLevel?.value,type=known.qualificationType?.value,category=known.studentCategory?.value,mode=known.studyMode?.value,issues=[],matches=[];
 const past=['expired','confirmed_closed','historical_reference'].includes(record.availabilityCategory);
 const restrictions=fundingRestrictions(record,programmes),identity=known.programmeIdentityId?.value;
 let unresolvedProgrammeRestriction=false;
 for(const restriction of restrictions){
  if(restriction.kind==='preferred_programmes'){matches.push('The source lists preferred programmes, not mandatory programme exclusions. This preference list does not establish an exact match for the selected programme.');continue;}
  if(level==='foundation'&&restriction.foundationAlternative){matches.push('The source expressly permits a Foundation alternative; all other scope and applicant requirements remain unconfirmed.');continue;}
  if(identity&&restriction.programmeIdentityIds.includes(identity)){matches.push('The selected programme identity is expressly named in the retained programme list; other requirements still need confirmation.');continue;}
  if(identity&&restriction.complete)issues.push('The retained conditions restrict support to a specified programme list that does not include the selected programme. Related programme names are not treated as equivalent.');
  else unresolvedProgrammeRestriction=true;
 }
 if(category==='international'&&/\bmalaysia(?:n)? citizen\b|\bcitizen of malaysia\b|\bmalaysians? only\b/.test(conditions)&&!/non malaysian/.test(conditions))issues.push('The retained conditions require Malaysian citizenship. Student category is not proof of citizenship.');
 const conditionUndergraduate=/\b(?:undergraduate (?:degree|programme|program|studies|students)|bachelor s? ?degree|bachelors? degree|first degree)\b/.test(conditions)&&!/\b(?:postgraduate|master|phd|doctoral|completed|graduate of)\b/.test(conditions);
 const levelTitle=/\bundergraduate\b/.test(title)||conditionUndergraduate?'undergraduate':/\bfoundation (?:in|students|studies)\b/.test(title)?'foundation':/\bpostgraduate\b|\bphd\b|\bdoctoral\b/.test(title)?'postgraduate':null;
 if(level&&levelTitle&&level!==levelTitle&&!(level==='foundation'&&restrictions.some(r=>r.foundationAlternative)))issues.push('The named scheme is for '+levelTitle+' study, while this inquiry concerns '+level+' study.');
 if(level&&levelTitle===level)matches.push('The scheme title or explicit study-level condition matches the inquiry qualification level.');
 if(mode==='part_time'&&/\bfull time\b/.test(conditions)&&!/\bpart time\b/.test(conditions))issues.push('The retained conditions specify full-time study; this inquiry selects part-time study.');
 if(mode==='full_time'&&/\bpart time\b/.test(conditions)&&!/\bfull time\b/.test(conditions))issues.push('The retained conditions specify part-time study; this inquiry selects full-time study.');
 if(level&&level!=='foundation'&&/diploma or higher/.test(conditions))matches.push('The general study-level condition includes diploma or higher; exact programme approval remains unconfirmed.');
 if(type==='phd'&&/\bphd\b|\bdoctoral\b/.test(title))matches.push('The scheme title mentions doctoral study.');
 if(academicFacts.qualification&&conditions.includes(academicFacts.qualification))matches.push('Voluntarily shared academic details can help review the printed criteria, but do not establish other programme, citizenship, income, admission or continuing requirements.');
 if(unresolvedProgrammeRestriction)matches.length=0;
 const status=past?'historical_closed':issues.length?'explicitly_incompatible':matches.length?(record.data.conditions?.length?'additional_information_required':'potentially_relevant'):'applicability_unconfirmed';
 return {status,restrictions,note:past?'Historical or closed reference; not a current application opportunity.':issues.length?issues.join(' '):unresolvedProgrammeRestriction?'A mandatory programme restriction is present, but its exact mapping to this inquiry is unconfirmed. No contextual recommendation is made.':matches.length?matches.join(' ')+' Individual eligibility, intake and current funding are not determined.':'The retained evidence does not establish applicability to this inquiry. Unknown restrictions are not an eligibility decision.',eligibilityDetermination:'not_evaluated',financialBenefitType:record.data.routeType||(/tuition.fee|tuition fee/i.test(record.data.benefit||'')?'conditional_tuition_fee_benefit':/stipend|allowance/i.test(record.data.benefit||'')?'allowance_or_stipend':/sponsor/i.test(record.data.title)?'sponsorship':'scholarship_or_bursary'),automaticFeeReduction:false};
}
export function compareReferenceCells(cells) {
  const available=cells.filter(c=>c.fee?.data.currency==='MYR'&&referenceCents(c.fee.data.amount)!==null);
  const limitations=['Published totals may differ in components and applicability. These are academic references, not personalized quotations or a ranking of actual study costs.'];
  const mismatches=[];
  for(const key of ['studentCategory','currency','basis','studyMode','period','taxNote']){
    const values=new Set(available.map(c=>key==='currency'?c.fee.data.currency:key==='basis'?c.fee.feeApplicability?.amountKind:key==='period'?c.fee.feeApplicability?.feeEffectivePeriod:key==='taxNote'?c.fee.data.taxNote:c[key]).filter(v=>v!==null&&v!==undefined&&v!=='unspecified'));
    if(values.size>1)mismatches.push(key);
  }
  if(mismatches.length)limitations.push('Different '+mismatches.join(', ')+' scopes prevent direct ranking or fee-difference claims.');
  const qualified=available.some(c=>!c.fee.feeApplicability?.feeEffectivePeriod||!c.studyMode||c.studyMode==='unspecified'||['tuitionAmount','otherChargesAmount','depositAmountIncluded','taxAmount'].some(k=>c.fee.feeApplicability?.[k]===null));
  if(qualified)limitations.push('Fee periods, decomposition, deposit inclusion or study-mode applicability remain unconfirmed where marked unknown.');
  if(available.length!==cells.length)limitations.push('Unavailable or held offerings remain in the comparison; they are not zero and are excluded from numeric claims.');
  if(available.some(c=>c.fee.feeApplicability?.amountKind!=='indicative_total_programme_fee'))mismatches.push('fee basis not established');
  if(available.some(c=>!c.studentCategory))mismatches.push('student category unknown');
  const differences=[];
  if(!mismatches.length)for(let i=0;i<available.length;i++)for(let j=i+1;j<available.length;j++){
    const a=available[i],b=available[j],delta=referenceCents(a.fee.data.amount)-referenceCents(b.fee.data.amount);
    differences.push({first:a.key,second:b.key,amount:decimal(delta<0n?-delta:delta),lower:delta<0n?a.key:delta>0n?b.key:null,currency:'MYR',meaning:'difference_between_retained_indicative_totals_only'});
  }
  let lowest=null;
  if(!mismatches.length&&available.length===cells.length&&available.length>1){const ordered=[...available].sort((a,b)=>referenceCents(a.fee.data.amount)<referenceCents(b.fee.data.amount)?-1:referenceCents(a.fee.data.amount)>referenceCents(b.fee.data.amount)?1:0);lowest={keys:ordered.filter(c=>c.fee.data.amount===ordered[0].fee.data.amount).map(c=>c.key),amount:ordered[0].fee.data.amount,meaning:'lowest_retained_total_not_lowest_actual_cost'};}
  return {directlyComparable:!mismatches.length&&!qualified,comparisonBasis:!mismatches.length?'retained_numeric_totals_with_qualifications':'different_scopes_display_only',differences,lowest,limitations};
}

export {categoryOf,modeOf};
