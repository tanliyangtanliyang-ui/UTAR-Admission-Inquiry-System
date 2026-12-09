'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createFinancialService}=require('../backend/finance/service'),validate=require('../backend/api/validation'),{buildTimeline}=require('../backend/finance/timeline');
const model=require('../data/simulation/ig-model.portable.json'),service=createFinancialService();
const facts={qualification:'STPM',gradeACount:4,intakeId:'simulation-cohort',admitted:true,applicationDate:'2026-12-05'};
const base={mode:'simulation',programmeId:model.programme.id,studentCategory:'Malaysian',scope:'programme',includePeriodCharges:true,includeDeposit:true,includeTax:false};
const cents=s=>BigInt(s.replace('.','')),sum=(rows,key)=>rows.reduce((n,r)=>n+cents(r[key]),0n);
const scenarios=[
 ['Malaysian baseline',{},'58450.08'],['International baseline',{studentCategory:'international'},'81950.08'],
 ['International tax',{studentCategory:'international',includeTax:true}],['Alternative elective',{electives:{option2:['UCCD3084']}},'58475.08'],
 ['Partial transfer',{transfers:[{courseCode:'UCCD1004',approvedCredits:2,approved:true}]}],
 ['Full twelve-credit transfer',{transfers:['UCCD1004','UCCD1024','UCCN1004'].map(courseCode=>({courseCode,approvedCredits:4,approved:true}))}],
 ['Exemption replacement',{exemptions:[{courseCode:'UCCA3053',replacementCode:'UCCB1223',approved:true}]}],
 ['Deposit excluded',{includeDeposit:false}],['Period charges excluded',{includePeriodCharges:false}],
 ['Fixed award',{scholarships:{facts,awardIds:['sim-fixed']}}],['Capped award',{scholarships:{facts,awardIds:['sim-merit']}}],
 ['Authorized pair',{scholarships:{facts,awardIds:['sim-tuition-partner','sim-resource-partner']}}],
 ['International capped tax award',{studentCategory:'international',includeTax:true,scholarships:{facts:{...facts,qualification:'A-Level',gradeACount:3},awardIds:['sim-international-merit']}}],
 ['Unresolved maximum',{scholarships:{facts,awardIds:['sim-discretionary']}}],['Missing eligibility',{scholarships:{facts:{},awardIds:['sim-merit']}}],
 ['Prohibited combination',{scholarships:{facts,awardIds:['sim-merit','sim-fixed']}}]
];
for(const [name,options,expected]of scenarios)test('timeline reconciliation: '+name,async()=>{
 const d=await service({...validate.estimate({...base,...options}),action:'estimate'}),t=d.timeline,rows=t.periods;
 assert.equal(t.status,'available');assert.equal(t.officialPaymentSchedule,false);assert.equal(rows.length,9);assert.equal(t.financialIdentity.programmeId,model.programme.id);
 if(expected)assert.equal(t.totals.grossEducationalLiability,expected);
 for(const key of ['tuition','mandatoryOther','processing','tax','refundableDeposit'])assert.equal(sum(rows,key),cents(d.totals[key]),key);
 assert.equal(sum(rows,'grossEducationalLiability'),cents(d.totals.educationalLiability));assert.equal(sum(rows,'grossCashRequired'),cents(d.totals.cashRequired));
 assert.equal(rows.filter(r=>r.refundableDeposit!=='0.00').length,options.includeDeposit===false?0:1);
 if(d.scholarships&&d.scholarships.status!=='estimated'){
  assert.equal(t.resultStatus,'scholarship_unresolved');for(const key of ['scholarshipReduction','netEducationalLiability','cashRequired']){assert.equal(t.totals[key],null);assert(rows.every(r=>r[key]===null));}
 }else{
  const total=d.scholarships||{discount:'0.00',educationalLiability:d.totals.educationalLiability,cashRequired:d.totals.cashRequired};
  assert.equal(sum(rows,'scholarshipReduction'),cents(total.discount));assert.equal(sum(rows,'netEducationalLiability'),cents(total.educationalLiability));assert.equal(sum(rows,'cashRequired'),cents(total.cashRequired));
  assert.equal(rows.at(-1).cumulativeNetLiability,total.educationalLiability);assert.equal(rows.at(-1).cumulativeCashRequired,total.cashRequired);
  for(const r of rows)assert.equal(cents(r.cashRequired),cents(r.netEducationalLiability)+cents(r.refundableDeposit));
 }
 if(name==='Capped award'){assert.deepEqual(rows.map(r=>r.scholarshipReduction),['2000.00','2000.00',...Array(7).fill('0.00')]);assert.equal(t.totals.cashRequired,'54750.08');}
});
test('timeline does not silently expand a course or trimester request',async()=>{for(const r of [{scope:'courses',courseCodes:['UCCA3053'],includePeriodCharges:false,includeDeposit:false},{scope:'trimester',term:1}])assert.equal((await service({...validate.estimate({...base,...r}),action:'estimate'})).timeline.reason,'full_programme_estimate_required');});
test('timeline refuses corrupted charge totals or scholarship allocation totals',async()=>{
 const d=await service({...validate.estimate({...base,scholarships:{facts,awardIds:['sim-merit']}}),action:'estimate'});
 const amount=structuredClone(d);amount.totals.tuition='1.00';assert.throws(()=>buildTimeline(amount,model),/reconcile tuition/);
 const allocation=structuredClone(d);allocation.scholarships.awards[0].allocations[0].discount='0.00';assert.throws(()=>buildTimeline(allocation,model),/reduction does not reconcile/);
});


test('timeline rejects a wrong model version or programme identity',async()=>{
 const d=await service({...base,action:'estimate'});
 assert.throws(()=>buildTimeline(d,{...model,modelVersion:'wrong-version'}),/identity/);
 assert.throws(()=>buildTimeline({...d,financialIdentity:{...d.financialIdentity,programmeId:'other'}},model),/identity/);
});
