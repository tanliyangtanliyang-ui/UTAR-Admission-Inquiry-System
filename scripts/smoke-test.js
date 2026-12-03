// Functional tests from Assignment 2, Table 4.1 (read-only cases).
// Start the server first (npm start), then run: npm run smoke
const BASE = process.env.BASE_URL || 'http://localhost:3000';

let passed = 0;
let failed = 0;

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (_) { /* empty */ }
  return { status: res.status, data };
}

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

(async () => {
  await test('Application Status Tracking: valid reference + registered email', async () => {
    const r = await call('POST', '/api/status/check', { reference_number: 'ADM-202606-7348', email: 'tanweijie@utar.my' });
    expect(r.status === 200, `HTTP ${r.status}: ${r.data.error}`);
    expect(r.data.application.application_status === 'Approved', `status was ${r.data.application.application_status}`);
    expect(r.data.history.length >= 1, 'no status history returned');
  });

  await test('Invalid Verification: correct reference, wrong email', async () => {
    const r = await call('POST', '/api/status/check', { reference_number: 'ADM-202606-7348', email: 'someone@utar.my' });
    expect(r.status === 404, `HTTP ${r.status}`);
  });

  await test('Missing Application Record: unknown reference (same generic message)', async () => {
    const a = await call('POST', '/api/status/check', { reference_number: 'ADM-209901-0000', email: 'tanweijie@utar.my' });
    const b = await call('POST', '/api/status/check', { reference_number: 'ADM-202606-7348', email: 'someone@utar.my' });
    expect(a.status === 404, `HTTP ${a.status}`);
    expect(a.data.error === b.data.error, 'messages differ, which would reveal that a reference exists');
  });

  await test('Input validation: malformed reference number', async () => {
    const r = await call('POST', '/api/status/check', { reference_number: "' OR 1=1 --", email: 'x@y.com' });
    expect(r.status === 400, `HTTP ${r.status}`);
  });

  await test('Faculty Contact Recommendation: faculty code "FICT"', async () => {
    const r = await call('GET', '/api/faculties/contact?q=FICT');
    expect(r.data.matched === true && r.data.contacts[0].faculty_code === 'FICT', JSON.stringify(r.data));
  });

  await test('Faculty Contact Recommendation: programme "computer science"', async () => {
    const r = await call('GET', '/api/faculties/contact?q=computer%20science');
    expect(r.data.matched === true && r.data.contacts[0].faculty_code === 'FICT', JSON.stringify(r.data));
  });

  await test('Faculty Contact Recommendation: programme "Psychology"', async () => {
    const r = await call('GET', '/api/faculties/contact?q=Psychology');
    expect(r.data.matched === true && r.data.contacts[0].faculty_code === 'FAS', JSON.stringify(r.data));
  });

  await test('Invalid Faculty Search: falls back to general admissions (DACE)', async () => {
    const r = await call('GET', '/api/faculties/contact?q=astrology');
    expect(r.data.matched === false, 'unexpected match');
    expect(r.data.contacts.length && r.data.contacts.every((c) => c.is_general_fallback), JSON.stringify(r.data));
  });

  const intents = [
    ['What is my application status?', 'status'],
    ['ADM-202701-6334', 'status'],
    ['I want to talk to a human officer', 'live'],
    ['phone number for business faculty', 'contact'],
    ['What does Additional Documents Required mean?', 'faq'],
    ['Can I bring my cat to the hostel?', 'unknown'],
  ];
  for (const [msg, want] of intents) {
    await test(`Intent routing: "${msg}" -> ${want}`, async () => {
      const r = await call('POST', '/api/chat', { message: msg });
      expect(r.data.intent === want, `got ${r.data.intent}`);
    });
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(`Could not reach ${BASE}: ${e.message}. Is the server running?`);
  process.exit(1);
});
