'use strict';
const { browserFile } = require('../config/frontend-assets');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs');
const path=require('node:path');
const {createApp}=require('../backend/app');
const {createInformationService,validatePayload}=require('../backend/official/information');
const {createOfficialRepository}=require('../backend/official/repository');
const {createFixtureReader,informationFixtures}=require('./fixtures/information');
let server,base;
before(async()=>{server=createApp({officialReader:createFixtureReader()}).listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;});
after(()=>new Promise(resolve=>server.close(resolve)));
const get=async(pathname)=>{const r=await fetch(base+'/api/module3'+pathname);return {status:r.status,data:await r.json()};};
const endpoint=(kind,query='')=>'/information/'+kind+'?mode=official'+query;
test('approved fixture pipeline returns only public version-specific fields and explicit fixture labels',async()=>{
  const {data}=await get(endpoint('programme-fees','&programmeId=utar-se-sungai-long&studentCategory=Malaysian'));
  assert.equal(data.status,'available');assert.equal(data.classification,'engineering_test_fixture');assert.equal(data.records.length,1);assert.equal(data.records[0].data.amount,'15000.01');
  const s=JSON.stringify(data);assert.doesNotMatch(s,/fixture-independent-role|contributorIds|reviewerId|database\/(?:local|evidence|staging)|source_snapshots|DB_PASSWORD/);
  assert(data.records[0].sources[0].checkedAt);assert(data.records[0].publication.versionId===undefined);assert(data.records[0].versionId);
});
test('default official reader does not load fixtures or private candidates',async()=>{const run=createInformationService();assert.equal((await run('programme',{})).status,'unavailable');});
test('programme, category and study variant filters cannot leak another scope',async()=>{
  for(const [filter,amount] of [['&programmeId=utar-ise-kampar&studentCategory=Malaysian&studyVariant=part_time','14000.04'],['&programmeId=utar-cs-kampar&studentCategory=international','22000.03']]){
    const {data}=await get(endpoint('programme-fees',filter));assert.equal(data.records.length,1);assert.equal(data.records[0].data.amount,amount);
  }
  assert.equal((await get(endpoint('programme-fees','&programmeId=unrecognized'))).data.status,'unavailable');
});
test('unknown intake is disclosed, never treated as a selected genuine intake',async()=>{
  const generic=(await get(endpoint('programme-fees','&programmeId=utar-ise-kampar'))).data;assert.equal(generic.records[0].scope.intakeStatus,'unknown');
  assert.equal((await get(endpoint('programme-fees','&programmeId=utar-ise-kampar&intakeId=fixture-2026-june'))).data.status,'unavailable');
  assert.equal((await get(endpoint('programme-fees','&programmeId=utar-cs-kampar&intakeId=fixture-2026-june'))).data.status,'available');
});
test('grouped amounts remain ranges with membership and no individual assignment',async()=>{
  const {data}=await get(endpoint('fee-groups','&programmeId=utar-se-sungai-long&studentCategory=international'));
  assert.equal(data.records.length,1);assert.equal(data.records[0].data.amount,undefined);assert.deepEqual(data.records[0].data.totalFees,{minimum:'20100.00',maximum:'21200.00'});assert.equal(data.records[0].data.programmeIds.length,3);
});
test('scholarships preserve closed status and unknown benefits without matching',async()=>{
  const {data}=await get(endpoint('scholarships','&programmeId=utar-cs-kampar&studentCategory=Malaysian'));
  assert.equal(data.records.length,2);assert.equal(data.records.find(r=>r.id==='fixture-merit').data.benefit,null);assert.equal(data.records.find(r=>r.id==='fixture-closed').data.availability,'closed');assert.equal(data.matches,undefined);
});
test('assistance separates loan and withdrawal with no reduction or guaranteed amount',async()=>{
  const {data}=await get(endpoint('financial-assistance','&programmeId=utar-ise-kampar&studentCategory=international'));
  assert.deepEqual(data.records.map(r=>r.data.routeType),['loan','savings_withdrawal']);assert.equal(data.discount,undefined);
});
for(const [label,change] of [
  ['private candidate',r=>r.classification='official_observation'],['withdrawn',r=>r.publication.status='inactive'],['unapproved',r=>r.publication.decision='rejected'],
  ['self review',r=>r.publication.reviewerId=r.publication.authorId],['contributor review',r=>r.publication.contributorIds.push(r.publication.reviewerId)],
  ['stale URL check',r=>r.evidence[0].checkedAt='2000-01-01T00:00:00Z'],['stale factual review',r=>r.evidence[0].reviewedAt='2000-01-01T00:00:00Z'],
  ['expired factual review',r=>r.evidence[0].validUntil='2000-01-01T00:00:00Z'],['disabled freshness',r=>r.evidence[0].freshnessEnabled=false],
  ['inaccessible source',r=>r.evidence[0].accessible=false],['unapproved source',r=>r.evidence[0].approved=false],['unsafe source',r=>r.evidence[0].url='javascript:alert(1)'],
  ['future publication',r=>r.publication.from='2099-01-01'],['expired visibility',r=>r.publication.to='2000-01-01'],['private payload',r=>r.payload.privatePath='secret'],
  ['publication before independent review',r=>r.publication.publishedAt='2000-01-01T00:00:00Z'],
  ['malformed money',r=>r.payload.amount=12000],['missing provenance',r=>r.evidence=[]]
])test('withholds '+label,async()=>{
  const row=informationFixtures().find(r=>r.kind==='indicative_fee');change(row);
  const run=createInformationService(createFixtureReader({records:[row]}));assert.equal((await run('indicative_fee',{})).status,'unavailable');
});
test('fixture path cannot activate against a database or a normal repository',async()=>{
  assert.throws(()=>createFixtureReader({database:'utar_module3_dev'}),/cannot target a database/);
  const run=createInformationService({readPublishedInformation:async()=>informationFixtures()});assert.equal((await run('programme',{})).status,'unavailable');
});
test('new API rejects implicit mode, arrays, actor/preview fields and SQL-like selectors',async()=>{
  for(const q of ['','?mode=simulation','?mode=official&preview=true','?mode=official&actorId=1','?mode=official&programmeId[]=x','?mode=official&programmeId=x%27%20OR%201=1'])assert.equal((await get('/information/programmes'+q)).status,400,q);
});
test('private resources and fixture modules are not served',async()=>{
  for(const q of ['/module3/tests/fixtures/information.js','/module3/assets/information.js','/module3/database/staging/m3-5a-2/coverage.json'])assert.equal((await fetch(base+q)).status,404);
});
test('official calculations and matching remain unavailable even with published informational fixtures',async()=>{
  for(const [route,body] of [['estimate',{mode:'official',studentCategory:'Malaysian',scope:'programme'}],['scholarships/match',{mode:'official',facts:{studentCategory:'Malaysian'}}]]){
    const r=await fetch(base+'/api/module3/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal((await r.json()).status,'unavailable');
  }
});
test('repository queries published views only, with parameterized filters',async()=>{
  let sql,values;const repo=createOfficialRepository({execute:async(s,v)=>{sql=s;values=v;return [[]];}});
  await repo.readPublishedInformation({kind:'indicative_fee',programmeId:'utar-se-sungai-long',studentCategory:'Malaysian',intakeId:'2026-june'});
  assert.match(sql,/FROM v_student_information v JOIN v_student_information_sources/);assert.doesNotMatch(sql,/official_observation|information_versions|source_snapshots/);assert(!sql.includes('utar-se-sungai-long'));assert.deepEqual(values,['indicative_fee','utar-se-sungai-long','Malaysian','2026-june']);
});
function esm(name,cache=new Map()){
  if(cache.has(name))return cache.get(name);
  const file=browserFile(name);let code=fs.readFileSync(file,'utf8');
  code=code.replace(/from '(\.\/[^']+\.js)'/g,(_m,ref)=>'from '+JSON.stringify(esm(ref.slice(2),cache)));
  const url='data:text/javascript;base64,'+Buffer.from(code).toString('base64');cache.set(name,url);return url;
}
test('admission provider supports multiple official programmes, sources and context',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const orig=globalThis.fetch;
  t.mock.method(globalThis,'fetch',(u,o)=>orig(new URL(u,base),o));const p=createAdmissionProvider();
  let result=await p.sendText('Official software engineering fees');assert.match(JSON.stringify(result),/Malaysian or international/);
  result=await p.sendText('Malaysian');assert.match(JSON.stringify(result),/15000.01/);assert.equal(p.snapshot().context.programmeId,'utar-se-sungai-long');assert.equal(p.snapshot().consent,false);
  assert.match(JSON.stringify(await p.sendText('show sources')),/Fictional engineering source/);
  result=await p.sendText('scholarships');assert.match(JSON.stringify(result),/fixture-closed/);assert.equal(p.snapshot().context.studentCategory,'Malaysian');
});
test('admission provider requires current explicit ISE consent and supports withdrawal',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const orig=globalThis.fetch;
  t.mock.method(globalThis,'fetch',(u,o)=>orig(new URL(u,base),o));const p=createAdmissionProvider();
  await p.sendText('ISE full programme tuition fees');let offered=await p.sendText('Malaysian');assert.equal(p.snapshot().consent,false);
  assert(!offered.messages.flatMap(m=>m.actions||[]).some(a=>a.type==='informationAccept'));
  offered=await p.act({type:'planCosts'});
  const accept=offered.messages.flatMap(m=>m.actions||[]).find(a=>a.type==='informationAccept');assert(accept);
  let result=await p.act(accept);const config=result.messages.find(m=>m.type==='financialConfig');assert(config,'Estimate study costs opens the accepted inline configuration journey');assert(!result.messages.some(m=>m.type==='estimate'));result=await p.act({type:'financialConfig',configId:config.configId,configuration:{scope:'programme',includePeriodCharges:true,includeDeposit:true,includeTax:false}});assert(result.messages.some(m=>m.type==='estimate'));assert.equal(p.snapshot().consent,true);
  await p.act({type:'withdraw'});assert.equal(p.snapshot().consent,false);assert.match(JSON.stringify(await p.sendText('yes')),/no current simulation offer/);
});
test('genuine intake is separate from simulation cohort and unknown applicability is withheld',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const orig=globalThis.fetch;t.mock.method(globalThis,'fetch',(u,o)=>orig(new URL(u,base),o));const p=createAdmissionProvider();
  const r=await p.sendText('Official ISE intake June 2026 fees');assert.match(JSON.stringify(r),/No approved mapping/);assert.equal(p.snapshot().consent,false);
});
test('non-ISE follow-up cannot silently enter the ISE trimester simulation',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const orig=globalThis.fetch;t.mock.method(globalThis,'fetch',(u,o)=>orig(new URL(u,base),o));const p=createAdmissionProvider();
  await p.sendText('Official software engineering Malaysian fees');
  const result=await p.sendText('trimester 1');assert.match(JSON.stringify(result),/only for ISE/);assert.equal(p.snapshot().context.programmeId,'utar-se-sungai-long');assert.equal(p.snapshot().consent,false);
});
test('programme ambiguity revokes an outstanding simulation offer',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const orig=globalThis.fetch;t.mock.method(globalThis,'fetch',(u,o)=>orig(new URL(u,base),o));const p=createAdmissionProvider();
  await p.sendText('Official ISE Malaysian fees');const offered=await p.act({type:'planCosts'});const accept=offered.messages.flatMap(m=>m.actions||[]).find(a=>a.type==='informationAccept');assert(accept);
  assert.match(JSON.stringify(await p.sendText('ISE or computer science fees')),/clarify/);
  assert.match(JSON.stringify(await p.act(accept)),/no current simulation offer/);assert.equal(p.snapshot().consent,false);
});
test('approved study variant and genuine intake follow-ups retain their distinct scope',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const orig=globalThis.fetch;t.mock.method(globalThis,'fetch',(u,o)=>orig(new URL(u,base),o));const p=createAdmissionProvider();
  await p.sendText('Official ISE Malaysian fees');assert.match(JSON.stringify(await p.sendText('part time')),/14000.04/);assert.equal(p.snapshot().officialContext.studyVariant,'part_time');
  await p.sendText('Official computer science international fees');const result=await p.sendText('June 2026');assert.match(JSON.stringify(result),/22000.03/);assert.equal(p.snapshot().officialContext.intakeId,'fixture-2026-june');assert.equal(p.snapshot().officialContext.studyVariant,undefined);assert.equal(p.snapshot().consent,false);
});
test('repository maps database strings and dates into a publishable public record',async()=>{
  const row=informationFixtures().find(r=>r.kind==='indicative_fee');const e=row.evidence[0],p=row.publication;
  const sqlRow={...row,programmeId:row.scope.programmeId,studentCategory:row.scope.studentCategory,studyVariant:row.scope.studyVariant,intakeStatus:row.scope.intakeStatus,intakeId:row.scope.intakeId,payload:JSON.stringify(row.payload),limitations:JSON.stringify(row.limitations),authorId:11,reviewerId:12,contributorIds:'[11]',reviewedAt:new Date(p.reviewedAt),publishedAt:new Date(p.publishedAt),visibleFrom:p.from,visibleTo:p.to,sourceId:e.sourceId,url:e.url,title:e.title,collectedAt:new Date(e.collectedAt),checkedAt:new Date(e.checkedAt),factualReviewedAt:new Date(e.reviewedAt),validUntil:new Date(e.validUntil),maxCheckAgeHours:e.maxCheckAgeHours,maxReviewAgeDays:e.maxReviewAgeDays};
  const repo=createOfficialRepository({execute:async()=>[[sqlRow]]});const result=await createInformationService(repo)('indicative_fee',{});
  assert.equal(result.status,'available');assert.equal(result.classification,'published_official_information');assert.equal(result.records[0].data.amount,row.payload.amount);assert.equal(result.records[0].publication.reviewedAt,p.reviewedAt);
});
test('new payload contract rejects invented rate fields and malformed ranges',()=>{
  assert.equal(validatePayload('indicative_fee',{title:'A',amount:'100.00',currency:'MYR',variationPercent:null,taxNote:null,perCredit:'1.00'}),false);
  assert.equal(validatePayload('fee_group',{title:'A',currency:'MYR',programmeIds:['a'],tuition:{minimum:'2.00',maximum:'1.00'}}),false);
});
test('migration preserves provenance, immutable versions and atomic independent publication',()=>{
  const sql=fs.readFileSync(path.join(__dirname,'../database/migrations/006_official_information.sql'),'utf8');
  const {statements}=require('../scripts/check-schema');assert(statements(sql).length>30);
  for(const gate of ['gp.enabled = TRUE',"fr.review_outcome = 'verified'",'NOT (fr.reviewer_id <=> ss.recorded_by)','information_contributors','source_url_checks newer','source_snapshots newer','fr.valid_until >= UTC_TIMESTAMP(6)','FROM information_records WHERE record_id=v_record FOR UPDATE','ROLLBACK; RESIGNAL;','COMMIT;','v_student_information_sources'])assert(sql.includes(gate),gate);
  assert(statements(sql).every(statement=>!/^\s*(?:GRANT|CREATE DATABASE|USE|UPDATE governance_policy|INSERT INTO (?:information_|official_sources))/i.test(statement)),'No top-level provisioning, activation or information seed statements');
});
