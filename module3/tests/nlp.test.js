'use strict';
const { browserFile } = require('../config/frontend-assets');
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{once}=require('node:events');
const trainer=require('../scripts/train-nlp');
const root=path.join(__dirname,'..');
function esm(name,cache=new Map()){
  if(cache.has(name))return cache.get(name);let code=fs.readFileSync(browserFile(name),'utf8');
  code=code.replace(/from '(\.\/[^']+\.js)'/g,(_m,ref)=>'from '+JSON.stringify(esm(ref.slice(2),cache)));
  const result='data:text/javascript;base64,'+Buffer.from(code).toString('base64');cache.set(name,result);return result;
}
let core,runtime,model,provider,server,base;
before(async()=>{core=await import(esm('nlp-core.js'));runtime=await import(esm('nlp-runtime.js'));model=(await import(esm('nlp-model.js'))).default;provider=(await import(esm('admission-provider.js'))).createAdmissionProvider;const {createApp}=require('../backend/app'),{createFixtureReader}=require('./fixtures/information');server=createApp({officialReader:createFixtureReader()}).listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;});
after(()=>new Promise(resolve=>server.close(resolve)));
test('360 synthetic training inquiries and separate family-disjoint validation/test sets',()=>{
  const d=trainer.read();trainer.validate(d);assert.equal(d.train.length,360);assert.equal(d.validation.length,84);assert.equal(d.test.length,120);
  const broken=structuredClone(d);broken.test[0].family=broken.train[0].family;assert.throws(()=>trainer.validate(broken),/family crosses splits/);
  broken.test[0]=structuredClone(broken.train[0]);assert.throws(()=>trainer.validate(broken),/Duplicate inquiry/);
});
test('training and validation-only threshold selection reproduce the checked-in artifact',async()=>{
  const d=trainer.read(),a=await trainer.train(d),b=await trainer.train(d);assert.equal(trainer.serialize(a.model),trainer.serialize(b.model));assert.equal(trainer.serialize(a.model),fs.readFileSync(browserFile('nlp-model.js'),'utf8'));
  const changed=structuredClone(d);changed.test[0].text='qzxheldoutvocabulary zzztestonly';const c=await trainer.train(changed);assert.deepEqual(c.model,a.model);assert.equal(a.model.vocabulary.qzxheldoutvocabulary,undefined);
});
test('serialized model has finite smoothed log weights and normalized rankings',()=>{
  assert(model.labels.length===11);assert(model.logLikelihood.every(row=>row.length===model.idf.length&&row.every(Number.isFinite)));
  const r=core.rank('What will I pay after a scholarship?',model);assert(Math.abs(r.ranking.reduce((s,x)=>s+x.score,0)-1)<1e-12);assert.equal(r.ranking[0].intent,'net');
});
test('normalization, repeated terms, empty input and prototype-looking unknown tokens remain safe',()=>{
  assert.equal(core.normalize('SCHOLARSHIPS, fees & Programme!'),'scholarship fee program');
  for(const text of ['', '???','qzxvplm', 'constructor prototype']){const r=runtime.classifyIntent(text);assert.equal(r.accepted,false);assert(!r.ranking.some(x=>!Number.isFinite(x.score)));}
  assert(core.rank('tuition tuition tuition fee',model).ranking.every(x=>Number.isFinite(x.logScore)));
});
test('representative free-text inference covers each supported intent without producing financial amounts',()=>{
  const examples={'module3_ask_tuition':'Give me the published program cost',fees_courses:'Price these individual subjects for me',fees_trimester:'Budget for one modelled semester',advanced:'How do course exemptions affect fees?',module3_find_scholarship:'I would like a scholarship directory',match:'Do I qualify for the merit award?',deadlines:'When is the scholarship deadline?',net:'Calculate my net tuition cost',module3_ask_funding:'Tell me about study loans',sources:'Show source transparency details'};
  for(const [intent,text] of Object.entries(examples)){assert.equal(runtime.classifyIntent(text).intent,intent,text);assert.equal(runtime.interpretHybrid(text).inquiry!==undefined,true,text);}
  assert.doesNotMatch(JSON.stringify(runtime.classifyIntent('net fees')),/amount|tuitionRate|cashRequired/);
});
test('ambiguity probes and unrelated admissions queries are rejected by independent domain guards',()=>{
  for(const text of trainer.read().ambiguous)assert.equal(runtime.interpretHybrid(text).nlp.path,'rejected',text);
  for(const text of ['What is the visa deadline?','Am I eligible for dentistry entry requirements?','What are the library late fees?'])assert.equal(runtime.interpretHybrid(text).nlp.path,'rejected',text);
});
test('statistical labels cannot grant consent or replace deterministic commands and slot correction',()=>{
  const classifier=()=>({accepted:true,intent:'accept',ranking:[{score:1}],margin:1});assert.equal(runtime.interpretHybrid('Some unrelated phrase',{classifier}).command,undefined);
  assert.equal(runtime.interpretHybrid('withdraw consent',{classifier}).command,'withdraw');
  assert.equal(runtime.interpretHybrid('international',{classifier}).entities.studentCategory,'international');
  const unknown=()=>({accepted:false,reason:'unknown_vocabulary',ranking:[]});
  assert.deepEqual(runtime.interpretHybrid('How much is UCCA3053 on its own?',{classifier:unknown}).entities.courseCodes,['UCCA3053']);
  assert.equal(runtime.interpretHybrid('term 3',{classifier:unknown}).entities.term,3);
  const p=runtime.interpretHybrid('Foundation CGPA 3.75 and UCCA3053 trimester 2');assert.equal(p.facts.cgpa,'3.75');assert.deepEqual(p.entities.courseCodes,['UCCA3053']);assert.equal(p.entities.term,2);
});
test('unsupported programme and context correction never substitute ISE or reuse stale consent',async t=>{
  const original=globalThis.fetch;t.mock.method(globalThis,'fetch',(url,options)=>original(new URL(url,base),options));const p=provider();
  assert.match(JSON.stringify(await p.sendText('Official fees for medicine')),/not.*substituted|not resolved|not substituted/i);assert.equal(p.snapshot().consent,false);
  await p.sendText('Official Software Engineering Malaysian fees');assert.equal(p.snapshot().context.programmeId,'utar-se-sungai-long');await p.sendText('international');assert.equal(p.snapshot().context.studentCategory,'international');assert.equal(p.snapshot().consent,false);
});
test('NLP-enabled flow requires a current explicit offer and clears it after an unrelated affirmation',async t=>{
  const original=globalThis.fetch;t.mock.method(globalThis,'fetch',(url,options)=>original(new URL(url,base),options));const p=provider();
  await p.sendText('ISE Malaysian full program tuition fees');await p.sendText('yes I like the weather');assert.equal(p.snapshot().consent,false);await p.sendText('yes');assert.equal(p.snapshot().consent,false);
  await p.sendText('ISE Malaysian full program tuition fees');const offered=await p.act({type:'planCosts'});const accept=offered.messages.flatMap(m=>m.actions||[]).find(a=>a.type==='informationAccept');assert(accept);let result=await p.act(accept);const config=result.messages.find(m=>m.type==='financialConfig');assert(config,'Estimate study costs opens the accepted inline configuration journey');assert(!result.messages.some(m=>m.type==='estimate'));result=await p.act({type:'financialConfig',configId:config.configId,configuration:{scope:'programme',includePeriodCharges:true,includeDeposit:true,includeTax:false}});assert(result.messages.some(m=>m.type==='estimate'));assert.equal(p.snapshot().consent,true);
  await p.sendText('withdraw simulation');assert.equal(p.snapshot().consent,false);assert.equal(p.snapshot().officialContext.programmeId,'utar-ise-kampar');
});
test('NLP model is an allowlisted static asset; training data and offline tooling stay private to source checkout',async()=>{
  assert.equal((await fetch(base+'/module3/assets/nlp-model.js')).status,200);
  for(const url of ['/module3/nlp/inquiries.json','/module3/scripts/train-nlp.js','/module3/assets/train-nlp.js'])assert.equal((await fetch(base+url)).status,404);
});
test('named official scholarships resolve only against already published discovery results',async t=>{
  const original=globalThis.fetch;t.mock.method(globalThis,'fetch',(url,options)=>original(new URL(url,base),options));const p=provider();
  await p.sendText('Official Computer Science Malaysian scholarships');
  const result=await p.sendText('Engineering fixture Closed award');const records=result.messages.filter(m=>m.type==='official').flatMap(m=>m.data.records||[]);
  assert.equal(records.length,1);assert.equal(records[0].id,'fixture-closed');assert.equal(records[0].data.availability,'closed');assert.equal(p.snapshot().consent,false);
  assert.match(JSON.stringify(await p.sendText('scholarship named Unknown Unicorn Award')),/not been resolved/);assert.equal(p.snapshot().unresolvedEntities.scholarshipName,'Unknown Unicorn Award');
});
