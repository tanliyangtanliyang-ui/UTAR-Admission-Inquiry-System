'use strict';
const{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{once}=require('node:events'),{createApp}=require('../backend/app'),{browserFile}=require('../config/frontend-assets');
function esm(n,c=new Map()){if(c.has(n))return c.get(n);const code=fs.readFileSync(browserFile(n),'utf8').replace(/from '(\.\/[^']+\.js)'/g,(_,p)=>'from '+JSON.stringify(esm(p.slice(2),c))),u='data:text/javascript;base64,'+Buffer.from(code).toString('base64');c.set(n,u);return u;}
async function harness(t){const s=createApp().listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>new Promise(r=>s.close(r)));const url='http://127.0.0.1:'+s.address().port,original=fetch,calls=[];t.mock.method(globalThis,'fetch',(u,o)=>{calls.push({url:String(u),body:o?.body&&JSON.parse(o.body)});return original(new URL(u,url),o);});const{createFinancialApi}=await import(esm('api.js')),{createAdmissionProvider}=await import(esm('admission-provider.js'));return{p:createAdmissionProvider({api:createFinancialApi('/api/module3',{academicReference:true})}),calls};}
const action=(r,type)=>r.messages.flatMap(m=>m.actions||[]).find(a=>a.type===type),result=r=>r.messages.find(m=>m.type==='budgetResult')?.data;
async function ready(p,programme='Computer Science',category='Malaysian'){let r=await p.sendText('Can I afford '+programme+' with RM80,000? I am '+category+'.');r=await p.sendText('36 months');r=await p.sendText('RM800 per month');const zero=action(r,'budgetZeroExtras');assert(zero);r=await p.act(zero);assert(action(r,'budgetConfirm'));return r;}

test('7A.4.3 CS budget collects every assumption and executes only after revision-bound confirmation',async t=>{
 const{p,calls}=await harness(t);const review=await ready(p);assert(!result(review));assert(!calls.some(c=>c.body));assert.equal(p.snapshot().consent,false);const r=await p.act(action(review,'budgetConfirm')),d=result(r);assert(d);assert.deepEqual([d.totals.indicativeProgrammeFee,d.totals.livingExpenses,d.totals.grossPlanningCost,d.totals.netPlanningCost,d.totals.availableFunding,d.totals.fundingShortfall],['58500.00','28800.00','87300.00','87300.00','80000.00','7300.00']);assert.equal(calls.filter(c=>c.body).length,1);assert.equal(p.snapshot().consent,false);assert(calls.filter(c=>c.body).every(c=>c.body.mode==='academic_reference'));
});
test('7A.4.4 programme changes invalidate confirmation and offer only explicit reconfirmed general drafts',async t=>{
 const{p,calls}=await harness(t);let r=await ready(p),old=action(r,'budgetConfirm');r=await p.sendText('Change to ISE');assert(action(r,'budgetReuse'));assert.match(JSON.stringify(await p.act(old)),/stale/);r=await p.act(action(r,'budgetReuse'));r=await p.sendText('36 months');r=await p.act(action(r,'budgetZeroExtras'));r=await p.act(action(r,'budgetConfirm'));assert.equal(result(r).totals.indicativeProgrammeFee,'58450.00');assert.notEqual(result(r).totals.indicativeProgrammeFee,'58450.08');assert.equal(calls.filter(c=>c.body).length,1);assert.equal(p.snapshot().consent,false);
});
test('7A.4.5 adjustments always require a new confirmation and loans never reduce cost',async t=>{
 const{p,calls}=await harness(t);let r=await ready(p);await p.act(action(r,'budgetConfirm'));r=await p.sendText('Change my budget to RM90000');assert(action(r,'budgetConfirm'));assert.equal(calls.filter(c=>c.body).length,1);r=await p.act(action(r,'budgetConfirm'));assert.equal(result(r).totals.fundingSurplus,'2700.00');r=await p.sendText('Assume a RM5000 scholarship');r=await p.act(action(r,'budgetConfirm'));assert.equal(result(r).totals.netPlanningCost,'82300.00');r=await p.sendText('Assume a RM20000 PTPTN loan');r=await p.act(action(r,'budgetConfirm'));assert.equal(result(r).totals.netPlanningCost,'82300.00');assert.equal(result(r).totals.availableFunding,'110000.00');r=await p.sendText('Remove the scholarship assumption');r=await p.act(action(r,'budgetConfirm'));assert.equal(result(r).totals.netPlanningCost,'87300.00');r=await p.sendText('Remove the loan assumption');r=await p.act(action(r,'budgetConfirm'));assert.equal(result(r).totals.availableFunding,'90000.00');
});
test('7A.4.5 cancellation clears pending budget authority without granting or withdrawing simulation consent',async t=>{
 const{p,calls}=await harness(t);let r=await ready(p),old=action(r,'budgetConfirm');r=await p.sendText('Cancel my budget planning');assert.match(JSON.stringify(r),/cancelled/);assert.equal(p.snapshot().budget.active,false);assert.equal(p.snapshot().consent,false);assert.match(JSON.stringify(await p.act(old)),/stale/);assert(!calls.some(c=>c.body));
});
test('7A.4.6 conflicting values, missing assumptions and actual scholarship inquiries cannot authorize a budget',async t=>{
 const{p,calls}=await harness(t);let r=await p.sendText('Can I afford Computer Science? My budget is RM80k or RM90k. I am Malaysian.');assert(!action(r,'budgetConfirm'));r=await p.sendText('My budget is RM80k');assert(!action(r,'budgetConfirm'));r=await p.sendText('What scholarships are available?');assert(r.messages.some(m=>m.resource==='information/scholarships'));assert.equal(p.snapshot().budget.active,false);assert(!calls.some(c=>c.body));
});

