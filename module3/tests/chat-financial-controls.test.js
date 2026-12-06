'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const model = require('../data/simulation/ig-model.portable.json');
const awards = require('../data/simulation/award-fixtures');
const { resolvePathway } = require('../backend/finance/estimator');
const { createFinancialService } = require('../backend/finance/service');
const { estimate: validateEstimate } = require('../backend/api/validation');
const paths = { 'chat-provider.js': 'frontend/chatbot/chat-provider.js', 'chat-interpret.js': 'frontend/chatbot/chat-interpret.js', 'financial-core.js': 'frontend/assets/financial-core.js', 'api.js': 'frontend/assets/api.js' };
function esm(name) { const code = fs.readFileSync(path.join(root, paths[name]), 'utf8').replace(/from '(\.\/[^']+\.js)'/g, (_m, p) => 'from ' + JSON.stringify(esm(p.slice(2)))); return 'data:text/javascript;base64,' + Buffer.from(code).toString('base64'); }
const view = c => ({ courseCode: c.code, name: c.name, credits: c.credits, electiveGroup: c.electiveGroup });
const groups = Object.entries(model.electiveGroups).map(([id, g]) => ({ id, requiredChoicesInModel: g.count, courseCodes: g.codes, defaultCourseCodes: g.defaultCodes }));
const plan = { electiveGroups: groups, terms: resolvePathway().map(t => ({ term: t.term, year: t.modelledYear, trimesterInYear: t.trimesterInYear, selectedCourses: t.codes.map(code => view(model.courses[code])) })) };
const get = (r, type) => r.messages.find(m => m.type === type);
const configuration = (r) => get(r, 'financialConfig');
const configAction = (card, configuration) => ({ type: 'financialConfig', configId: card.configId, configuration });
const defaults = { includePeriodCharges: false, includeDeposit: false, includeTax: false };
const facts = { qualification: 'STPM', gradeACount: 4, intakeId: 'simulation-cohort', admitted: true, applicationDate: '2026-12-05' };
async function setup() {
  const calls = []; let consent = false;
  const service = createFinancialService();
  const api = {
    readCapabilities: async () => require('../backend/finance/programme-registry').programmeCapabilities(), setSimulationConsent(value) { consent = value; }, async readOfficial() { return { mode: 'official', status: 'unavailable', information: null }; },
    async readSimulation(resource) { assert.equal(consent, true); return { programmes: { programmes: [model.programme] }, courses: { courses: Object.values(model.courses).map(view) }, 'study-plan': plan, model: { transfer: model.transfer }, scholarships: awards }[resource]; },
    async writeSimulation(resource, body) { assert.equal(consent, true); calls.push({ resource, body }); assert.equal(resource, 'estimate'); return service({ ...validateEstimate({ ...body, mode: 'simulation' }), action: 'estimate' }); }
  };
  const { createSimulatedProvider } = await import(esm('chat-provider.js'));
  return { p: createSimulatedProvider({ api }), calls };
}
async function open(p, category = 'Malaysian') {
  await p.sendText('ISE ' + category + ' full programme tuition fees');
  const r = await p.act({ type: 'inquiry', inquiry: 'advanced' });
  const offer = r.messages.flatMap(m => m.actions || []).find(a => a.type === 'accept');
  assert(offer, 'explicit consent offer required');
  const result = await p.act(offer); const card = configuration(result); assert(card, 'financial configuration expected'); return card;
}
test('no configuration without explicit consent; no synthetic API call', async () => {
  const { p, calls } = await setup(); const r = await p.act({ type: 'inquiry', inquiry: 'advanced' }); assert(!get(r, 'handoff')); assert(!configuration(r));
  assert(!get(await p.act({ type: 'financialConfig', configId: 'fake', configuration: { scope: 'programme', ...defaults } }), 'estimate')); assert.equal(calls.length, 0); assert.equal(p.snapshot().consent, false);
});
test('international selected course and tax use real estimator', async () => {
  const { p, calls } = await setup(); const card = await open(p, 'international'); assert.equal(calls.length, 0);
  const result = get(await p.act(configAction(card, { scope: 'courses', courseCodes: ['UCCA3053'], ...defaults, includeTax: true })), 'estimate').data;
  assert.equal(result.totals.tuition, '1635.73'); assert.equal(result.totals.tax, '98.14'); assert.equal(result.totals.cashRequired, '1733.87'); assert.equal(calls.length, 1);
});
test('trimester credit transfer and period charges', async () => {
  const { p } = await setup(); const card = await open(p);
  const result = get(await p.act(configAction(card, { scope: 'trimester', term: 1, ...defaults, includePeriodCharges: true, includeDeposit: true, transfers: [{ courseCode: 'UCCD1004', approvedCredits: 2, approved: true }] })), 'estimate').data;
  assert.equal(result.totals.tuition, '4577.42'); assert.equal(result.totals.processing, '100.00'); assert.equal(result.totals.educationalLiability, '5387.42'); assert.equal(result.totals.cashRequired, '5687.42');
});
test('custom elective selection retains backend calculation', async () => {
  const { p } = await setup(); const card = await open(p); const electives = Object.fromEntries(groups.map(g => [g.id, g.defaultCourseCodes])); electives.option2 = ['UCCD3084'];
  const data = get(await p.act(configAction(card, { scope: 'programme', ...defaults, includePeriodCharges: true, includeDeposit: true, electives })), 'estimate').data;
  assert.equal(data.totals.educationalLiability, '58475.08'); assert(data.lines.some(l => l.courseCode === 'UCCD3084'));
});
test('hypothetical exemption uses replacement and no exemption discount', async () => {
  const { p } = await setup(); const card = await open(p);
  const data = get(await p.act(configAction(card, { scope: 'courses', courseCodes: ['UCCA3053'], ...defaults, exemptions: [{ courseCode: 'UCCA3053', replacementCode: 'UCCD2063', approved: true }] })), 'estimate').data;
  assert.equal(data.adjustments[0].replacementCourseCode, 'UCCD2063'); assert.equal(data.adjustments[0].exemptionDiscount, '0.00'); assert.equal(data.totals.educationalLiability, '1373.23');
});
test('integrated scholarship calculation reuses customized scope and transfer', async () => {
  const { p, calls } = await setup(); const card = await open(p);
  const gross = get(await p.act(configAction(card, { scope: 'trimester', term: 1, ...defaults, includePeriodCharges: true, transfers: [{ courseCode: 'UCCD1004', approvedCredits: 2, approved: true }] })), 'estimate').data;
  assert.equal(gross.totals.refundableDeposit, '0.00');
  assert(get(await p.act({ type: 'inquiry', inquiry: 'net' }), 'facts'));
  const net = get(await p.act({ type: 'facts', facts }), 'estimate').data;
  assert.equal(net.totals.cashRequired, gross.totals.cashRequired); assert.equal(net.scholarships.discount, '2000.00'); assert.equal(net.scholarships.cashRequired, '3387.42'); assert.equal(calls.at(-1).body.transfers[0].approvedCredits, 2);
});
test('stale configurations cannot trigger new estimates; withdrawal revokes consent', async () => {
  const { p, calls } = await setup(); const card = await open(p); const newer = configuration(await p.act({ type: 'inquiry', inquiry: 'advanced' })); assert.notEqual(card.configId, newer.configId);
  const v = { scope: 'programme', ...defaults }; assert(!get(await p.act(configAction(card, v)), 'estimate')); assert.equal(calls.length, 0);
  await p.act({ type: 'withdraw' }); assert(!get(await p.act(configAction(newer, v)), 'estimate')); assert.equal(calls.length, 0); assert.equal(p.snapshot().consent, false);
});
test('category changes require fresh consent and invalidate previous configuration', async () => {
  const { p, calls } = await setup(); const card = await open(p); const r = await p.act({ type: 'set', field: 'studentCategory', value: 'international' }); assert.equal(p.snapshot().consent, false); assert.equal(calls.length, 0);
  const offer = r.messages.flatMap(m => m.actions || []).find(a => a.type === 'accept'); assert(offer);
  assert(!get(await p.act(configAction(card, { scope: 'programme', ...defaults })), 'estimate'));
  const fresh = configuration(await p.act(offer)); assert(fresh); assert.equal(fresh.context.studentCategory, 'international');
});
test('malformed options do not reach the estimator; invalid adjustments cannot produce a result', async () => {
  const { p, calls } = await setup(); let card = await open(p);
  assert(!get(await p.act(configAction(card, { scope: 'courses', courseCodes: ['UCCA3053'], ...defaults, includeDeposit: true })), 'estimate')); assert.equal(calls.length, 0);
  card = configuration(await p.act({ type: 'inquiry', inquiry: 'advanced' }));
  const result = await p.act(configAction(card, { scope: 'courses', courseCodes: ['UCCA3053'], ...defaults, transfers: [{ courseCode: 'UCCA3053', approvedCredits: 4, approved: true }] })); assert(!get(result, 'estimate')); assert.match(JSON.stringify(result), /could not complete/i);
});


