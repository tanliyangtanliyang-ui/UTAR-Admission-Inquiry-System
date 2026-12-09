
'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
  browserFile,
  routes
} = require('../config/frontend-assets');

let interpretBudget;
let normalizeBudgetMoney;
let BUDGET_FIELDS;

before(async () => {
  const source = fs.readFileSync(
    browserFile('budget-intelligence.js'),
    'utf8'
  );

  const module = await import(
    'data:text/javascript;base64,' +
    Buffer.from(source).toString('base64')
  );

  interpretBudget = module.interpretBudget;
  normalizeBudgetMoney = module.normalizeBudgetMoney;
  BUDGET_FIELDS = module.BUDGET_FIELDS;
});

test('budget intelligence is explicitly allowlisted', () => {
  assert.equal(
    routes['/assets/budget-intelligence.js'],
    'frontend/assets/budget-intelligence.js'
  );

  assert.ok(
    fs.existsSync(browserFile('budget-intelligence.js'))
  );
});

const moneyCases = [
  ['RM80,000', '80000.00'],
  ['RM80k', '80000.00'],
  ['MYR 80.5k', '80500.00'],
  ['800', '800.00'],
  ['800.25', '800.25'],
  ['RM0', '0.00'],
  ['RM1.2m', '1200000.00'],
  ['RM 1,234.56', '1234.56'],
  ['-800', null],
  ['+800', null],
  ['800.001', null],
  ['80,00', null],
  ['1e3', null],
  ['unknown', null],
  ['', null],
  [800, null]
];

for (const [input, expected] of moneyCases) {
  test(`money normalization: ${JSON.stringify(input)}`, () => {
    assert.equal(
      normalizeBudgetMoney(input),
      expected
    );
  });
}

const entityCases = [
  [
    'My budget is RM80,000',
    { personalBudget: '80000.00' }
  ],
  [
    'Can I afford CS with RM80k?',
    { personalBudget: '80000.00' }
  ],
  [
    'Is RM80,000 enough for Computer Science?',
    { personalBudget: '80000.00' }
  ],
  [
    'RM800 per month',
    { monthlyLivingExpenses: '800.00' }
  ],
  [
    'My monthly living expenses are RM800.50',
    { monthlyLivingExpenses: '800.50' }
  ],
  [
    'RM800/month',
    { monthlyLivingExpenses: '800.00' }
  ],
  [
    'RM2,000 additional expenses',
    { additionalExpenses: '2000.00' }
  ],
  [
    'Additional expenses of RM2k',
    { additionalExpenses: '2000.00' }
  ],
  [
    'Assume a RM5k scholarship',
    { hypotheticalScholarship: '5000.00' }
  ],
  [
    'What if I receive RM10,000 in scholarships?',
    { hypotheticalScholarship: '10000.00' }
  ],
  [
    'Assume a PTPTN loan of RM20k',
    { hypotheticalLoan: '20000.00' }
  ],
  [
    'What if I borrow RM30,000?',
    { hypotheticalLoan: '30000.00' }
  ],
  [
    'No scholarship or loan',
    {
      hypotheticalScholarship: '0.00',
      hypotheticalLoan: '0.00'
    }
  ],
  [
    'No loan or scholarship',
    {
      hypotheticalScholarship: '0.00',
      hypotheticalLoan: '0.00'
    }
  ],
  [
    'No additional expenses',
    { additionalExpenses: '0.00' }
  ],
  [
    'RM800 per month for three years',
    {
      monthlyLivingExpenses: '800.00',
      planningMonths: 36
    }
  ],
  [
    'RM800 monthly for 1.5 years',
    {
      monthlyLivingExpenses: '800.00',
      planningMonths: 18
    }
  ]
];

for (const [input, expected] of entityCases) {
  test(`extracts: ${input}`, () => {
    const parsed = interpretBudget(input);

    assert.equal(parsed.intent, 'budget_planning');
    assert.deepEqual(parsed.entities, expected);
    assert.deepEqual(parsed.issues, []);
    assert.equal(parsed.requiresConfirmation, true);
  });
}