test('7A.4.6 international CS retains the correct reference and tax caveat',async t=>{const{p}=await harness(t);const r=await ready(p,'Computer Science','international'),d=result(await p.act(action(r,'budgetConfirm')));assert.equal(d.totals.indicativeProgrammeFee,'82050.00');assert.match(d.reference.taxNote,/SST/);});
test('7A.4.6 duration, living-cost and additional-cost adjustments require fresh confirmation',async t=>{const{p}=await harness(t);let r=await ready(p);await p.act(action(r,'budgetConfirm'));r=await p.sendText('Increase monthly living expenses to RM1000');assert(action(r,'budgetConfirm'));r=await p.sendText('Change the duration to four years');r=await p.sendText('Add RM2000 additional expenses');const d=result(await p.act(action(r,'budgetConfirm')));assert.equal(d.assumptions.planningMonths,48);assert.equal(d.totals.netPlanningCost,'108500.00');});
for(const [budget,shortfall,surplus]of [['0','87300.00','0.00'],['87300','0.00','0.00'],['90000','0.00','2700.00']])test('7A.4.6 funding balance with budget '+budget,async t=>{const{p}=await harness(t);let r=await ready(p);r=await p.sendText('Change my budget to RM'+budget);const d=result(await p.act(action(r,'budgetConfirm')));assert.equal(d.totals.fundingShortfall,shortfall);assert.equal(d.totals.fundingSurplus,surplus);});
test('7A.4.6 unavailable Foundation fee and unverified CS mode never become zero-cost budgets',async t=>{const{p}=await harness(t);for(const name of ['Foundation in Science Kampar','Computer Science full-time']){p.reset();let r=await ready(p,name);r=await p.act(action(r,'budgetConfirm'));assert(!result(r));assert.match(JSON.stringify(r),/unavailable|not established|does not establish|conflict|does not specify/i);}});
test('7A.4.4 SE variants keep distinct offering and source identities',async t=>{const{p}=await harness(t);let r=await ready(p,'conventional Software Engineering'),a=result(await p.act(action(r,'budgetConfirm')));r=await p.sendText('Change to Software Engineering 2u2i');r=await p.act(action(r,'budgetReuse'));await p.sendText('36 months');r=await p.sendText('No scholarship or loan');const b=result(await p.act(action(r,'budgetConfirm')));assert.notEqual(a.programme.offeringId,b.programme.offeringId);assert.equal(b.programme.deliveryVariant,'2u2i');assert(b.reference.sources.some(s=>s.url.endsWith('SE_2u2i.php')));});
test('7A.4.4 category and campus changes invalidate old confirmation and require scope-specific choices',async t=>{const{p,calls}=await harness(t);let r=await ready(p),old=action(r,'budgetConfirm');r=await p.sendText('International');assert(action(r,'budgetReuse'));assert.match(JSON.stringify(await p.act(old)),/stale/);assert(!calls.some(c=>c.body));r=await p.sendText('Start a new budget plan for Master in Data Science with RM80000');const campus=action(r,'budgetProgramme');assert(campus);r=await p.act(campus);r=await p.sendText('Malaysian');assert(action(r,'budgetMode'));});
test('7A.4.4 unsupported named programme never inherits a previous ISE reference',async t=>{const{p,calls}=await harness(t);await p.sendText('ISE Malaysian fees');const r=await p.sendText('Can I afford Quantum Computing with RM80000?');assert.match(JSON.stringify(r),/could not be resolved/);assert.equal(p.snapshot().budget.offeringId,null);assert(!calls.some(c=>c.body));});
test('7A.4.5 cancellation preserves unrelated already-consented ISE simulation',async t=>{const{p}=await harness(t);let r=await p.sendText('Estimate full programme fees for ISE Malaysian students');await p.act(action(r,'informationAccept'));assert.equal(p.snapshot().consent,true);await ready(p,'ISE');await p.sendText('Cancel my budget planning');assert.equal(p.snapshot().consent,true);});
test('7A.4.4 budget-to-simulation transition clears budget state and still requires explicit ISE consent',async t=>{const{p,calls}=await harness(t);await ready(p);let r=await p.sendText('Estimate full programme fees for ISE Malaysian students');assert.equal(p.snapshot().budget.active,false);assert.equal(p.snapshot().consent,false);assert(action(r,'informationAccept'));assert(!calls.some(c=>c.body));r=await p.act(action(r,'informationAccept'));assert.equal(r.messages.find(m=>m.type==='estimate').data.totals.educationalLiability,'58450.08');});
test('7A.4.6 cancelled and out-of-order planning responses cannot commit a result',async t=>{
 const rows=require('../backend/academic-reference').readReference('programme').records,{createBudgetDialogue}=await import(esm('budget-dialogue.js')),pending=[];
 const d=createBudgetDialogue({api:{readInformation:async()=>({records:rows}),planBudget:(body,signal)=>new Promise(resolve=>pending.push({body,signal,resolve}))}});
 let r=await d.turn('My budget is RM80000 for Computer Science Malaysian; RM800 per month for three years; no additional expenses; no scholarship or loan');const old=action(r,'budgetConfirm'),first=d.act(old);await d.turn('Cancel my budget planning');assert(pending[0].signal.aborted);r=await d.turn('My budget is RM90000 for Computer Science Malaysian; RM800 per month for three years; no additional expenses; no scholarship or loan');const second=d.act(action(r,'budgetConfirm'));const plan=require('../backend/finance/budget-planner').planProgrammeBudget;pending[1].resolve(plan({...pending[1].body,mode:'academic_reference'}));assert.equal(result(await second).totals.fundingSurplus,'2700.00');pending[0].resolve(plan({...pending[0].body,mode:'academic_reference'}));assert.equal((await first).stale,true);assert.equal(d.snapshot().status,'complete');
});


