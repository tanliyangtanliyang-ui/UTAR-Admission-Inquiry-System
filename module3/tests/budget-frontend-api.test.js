
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { once } = require('node:events');

const { createApp } = require('../backend/app');
const { browserFile } = require('../config/frontend-assets');

const catalogue = require(
  '../data/reference/academic-catalogue.json'
);

const { planProgrammeBudget } = require(
  '../backend/finance/budget-planner'
);

async function loadApi() {
  const source = fs.readFileSync(
    browserFile('api.js'),
    'utf8'
  );

  return import(
    'data:text/javascript;base64,' +
    Buffer.from(source).toString('base64')
  );
}

const offering = catalogue.offerings.find(
  item =>
    item.referenceProgrammeId === 'utar-cs-kampar'
);

assert.ok(offering);

const baseline = {
  offeringId: offering.offeringId,
  studentCategory: 'Malaysian',
  planningMonths: 36,
  monthlyLivingExpenses: '800.00',
  additionalExpenses: '0.00',
  personalBudget: '80000.00',
  hypotheticalScholarship: '0.00',
  hypotheticalLoan: '0.00'
};

async function harness(t, academicReference = true) {
  const server = createApp().listen(0, '127.0.0.1');

  await once(server, 'listening');

  t.after(() =>
    new Promise(resolve => server.close(resolve))
  );

  const base =
    'http://127.0.0.1:' + server.address().port;

  const original = globalThis.fetch;
  const calls = [];

  t.mock.method(
    globalThis,
    'fetch',
    (url, options) => {
      calls.push({ url, options });
      return original(new URL(url, base), options);
    }
  );

  const { createFinancialApi } = await loadApi();

  const api = createFinancialApi(
    '/api/module3',
    { academicReference }
  );

  return { api, calls };
}

test('frontend adapter reproduces backend budget', async t => {
  const { api, calls } = await harness(t);

  const result = await api.planBudget(baseline);

  assert.deepEqual(
    result,
    planProgrammeBudget({
      ...baseline,
      mode: 'academic_reference'
    })
  );

  assert.equal(result.status, 'available');
  assert.equal(result.totals.grossPlanningCost, '87300.00');
  assert.equal(result.totals.fundingShortfall, '7300.00');

  assert.equal(calls.length, 1);

  assert.equal(
    calls[0].url,
    '/api/module3/reference/programme-budget'
  );

  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.cache, 'no-store');

  assert.equal(
    JSON.parse(calls[0].options.body).mode,
    'academic_reference'
  );
});

test('budget planning does not grant simulation consent', async t => {
  const { api, calls } = await harness(t);

  await api.planBudget(baseline);

  await assert.rejects(
    api.readSimulation('programmes'),
    { code: 'CONSENT_REQUIRED' }
  );

  assert.equal(calls.length, 1);
});

test('official frontend cannot access budget planning', async t => {
  const { api, calls } = await harness(t, false);

  await assert.rejects(
    api.planBudget(baseline),
    { code: 'ACADEMIC_REFERENCE_REQUIRED' }
  );

  assert.equal(calls.length, 0);
});

test('explicit official and simulation modes are rejected', async t => {
  const { api, calls } = await harness(t);

  for (const mode of ['official', 'simulation']) {
    await assert.rejects(
      api.planBudget({ ...baseline, mode }),
      { code: 'INVALID_INPUT' }
    );
  }

  assert.equal(calls.length, 0);
});