test('extracts all six assumptions in one turn', () => {
  const parsed = interpretBudget(
    'My budget is RM80k; ' +
    'RM800 per month for three years; ' +
    'additional expenses RM2000; ' +
    'assume a RM5000 scholarship; ' +
    'assume a RM20000 loan.'
  );

  assert.deepEqual(parsed.entities, {
    personalBudget: '80000.00',
    monthlyLivingExpenses: '800.00',
    additionalExpenses: '2000.00',
    hypotheticalScholarship: '5000.00',
    hypotheticalLoan: '20000.00',
    planningMonths: 36
  });

  assert.deepEqual(parsed.missing, []);
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.requiresConfirmation, true);
});

test('missing assumptions remain missing', () => {
  const parsed = interpretBudget('My budget is RM80k');

  assert.equal(parsed.missing.length, 5);

  assert.equal(
    Object.hasOwn(
      parsed.entities,
      'hypotheticalScholarship'
    ),
    false
  );

  assert.equal(
    Object.hasOwn(
      parsed.entities,
      'hypotheticalLoan'
    ),
    false
  );
});

test('active budget accepts duration follow-up', () => {
  const parsed = interpretBudget(
    'For three years',
    { active: true }
  );

  assert.equal(parsed.intent, 'update_budget');
  assert.equal(parsed.entities.planningMonths, 36);
});

test('active budget accepts an expected bare amount', () => {
  const parsed = interpretBudget(
    'RM800',
    {
      active: true,
      expectedField: 'monthlyLivingExpenses'
    }
  );

  assert.equal(parsed.intent, 'update_budget');

  assert.deepEqual(parsed.entities, {
    monthlyLivingExpenses: '800.00'
  });
});

test('active budget accepts expected months', () => {
  const parsed = interpretBudget(
    '36',
    {
      active: true,
      expectedField: 'planningMonths'
    }
  );

  assert.equal(parsed.intent, 'update_budget');
  assert.equal(parsed.entities.planningMonths, 36);
});

test('bare amount without an expected field is ambiguous', () => {
  const parsed = interpretBudget(
    'RM800',
    { active: true }
  );

  assert.equal(parsed.intent, null);
  assert.deepEqual(parsed.entities, {});
});

test('duration alone does not start budget planning', () => {
  const parsed = interpretBudget('Three years');

  assert.equal(parsed.intent, null);
  assert.deepEqual(parsed.entities, {});
});

test('explicit cancellation has no financial entities', () => {
  const parsed = interpretBudget(
    'Cancel my budget planning',
    { active: true }
  );

  assert.equal(parsed.intent, 'cancel_budget');
  assert.deepEqual(parsed.entities, {});
});

test('conflicting budget amounts require clarification', () => {
  const parsed = interpretBudget(
    'My budget is RM80k; my budget is RM90k'
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'personalBudget' &&
    issue.code === 'conflicting_values'
  ));

  assert.equal(
    Object.hasOwn(parsed.entities, 'personalBudget'),
    false
  );
});

test('repeated identical amounts are not conflicts', () => {
  const parsed = interpretBudget(
    'My budget is RM80k; my budget is RM80000'
  );

  assert.equal(parsed.entities.personalBudget, '80000.00');
  assert.deepEqual(parsed.issues, []);
});

test('negative budget is not converted into positive money', () => {
  const parsed = interpretBudget(
    'My budget is RM-800'
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'personalBudget'
  ));

  assert.equal(
    Object.hasOwn(parsed.entities, 'personalBudget'),
    false
  );
});

test('fractional cents are rejected', () => {
  const parsed = interpretBudget(
    'My budget is RM800.001'
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'personalBudget'
  ));

  assert.equal(
    Object.hasOwn(parsed.entities, 'personalBudget'),
    false
  );
});

test('excess planning duration is rejected', () => {
  const parsed = interpretBudget(
    'My budget is RM80k for 30 years'
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'planningMonths'
  ));

  assert.equal(
    Object.hasOwn(parsed.entities, 'planningMonths'),
    false
  );
});