const tuitionScenarios = [
  {
    category: 'Malaysian',
    configuration: {
      scope: 'courses',
      courseCodes: ['UCCA3053'],
      ...defaults
    },
    expected: {
      tuition: '1373.23',
      educationalLiability: '1373.23',
      cashRequired: '1373.23'
    }
  },
  {
    category: 'Malaysian',
    configuration: {
      scope: 'trimester',
      term: 1,
      ...defaults,
      includePeriodCharges: true,
      includeDeposit: true
    },
    expected: {
      tuition: '5492.91',
      educationalLiability: '6202.91',
      refundableDeposit: '300.00',
      cashRequired: '6502.91'
    }
  },
  {
    category: 'Malaysian',
    configuration: {
      scope: 'programme',
      ...defaults,
      includePeriodCharges: true,
      includeDeposit: true
    },
    expected: {
      educationalLiability: '58450.08',
      refundableDeposit: '300.00',
      cashRequired: '58750.08'
    }
  },
  {
    category: 'international',
    configuration: {
      scope: 'courses',
      courseCodes: ['UCCA3053'],
      ...defaults
    },
    expected: {
      tuition: '1635.73',
      educationalLiability: '1635.73',
      cashRequired: '1635.73'
    }
  },
  {
    category: 'international',
    configuration: {
      scope: 'trimester',
      term: 1,
      ...defaults,
      includePeriodCharges: true,
      includeDeposit: true
    },
    expected: {
      tax: '0.00'
    }
  },
  {
    category: 'international',
    configuration: {
      scope: 'programme',
      ...defaults,
      includePeriodCharges: true,
      includeDeposit: true
    },
    expected: {
      educationalLiability: '81950.08',
      refundableDeposit: '500.00',
      cashRequired: '82450.08'
    }
  }
];