test('7D.2 ISE budget adjustment with punctuation sends the updated assumptions', async t => {
    const { p, calls } = await harness(t);

    let r = await p.sendText(
        'Can I afford ISE with RM60,000? I am Malaysian.'
    );

    r = await p.sendText('12 months');
    r = await p.sendText('RM3000 per month');
    r = await p.act(action(r, 'budgetZeroExtras'));

    const firstConfirm = action(r, 'budgetConfirm');
    assert(firstConfirm);

    r = await p.act(firstConfirm);
    assert.equal(result(r).totals.fundingShortfall, '34450.00');

    r = await p.sendText('Change my budget to RM100,000.');

    const newConfirm = action(r, 'budgetConfirm');
    assert(newConfirm);

    const review = r.messages.find(m => m.type === 'budgetReview');
    assert(review);

    assert.equal(
        review.fields.find(f => f.key === 'personalBudget').value,
        '100000.00'
    );

    assert.equal(calls.filter(c => c.body).length, 1);

    r = await p.act(newConfirm);

    const d = result(r);
    assert(d);

    const posts = calls.filter(c => c.body);
    assert.equal(posts.length, 2);

    assert.equal(posts[1].body.personalBudget, '100000.00');

    assert.deepEqual(d.assumptions, {
        planningMonths: 12,
        monthlyLivingExpenses: '3000.00',
        additionalExpenses: '0.00',
        personalBudget: '100000.00',
        hypotheticalScholarship: '0.00',
        hypotheticalLoan: '0.00'
    });

    assert.equal(d.totals.netPlanningCost, '94450.00');
    assert.equal(d.totals.availableFunding, '100000.00');
    assert.equal(d.totals.fundingShortfall, '0.00');
    assert.equal(d.totals.fundingSurplus, '5550.00');
    assert.equal(d.coverage.percentage, '105.9');
    assert.equal(p.snapshot().consent, false);
});


