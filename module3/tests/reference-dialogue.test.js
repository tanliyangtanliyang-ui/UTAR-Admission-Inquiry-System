'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), { once } = require('node:events'), { createApp } = require('../backend/app'), { browserFile } = require('../config/frontend-assets');
function esm(n, cache = new Map()) { if (cache.has(n)) return cache.get(n); let s = fs.readFileSync(browserFile(n), 'utf8').replace(/from '(\.\/[^']+\.js)'/g, (_m, p) => 'from ' + JSON.stringify(esm(p.slice(2), cache))); const u = 'data:text/javascript;base64,' + Buffer.from(s).toString('base64'); cache.set(n, u); return u; }
async function harness(t) { const server = createApp().listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise(r => server.close(r))); const base = 'http://127.0.0.1:' + server.address().port, original = fetch, calls = []; t.mock.method(globalThis, 'fetch', (u, o) => { calls.push({ url: u, body: o?.body && JSON.parse(o.body) }); return original(new URL(u, base), o); }); const { createFinancialApi } = await import(esm('api.js')), { createAdmissionProvider } = await import(esm('admission-provider.js')); return { p: createAdmissionProvider({ api: createFinancialApi('/api/module3', { academicReference: true }) }), calls }; }
const info = r => r.messages.find(m => m.type === 'official')?.data, fee = r => r.messages.find(m => m.resource === 'information/programme-fees')?.data;
const ask = async (p, questions) => { let r; for (const q of questions) r = await p.sendText(q); return r; };
test('generic student grant requests surface current retained grant references',async t=>{const{p}=await harness(t);const r=await p.sendText('student grant');const data=info(r);assert(data);assert(data.records.length>0);assert(data.records.some(x=>/grant/i.test(x.data.title)));assert(data.records.every(x=>!['expired','confirmed_closed','historical_reference','conflicting'].includes(x.availabilityCategory)));assert.equal(p.snapshot().consent,false);});
test('funding faculty associations require source-named catalogue programmes',async t=>{const{p}=await harness(t);let r=await p.sendText('Tell me about Hua Lian scholarship');let data=info(r),award=data.records[0];assert.equal(award.versionId,'362');assert(award.facultyAssociations.some(x=>x.faculty==='Faculty of Chinese Studies'&&x.programmes.includes('Bachelor of Arts (Honours) Chinese Studies')));for(const q of ['browse all scholarships','browse all funding']){r=await p.sendText(q);data=info(r);assert(data.records.length>0);assert(data.records.every(x=>Array.isArray(x.facultyAssociations)));assert(data.records.some(x=>x.facultyAssociations.length===0));}assert.equal(p.snapshot().consent,false);});
test('actual Test A sequence uses natural text for CS, recovery, named award and presented provenance', async t => { const { p, calls } = await harness(t); let r = await p.sendText('How much does Information Systems Engineering cost for Malaysian students?'); assert.equal(fee(r).records[0].data.amount, '58450.00'); r = await p.sendText('How about international students?'); assert.equal(fee(r).records[0].data.amount, '81950.00'); r = await p.sendText('How much does Computer Science cost?'); assert.equal(p.snapshot().context.programmeId, 'utar-cs-kampar'); assert.equal(fee(r).records[0].data.amount, '82050.00'); assert.equal(fee(r).records[0].scope.studyVariant, 'unspecified'); r = await p.sendText('Huh?'); assert.match(JSON.stringify(r), /Computer Science/); assert(!JSON.stringify(r).includes('could not safely resolve')); r = await p.sendText('What scholarships are available at UTAR?'); assert.match(JSON.stringify(r), /No currently open application has been confirmed/); assert(info(r).records.every(x => !['expired', 'confirmed_closed', 'historical_reference', 'conflicting'].includes(x.availabilityCategory))); r = await p.sendText('Tell me about the UTAR Scholarship for Top Achievers.'); assert.deepEqual(info(r).records.map(r => r.versionId), ['258']); r = await p.sendText('What financial assistance can I apply for?'); assert(info(r).records.every(x=>!['explicitly_incompatible','applicability_unconfirmed'].includes(x.fundingRelevance.status))); r = await p.sendText('browse all funding'); assert.equal(info(r).selection,'general_browse'); const visible = info(r).records.slice(0, 4); assert(visible.length === 4); assert(info(r).records.filter(x => /epf|provident/i.test(x.data.title)).length <= 1); r = await p.sendText('Where did you get this information?'); assert.deepEqual(r.messages[0].data.records.map(x => x.id), visible.map(x => x.id)); assert(r.messages[0].data.sourceRecords.length <= visible.flatMap(x => x.sources).length); assert.equal(p.snapshot().consent, false); assert(calls.every(c => !c.body)); });
test('named scholarship first turn and qualification/benefit follow-ups keep one source-backed scheme', async t => { const { p } = await harness(t); let r = await p.sendText('Tell me about the Top Achievers Scholarship.'); assert.equal(info(r).records[0].versionId, '258'); for (const q of ['How much does it cover?', 'What are its requirements?', 'How about STPM?', 'What if I have four As?']) { r = await p.sendText(q); assert.deepEqual(info(r).records.map(x => x.versionId), ['258']); assert.equal(p.snapshot().consent, false); } assert.match(JSON.stringify(r), /do not establish an individual award/); });
test('named funding first turn and aliases resolve PTPTN, MARA and EPF without eligibility decisions', async t => { const { p } = await harness(t); for (const [q, v] of [['What are the PTPTN requirements?', '279'], ['How about MARA?', '280'], ['Can my parents use EPF for tuition?', '281']]) { const r = await p.sendText(q); assert.deepEqual(info(r).records.map(x => x.versionId), [v]); assert.equal(info(r).records[0].eligibilityDetermination, 'not_evaluated'); } assert.equal(p.snapshot().consent, false); });
test('catalogue aliases across faculties, comparison and programme changes retain category and clear stale scope', async t => { const { p } = await harness(t); await p.sendText('ISE Malaysian fees'); for (const [q, id] of [['What about CS?', 'utar-cs-kampar'], ['Switch to Software Engineering.', 'utar-se-sungai-long'], ['How much is SE?', 'utar-se-sungai-long'], ['How much does Marketing cost?', 'utar-marketing-kampar'], ['Chinese Studies fees', 'utar-chinese-studies-kampar']]) { const r = await p.sendText(q); assert.equal(p.snapshot().context.programmeId, id); assert.equal(p.snapshot().context.studentCategory, 'Malaysian'); assert(fee(r).records.every(x => x.scope.programmeId === id)); } let r = await p.sendText('Compare ISE and CS.'); assert.deepEqual(new Set(fee(r).records.map(x => x.scope.programmeId)), new Set(['utar-ise-kampar', 'utar-cs-kampar'])); r = await p.sendText('How about international students?'); assert.equal(p.snapshot().context.studentCategory, 'international'); r = await p.sendText('Change back to Malaysian.'); assert.equal(p.snapshot().context.studentCategory, 'Malaysian'); });
test('campus conflict and unknown programme never reuse an unrelated fee', async t => { const { p } = await harness(t); await p.sendText('ISE Malaysian fees'); let r = await p.sendText('ISE Sungai Long fees'); assert.match(JSON.stringify(r), /campus does not match/); assert(!fee(r)); r = await p.sendText('How much does Quantum Computing cost?'); assert.match(JSON.stringify(r), /could not resolve|could not identify/i); assert(!fee(r)); r = await p.sendText('huh?'); assert.match(JSON.stringify(r), /programme name/); });
test('expired and closed awards require explicit named or past exploration', async t => { const { p } = await harness(t); let r = await p.sendText('Show past scholarships'); assert(info(r).records.every(x => ['expired', 'confirmed_closed', 'historical_reference'].includes(x.availabilityCategory))); r = await p.sendText('Tell me about Hua Lian scholarship'); assert.equal(info(r).records[0].versionId, '362'); assert.equal(info(r).records[0].availabilityCategory, 'expired'); assert(!/mso-/.test(info(r).records[0].data.conditions.join(' '))); });
test('source scope follows Show more identities and deduplicates exact documents only', async t => { const { p } = await harness(t); let r = await p.sendText('What financial assistance can I apply for?'); const data = info(r); assert(data.records.length > 4); p.recordPresented(data, data.records.slice(0, 8).map(r => r.id + ':' + r.versionId)); r = await p.sendText('Where did you get this information?'); assert.equal(r.messages[0].data.records.length, 8); const sources = r.messages[0].data.sourceRecords; assert.equal(new Set(sources.map(s => s.url + '\n' + s.sourceSHA256)).size, sources.length); const { deduplicateSources } = await import(esm('reference-core.js')); const sample = [{ data: { title: 'A' }, sources: [{ url: 'https://example.com/a', sourceSHA256: 'one' }] }, { data: { title: 'B' }, sources: [{ url: 'https://example.com/a', sourceSHA256: 'one' }, { url: 'https://example.com/b', sourceSHA256: 'two' }] }]; assert.equal(deduplicateSources(sample).length, 2); assert.equal(deduplicateSources(sample)[0].supportedClaims.length, 2); });
test('out-of-scope and ambiguous scheme prompts remain bounded; reset does not grant consent', async t => { const { p, calls } = await harness(t); let r = await p.sendText('ISE library hours and tuition'); assert(!fee(r)); r = await p.sendText('Tell me about the Imaginary Unicorn Scholarship'); assert(!info(r)); assert.match(JSON.stringify(r), /could not identify/); await p.act({ type: 'reset' }); assert.equal(p.snapshot().context.programmeId, undefined); assert.equal(p.snapshot().referenceContext.selectedScheme, null); assert.equal(p.snapshot().consent, false); assert(!calls.some(x => x.body)); });
test(
    'trimester estimate presents academic reference before simulation consent',
    async t => {
        const { p, calls } = await harness(t);

        const r = await p.sendText(
            'Calculate the first trimester fees for a Malaysian ISE student.'
        );

        const reference = fee(r);

        assert.ok(reference);
        assert.equal(reference.status, 'available');
        assert.equal(
            reference.classification,
            'academic_reference_information'
        );

        assert.ok(reference.records.length > 0);

        assert.ok(reference.records.every(record =>
            record.scope.programmeId === 'utar-ise-kampar' &&
            record.scope.studentCategory === 'Malaysian'
        ));

        assert.equal(
            reference.records[0].data.amount,
            '58450.00'
        );

        assert.equal(p.snapshot().consent, false);

        assert.ok(!calls.some(call => call.body));

        const offer = r.messages
            .flatMap(message => message.actions || [])
            .find(action => action.type === 'accept');

        assert.ok(offer);

        assert.equal(
            offer.label,
            'Calculate academic estimate'
        );

        await p.act(offer);

        assert.equal(p.snapshot().consent, true);

        const request = calls.find(call =>
            call.body && call.url.includes('/estimate')
        );

        assert.ok(request);
        assert.equal(request.body.scope, 'trimester');
        assert.equal(request.body.term, 1);
        assert.equal(
            request.body.programmeId,
            'utar-ise-kampar'
        );
    }
);