for (const scenario of tuitionScenarios) {
  test(
    `tuition baseline: ${scenario.category} ${scenario.configuration.scope}`,
    async () => {
      const { p, calls } = await setup();
      const card = await open(p, scenario.category);

      assert.equal(calls.length, 0);

      const response = await p.act(
        configAction(card, scenario.configuration)
      );

      const result = get(response, 'estimate')?.data;

      assert.ok(result, JSON.stringify(response));

      assert.equal(result.status, 'estimated');
      assert.equal(result.mode, 'simulation');
      assert.equal(
        result.classification,
        'synthetic_simulation'
      );

      assert.equal(
        result.studentCategory,
        scenario.category
      );

      assert.equal(
        result.scope,
        scenario.configuration.scope
      );

      for (const [key, expected] of Object.entries(
        scenario.expected
      )) {
        assert.equal(result.totals[key], expected, key);
      }

      const toCents = value => {
        assert.match(value, /^\d+\.\d{2}$/);
        return BigInt(value.replace('.', ''));
      };

      const totals = result.totals;

      assert.equal(
        toCents(totals.educationalLiability),
        toCents(totals.tuition) +
        toCents(totals.mandatoryOther) +
        toCents(totals.processing) +
        toCents(totals.tax)
      );

      assert.equal(
        toCents(totals.cashRequired),
        toCents(totals.educationalLiability) +
        toCents(totals.refundableDeposit)
      );

      assert.equal(
        result.lines.reduce(
          (sum, line) => sum + toCents(line.amount),
          0n
        ),
        toCents(totals.cashRequired)
      );

      assert.equal(calls.length, 1);
      assert.equal(
        calls[0].body.programmeId,
        'utar-ise-kampar'
      );
    }
  );
}


test('full course transfer removes tuition but retains processing charge', async () => {
  const { p } = await setup();
  const card = await open(p);

  const response = await p.act(configAction(card, {
    scope: 'courses',
    courseCodes: ['UCCA3053'],
    ...defaults,
    transfers: [{
      courseCode: 'UCCA3053',
      approvedCredits: 3,
      approved: true
    }]
  }));

  const data = get(response, 'estimate')?.data;
  assert.ok(data, JSON.stringify(response));

  assert.equal(data.totals.tuition, '0.00');
  assert.equal(data.totals.processing, '100.00');
  assert.equal(data.totals.educationalLiability, '100.00');
  assert.equal(data.totals.cashRequired, '100.00');
});