test('zero duration is rejected', () => {
  const parsed = interpretBudget(
    'My budget is RM80k for 0 months'
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'planningMonths'
  ));
});

test('fractional months are rejected', () => {
  const parsed = interpretBudget(
    'My budget is RM80k for 1.5 months'
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'planningMonths'
  ));
});

test('conflicting durations require clarification', () => {
  const parsed = interpretBudget(
    'My budget is RM80k for 3 years or 4 years'
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'planningMonths' &&
    issue.code === 'conflicting_values'
  ));
});

const ordinaryInquiries = [
  'How much are Computer Science tuition fees?',
  'What are the ISE programme fees?',
  'What scholarships are available?',
  'Am I eligible for a RM5000 scholarship?',
  'How do I apply for PTPTN?',
  'What are the PTPTN requirements?',
  'What are the scholarship deadlines?',
  'Show me the Computer Science curriculum',
  'Calculate my first trimester fees',
  'I choose ISE academic simulation',
  'Withdraw simulation consent',
  'What are the admission requirements?',
  'Hello',
  'RM800'
];

for (const input of ordinaryInquiries) {
  test(`does not intercept: ${input}`, () => {
    const parsed = interpretBudget(input);

    assert.equal(parsed.intent, null);
    assert.deepEqual(parsed.entities, {});
  });
}

test('ordinary funding inquiry remains separate during budget planning', () => {
  const parsed = interpretBudget(
    'What scholarships are available?',
    { active: true }
  );

  assert.equal(parsed.intent, null);
});

test('actual award statement does not create hypothetical reduction', () => {
  const parsed = interpretBudget(
    'My scholarship is RM5000'
  );

  assert.equal(
    Object.hasOwn(
      parsed.entities,
      'hypotheticalScholarship'
    ),
    false
  );
});

test('invalid input is bounded', () => {
  for (const input of [
    null,
    123,
    {},
    '',
    'x'.repeat(601)
  ]) {
    const parsed = interpretBudget(input);

    assert.equal(parsed.intent, null);

    assert.ok(parsed.issues.some(issue =>
      issue.code === 'invalid_input'
    ));
  }
});

test('budget fields are immutable', () => {
  assert.equal(BUDGET_FIELDS.length, 6);
  assert.equal(Object.isFrozen(BUDGET_FIELDS), true);
});

test('extraction never grants calculation authority', () => {
  const parsed = interpretBudget(
    'My budget is RM80k; assume RM5000 scholarship'
  );

  assert.equal(parsed.requiresConfirmation, true);

  for (const field of [
    'consent',
    'officialCalculationsEnabled',
    'detailedSimulationAuthorized',
    'eligibilityDetermination',
    'programmeFee'
  ]) {
    assert.equal(Object.hasOwn(parsed, field), false);
    assert.equal(
      Object.hasOwn(parsed.entities, field),
      false
    );
  }
});