test(
    'international trimester inquiry retrieves international reference only',
    async t => {
        const { p, calls } = await harness(t);

        const r = await p.sendText(
            'Calculate the first trimester fees for an international ISE student.'
        );

        const reference = fee(r);

        assert.ok(reference);

        assert.ok(reference.records.every(record =>
            record.scope.programmeId === 'utar-ise-kampar' &&
            record.scope.studentCategory === 'international'
        ));

        assert.equal(
            reference.records[0].data.amount,
            '81950.00'
        );

        assert.equal(p.snapshot().consent, false);

        assert.ok(!calls.some(call => call.body));
    }
);
test('CS and SE reference follow-ups never advertise unsupported simulation actions',async t=>{
 const {p,calls}=await harness(t);
 for(const name of ['Computer Science','Software Engineering']){
  const response=await p.sendText('How much does '+name+' cost for Malaysian students?');
  assert(fee(response));assert(!response.messages.flatMap(m=>m.actions||[]).some(a=>['planCosts','informationAccept','accept'].includes(a.type)));
  const guarded=await p.act({type:'planCosts'});assert.match(JSON.stringify(guarded),/only for Information Systems Engineering/);assert.equal(p.snapshot().consent,false);
 }
 assert(!calls.some(c=>c.body?.mode==='simulation'));
});