test('multiple transferred courses incur separate processing charges', async () => {
  const { p } = await setup();
  const card = await open(p);

  const response = await p.act(configAction(card, {
    scope: 'courses',
    courseCodes: ['UCCA3053', 'UCCD1004'],
    ...defaults,
    transfers: [
      {
        courseCode: 'UCCA3053',
        approvedCredits: 1,
        approved: true
      },
      {
        courseCode: 'UCCD1004',
        approvedCredits: 2,
        approved: true
      }
    ]
  }));

  const data = get(response, 'estimate')?.data;
  assert.ok(data, JSON.stringify(response));

  assert.equal(data.totals.processing, '200.00');

  const transfers = data.adjustments.filter(
    item => item.type === 'transfer'
  );

  assert.equal(transfers.length, 2);
  assert.equal(
    transfers.reduce((sum, item) => sum + item.credits, 0),
    3
  );
});


test('transfer limit accepts exactly 12 credits', async () => {
  const { p } = await setup();
  const card = await open(p);

  const codes = [
    'UCCD1004',
    'UCCD1024',
    'UCCD2044'
  ];

  const response = await p.act(configAction(card, {
    scope: 'courses',
    courseCodes: codes,
    ...defaults,
    transfers: codes.map(courseCode => ({
      courseCode,
      approvedCredits: 4,
      approved: true
    }))
  }));

  const data = get(response, 'estimate')?.data;
  assert.ok(data, JSON.stringify(response));

  assert.equal(data.totals.tuition, '0.00');
  assert.equal(data.totals.processing, '300.00');
  assert.equal(data.totals.cashRequired, '300.00');
});

test('transfer limit rejects more than 12 credits', async () => {
  const { p } = await setup();
  const card = await open(p);

  const response = await p.act(configAction(card, {
    scope: 'courses',
    courseCodes: [
      'UCCD1004',
      'UCCD1024',
      'UCCD2044',
      'UCCA3053'
    ],
    ...defaults,
    transfers: [
      {
        courseCode: 'UCCD1004',
        approvedCredits: 4,
        approved: true
      },
      {
        courseCode: 'UCCD1024',
        approvedCredits: 4,
        approved: true
      },
      {
        courseCode: 'UCCD2044',
        approvedCredits: 4,
        approved: true
      },
      {
        courseCode: 'UCCA3053',
        approvedCredits: 1,
        approved: true
      }
    ]
  }));

  assert.equal(get(response, 'estimate'), undefined);
});


const invalidAdjustmentScenarios = [
  {
    name: 'transfer without hypothetical approval',
    transfers: [{
      courseCode: 'UCCA3053',
      approvedCredits: 1,
      approved: false
    }]
  },
  {
    name: 'transfer for an unselected course',
    transfers: [{
      courseCode: 'UCCD1004',
      approvedCredits: 1,
      approved: true
    }]
  },
  {
    name: 'duplicate transfer for the same course',
    transfers: [
      {
        courseCode: 'UCCA3053',
        approvedCredits: 1,
        approved: true
      },
      {
        courseCode: 'UCCA3053',
        approvedCredits: 1,
        approved: true
      }
    ]
  },
  {
    name: 'fractional transferred credits',
    transfers: [{
      courseCode: 'UCCA3053',
      approvedCredits: 1.5,
      approved: true
    }]
  },
  {
    name: 'replacement with different credit value',
    exemptions: [{
      courseCode: 'UCCA3053',
      replacementCode: 'UCCD1004',
      approved: true
    }]
  },
  {
    name: 'replacement without hypothetical approval',
    exemptions: [{
      courseCode: 'UCCA3053',
      replacementCode: 'UCCD2063',
      approved: false
    }]
  },
  {
    name: 'transfer and exemption on the same course',
    transfers: [{
      courseCode: 'UCCA3053',
      approvedCredits: 1,
      approved: true
    }],
    exemptions: [{
      courseCode: 'UCCA3053',
      replacementCode: 'UCCD2063',
      approved: true
    }]
  }
];