for (const [input, field] of [['My budget is RM80k or RM90k', 'personalBudget'], ['My budget is RM80,000 to RM90,000', 'personalBudget'], ['My budget is RM80 00', 'personalBudget'], ['My budget is RM1.2.3', 'personalBudget'], ['My budget is RM1e3', 'personalBudget'], ['My budget is RM999999999999m', 'personalBudget'], ['My budget is USD80000', 'personalBudget'], ['My budget is SGD80k', 'personalBudget'], ['Plan for -3 years', 'planningMonths'], ['Assume a 10% scholarship', 'hypotheticalScholarship'], ['Do not assume RM5000 scholarship', 'hypotheticalScholarship']]) test('hardening rejects partial or ambiguous value: ' + input, () => { const p = interpretBudget(input, { active: true }); assert(!Object.hasOwn(p.entities, field)); assert(p.issues.some(i => i.field === field)); });
test('space grouping and multiplier bounds follow the actual backend money contract', () => {
  assert.equal(normalizeBudgetMoney('RM80 000'), '80000.00'); assert.equal(interpretBudget('My budget is RM80 000').entities.personalBudget, '80000.00'); assert.equal(normalizeBudgetMoney('RM999999999999.99'), '999999999999.99'); assert.equal(normalizeBudgetMoney('RM1000000m'), null); assert.equal(normalizeBudgetMoney('RM999999999999k'), null);
});
test('loan repayments cannot be living expenses or new funding', () => {
  for (const text of ['RM500 loan repayment per month', 'My budget is RM80k; loan repayment RM500 per month', 'Assume loan repayment RM500 per month']) { const p = interpretBudget(text, { active: true }); assert(!p.entities.monthlyLivingExpenses); assert(!p.entities.hypotheticalLoan); }
});
test('hypothetical language is local and never converts a separate actual award or loan', () => {
  const p = interpretBudget('Assume a RM5000 scholarship; my loan is RM20000', { active: true }); assert.equal(p.entities.hypotheticalScholarship, '5000.00'); assert(!p.entities.hypotheticalLoan); assert(p.issues.some(i => i.field === 'hypotheticalLoan'));
});
test('corrections replace rejected values and distinct categories remain separate', () => {
  let p = interpretBudget('not RM800, make it RM1000', { active: true, expectedField: 'monthlyLivingExpenses' }); assert.equal(p.entities.monthlyLivingExpenses, '1000.00'); assert(!p.issues.length); p = interpretBudget('My budget is RM80k; monthly living expenses RM800; assume RM5000 scholarship'); assert.deepEqual(p.entities, { personalBudget: '80000.00', monthlyLivingExpenses: '800.00', hypotheticalScholarship: '5000.00' });
});
test('explicit removals are zero while unrelated academic numbers do not become assumptions', () => {
  assert.equal(interpretBudget('Remove the scholarship assumption', { active: true }).entities.hypotheticalScholarship, '0.00'); assert.equal(interpretBudget('Remove the loan assumption', { active: true }).entities.hypotheticalLoan, '0.00'); assert(!interpretBudget('The programme duration is 3 years', { active: true }).entities.planningMonths); assert(!interpretBudget('My academic year is 2027', { active: true }).entities.planningMonths);
});


/* Phase 7D.1 — Coordinated zero-value assumptions */

const coordinatedZeroCases = [
  'No additional expenses, scholarship or loan',
  'No additional expenses, scholarship, or loan',
  'No additional expenses, scholarships and loans',
  'Without any extra expenses, scholarships or loans',
  'Zero additional expenses, scholarship and loan',
  'No scholarship, loan or additional expenses',
  'No loan, scholarship or extra costs',
  'No additional expenses or scholarship or loan',
  'No additional expenses, scholarship nor loan',
  'Zero additional expenses, zero scholarship and zero loan',
  'No additional expenses; no scholarship or loan',
  'No additional expenses, scholarship or PTPTN loan'
];

for (const input of coordinatedZeroCases) {
  test(`coordinated zero assumptions: ${input}`, () => {
    const parsed = interpretBudget(input, {
      active: true,
      expectedField: 'additionalExpenses'
    });

    assert.equal(parsed.intent, 'update_budget');

    assert.deepEqual(parsed.entities, {
      additionalExpenses: '0.00',
      hypotheticalScholarship: '0.00',
      hypotheticalLoan: '0.00'
    });

    assert.deepEqual(parsed.issues, []);
    assert.equal(parsed.requiresConfirmation, true);

    for (const field of [
      'additionalExpenses',
      'hypotheticalScholarship',
      'hypotheticalLoan'
    ]) {
      assert.equal(parsed.missing.includes(field), false);
    }
  });
}

test('coordinated zero assumptions work in a complete budget request', () => {
  const parsed = interpretBudget(
    'My budget is RM80k; RM800 per month for three years; ' +
    'no additional expenses, scholarship or loan'
  );

  assert.deepEqual(parsed.entities, {
    personalBudget: '80000.00',
    monthlyLivingExpenses: '800.00',
    planningMonths: 36,
    additionalExpenses: '0.00',
    hypotheticalScholarship: '0.00',
    hypotheticalLoan: '0.00'
  });

  assert.deepEqual(parsed.missing, []);
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.requiresConfirmation, true);
});