test('first-turn comparison requires programme, category and explicit consent before financial calls',async t=>{
 const {p,calls}=await harness(t);let r=await p.sendText('Compare scholarships');assert.match(JSON.stringify(r),/Which programme/);assert(!calls.some(c=>c.body));
 r=await p.act({type:'officialSet',field:'programmeId',value:'utar-ise-kampar'});assert.match(JSON.stringify(r),/Malaysian or international/);
 r=await p.act({type:'officialSet',field:'studentCategory',value:'Malaysian'});const accept=r.messages.flatMap(m=>m.actions||[]).find(a=>a.type==='informationAccept');assert(accept);assert.equal(p.snapshot().consent,false);assert(!calls.some(c=>c.body));
 r=await p.act(accept);assert(r.messages.some(m=>m.type==='facts'));assert.equal(p.snapshot().consent,true);
 r=await p.act({type:'facts',facts:{}});assert(r.messages.some(m=>m.type==='comparison'));
});


test('conventional and 2u2i SE references remain distinct without simulation controls',async t=>{
 const {p,calls}=await harness(t);
 for(const [question,variant,url]of [['Conventional Software Engineering Malaysian fees','full_time','software-engineering.php'],['Software Engineering 2u2i Malaysian fees','2u2i','SE_2u2i.php']]){
  const r=await p.sendText(question),d=fee(r);assert.equal(d.records.length,1);assert.equal(d.records[0].scope.studyVariant,variant);assert(d.records[0].sources.some(s=>s.url.endsWith(url)));
  assert.equal(p.snapshot().consent,false);assert(!r.messages.some(m=>m.actions?.some(a=>['planCosts','informationAccept','accept'].includes(a.type))));
 }
 assert(!calls.some(c=>c.body?.mode==='simulation'));
});