for (const scenario of invalidAdjustmentScenarios) {
  test(`rejects ${scenario.name}`, async () => {
    const { p } = await setup();
    const card = await open(p);

    const response = await p.act(configAction(card, {
      scope: 'courses',
      courseCodes: ['UCCA3053'],
      ...defaults,
      transfers: scenario.transfers || [],
      exemptions: scenario.exemptions || []
    }));

    assert.equal(
      get(response, 'estimate'),
      undefined,
      JSON.stringify(response)
    );
    const reasons={
      'transfer without hypothetical approval':/hypothetical input/,
      'transfer for an unselected course':/selected course|credit quantity/,
      'duplicate transfer for the same course':/duplicates/,
      'fractional transferred credits':/integer/,
      'replacement with different credit value':/equal-credit replacement/,
      'replacement without hypothetical approval':/hypothetical input/,
      'transfer and exemption on the same course':/equal-credit replacement/
    };
    assert.match(JSON.stringify(response),reasons[scenario.name],scenario.name);

  });
}


test('all elective groups reject excessive selections', async () => {
  for (const group of groups) {
    if (
      group.courseCodes.length <=
      group.requiredChoicesInModel
    ) continue;

    const { p } = await setup();
    const card = await open(p);

    const electives = Object.fromEntries(
      groups.map(g => [
        g.id,
        [...g.defaultCourseCodes]
      ])
    );

    electives[group.id] = group.courseCodes.slice(
      0,
      group.requiredChoicesInModel + 1
    );

    const response = await p.act(configAction(card, {
      scope: 'programme',
      ...defaults,
      electives
    }));

    assert.equal(
      get(response, 'estimate'),
      undefined,
      `Excessive choices accepted for ${group.id}`
    );
  }
});

test('elective pathway rejects incomplete selections', async () => {
  const { p } = await setup();
  const card = await open(p);

  const electives = Object.fromEntries(
    groups.map(g => [
      g.id,
      [...g.defaultCourseCodes]
    ])
  );

  const group = groups.find(
    g => g.requiredChoicesInModel > 0
  );

  assert.ok(group);

  electives[group.id] = [];

  const response = await p.act(configAction(card, {
    scope: 'programme',
    ...defaults,
    electives
  }));

  assert.equal(get(response, 'estimate'), undefined);
});


test('named multiple awards are all retained, never silently reduced to the first name',async()=>{
 const {interpret}=await import(esm('chat-interpret.js'));
 assert.deepEqual(interpret('Apply partner tuition and partner resource awards').entities.awardIds,['sim-tuition-partner','sim-resource-partner']);
});
test('inline selection supports explicit pair, no-award baseline and stale selection denial',async()=>{
 const {p,calls}=await setup();await open(p);
 await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});
 let card=get(await p.act({type:'inquiry',inquiry:'awards'}),'awardSelection');assert(card);
 let result=get(await p.act({type:'selectAwards',selectionId:card.selectionId,mode:'selected',awardIds:['sim-tuition-partner','sim-resource-partner']}),'estimate').data;
 assert.equal(result.scholarships.discount,'649.29');assert.equal(result.scholarships.educationalLiability,'57800.79');
 assert.deepEqual(calls.at(-1).body.scholarships.awardIds,['sim-tuition-partner','sim-resource-partner']);
 const before=calls.length;assert(!get(await p.act({type:'selectAwards',selectionId:card.selectionId,mode:'none'}),'estimate'));assert.equal(calls.length,before);
 card=get(await p.act({type:'inquiry',inquiry:'awards'}),'awardSelection');
 result=get(await p.act({type:'selectAwards',selectionId:card.selectionId,mode:'none'}),'estimate').data;
 assert.equal(result.scholarships,undefined);assert.equal(result.totals.educationalLiability,'58450.08');assert.equal(calls.at(-1).body.scholarships,undefined);
});
test('inline prohibited award pair preserves gross and leaves all net amounts null',async()=>{
 const {p}=await setup();await open(p);await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});
 const card=get(await p.act({type:'inquiry',inquiry:'awards'}),'awardSelection');
 const data=get(await p.act({type:'selectAwards',selectionId:card.selectionId,mode:'selected',awardIds:['sim-merit','sim-fixed']}),'estimate').data;
 assert.equal(data.totals.educationalLiability,'58450.08');assert.equal(data.scholarships.reason,'stacking_not_authorized');
 for(const key of ['discount','educationalLiability','cashRequired'])assert.equal(data.scholarships[key],null);
});
test('all elective groups support valid alternatives and reject invalid counts for the intended reason',async()=>{
 for(const g of groups){const {p}=await setup();let card=await open(p);const electives=Object.fromEntries(groups.map(x=>[x.id,[...x.defaultCourseCodes]]));electives[g.id]=g.courseCodes.slice(-g.requiredChoicesInModel);
 let response=await p.act(configAction(card,{scope:'programme',...defaults,electives}));assert(get(response,'estimate'),JSON.stringify(response));
 card=configuration(await p.act({type:'inquiry',inquiry:'advanced'}));electives[g.id]=[];
 response=await p.act(configAction(card,{scope:'programme',...defaults,electives}));assert(!get(response,'estimate'));assert.match(JSON.stringify(response),new RegExp(g.id+' must contain 1 to '+g.requiredChoicesInModel+' items'));
 }
});
test('changing configured scope drops earlier transfers instead of charging hidden adjustments',async()=>{
 const {p}=await setup();let card=await open(p);
 let result=get(await p.act(configAction(card,{scope:'trimester',term:1,...defaults,transfers:[{courseCode:'UCCD1004',approvedCredits:2,approved:true}]})),'estimate');assert(result);
 await p.act({type:'set',field:'scope',value:'programme'});assert.equal(p.snapshot().consent,false);assert.equal(p.snapshot().context.financialOptions,undefined);
});


