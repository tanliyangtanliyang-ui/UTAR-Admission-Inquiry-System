'use strict';
const { browserFile } = require('../config/frontend-assets');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{once}=require('node:events');
const {buildPlan,loadStage,canonical,hash,digest}=require('../scripts/information-candidates');
const {importCandidates}=require('../backend/official/import');
const {argumentsFor,deploy}=require('../scripts/deploy-information');
const v=value=>({value,status:'confirmed',evidence:[{sourceId:'fixture-source',locator:'FICTIONAL test text'}]});
function fixtureBundle(){
  const p={candidateId:'programme:mqafa14998:kampar',programmeSlug:'information-systems-engineering',currentProgrammeName:v('Fictional engineering programme'),nameAsPrinted:v('Fictional earlier name'),campus:v('Kampar'),faculty:v('Fictional faculty'),duration:v('Fictional duration'),credits:v(124),mqaReferenceCurrent:v(null),missingFields:['genuine intake']};
  const fee={candidateId:'fixture:fee',programmeCandidateId:p.candidateId,studentCategory:'Malaysian',studyVariant:'full_time',currency:'MYR',amount:v('123.45'),variationPercent:v(null),taxTreatment:v(null)};
  return {stage:'unused',moduleRoot:'unused',manifestHash:'a'.repeat(64),integrity:{candidateFiles:7,retainedArtifacts:0,frozenFiles:1},sources:[{sourceId:'fixture-source',originalURL:'https://authority.example.invalid/fixture',finalURL:'https://authority.example.invalid/fixture',sourceTitle:'FICTIONAL ENGINEERING EVIDENCE',authority:'Fictional authority',retrievedAt:'2026-01-01T00:00:00Z',accessibilityCheckedAt:'2026-01-01T00:00:01Z',httpStatus:200,accessible:true,artifact:'fixture-only',sha256:'b'.repeat(64),artifactOrigin:'fictional_engineering_fixture',limitations:[]}],coverage:{asOfDate:'2026-01-01',programmes:[p]},financial:{programmeIndicativeObservations:[fee],publishedInternationalGroups:[{candidateId:'fixture:group',cluster:'Fictional group',programmeCandidateIds:[p.candidateId],currency:'MYR',tuition:v({minimum:'100.00',maximum:'120.00'}),otherFees:v({minimum:'1.00',maximum:'1.00'}),totalFees:v({minimum:'102.00',maximum:'123.00'}),taxAsPrinted:'Fictional tax note'}],feeRuleCandidates:[{candidateId:'fixture:component',fields:{amount:v('1.00')},classification:['incomplete_observation']}],conflicts:[]},scholarships:{awards:[{candidateId:'fixture:award',fields:{officialName:v('Fictional award'),sponsor:v('Fictional sponsor'),eligibilityConditions:v(['Incomplete condition']),benefits:v(null),historicalAvailability:v('closed')}}]},assistance:{routes:[{candidateId:'fixture:loan',officialName:'Fictional loan',routeType:'loan',proposedStudentFacingClaim:'Fictional provider decides all conditions.',conditions:[],evidence:[{sourceId:'fixture-source',locator:'Fictional funding reference'}]}]}};
}
test('candidate mapping is deterministic, typed, private and separate from executable rules',()=>{
  const b=fixtureBundle(),a=buildPlan(b),again=buildPlan(structuredClone(b));assert.equal(a.sha256,again.sha256);assert.equal(a.summary.informationDrafts,5);assert.equal(a.summary.privateComponents,1);assert.equal(a.summary.unscopedDrafts,2);
  assert(a.plan.records.every(r=>r.state==='draft'&&r.scopes.every(s=>s.intakeId===null&&s.intakeStatus==='unknown')));assert.equal(a.plan.publicationAuthorized,false);assert.equal(a.plan.officialCalculationsEnabled,false);assert.equal(a.plan.programmes[0].key,'utar-ise-kampar');assert.equal(a.plan.programmes[0].activeOnInsert,false);
  assert.equal(a.plan.records.find(r=>r.kind==='scholarship_information').payload.benefit,null);assert.equal(a.plan.records.find(r=>r.kind==='financial_assistance').payload.routeType,'loan');assert.equal(a.plan.records.find(r=>r.kind==='fee_group').payload.amount,undefined);
});
test('missing, conflicting and unresolved evidence is held rather than invented',()=>{
  const b=fixtureBundle();b.financial.programmeIndicativeObservations[0].amount.status='conflicting';b.financial.feeRuleCandidates[0].fields.amount.evidence[0].sourceId='missing-source';const out=buildPlan(b);assert.equal(out.summary.held,2);assert(!out.plan.records.some(r=>r.kind==='indicative_fee'));assert.equal(out.summary.privateComponents,0);assert(out.plan.held.some(r=>r.reason==='unresolved_source_references'));
});
test('offline private loader rejects altered files, external artifacts and redirected baselines',t=>{
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'m3-candidate-fixture-'));t.after(()=>fs.rmSync(temporary,{recursive:true,force:true}));const root=path.join(temporary,'module3'),stage=path.join(root,'database/staging/m3-5a-2/2026-01-01');fs.mkdirSync(stage,{recursive:true});const proof=path.join(root,'database/evidence/proof.txt');fs.mkdirSync(path.dirname(proof),{recursive:true});fs.writeFileSync(proof,'FICTIONAL ENGINEERING TEST EVIDENCE');
  const b=fixtureBundle();b.sources[0].artifact=proof;b.sources[0].sha256=digest(fs.readFileSync(proof));const data={'coverage.json':b.coverage,'financial-candidates.json':b.financial,'scholarship-candidates.json':b.scholarships,'assistance-candidates.json':b.assistance,'sources.json':{sources:b.sources},'review-packets.json':{packets:[]},'preservation-baseline.json':{files:{'database/evidence/proof.txt':b.sources[0].sha256}}};
  const candidateDataFiles=[];for(const [name,body]of Object.entries(data)){const bytes=Buffer.from(JSON.stringify(body));fs.writeFileSync(path.join(stage,name),bytes);candidateDataFiles.push({file:name,sha256:digest(bytes)});}const manifest={phase:'M3-5A-2',selectedOption:'C',privateStagingPath:stage,candidateDataFiles,retainedArtifacts:[]};fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(manifest));assert.equal(loadStage(stage).sources.length,1);
  fs.appendFileSync(path.join(stage,'coverage.json'),' ');assert.throws(()=>loadStage(stage),/hash mismatch/);fs.writeFileSync(path.join(stage,'coverage.json'),JSON.stringify(data['coverage.json']));manifest.privateStagingPath=temporary;fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(manifest));assert.throws(()=>loadStage(stage),/relocated/);
});
function memoryConnection(){
  const tables={},calls=[];let next=1,saved=null;const primary={official_sources:'source_id',source_snapshots:'snapshot_id',source_url_checks:'check_id',campuses:'campus_id',programmes:'programme_id',programme_offerings:'offering_id',student_categories:'category_id',information_records:'record_id',information_versions:'version_id',official_observation_versions:'observation_version_id'};
  const conn={tables,calls,fail:null,async beginTransaction(){saved=structuredClone(tables);calls.push('BEGIN');},async commit(){saved=null;calls.push('COMMIT');},async rollback(){for(const k of Object.keys(tables))delete tables[k];Object.assign(tables,saved||{});calls.push('ROLLBACK');},async execute(sql,args=[]){calls.push(sql);if(conn.fail&&sql.includes(conn.fail))throw new Error('injected failure');if(sql.includes('GET_LOCK'))return [[{acquired:1}]];if(sql.includes('RELEASE_LOCK'))return [[{released:1}]];if(sql.includes('FROM admin_users'))return [[{admin_id:'1'}]];
    const insert=sql.match(/^INSERT INTO (\w+) \(([^)]+)\) VALUES \((.+)\)$/);if(insert){const [,table,columns,values]=insert,names=columns.split(',').map(s=>s.trim().replaceAll('`','')),tokens=values.match(/\?|NULL|TRUE|FALSE|'[^']*'|\d+/g);assert.equal(tokens.length,names.length,'Test-double SQL arity');let i=0;const row=Object.fromEntries(names.map((name,k)=>[name,tokens[k]==='?'?args[i++]:tokens[k]==='NULL'?null:tokens[k]==='FALSE'?0:tokens[k]==='TRUE'?1:tokens[k].startsWith("'")?tokens[k].slice(1,-1):Number(tokens[k])]));const id=String(next++);if(primary[table])row[primary[table]]=id;(tables[table]??=[]).push(row);return [{insertId:id}];}
    const select=sql.match(/FROM (\w+)(?: WHERE (.*?))?(?: FOR UPDATE| ORDER BY .*|$)/);if(select){const table=select[1];let rows=tables[table]||[];if(table==='student_categories')return [rows];let i=0;for(const clause of (select[2]||'').split(' AND ')){const match=clause.match(/^(\w+)=(\?|\d+)$/);if(match){const wanted=match[2]==='?'?args[i++]:Number(match[2]);rows=rows.filter(r=>String(r[match[1]])===String(wanted));}}return [structuredClone(rows)];}throw new Error('Unexpected SQL in memory test adapter: '+sql);
  }};return conn;
}
const actor={actorId:'1',subject:'windows:S-1-5-21-999'}; // Fictional test subject; no database identity is provisioned.
test('transactional import uses parameterized private DML, keeps scopes inactive and is idempotent',async()=>{
  const prepared=buildPlan(fixtureBundle()),conn=memoryConnection();const first=await importCandidates(conn,prepared.plan,{...actor,approvedHash:prepared.sha256});assert.equal(first.inserted.drafts,5);assert.equal(first.inserted.components,1);assert.equal(first.publicationOperations,0);assert(conn.tables.programmes.every(p=>p.active===0));assert(conn.tables.programme_offerings.every(p=>p.active===0));assert(conn.tables.information_versions.every(v=>v.state==='draft'));assert(conn.tables.source_snapshots.every(s=>s.collected_by===null&&s.recorded_by==='1'));
  for(const version of conn.tables.information_versions)version.publication_from=new Date(version.publication_from+'T00:00:00Z');
  const second=await importCandidates(conn,prepared.plan,{...actor,approvedHash:prepared.sha256});assert.equal(second.inserted.drafts,0);assert.equal(second.inserted.sources,0);assert.equal(second.inserted.components,0);assert.equal(second.inserted.reused,6);
  assert(!conn.calls.some(sql=>/^\s*(?:UPDATE|DELETE|GRANT|CREATE|CALL)\b/.test(sql)));assert(!conn.calls.some(sql=>/INSERT INTO (?:factual_reviews|information_reviews|information_publications|record_publications|fee_schedule_versions|scholarship_versions)/.test(sql)));
});
test('failure rolls back the whole private import and releases its named lock',async()=>{
  const prepared=buildPlan(fixtureBundle()),conn=memoryConnection();conn.fail='INSERT INTO information_evidence';await assert.rejects(importCandidates(conn,prepared.plan,{...actor,approvedHash:prepared.sha256}),/injected failure/);assert.deepEqual(conn.tables,{});assert(conn.calls.includes('ROLLBACK'));assert(conn.calls.at(-1).includes('RELEASE_LOCK'));
});
test('rerun detects partial child corruption instead of overwriting or repairing it',async()=>{
  const prepared=buildPlan(fixtureBundle()),conn=memoryConnection();await importCandidates(conn,prepared.plan,{...actor,approvedHash:prepared.sha256});conn.tables.information_evidence.pop();await assert.rejects(importCandidates(conn,prepared.plan,{...actor,approvedHash:prepared.sha256}),/evidence set differs/);assert(conn.calls.includes('ROLLBACK'));
});
test('wrong authorization hash or target is rejected before any connection',async()=>{
  const prepared=buildPlan(fixtureBundle());await assert.rejects(importCandidates({},prepared.plan,{...actor,approvedHash:'0'.repeat(64)}),/approved bytes/);await assert.rejects(deploy({'--plan-sha256':'0'.repeat(64)},prepared,{}),/Plan hash mismatch/);
  assert.throws(()=>argumentsFor(['--execute','--stage','private','--private-root','private','--target','utar_module3_test','--actor','1','--plan-sha256','a'.repeat(64),'--migration-sha256','b'.repeat(64)]),/identified development/);assert.throws(()=>argumentsFor(['--execute','--plan','--stage','private']),/exactly one/);
});
test('protected reader launcher needs explicit read-only scope and never initializes a database',()=>{
  const {parse}=require('../scripts/serve-information');assert.throws(()=>parse(['--private-root','private']),/authorization/);assert.throws(()=>parse(['--authorized-read-only','--private-root','private','--port','3307','--host','0.0.0.0']),/Unsupported/);assert.equal(parse(['--authorized-read-only','--private-root','private']).port,3103);
  const source=fs.readFileSync(path.join(__dirname,'../scripts/serve-information.js'),'utf8');assert(source.includes('createOfficialRepository(pool)'));assert(!source.includes('createFixtureReader'));assert(!/\b(?:runSql|importCandidates|createAdminRepository)\(/.test(source));
});
test('reader grant validation excludes routine, column, role and delegation bypasses',()=>{
  const {restrictedReaderGrant:allowed}=require('../scripts/deploy-information');
  assert(allowed('GRANT USAGE ON *.* TO `m3_dev_reader`@`127.0.0.1`'));assert(allowed('GRANT SELECT ON `utar_module3_dev`.`v_student_information` TO `m3_dev_reader`@`127.0.0.1`'));
  for(const sql of ['GRANT EXECUTE ON PROCEDURE `utar_module3_dev`.`sp_transition_information` TO `m3_dev_reader`@`127.0.0.1`','GRANT SELECT (`payload`) ON `utar_module3_dev`.`information_versions` TO `m3_dev_reader`@`127.0.0.1`','GRANT SELECT ON `utar_module3_dev`.`v_student_information` TO `m3_dev_reader`@`127.0.0.1` WITH GRANT OPTION','GRANT `publisher`@`%` TO `m3_dev_reader`@`127.0.0.1`'])assert.equal(allowed(sql),false);
});
function esm(name,cache=new Map()){if(cache.has(name))return cache.get(name);let code=fs.readFileSync(browserFile(name),'utf8');code=code.replace(/from '(\.\/[^']+\.js)'/g,(_m,ref)=>'from '+JSON.stringify(esm(ref.slice(2),cache)));const result='data:text/javascript;base64,'+Buffer.from(code).toString('base64');cache.set(name,result);return result;}
test('course-name lookup exactly reuses all 45 portable model identities without any prices',async()=>{
  const {resolveProgramme}=require('../backend/finance/programme-registry');const courseIdentities=Object.values(resolveProgramme().model.courses).map(c=>[c.code,c.name]),model=require('../data/simulation/ig-model.portable.json');assert.equal(courseIdentities.length,45);assert.deepEqual(courseIdentities,Object.entries(model.courses).map(([code,c])=>[code,c.name]));assert(courseIdentities.every(r=>r.length===2));
});
test('Knowledge Management inquiry requires consent and computes through the existing API',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const {createApp}=require('../backend/app');const server=createApp().listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));const base='http://127.0.0.1:'+server.address().port,original=globalThis.fetch,calls=[];t.mock.method(globalThis,'fetch',(url,options)=>{calls.push({url,body:options?.body&&JSON.parse(options.body)});return original(new URL(url,base),options);});const p=createAdmissionProvider();
  const offered=await p.sendText('How much does Knowledge Management cost for ISE Malaysian students?');assert.equal(p.snapshot().consent,false);assert(!calls.some(c=>c.body?.mode==='simulation'));assert.match(JSON.stringify(offered),/simulation/);
  const result=await p.sendText('yes');assert(result.messages.some(m=>m.type==='estimate'));const request=calls.find(c=>c.url.endsWith('/estimate'));assert.deepEqual(request.body.courseCodes,['UCCA3053']);assert.equal(request.body.mode,'simulation');assert.match(JSON.stringify(result),/1373.23/);await p.sendText('withdraw simulation');assert.equal(p.snapshot().consent,false);
  await p.sendText('Official Software Engineering Malaysian fees');assert.match(JSON.stringify(await p.sendText('Knowledge Management fees')),/only for ISE/);assert.equal(p.snapshot().context.programmeId,'utar-se-sungai-long');
});
test('switching from official Computer Science to a named ISE course retains the supplied category',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const {createApp}=require('../backend/app'),{createFixtureReader}=require('./fixtures/information');const server=createApp({officialReader:createFixtureReader()}).listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));const base='http://127.0.0.1:'+server.address().port,original=globalThis.fetch;t.mock.method(globalThis,'fetch',(url,options)=>original(new URL(url,base),options));const p=createAdmissionProvider();
  await p.sendText('Official Computer Science international fees');const offered=await p.sendText('How much does Knowledge Management cost for ISE students?');assert.equal(p.snapshot().context.programmeId,'utar-ise-kampar');assert.equal(p.snapshot().context.studentCategory,'international');assert.equal(p.snapshot().consent,false);assert.doesNotMatch(JSON.stringify(offered),/Are you a Malaysian or international/);
  const result=await p.sendText('yes');assert(result.messages.some(m=>m.type==='estimate'));assert.match(JSON.stringify(result),/1635.73/);
});
test('provenance and assistance inquiries leave calculation routing for their correct public resources',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const {createApp}=require('../backend/app'),{createFixtureReader}=require('./fixtures/information');const server=createApp({officialReader:createFixtureReader()}).listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));const base='http://127.0.0.1:'+server.address().port,original=globalThis.fetch,calls=[];t.mock.method(globalThis,'fetch',(url,options)=>{calls.push(url);return original(new URL(url,base),options);});const p=createAdmissionProvider();
  await p.sendText('ISE Malaysian trimester 1 fees');await p.sendText('yes');const before=calls.filter(x=>x.endsWith('/estimate')).length;
  const sources=await p.sendText('Where did this financial information come from?');assert(sources.messages.some(m=>m.type==='sources'));assert.equal(calls.filter(x=>x.endsWith('/estimate')).length,before);
  const assistance=await p.sendText('What financial assistance is available?');assert(assistance.messages.some(m=>m.type==='official'&&m.resource==='information/financial-assistance'&&m.data.status==='available'));assert.match(JSON.stringify(assistance),/savings_withdrawal/);assert.equal(p.snapshot().consent,false);assert.equal(calls.filter(x=>x.endsWith('/estimate')).length,before);
});
test('a course containing Software Engineering does not become the Software Engineering programme',async t=>{
  const {createAdmissionProvider}=await import(esm('admission-provider.js'));const {createApp}=require('../backend/app');const server=createApp().listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));const base='http://127.0.0.1:'+server.address().port,original=globalThis.fetch;t.mock.method(globalThis,'fetch',(url,options)=>original(new URL(url,base),options));const p=createAdmissionProvider();
  await p.sendText('ISE Malaysian Software Engineering Principles course fees');assert.equal(p.snapshot().context.programmeId,'utar-ise-kampar');const result=await p.sendText('yes');assert(result.messages.some(m=>m.type==='estimate'));assert.match(JSON.stringify(result),/UCCD2213/);
});
const compatibility=require('../scripts/source-compatibility');
function compatibilityFixture(){
  const bundle=fixtureBundle(),s=bundle.sources[0];s.originalURL=s.finalURL='https://study.utar.edu.my/fictional-test-only';s.authority='Universiti Tunku Abdul Rahman';const original=buildPlan(bundle).plan;
  const source={source_id:'40',source_url:s.originalURL,authority_name:'Universiti Tunku Abdul Rahman (UTAR)',source_status:'pending_review',collected_by:null,recorded_by:'1',collection_method:'automated_http',provenance_ref:'sha256:'+'c'.repeat(64)+':source:'+hash(s.originalURL),recorded_at:'2026-01-01 00:01:00.123456',approved_at:null,approved_by:null};
  const snapshot={snapshot_id:'41',source_id:'40',source_title:'Fictional legacy snapshot label',content_sha256:s.sha256,collected_at:'2026-01-01 00:00:00.000000',recorded_at:'2026-01-01 00:01:00.123456',collection_method:'automated_http',collected_by:null,recorded_by:'1',provenance_ref:'sha256:'+'c'.repeat(64)+':snapshot:fictional',evidence_locator:'Fictional retained test artifact'};
  return {original,source,snapshot,db:{serverUuid:'00000000-0000-4000-8000-000000000000',sources:[source],snapshots:[snapshot],checks:[]}};
}
test('authority equivalence uses exact names and approved publisher domains, never fuzzy matching',()=>{
  const equivalent=compatibility.authorityEquivalent;assert(equivalent('https://study.utar.edu.my/test','Universiti Tunku Abdul Rahman','UTAR'));assert(equivalent('https://www2.mqa.gov.my/mqr/test','Malaysian Qualifications Agency','Malaysian Qualifications Agency (MQR)'));
  for(const [url,candidate,existing]of [['https://utar.edu.my.evil.invalid/test','Universiti Tunku Abdul Rahman','UTAR'],['https://study.utar.edu.my/test','Universiti Tunku Abdul Rahman','UTAR Foundation'],['https://other.example.invalid/test','Universiti Tunku Abdul Rahman','UTAR'],['https://study.utar.edu.my/test','Different university','UTAR']])assert.equal(equivalent(url,candidate,existing),false);
});
test('v2 changes only an additive compatibility block; financial facts, permissions and original names remain identical',()=>{
  const {original,db}=compatibilityFixture(),revised=compatibility.makeCompatibilityPlan(original,db);const {sourceCompatibility,...base}=revised.plan;assert.equal(hash(base),hash(original));assert.equal(sourceCompatibility.authorityMappings.length,1);assert.equal(sourceCompatibility.snapshotLabels.length,1);assert.equal(sourceCompatibility.factualApproval,false);assert.equal(revised.plan.sources[0].authority,'Universiti Tunku Abdul Rahman');assert.equal(revised.plan.sources[0].title,original.sources[0].title);assert.equal(revised.plan.publicationAuthorized,false);assert.equal(revised.plan.officialCalculationsEnabled,false);
  revised.plan.records.find(r=>r.kind==='indicative_fee').payload.amount='999.99';assert.throws(()=>compatibility.validateCompatibilityPlan(original,revised.plan),/cannot change candidate facts/);
});
test('compatible import preserves existing authority, title, provenance and timestamps exactly',async()=>{
  const {original,db,source,snapshot}=compatibilityFixture(),revised=compatibility.makeCompatibilityPlan(original,db),conn=memoryConnection();conn.tables.official_sources=[structuredClone(source)];conn.tables.source_snapshots=[structuredClone(snapshot)];const before=canonical([conn.tables.official_sources,conn.tables.source_snapshots]);
  const result=await importCandidates(conn,revised.plan,{...actor,approvedHash:revised.sha256});assert.equal(result.inserted.sources,0);assert.equal(result.inserted.snapshots,0);assert.equal(result.inserted.drafts,5);assert.equal(canonical([conn.tables.official_sources,conn.tables.source_snapshots]),before);assert(!conn.calls.some(s=>/^UPDATE|^DELETE/.test(s)));
});
test('compatibility cannot conceal changed capture hashes, source IDs, provenance, URLs or titles',()=>{
  const {original,db,source,snapshot}=compatibilityFixture(),revised=compatibility.makeCompatibilityPlan(original,db),s=original.sources[0],c=revised.plan.sourceCompatibility;
  assert.throws(()=>compatibility.assertExistingSource(s,{...source,source_id:'999'},c));assert.throws(()=>compatibility.assertExistingSource(s,{...source,source_url:'https://study.utar.edu.my/other'},c));assert.throws(()=>compatibility.assertExistingSource(s,{...source,provenance_ref:'changed'},c));assert.throws(()=>compatibility.assertExistingSource({...s,key:'unlisted'},source,c));
  assert.throws(()=>compatibility.assertExistingSnapshot(s,{...snapshot,content_sha256:'e'.repeat(64)},c),/content differs/);assert.throws(()=>compatibility.assertExistingSnapshot(s,{...snapshot,source_title:'unreviewed different label'},c));assert.throws(()=>compatibility.assertExistingSnapshot(s,{...snapshot,provenance_ref:'changed'},c));
});
test('comparison collects all mismatches and preserves distinct same-URL historical captures and redirects',()=>{
  const {original,db}=compatibilityFixture();original.sources.push({...original.sources[0],key:'second-capture',collectedAt:'2026-01-02T00:00:00Z',checkedAt:'2026-01-02T00:00:01Z',finalURL:'https://study.utar.edu.my/preserved-redirect'});
  let report=compatibility.compareSources(original,db);assert.equal(report.authorityMismatches.length,2);assert.equal(report.snapshotTitleDifferences.length,1);assert.equal(report.duplicateUrlGroups.length,1);assert.equal(report.redirects.length,1);assert.equal(report.duplicateCaptures.length,0);assert.equal(report.blocking.length,0);
  original.sources[1].collectedAt=original.sources[0].collectedAt;report=compatibility.compareSources(original,db);assert.equal(report.duplicateCaptures.length,1);assert(report.blocking.length>0);
});
test('an unestablished organization or URL-check disagreement remains a blocker',()=>{
  const {original,db}=compatibilityFixture();db.sources[0].authority_name='Another organization';db.checks.push({source_id:'40',checked_at:'2026-01-01 00:00:01.000000',http_status:404,accessible:0,final_url:original.sources[0].url});
  const report=compatibility.compareSources(original,db);assert.equal(report.authorityMismatches.length,1);assert.equal(report.urlCheckConflicts.length,1);assert.equal(report.blocking.length,2);assert.throws(()=>compatibility.makeCompatibilityPlan(original,db),/Unresolved source compatibility/);
});
test('metadata baseline detects later changes without rejecting unrelated appended records',()=>{
  const {db}=compatibilityFixture(),baseline=compatibility.baselineFor(db);compatibility.verifyBaseline(db,baseline);db.sources.push({...db.sources[0],source_id:'99',source_url:'https://study.utar.edu.my/new-record'});compatibility.verifyBaseline(db,baseline);db.snapshots[0].recorded_at='2026-01-01 00:01:00.123457';assert.throws(()=>compatibility.verifyBaseline(db,baseline),/metadata changed/);
});
test('UTC database timestamps preserve microseconds and revised preparation cannot execute implicitly',()=>{
  assert.equal(compatibility.stamp('2026-01-01 00:01:00.123456'),'2026-01-01 00:01:00.123456');assert.equal(compatibility.stamp('2026-01-01T00:01:00.123+00:00'),'2026-01-01 00:01:00.123000');assert.throws(()=>argumentsFor(['--execute','--stage','private','--reconcile','snapshot']),/only prepares/);
});