test('programme handoff clears both applicant facts and private simulation facts before new consent',async t=>{
 const {p,calls}=await harness(t);
 await p.sendText('ISE Malaysian full programme fees');let r=await p.act({type:'planCosts'});const offer=r.messages.flatMap(m=>m.actions||[]).find(a=>a.type==='informationAccept');assert(offer);await p.act(offer);
 await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts:{qualification:'STPM',gradeACount:4,intakeId:'simulation-cohort',admitted:true,applicationDate:'2026-12-06'}});assert.equal(p.snapshot().facts.gradeACount,4);
 await p.act({type:'officialSet',field:'programmeId',value:'utar-cs-kampar'});assert.equal(p.snapshot().context.programmeId,'utar-cs-kampar');assert.deepEqual(p.snapshot().facts,{});assert.equal(p.snapshot().consent,false);
 const before=calls.filter(c=>c.body).length;await p.act({type:'facts',facts:{qualification:'STPM',gradeACount:4}});assert.equal(calls.filter(c=>c.body).length,before);
 await p.sendText('ISE Malaysian full programme fees');r=await p.act({type:'planCosts'});await p.act(r.messages.flatMap(m=>m.actions||[]).find(a=>a.type==='informationAccept'));r=await p.act({type:'inquiry',inquiry:'net'});assert(r.messages.some(m=>m.type==='facts'&&Object.keys(m.facts).length===0));
});