test('comparison amounts and selected combination retain the customized scenario',async()=>{
 const {p,calls}=await setup();const card=await open(p);
 await p.act(configAction(card,{scope:'programme',...defaults,includePeriodCharges:true,includeDeposit:true,electives:{option2:['UCCD3084']}}));
 await p.act({type:'inquiry',inquiry:'compare'});const message=get(await p.act({type:'facts',facts}),'comparison');assert(message);
 const d=message.data,rows=d.scholarships.comparisonScenarios;assert.equal(d.totals.educationalLiability,'58475.08');assert.equal(d.financialIdentity.modelVersion,'ig-hybrid-v1');
 assert.equal(rows.find(r=>r.selectionType==='baseline').cashRequired,'58775.08');
 const merit=rows.find(r=>r.scenarioId==='sim-merit');assert.equal(merit.discount,'4000.00');assert.equal(merit.educationalLiability,'54475.08');
 const pair=rows.find(r=>r.selectionType==='authorized_combination');assert.equal(pair.discount,'649.29');assert.equal(rows.filter(r=>r.selectionType==='authorized_combination').length,1);
 const unknown=rows.find(r=>r.scenarioId==='sim-discretionary');assert.equal(unknown.eligibilityStatus,'satisfied');assert.equal(unknown.reason,'benefit_not_calculable');assert.equal(unknown.cashRequired,null);
 const selected=get(await p.act({type:'selectComparison',comparisonId:message.comparisonId,scenarioId:pair.scenarioId}),'estimate').data;
 assert.equal(selected.scholarships.cashRequired,pair.cashRequired);assert.deepEqual(calls.at(-1).body.electives,{option2:['UCCD3084']});
 const count=calls.length;assert(!get(await p.act({type:'selectComparison',comparisonId:message.comparisonId,scenarioId:'sim-merit'}),'estimate'));assert.equal(calls.length,count);
});
test('comparison missing facts stay unknown and baseline can be selected without inventing facts',async()=>{
 const {p}=await setup();await open(p);await p.act({type:'inquiry',inquiry:'compare'});const m=get(await p.act({type:'facts',facts:{}}),'comparison');assert(m);
 assert(m.data.scholarships.comparisonScenarios.some(r=>r.status==='insufficient_information'));
 const d=get(await p.act({type:'selectComparison',comparisonId:m.comparisonId,scenarioId:'no-scholarship'}),'estimate').data;
 assert.equal(d.scholarships,undefined);assert.equal(d.totals.cashRequired,'58750.08');
});
test('international comparison retains category eligibility and capped duration',async()=>{
 const {p}=await setup();await open(p,'international');await p.act({type:'inquiry',inquiry:'compare'});
 const d=get(await p.act({type:'facts',facts:{...facts,qualification:'A-Level',gradeACount:3}}),'comparison').data;
 const rows=d.scholarships.comparisonScenarios;assert.equal(rows.find(r=>r.scenarioId==='sim-international-merit').discount,'1500.00');assert.equal(rows.find(r=>r.scenarioId==='sim-merit').eligibilityStatus,'not_satisfied');
});