test('7D.2 CS budget adjustment preserves all other assumptions', async t => {
    const { p, calls } = await harness(t);

    let r = await ready(p);
    r = await p.act(action(r, 'budgetConfirm'));

    assert.equal(result(r).totals.fundingShortfall, '7300.00');

    r = await p.sendText('Change my budget to RM90,000.');

    assert(action(r, 'budgetConfirm'));
    assert.equal(calls.filter(c => c.body).length, 1);

    r = await p.act(action(r, 'budgetConfirm'));

    const d = result(r);
    assert(d);

    assert.equal(d.assumptions.personalBudget, '90000.00');
    assert.equal(d.assumptions.planningMonths, 36);
    assert.equal(d.assumptions.monthlyLivingExpenses, '800.00');
    assert.equal(d.assumptions.additionalExpenses, '0.00');
    assert.equal(d.assumptions.hypotheticalScholarship, '0.00');
    assert.equal(d.assumptions.hypotheticalLoan, '0.00');

    assert.equal(d.totals.netPlanningCost, '87300.00');
    assert.equal(d.totals.fundingShortfall, '0.00');
    assert.equal(d.totals.fundingSurplus, '2700.00');
    assert.equal(d.coverage.percentage, '103.1');
});


test('7D.2 ambiguous adjustment cannot silently confirm previous assumptions', async t => {
    const { p, calls } = await harness(t);

    let r = await ready(p);
    const oldConfirm = action(r, 'budgetConfirm');

    r = await p.sendText(
        'Change my budget to a higher amount.'
    );

    assert(!action(r, 'budgetConfirm'));
    assert(!result(r));

    assert.match(
        JSON.stringify(r),
        /could not identify the new financial assumption/i
    );

    assert.equal(p.snapshot().budget.confirmed, false);

    const staleResponse = await p.act(oldConfirm);

    assert.match(JSON.stringify(staleResponse), /stale/i);
    assert(!calls.some(c => c.body));

    r = await p.sendText('Change my budget to RM90,000.');

    assert(action(r, 'budgetConfirm'));
    assert(!calls.some(c => c.body));

    r = await p.act(action(r, 'budgetConfirm'));

    assert.equal(result(r).totals.fundingSurplus, '2700.00');
    assert.equal(calls.filter(c => c.body).length, 1);
});


test('7D.2 unresolved adjustment remains blocked after a confirmation request', async t => {
    const { p, calls } = await harness(t);

    let r = await ready(p);

    r = await p.sendText(
        'Change my budget to a higher amount.'
    );

    assert(!action(r, 'budgetConfirm'));

    r = await p.sendText('Confirm these planning assumptions');

    assert(
        !action(r, 'budgetConfirm'),
        'An unresolved adjustment must not restore old confirmation authority'
    );

    assert(!result(r));
    assert(!calls.some(c => c.body));
});


test('8A previous personal budget explains privacy without silently creating a new plan',async t=>{const{p,calls}=await harness(t);const r=await p.sendText('Show my previous budget.');assert.match(JSON.stringify(r),/not saved/);assert(action(r,'budgetNew'));assert.equal(p.snapshot().budget.active,false);assert(!calls.some(c=>c.body));const next=await p.act(action(r,'budgetNew'));assert.match(JSON.stringify(next),/Which programme/);assert.equal(p.snapshot().budget.active,true);});
test('8A incomplete confirmation asks for the unresolved amount and preserves the manual authority guard',async t=>{const{p,calls}=await harness(t);await ready(p);await p.sendText('Change my budget to a higher amount.');const r=await p.sendText('Confirm these planning assumptions');assert(!action(r,'budgetConfirm'));assert.doesNotMatch(JSON.stringify(r),/Use the confirmation button/);assert.match(JSON.stringify(r),/value|amount|valid/);assert(!calls.some(c=>c.body));const next=await p.sendText('Change my budget to RM120,000.');assert(action(next,'budgetConfirm'));const d=result(await p.act(action(next,'budgetConfirm')));assert.equal(d.totals.availableFunding,'120000.00');});