test('unavailable budget is not treated as zero cost', async t => {
  const { api } = await harness(t);

  const result = await api.planBudget({
    ...baseline,
    offeringId: 'unknown-offering'
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.totals, null);
  assert.equal(result.officialCalculationsEnabled, false);
});

test('backend validation errors reach frontend safely', async t => {
  const { api } = await harness(t);

  await assert.rejects(
    api.planBudget({
      ...baseline,
      monthlyLivingExpenses: '-1'
    }),
    { code: 'INVALID_INPUT', status: 400 }
  );
});

test('missing assumptions are not silently supplied', async t => {
  const { api } = await harness(t);

  const body = { ...baseline };
  delete body.hypotheticalLoan;

  await assert.rejects(
    api.planBudget(body),
    { code: 'INVALID_INPUT', status: 400 }
  );
});

test('international budget retains its own reference', async t => {
  const { api } = await harness(t);

  const result = await api.planBudget({
    ...baseline,
    studentCategory: 'international'
  });

  assert.equal(
    result.totals.indicativeProgrammeFee,
    '82050.00'
  );

  assert.match(result.reference.taxNote, /6% SST/);
});

test('existing academic reference remains accessible', async t => {
  const { api } = await harness(t);

  const result = await api.readInformation(
    'information/programme-fees',
    {
      programmeId: 'utar-cs-kampar',
      studentCategory: 'Malaysian'
    }
  );

  assert.equal(
    result.classification,
    'academic_reference_information'
  );

  assert.equal(result.records[0].data.amount, '58500.00');
});

test('budget request supports caller cancellation', async t => {
  const { api } = await harness(t);

  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    api.planBudget(baseline, controller.signal),
    { name: 'AbortError' }
  );
});

const invalidResponses = [
  [
    'wrong classification',
    data => {
      data.classification = 'synthetic_simulation';
    }
  ],
  [
    'official calculation authorization',
    data => {
      data.officialCalculationsEnabled = true;
    }
  ],
  [
    'simulation authorization',
    data => {
      data.detailedSimulationAuthorized = true;
    }
  ],
  [
    'invented eligibility',
    data => {
      data.eligibilityDetermination = 'eligible';
    }
  ],
  [
    'mismatched offering',
    data => {
      data.programme.offeringId = 'different-offering';
    }
  ],
  [
    'mismatched category',
    data => {
      data.programme.studentCategory = 'international';
    }
  ],
  [
    'mismatched duration',
    data => {
      data.assumptions.planningMonths = 48;
    }
  ],
  [
    'mismatched monetary assumption',
    data => {
      data.assumptions.personalBudget = '1.00';
    }
  ],
  [
    'numeric monetary result',
    data => {
      data.totals.netPlanningCost = 87300;
    }
  ],
  [
    'missing totals',
    data => {
      data.totals = null;
    }
  ],
  [
    'missing provenance',
    data => {
      data.reference.sources = [];
    }
  ],
  [
    'unsafe source URL',
    data => {
      data.reference.sources[0].url = 'javascript:void(0)';
    }
  ],
  [
    'wrong planner version',
    data => {
      data.plannerVersion = 'unknown-version';
    }
  ],
  [
    'wrong currency',
    data => {
      data.currency = 'USD';
    }
  ]
];

for (const [name, mutate] of invalidResponses) {
  test(`frontend rejects ${name}`, async t => {
    const data = structuredClone(
      planProgrammeBudget({
        ...baseline,
        mode: 'academic_reference'
      })
    );

    mutate(data);

    t.mock.method(
      globalThis,
      'fetch',
      async () => new Response(
        JSON.stringify(data),
        {
          status: 200,
          headers: {
            'content-type': 'application/json'
          }
        }
      )
    );

    const { createFinancialApi } = await loadApi();

    const api = createFinancialApi(
      '/api/module3',
      { academicReference: true }
    );

    await assert.rejects(
      api.planBudget(baseline),
      { code: 'INVALID_RESPONSE' }
    );
  });
}

test('unavailable response cannot contain monetary totals', async t => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(
      JSON.stringify({
        schemaVersion: 1,
        plannerVersion: 'programme-budget-v1',
        classification: 'academic_budget_planning',
        status: 'unavailable',
        reason: 'fee_reference_unavailable',
        officialCalculationsEnabled: false,
        totals: { netPlanningCost: '0.00' }
      }),
      { status: 200 }
    )
  );

  const { createFinancialApi } = await loadApi();

  const api = createFinancialApi(
    '/api/module3',
    { academicReference: true }
  );

  await assert.rejects(
    api.planBudget(baseline),
    { code: 'INVALID_RESPONSE' }
  );
});
