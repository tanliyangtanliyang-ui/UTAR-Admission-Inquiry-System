
'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

const { createApp } = require('../backend/app');

const catalogue = require(
  '../data/reference/academic-catalogue.json'
);

const {
  planProgrammeBudget
} = require('../backend/finance/budget-planner');

let server;
let base;

test('unexpected internal TypeError and reference RangeError are sanitized 500 errors, not invalid input',async t=>{
 const expectedLogs=[];t.mock.method(console,'error',(...args)=>expectedLogs.push(args));
 for(const failure of [()=>{throw new TypeError('private internal details');},input=>planProgrammeBudget(input,{readReference:()=>{throw new RangeError('private reference details');}})]){
  const app=createApp({budgetPlanner:failure}),s=app.listen(0,'127.0.0.1');await once(s,'listening');try{const r=await fetch('http://127.0.0.1:'+s.address().port+'/api/module3/reference/programme-budget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(baseline)}),data=await r.json();assert.equal(r.status,500);assert.equal(data.error.code,'INTERNAL_ERROR');assert(!JSON.stringify(data).includes('private'));}finally{await new Promise(r=>s.close(r));}
 }
 assert.deepEqual(expectedLogs,[['Module 3 request failed.'],['Module 3 request failed.']]);
});

before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');

  base =
    `http://127.0.0.1:${server.address().port}/api/module3`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close(error =>
        error ? reject(error) : resolve()
      );
    });
  }
});

function offeringId(programmeId) {
  const offering = catalogue.offerings.find(
    item => item.referenceProgrammeId === programmeId
  );

  assert.ok(offering);
  return offering.offeringId;
}

const baseline = {
  mode: 'academic_reference',
  offeringId: offeringId('utar-cs-kampar'),
  studentCategory: 'Malaysian',
  planningMonths: 36,
  monthlyLivingExpenses: '800.00',
  additionalExpenses: '0.00',
  personalBudget: '5000.00',
  hypotheticalScholarship: '0.00',
  hypotheticalLoan: '0.00'
};

async function request({
  body = baseline,
  raw,
  status = 200,
  headers = {},
  query = ''
} = {}) {
  const response = await fetch(
    base + '/reference/programme-budget' + query,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...headers
      },
      body: raw ?? JSON.stringify(body),
      signal: AbortSignal.timeout(5000)
    }
  );

  const data = await response.json();

  assert.equal(
    response.status,
    status,
    JSON.stringify(data)
  );

  return { data, headers: response.headers };
}

test('budget API reproduces the CS calculation engine', async () => {
  const { data } = await request();

  assert.deepEqual(
    data,
    planProgrammeBudget(baseline)
  );

  assert.equal(data.status, 'available');
  assert.equal(
    data.classification,
    'academic_budget_planning'
  );

  assert.equal(
    data.totals.indicativeProgrammeFee,
    '58500.00'
  );

  assert.equal(
    data.totals.grossPlanningCost,
    '87300.00'
  );

  assert.equal(
    data.totals.fundingShortfall,
    '82300.00'
  );
});

test('ISE budget uses the academic reference', async () => {
  const { data } = await request({
    body: {
      ...baseline,
      offeringId: offeringId('utar-ise-kampar')
    }
  });

  assert.equal(
    data.totals.indicativeProgrammeFee,
    '58450.00'
  );

  assert.equal(data.detailedSimulationAuthorized, false);
});

test('international CS retains its own fee reference', async () => {
  const { data } = await request({
    body: {
      ...baseline,
      studentCategory: 'international'
    }
  });

  assert.equal(
    data.totals.indicativeProgrammeFee,
    '82050.00'
  );

  assert.match(data.reference.taxNote, /6% SST/);
});

test('scholarship and loan remain separate', async () => {
  const { data } = await request({
    body: {
      ...baseline,
      hypotheticalScholarship: '10000.00',
      hypotheticalLoan: '30000.00'
    }
  });

  assert.equal(data.totals.netPlanningCost, '77300.00');
  assert.equal(data.totals.availableFunding, '35000.00');
  assert.equal(data.totals.fundingShortfall, '42300.00');
});

test('unknown offering returns unavailable', async () => {
  const { data } = await request({
    body: {
      ...baseline,
      offeringId: 'unknown-offering'
    }
  });

  assert.equal(data.status, 'unavailable');
  assert.equal(data.totals, null);
});

test('unverified study mode is not substituted', async () => {
  const { data } = await request({
    body: {
      ...baseline,
      studyMode: 'full_time'
    }
  });

  assert.equal(data.status, 'unavailable');
  assert.equal(data.totals, null);
});

