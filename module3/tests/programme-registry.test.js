'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),{once}=require('node:events');
const {resolveProgramme,programmeCapabilities,createProgrammeRegistry}=require('../backend/finance/programme-registry');
const {validateModel}=require('../backend/finance/model-validation');
const {createEstimator}=require('../backend/finance/estimator');
const {createFinancialService}=require('../backend/finance/service');
const {createApp}=require('../backend/app');
const validation=require('../backend/api/validation');
const {scenarios,invalid,facts,base}=require('./fixtures/financial-equivalence');
const hashes=require('./fixtures/financial-equivalence-hashes.json');
function normalized(x){if(Array.isArray(x))return x.map(normalized);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>{let v=x[k];if(k==='financialIdentity'){v={...v};delete v.variantId;}return[k,normalized(v)];}));return x;}
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(normalized(x))).digest('hex');
const run=createFinancialService();
for(const[name,request]of scenarios)test('sealed Phase 4 structured equivalence: '+name,async()=>assert.equal(hash(await run({...validation.estimate(request),action:'estimate'})),hashes[name]));
for(const[name,request]of invalid)test('preserved invalid configuration: '+name,async()=>assert.rejects(async()=>run({...validation.estimate(request),action:'estimate'})));
test('registry enables only ISE; reference variants cannot resolve or silently default',()=>{
 assert.deepEqual(programmeCapabilities().filter(p=>p.simulationAvailable).map(p=>p.programmeId),['utar-ise-kampar']);
 for(const s of [{programmeId:'unknown'},{programmeId:'utar-cs-kampar'},{programmeId:'utar-se-sungai-long',variantId:'conventional'},{programmeId:'utar-se-sungai-long',variantId:'2u2i'},{programmeId:'utar-ise-kampar',variantId:'2u2i'},{programmeId:'utar-ise-kampar',modelVersion:'future-v2'},{programmeId:null}])assert.throws(()=>resolveProgramme(s));
 assert.equal(resolveProgramme().model.modelVersion,'ig-hybrid-v1');assert(Object.isFrozen(resolveProgramme().model.courses));
});
function fictional(){
 const m=structuredClone(resolveProgramme().model),cat=structuredClone(resolveProgramme().catalogue);
 m.programme={id:'test-only-programme',name:'Fictional isolation fixture',campus:'Fictional',credits:10,years:2,referenceSourceIds:['fiction'],variantId:'test'};m.modelVersion='test-only-v1';
 m.references={sources:[{sourceId:'fiction',url:'https://example.invalid/fiction',collectedAt:'2026-12-05'}]};
 const template=m.courses.UCCA3053;m.courses={};
 for(const[code,credits,group,term]of [['TESTA',4,null,1],['TESTB',2,null,2],['TESTC',2,'choice',null],['TESTD',2,'choice',null]]){const c=structuredClone(template);Object.assign(c,{code,name:code,credits,electiveGroup:group,modelledCoreTerm:term,modelledElectiveTerms:group?[2]:[]});c.academicEvidence={id:code,classification:'fictional_test_only',officialFormUrl:null,timetableSourceId:'fiction'};c.prices={Malaysian:{classification:'synthetic_simulation',modelVersion:m.modelVersion,basis:'per_credit',suggestedCourseTuition:(credits*100).toFixed(2),assumptionIds:['A-RATES'],additionalCharges:[]}};m.courses[code]=c;}
 m.electiveGroups={choice:{count:1,defaultCodes:['TESTC'],codes:['TESTC','TESTD']}};
 m.terms=[{term:1,modelledYear:1,trimesterInYear:1,slots:['TESTA'],unassignedCredits:1,targetCredits:5},{term:2,modelledYear:2,trimesterInYear:1,slots:['TESTB','choice:0'],unassignedCredits:1,targetCredits:5}];
 m.transfer={...m.transfer,maxCredits:1,processingPerCourse:'3.00'};m.categories={Malaysian:structuredClone(m.categories.Malaysian)};
 const c=m.categories.Malaysian;c.programmeReference={...c.programmeReference,sourceId:'fiction',recordId:'fiction',amount:'1024.00'};
 c.pricing={...c.pricing,tuitionPool:'1000.00',creditDenominator:10,displayedBaseRate:'100.00',charges:[{id:'registration',category:'mandatory_other',amount:'10.00',frequency:'programme',assumptionId:'A-MY-ALLOCATION'},{id:'annual_resources',category:'mandatory_other',amount:'5.00',frequency:'year',assumptionId:'A-MY-ALLOCATION'},{id:'term_services',category:'mandatory_other',amount:'2.00',frequency:'term',assumptionId:'A-MY-ALLOCATION'},{id:'deposit',category:'refundable_deposit',amount:'7.00',frequency:'programme',assumptionId:'A-DEPOSIT'}],optionalTax:{percent:'10.00',baseCategories:['tuition'],assumptionId:'A-TAX'}};
 cat.modelVersion=m.modelVersion;cat.awards=[structuredClone(cat.awards.find(a=>a.id==='sim-fixed'))];cat.awards[0].id='test-only-award';cat.awards[0].groups=[[{field:'programmeId',type:'text',op:'eq',value:m.programme.id},{field:'studentCategory',type:'text',op:'eq',value:'Malaysian'}]];cat.awards[0].benefits['tuition-1000'].amount='20.00';cat.stackSets=[];
 const entry={programmeId:m.programme.id,variantId:'test',programmeName:m.programme.name,campus:m.programme.campus,modelVersion:m.modelVersion,classification:m.classification,simulationAvailable:true,operations:['courses','trimester','programme','transfers','exemptions','scholarships','comparison','timeline'],load:()=>({model:m,catalogue:cat})};
 return {model:m,catalogue:cat,entry};
}
test('isolated two-period fixture proves shared pricing, recurrence, electives, limits, awards and timeline',async()=>{
 const f=fictional(),r=createProgrammeRegistry([f.entry]),runTest=createFinancialService({resolveModel:r.resolve});
 const request={mode:'simulation',action:'estimate',programmeId:f.model.programme.id,variantId:'test',modelVersion:f.model.modelVersion,studentCategory:'Malaysian',scope:'programme'};
 const a=await runTest(request);assert.equal(a.totals.educationalLiability,'1024.00');assert.equal(a.totals.cashRequired,'1031.00');assert.equal(a.credits.planned,10);assert.equal(a.credits.unassigned,2);assert.equal(a.timeline.periods.length,2);
 assert.deepEqual(a.timeline.periods.map(p=>p.mandatoryOther),['17.00','7.00']);
 const tax=await runTest({...request,includeTax:true});assert.equal(tax.totals.tax,'100.00');
 const alt=await runTest({...request,electives:{choice:['TESTD']}});assert(alt.lines.some(l=>l.courseCode==='TESTD'));assert(!alt.lines.some(l=>l.courseCode==='TESTC'));
 const tr=await runTest({...request,transfers:[{courseCode:'TESTA',approved:true,approvedCredits:1}]});assert.equal(tr.totals.processing,'3.00');assert.equal(tr.totals.tuition,'900.00');
 await assert.rejects(()=>runTest({...request,transfers:[{courseCode:'TESTA',approved:true,approvedCredits:2}]}),/limit/);
 const ex=await runTest({...request,exemptions:[{courseCode:'TESTC',replacementCode:'TESTD',approved:true}]});assert.equal(ex.adjustments[0].replacementCourseCode,'TESTD');
 const aw=await runTest({...request,scholarships:{facts,awardIds:['test-only-award']}});assert.equal(aw.scholarships.discount,'20.00');assert.equal(aw.timeline.totals.cashRequired,'1011.00');assert.equal(aw.financialIdentity.variantId,'test');
 await assert.rejects(()=>runTest({...request,scholarships:{facts,awardIds:['sim-merit']}}),/Award outside/);
 await assert.rejects(()=>runTest({...request,scope:'courses',courseCodes:['UCCA3053']}),/course code/);
 assert.throws(()=>createEstimator(resolveProgramme().model).estimateSimulation({...request,scope:'courses',courseCodes:['TESTA']}),/Programme outside/);
 assert(!programmeCapabilities().some(p=>p.programmeId===request.programmeId));
});
const corruptions=[
 ['duplicate course identity',f=>f.model.courses.UCCA3053=f.model.courses.UCCB1013],['course credits',f=>f.model.courses.UCCA3053.credits=0],
 ['programme credits',f=>f.model.programme.credits=123],['period ordering',f=>f.model.terms[0].term=2],['period credit total',f=>f.model.terms[0].targetCredits=99],
 ['unassigned credits',f=>f.model.terms[0].unassignedCredits=-1],['elective reference',f=>f.model.electiveGroups.general.codes.push('UNKNOWN')],
 ['default pathway',f=>f.model.electiveGroups.general.defaultCodes[0]='UNKNOWN'],['duplicate default',f=>f.model.electiveGroups.general.defaultCodes[1]=f.model.electiveGroups.general.defaultCodes[0]],
 ['monetary configuration',f=>f.model.categories.Malaysian.pricing.tuitionPool='oops'],['denominator',f=>f.model.categories.Malaysian.pricing.creditDenominator=0],
 ['recurrence',f=>f.model.categories.Malaysian.pricing.charges[0].frequency='monthly'],['transfer limit',f=>f.model.transfer.maxCredits=-1],
 ['award programme',f=>f.catalogue.awards[0].groups[0].find(r=>r.field==='programmeId').value='other'],['award duration',f=>f.catalogue.awards[0].benefits['merit-high'].durationTerms=10],
 ['award reference',f=>f.catalogue.awards[0].tiers[0].benefitId='missing'],['stack reference',f=>f.catalogue.stackSets[0].awardIds.push('other')],
 ['award condition type',f=>f.catalogue.awards[0].groups[0][0].type='unrecognized'],['award condition value',f=>f.catalogue.awards[0].groups[0][0].value=null],
 ['model version',f=>f.model.modelVersion='wrong'],['source reference',f=>f.model.programme.referenceSourceIds.push('missing')]
];
for(const[name,mutate]of corruptions)test('invalid enabled model fails closed: '+name,()=>{const original=resolveProgramme(),f={model:structuredClone(original.model),catalogue:structuredClone(original.catalogue)};mutate(f);const r=createProgrammeRegistry([{...original.descriptor,load:()=>f}]);assert.throws(()=>r.resolve(),/Invalid programme model/);});
test('ambiguous, disabled and incomplete registry descriptors cannot supply a model',()=>{
 const d=resolveProgramme().descriptor;assert.throws(()=>createProgrammeRegistry([{...d,variantId:null}]));assert.throws(()=>createProgrammeRegistry([d,d]),/Ambiguous/);
 const registry=createProgrammeRegistry([{...d,variantId:'a'},{...d,variantId:'b'}]);assert.throws(()=>registry.resolve(),/Ambiguous/);assert.throws(()=>registry.resolve({variantId:'a'}),/Missing enabled model/);
});
test('interleaved programme requests do not leak configuration',async()=>{
 const f=fictional(),testRun=createFinancialService({resolveModel:createProgrammeRegistry([f.entry]).resolve});
 const results=await Promise.all(Array.from({length:12},(_,i)=>i%2?run({...base,action:'estimate'}):testRun({mode:'simulation',action:'estimate',programmeId:f.model.programme.id,variantId:'test',studentCategory:'Malaysian',scope:'programme'})));
 results.forEach((r,i)=>assert.equal(r.totals.educationalLiability,i%2?'58450.08':'1024.00'));
});
test('public capabilities, explicit model versions and reference-only variants preserve HTTP isolation',async t=>{
 const server=createApp().listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));const url='http://127.0.0.1:'+server.address().port+'/api/module3';
 const data=await(await fetch(url+'/capabilities')).json();assert.equal(data.programmes.filter(p=>p.simulationAvailable).length,1);assert.equal(data.programmes[0].courseIdentities.length,45);assert.doesNotMatch(JSON.stringify(data),/"(?:password|tuitionPool|private|reviewerId)"\s*:|database[\\/](?:local|evidence)/i);
 for(const request of [{...base,programmeId:'utar-cs-kampar'},{...base,programmeId:'utar-se-sungai-long',variantId:'conventional'},{...base,programmeId:'utar-se-sungai-long',variantId:'2u2i'},{...base,variantId:'2u2i'},{...base,modelVersion:'bad-version'}]){const r=await fetch(url+'/estimate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});assert.equal(r.status,400);const d=await r.json();assert(!d.lines);}
 const r=await fetch(url+'/estimate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...base,modelVersion:'ig-hybrid-v1',variantId:'conventional'})});assert.equal(r.status,200);assert.equal((await r.json()).financialIdentity.variantId,'conventional');
});

test('unchanged accepted input bytes: data/simulation/ig-model.portable.json',()=>assert.equal(crypto.createHash('sha256').update(fs.readFileSync(require('node:path').join(__dirname,'..','data/simulation/ig-model.portable.json'))).digest('hex'),'671f6cf360ec1bd5b6414b5459d16e986b378048bfd30f38a3017d3d503f4474'));

test('unchanged accepted input bytes: data/simulation/award-fixtures.js',()=>assert.equal(crypto.createHash('sha256').update(fs.readFileSync(require('node:path').join(__dirname,'..','data/simulation/award-fixtures.js'))).digest('hex'),'09f03dd568c66454d9376e424e266d129cf6abafbdf704465d6666361eec1bc9'));


test('programme operation restrictions are enforced by the service, not only by UI controls',async()=>{
 const f=fictional();f.entry.operations=['courses'];const limited=createFinancialService({resolveModel:createProgrammeRegistry([f.entry]).resolve});
 const request={mode:'simulation',action:'estimate',programmeId:f.model.programme.id,variantId:'test',studentCategory:'Malaysian',scope:'courses',courseCodes:['TESTA']};
 assert.equal((await limited(request)).totals.tuition,'400.00');assert.equal((await limited(request)).timeline.reason,'operation_not_supported');
 for(const patch of [{scope:'programme',courseCodes:undefined},{transfers:[{courseCode:'TESTA',approved:true,approvedCredits:1}]},{scholarships:{facts,awardIds:['test-only-award']}},{action:'scholarship_match',facts}])await assert.rejects(()=>limited({...request,...patch}),/Operation unavailable/);
});