const contract=require('../backend/official/import-contract');
test('typed provenance exactly reuses canonical successful import identities',()=>{
  const s=buildPlan(fixtureBundle()).plan.sources[0],approved='a'.repeat(64);
  assert.equal(contract.reference(approved,'source',s),'sha256:'+approved+':source:'+hash(s.url));
  assert.equal(contract.reference(approved,'snapshot',s),'sha256:'+approved+':snapshot:'+hash([s.url,s.collectedAt,s.sha256]));
  assert.equal(contract.reference(approved,'check',s),'sha256:'+approved+':check:'+hash([s.url,s.checkedAt]));
  assert.equal(contract.reference(approved,'source',structuredClone(s)),contract.reference(approved,'source',s));
});
test('provenance rejects untyped references, wrong plan hashes and mismatched evidence identities',()=>{
 const s=buildPlan(fixtureBundle()).plan.sources[0],approved='a'.repeat(64);
 for(const kind of ['source','snapshot','check']){const value=contract.reference(approved,kind,s);assert.throws(()=>contract.assertReference('sha256:'+approved+':'+s.key,approved,kind,s));assert.throws(()=>contract.assertReference(value,'b'.repeat(64),kind,s));assert.throws(()=>contract.assertReference(value,approved,kind,{...s,url:s.url+'/different'}));}
 assert.throws(()=>contract.reference('not-a-digest','source',s));assert.throws(()=>contract.reference(approved,'unknown',s));
});
test('changing capture content changes only its snapshot identity; dates separate checks',()=>{
 const s=buildPlan(fixtureBundle()).plan.sources[0];assert.notEqual(contract.snapshotKey(s),contract.snapshotKey({...s,sha256:'e'.repeat(64)}));assert.equal(contract.sourceKey(s),contract.sourceKey({...s,sha256:'e'.repeat(64)}));assert.notEqual(contract.checkKey(s),contract.checkKey({...s,checkedAt:'2026-01-02T00:00:00Z'}));
});
test('import writes all three typed provenance kinds and preserves evidence digests',async()=>{
 const p=buildPlan(fixtureBundle()),conn=memoryConnection();await importCandidates(conn,p.plan,{...actor,approvedHash:p.sha256});const s=p.plan.sources[0];
 assert.equal(conn.tables.official_sources[0].provenance_ref,contract.reference(p.sha256,'source',s));assert.equal(conn.tables.source_snapshots[0].provenance_ref,contract.reference(p.sha256,'snapshot',s));assert.equal(conn.tables.source_url_checks[0].provenance_ref,contract.reference(p.sha256,'check',s));
 const observation=conn.tables.official_observation_versions[0];assert.equal(observation.payload_sha256,hash(JSON.parse(observation.payload_json)));const e=conn.tables.official_observation_evidence[0],identity={snapshotId:String(e.source_snapshot_id),sha256:e.evidence_sha256,fieldPaths:JSON.parse(e.field_paths),locator:e.source_locator};assert.equal(e.evidence_key,hash(identity));assert.equal(observation.evidence_set_sha256,hash([identity]));
});
test('plan validation aggregates unrelated source and field-hash defects before SQL',()=>{
 const p=buildPlan(fixtureBundle()).plan;p.sources[0].title='x'.repeat(256);p.sources.push({...p.sources[0],key:'bad-second',url:'https://authority.example.invalid/second',title:'second',sha256:'invalid'});p.records[0].evidence[0].coverageHash='0'.repeat(64);assert.throws(()=>contract.validatePlan(p,hash(p)),e=>e.message.includes('source fixture-source')&&e.message.includes('source bad-second')&&e.message.includes('Field evidence digest mismatch'));
});
test('invalid plans are rejected before beginning a transaction',async()=>{
 const p=buildPlan(fixtureBundle()).plan;p.records[0].evidence[0].coverageHash='0'.repeat(64);const conn=memoryConnection();await assert.rejects(importCandidates(conn,p,{...actor,approvedHash:hash(p)}),/digest mismatch/);assert.equal(conn.calls.length,0);
});
test('precommit integrity failure rolls back all inserted dependency rows',async()=>{
 const p=buildPlan(fixtureBundle()),conn=memoryConnection();await assert.rejects(importCandidates(conn,p.plan,{...actor,approvedHash:p.sha256,beforeCommit:async()=>{throw new Error('Integrity callback failure');}}),/Integrity callback/);assert.deepEqual(conn.tables,{});assert(conn.calls.includes('ROLLBACK'));assert(!conn.calls.includes('COMMIT'));
});
test('backup validation rejects incomplete tuples and historical fingerprint replacement',()=>{
 const {tupleCount,assertPreserved}=require('../scripts/import-integrity');assert.equal(tupleCount("(1,'a,(b)'),(2,'escaped\\\'quote')"),2);assert.throws(()=>tupleCount("(1,'unfinished"));assert.equal(assertPreserved({rows:['a','b']},{rows:['a','b','c']}),2);assert.throws(()=>assertPreserved({rows:['a','a']},{rows:['a','b']}),/Historical row/);
});