test('chat timeline retains the selected award and exact full-programme scenario',async()=>{
 const {p,calls}=await setup();const card=await open(p);
 await p.act(configAction(card,{scope:'programme',...defaults,includePeriodCharges:true,includeDeposit:true,electives:{option2:['UCCD3084']}}));
 await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});
 const d=get(await p.act({type:'inquiry',inquiry:'timeline'}),'timeline').data;
 assert.equal(d.timeline.totals.grossEducationalLiability,'58475.08');assert.equal(d.timeline.totals.scholarshipReduction,'4000.00');assert.equal(d.timeline.totals.cashRequired,'54775.08');assert.deepEqual(calls.at(-1).body.electives,{option2:['UCCD3084']});
});
test('chat timeline keeps unknown awards unknown and refuses scope substitution',async()=>{
 const {p,calls}=await setup();await open(p);await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});
 let card=get(await p.act({type:'inquiry',inquiry:'awards'}),'awardSelection');await p.act({type:'selectAwards',selectionId:card.selectionId,mode:'selected',awardIds:['sim-discretionary']});
 let r=await p.act({type:'inquiry',inquiry:'timeline'});assert.equal(get(r,'timeline').data.timeline.totals.cashRequired,null);
 card=get(await p.act({type:'inquiry',inquiry:'advanced'}),'financialConfig');await p.act(configAction(card,{scope:'trimester',term:1,...defaults}));
 const count=calls.length;r=await p.act({type:'inquiry',inquiry:'timeline'});assert(!get(r,'timeline'));assert.match(JSON.stringify(r),/full-programme estimate/);assert.equal(calls.length,count);
});


test('category change clears the previous category award selection before new consent',async()=>{
 const {p}=await setup();await open(p);await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});
 const a=get(await p.act({type:'inquiry',inquiry:'awards'}),'awardSelection');await p.act({type:'selectAwards',selectionId:a.selectionId,mode:'selected',awardIds:['sim-fixed']});
 await p.act({type:'set',field:'studentCategory',value:'international'});assert.equal(p.snapshot().consent,false);assert.equal(p.snapshot().context.awardIds,undefined);assert.equal(p.snapshot().context.awardMode,undefined);
});


test('an unresolved second named award never silently calculates a partial combination',async()=>{
 const {p,calls}=await setup();await open(p);await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});const before=calls.length;
 const r=await p.sendText('Apply merit award and Imaginary Unicorn award');assert(!get(r,'estimate'));assert.equal(calls.length,before);assert.match(JSON.stringify(r),/No partial selection/);
});


test('explicit unsupported programme clears facts, consent and all stale financial controls',async()=>{
 const {p,calls}=await setup();const config=await open(p);await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});
 const comparison=get(await p.act({type:'inquiry',inquiry:'compare'}),'comparison');const chooser=get(await p.act({type:'inquiry',inquiry:'awards'}),'awardSelection');const before=calls.length;
 const denied=await p.act({type:'set',field:'programmeId',value:'utar-cs-kampar'});assert.match(JSON.stringify(denied),/reference-only/);assert.equal(p.snapshot().consent,false);assert.deepEqual(p.snapshot().facts,{});assert.equal(p.snapshot().context.financialOptions,undefined);
 assert(!get(await p.act(configAction(config,{scope:'programme',...defaults})),'estimate'));
 assert(!get(await p.act({type:'selectComparison',comparisonId:comparison.comparisonId,scenarioId:'no-scholarship'}),'estimate'));
 assert(!get(await p.act({type:'selectAwards',selectionId:chooser.selectionId,mode:'none',awardIds:[]}),'estimate'));
 assert.equal(calls.length,before);assert.equal(p.snapshot().consent,false);
});
test('selected model identity accompanies configured requests and all completed financial cards',async()=>{
 const {p,calls}=await setup();const c=await open(p);let r=get(await p.act(configAction(c,{scope:'programme',...defaults})),'estimate');
 assert.equal(calls.at(-1).body.modelVersion,'ig-hybrid-v1');assert.equal(calls.at(-1).body.variantId,'conventional');assert.equal(r.data.financialIdentity.variantId,'conventional');
 await p.act({type:'inquiry',inquiry:'net'});await p.act({type:'facts',facts});r=get(await p.act({type:'inquiry',inquiry:'compare'}),'comparison');assert.equal(r.data.financialIdentity.programmeId,'utar-ise-kampar');
 r=get(await p.act({type:'inquiry',inquiry:'timeline'}),'timeline');assert.equal(r.data.timeline.financialIdentity.modelVersion,'ig-hybrid-v1');
});