test('zero scholarship does not negate a positive loan assumption', () => {
  const parsed = interpretBudget(
    'No scholarship but assume a RM20k loan',
    { active: true }
  );

  assert.deepEqual(parsed.entities, {
    hypotheticalScholarship: '0.00',
    hypotheticalLoan: '20000.00'
  });

  assert.deepEqual(parsed.issues, []);
});

test('zero additional expenses does not negate a positive scholarship', () => {
  const parsed = interpretBudget(
    'No additional expenses, but assume a RM5k scholarship',
    { active: true }
  );

  assert.deepEqual(parsed.entities, {
    additionalExpenses: '0.00',
    hypotheticalScholarship: '5000.00'
  });

  assert.deepEqual(parsed.issues, []);
});

test('ambiguous funding is not silently converted into zero assumptions', () => {
  const parsed = interpretBudget(
    'Without any extra expenses or funding',
    { active: true }
  );

  assert.equal(parsed.entities.additionalExpenses, '0.00');

  assert.equal(
    Object.hasOwn(parsed.entities, 'hypotheticalScholarship'),
    false
  );

  assert.equal(
    Object.hasOwn(parsed.entities, 'hypotheticalLoan'),
    false
  );

  assert.ok(parsed.missing.includes('hypotheticalScholarship'));
  assert.ok(parsed.missing.includes('hypotheticalLoan'));
});

test('coordinated zero assumptions cannot override conflicting funding', () => {
  const parsed = interpretBudget(
    'No additional expenses, scholarship or loan; ' +
    'assume a RM5000 scholarship',
    { active: true }
  );

  assert.equal(parsed.entities.additionalExpenses, '0.00');
  assert.equal(parsed.entities.hypotheticalLoan, '0.00');

  assert.equal(
    Object.hasOwn(parsed.entities, 'hypotheticalScholarship'),
    false
  );

  assert.ok(parsed.issues.some(issue =>
    issue.field === 'hypotheticalScholarship' &&
    issue.code === 'conflicting_values'
  ));
});

test('ordinary scholarship inquiries remain outside budget extraction', () => {
  const parsed = interpretBudget(
    'Are there no scholarships or loans available?',
    { active: true }
  );

  assert.equal(parsed.intent, null);
  assert.deepEqual(parsed.entities, {});
});

/* Phase 7D.2 — Budget adjustment punctuation regression */

const budgetAdjustmentCases = [
  ['Change my budget to RM100,000.', '100000.00'],
  ['Change my budget to RM100,000', '100000.00'],
  ['Change my budget to RM100000.00.', '100000.00'],
  ['Change my budget to RM100k.', '100000.00'],
  ['Change my budget to RM90,000.', '90000.00'],
  ['Adjust my budget to RM110,000.', '110000.00'],
  ['My budget is RM80,000.50.', '80000.50'],
  ['Change my budget to RM100,000!', '100000.00'],
  ['Change my budget to RM100,000?', '100000.00']
];

for (const [input, expected] of budgetAdjustmentCases) {
  test(`budget adjustment extraction: ${input}`, () => {
    const parsed = interpretBudget(input, {
      active: true
    });

    assert.equal(parsed.intent, 'update_budget');

    assert.deepEqual(parsed.entities, {
      personalBudget: expected
    });

    assert.deepEqual(parsed.issues, []);
    assert.equal(parsed.requiresConfirmation, true);
  });
}

const invalidAdjustmentCases = [
  'Change my budget to RM100,00.',
  'Change my budget to RM100.2.3.',
  'Change my budget to RM-100000.',
  'Change my budget to RM80k or RM90k.',
  'Change my budget to RM100000.001.'
];

for (const input of invalidAdjustmentCases) {
  test(`rejects invalid budget adjustment: ${input}`, () => {
    const parsed = interpretBudget(input, {
      active: true
    });

    assert.equal(
      Object.hasOwn(parsed.entities, 'personalBudget'),
      false
    );

    assert.ok(parsed.issues.some(
      issue => issue.field === 'personalBudget'
    ));
  });
}