test('legacy undergraduate budget path rejects postgraduate scope', async () => {
  const offering = catalogue.offerings.find(
    item =>
      item.qualificationLevel === 'postgraduate' &&
      /Doctor of Philosophy.*Computer Science/i
        .test(item.displayLabel)
  );

  assert.ok(offering);

  const { data } = await request({
    body: {
      ...baseline,
      offeringId: offering.offeringId,
      studentCategory: 'international',
      studyMode: 'full_time'
    }
  });

  assert.equal(data.status, 'unavailable');
  assert.equal(data.totals, null);
});

const invalidCases = [
  ['negative expenses', { monthlyLivingExpenses: '-1' }],
  ['numeric money', { personalBudget: 5000 }],
  ['fractional cents', { additionalExpenses: '0.001' }],
  ['invalid duration', { planningMonths: 0 }],
  ['invalid category', { studentCategory: 'visitor' }],
  ['excess scholarship', { hypotheticalScholarship: '58500.01' }],
  ['fee override', { programmeFee: '1.00' }],
  ['official mode', { mode: 'official' }],
  ['simulation mode', { mode: 'simulation' }],
  ['unsupported intake', { intakeId: '2027-01' }],
  ['invented eligibility', { eligible: true }]
];

for (const [name, overrides] of invalidCases) {
  test(`budget API rejects ${name}`, async () => {
    const { data } = await request({
      body: { ...baseline, ...overrides },
      status: 400
    });

    assert.equal(data.error.code, 'INVALID_INPUT');
  });
}

test('missing assumptions are rejected', async () => {
  const body = { ...baseline };
  delete body.hypotheticalLoan;

  const { data } = await request({
    body,
    status: 400
  });

  assert.equal(data.error.code, 'INVALID_INPUT');
});

test('query parameters are rejected', async () => {
  const { data } = await request({
    query: '?programmeFee=1',
    status: 400
  });

  assert.equal(data.error.code, 'INVALID_INPUT');
});

test('malformed JSON is rejected', async () => {
  const { data } = await request({
    raw: '{',
    status: 400
  });

  assert.equal(data.error.code, 'INVALID_JSON');
});

test('top-level arrays are rejected', async () => {
  const { data } = await request({
    body: [baseline],
    status: 400
  });

  assert.equal(data.error.code, 'INVALID_INPUT');
});

test('oversized JSON is rejected', async () => {
  const { data } = await request({
    body: { padding: 'x'.repeat(17000) },
    status: 413
  });

  assert.equal(data.error.code, 'REQUEST_TOO_LARGE');
});

test('unsupported content type is rejected', async () => {
  const { data } = await request({
    raw: 'plain text',
    headers: { 'content-type': 'text/plain' },
    status: 415
  });

  assert.equal(data.error.code, 'UNSUPPORTED_MEDIA_TYPE');
});

test('compressed requests are rejected', async () => {
  const { data } = await request({
    raw: '{}',
    headers: { 'content-encoding': 'gzip' },
    status: 415
  });

  assert.equal(data.error.code, 'UNSUPPORTED_MEDIA_TYPE');
});

test('budget responses preserve security headers', async () => {
  const { headers } = await request({
    headers: { origin: 'https://different.example' }
  });

  assert.equal(headers.get('cache-control'), 'no-store');
  assert.equal(headers.get('x-powered-by'), null);
  assert.equal(
    headers.get('access-control-allow-origin'),
    null
  );
});

test('planning does not grant calculation authority', async () => {
  const { data } = await request();

  assert.equal(data.officialCalculationsEnabled, false);
  assert.equal(data.detailedSimulationAuthorized, false);
  assert.equal(data.eligibilityDetermination, 'not_evaluated');
  assert.ok(data.reference.sources.length > 0);
});

test('existing academic reference endpoint remains available', async () => {
  const response = await fetch(
    base +
    '/reference/programme-fees' +
    '?mode=academic_reference' +
    '&programmeId=utar-ise-kampar' +
    '&studentCategory=Malaysian'
  );

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.status, 'available');
  assert.equal(data.records[0].data.amount, '58450.00');
});

test('existing ISE simulation remains unchanged', async () => {
  const response = await fetch(base + '/estimate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      mode: 'simulation',
      studentCategory: 'Malaysian',
      scope: 'programme'
    })
  });

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.classification, 'synthetic_simulation');
  assert.equal(data.totals.educationalLiability, '58450.08');
  assert.equal(data.totals.refundableDeposit, '300.00');
  assert.equal(data.totals.cashRequired, '58750.08');
});
