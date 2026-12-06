'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const mysql = require('mysql2');
const local = require('../scripts/local-mysql');
const { verifiedWindowsIdentity } = require('../scripts/provenance-operations');
const { bytesHash, readArtifactFrom } = require('../scripts/controlled-import-batch');
const { loadBundle } = require('../scripts/check-consolidated-datasets');
const { localDevelopmentPool } = require('../backend/runtime');
const { createAdminRepository } = require('../backend/admin/repository');
const { createOfficialRepository } = require('../backend/official/repository');
const { verifyObservation } = require('../backend/admin/evidence');
const { createSourceVerifier } = require('../backend/admin/source-verification');
const { createTestGovernance, createTestVerificationWriter } = require('../backend/admin/governance');

const testDb = 'utar_module3_test';
const devDb = 'utar_module3_dev';
const prefix = `SYNTH_${randomBytes(5).toString('hex')}`;
const scope = { programmeKey: prefix, campusCode: prefix, intakeCode: prefix, categoryCode: prefix };
const nowInTwoDays = () => new Date(Date.now() + 2 * 86400_000).toISOString();
const fixture = {};
const page = { limit: 50, offset: 0 };
const note = 'SYNTHETIC administration integration test';
const sessions = [];
const artifacts = path.join(local.local, 'test-verified-evidence');
let owner, curator, governor, testReader, devReader, repo, testRepo, student, devStudent, governance, persist;

async function connect(account, database) {
  const connection = await local.connection(account, database);
  sessions.push(connection);
  await local.identity(connection);
  const [[row]] = await connection.execute('SELECT DATABASE() AS name');
  assert.equal(row.name, database);
  await connection.query("SET SESSION time_zone='+00:00'");
  return connection;
}

async function insert(connection, table, data) {
  const [result] = await connection.query(`INSERT INTO ${mysql.escapeId(table)} SET ?`, data);
  return String(result.insertId);
}

async function actor(label, roles) {
  const subject = `${prefix}:${label}`;
  const id = await insert(owner, 'admin_users', { auth_subject: subject, display_name: `SYNTHETIC ${label}` });
  for (const role of roles) await insert(owner, 'admin_user_roles', { admin_id: id, role_code: role });
  return testRepo.actor(subject);
}

async function createDraft(number) {
  const { record, author, course, feeCategory, snapshot } = fixture;
  const version = await insert(curator, 'content_versions', { record_id: record, record_kind: 'fee_schedule', version_number: number,
    effective_from: '2026-01-01', effective_to: '2026-12-31', created_by: author.id, assumptions: note });
  await insert(curator, 'fee_schedule_versions', { version_id: version, schedule_title: note, completeness: 'complete', rounding_mode: 'per_line', rounding_note: note });
  await insert(curator, 'schedule_courses', { version_id: version, course_id: course, published_credit_hours: '3.00' });
  const rule = await insert(curator, 'fee_rules', { version_id: version, rule_key: 'SYNTHETIC_TUITION', fee_category_id: feeCategory, description: note,
    calculation_basis: 'per_course', rate_amount: '100.2500', course_scope: 'listed', charge_frequency: 'each_selected_course',
    effective_from: '2026-01-01', effective_to: '2026-12-31' });
  await insert(curator, 'fee_rule_courses', { rule_id: rule, version_id: version, course_id: course });
  await insert(curator, 'version_evidence', { version_id: version, snapshot_id: snapshot, field_coverage: note });
  return version;
}

const review = (outcome, actor = fixture.reviewer) => governance.factualReview(fixture.snapshot, { outcome, validUntil: nowInTwoDays(), reason: note }, actor);
const transition = (id, action, actor) => governance.transition(id, action, note, actor);
const baseline = Buffer.from(`SYNTHETIC source ${prefix}`);

function mockVerification(code, bytes = baseline) {
  const verify = createSourceVerifier({ repository: testRepo, resolve: async () => [{ address: '8.8.8.8', family: 4 }],
    transport: async () => Object.assign(Readable.from([bytes]), { statusCode: code, headers: { 'content-type': 'text/plain' } }) });
  return verify(fixture.source);
}

before(async () => {
  await connect('dev_curator', devDb);
  devReader = await connect('dev_reader', devDb);
  const pool = localDevelopmentPool('curator');
  sessions.push(pool);
  repo = createAdminRepository(pool);
  devStudent = createOfficialRepository(devReader);
  owner = await connect('test_owner', testDb);
  curator = await connect('test_curator', testDb);
  governor = await connect('test_governor', testDb);
  testReader = await connect('test_reader', testDb);
  student = createOfficialRepository(testReader);
  testRepo = createAdminRepository(curator);
  governance = createTestGovernance({ curator, governor });
  persist = createTestVerificationWriter({ curator, retain: async (body, hash) => {
    assert.equal(bytesHash(body), hash);
    fs.mkdirSync(artifacts, { recursive: true });
    const file = path.join(artifacts, `${hash}.bin`);
    try { fs.writeFileSync(file, body, { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    assert.equal(bytesHash(fs.readFileSync(file)), hash);
    return `test-verification:${hash}`;
  } });
});

after(async () => { await Promise.all(sessions.map(connection => connection.end())); });

test('verified local identity reads the actual development dashboard inventory', async () => {
  const actor = await repo.actor(verifiedWindowsIdentity().subject);
  assert.deepEqual(actor, { id: '1', displayName: 'Module 3 Curator', roles: ['CURATOR'] });
  const dashboard = await repo.dashboard();
  assert.deepEqual(dashboard.sourceCounts, { pending_review: 64, approved: 0, inactive: 0 });
  assert.deepEqual(dashboard.observationCounts, { academic: 58, financial: 12, awards: 19, financial_assistance: 5 });
  assert.deepEqual(dashboard.inventory, { urlChecks: 65, snapshots: 65, evidenceLinks: 190, governedDecisions: 0, factualReviews: 0,
    publications: 0, freshnessEnabled: false });
});

test('historical duplicated capture bytes resolve to distinct checks and snapshots', async () => {
  const result = await repo.sources({ ...page, reviewStatus: 'pending_review', q: 'DSFA' });
  assert(result.items.length > 0);
  const pages = await repo.sources({ ...page, reviewStatus: 'pending_review', q: 'FAQ' });
  const matching = [];
  for (const source of pages.items) {
    const snapshots = await repo.sourceHistory(source.id, 'snapshots', page);
    if (snapshots.items.length === 2 && snapshots.items[0].sha256 === snapshots.items[1].sha256) matching.push({ source, snapshots });
  }
  assert.equal(matching.length, 1);
  const [{ source, snapshots }] = matching;
  assert.notEqual(snapshots.items[0].collectedAt, snapshots.items[1].collectedAt);
  assert.equal((await repo.sourceHistory(source.id, 'checks', page)).items.length, 2);
  const detail = await repo.source(source.id);
  assert(detail.latestCheckedAt && detail.latestRetrievalAt && detail.latestFactualReviewAt === null && detail.latestPublicationAt === null);
});

test('source filters, stable pages, search and private version history use actual development rows', async () => {
  const first = await repo.observations({ category: 'academic', limit: 5, offset: 0 });
  const second = await repo.observations({ category: 'academic', limit: 5, offset: first.nextOffset });
  assert.equal(first.items.length, 5);
  assert.equal(second.items.length, 5);
  assert.equal(second.items.some(row => first.items.some(previous => previous.id === row.id)), false);
  const { items } = await repo.observations({ ...page, q: 'UCCA2513' });
  const record = items.find(row => row.observationKey === 'observed:UCCA2513');
  assert(record);
  const detail = await repo.observation(record.id);
  assert.equal(detail.payload.data.observation.published_2026_study_plan_position, null);
  assert.equal((await repo.versions(detail.observationKey, page)).items[0].id, record.id);
  const evidence = await repo.evidence(record.id);
  assert(evidence.some(link => link.privateArtifactKey === 'course-form:UCCA2513'));
  const sourceId = evidence.find(link => link.sourceId)?.sourceId;
  assert((await repo.observations({ ...page, sourceId, sourceStatus: 'pending_review', q: 'UCCA2513' })).items.some(item => item.id === record.id));
  assert.equal((await repo.observations({ ...page, sourceId, sourceStatus: 'approved', q: 'UCCA2513' })).items.length, 0);
});

test('all 94 genuine versions and their 190 links verify against local evidence bytes', async () => {
  const bundle = loadBundle();
  const cache = new Map();
  function read(ref) {
    if (!cache.has(ref)) cache.set(ref, readArtifactFrom(bundle, ref));
    return cache.get(ref);
  }
  let count = 0;
  let evidenceCount = 0;
  for (let offset = 0; offset !== null;) {
    const listing = await repo.observations({ ...page, offset });
    for (const summary of listing.items) {
      const observation = await repo.observation(summary.id);
      const evidence = await repo.evidence(summary.id);
      const report = await verifyObservation(observation, evidence, read);
      assert(report.complete, `${summary.observationKey}: ${report.issues.join(', ')}`);
      count++;
      evidenceCount += report.actualLinks;
    }
    offset = listing.nextOffset;
  }
  assert.equal(count, 94);
  assert.equal(evidenceCount, 190);
});

test('creates and submits only a synthetic governed draft with attached evidence', async () => {
  fixture.author = await actor('author', ['CURATOR', 'REVIEWER']);
  fixture.reviewer = await actor('reviewer', ['REVIEWER']);
  fixture.publisher = await actor('publisher', ['PUBLISHER']);
  fixture.source = await insert(curator, 'official_sources', { source_url: `https://study.utar.edu.my/${prefix}`, authority_name: note, collected_by: fixture.author.id });
  fixture.snapshot = await insert(curator, 'source_snapshots', { source_id: fixture.source, source_title: note,
    content_sha256: bytesHash(baseline), collected_at: new Date(Date.now() - 120_000), collected_by: fixture.author.id, evidence_locator: note });
  await governor.execute('CALL sp_set_source_status(?,?,?,?)', [fixture.source, fixture.publisher.id, 'approved', note]);
  await governor.execute('CALL sp_set_governance_policy(?,?,?,?)', [24, 30, fixture.publisher.id, note]);
  const campus = await insert(owner, 'campuses', { campus_code: prefix, campus_name: note });
  const programme = await insert(owner, 'programmes', { programme_key: prefix, programme_name: note, study_level: note });
  const offering = await insert(owner, 'programme_offerings', { programme_id: programme, campus_id: campus, study_mode: 'SYNTHETIC full-time', duration_years: '3.00' });
  const category = await insert(owner, 'student_categories', { category_code: prefix, category_name: note });
  const intake = await insert(owner, 'intakes', { intake_code: prefix, intake_label: note, starts_on: '2026-02-01', confirmed: 1 });
  await insert(owner, 'offering_intakes', { offering_id: offering, intake_id: intake });
  await owner.execute("INSERT IGNORE INTO currencies (currency_code,minor_units) VALUES ('SYN',2)");
  fixture.course = await insert(owner, 'courses', { course_code: prefix, course_name: note });
  fixture.feeCategory = await insert(owner, 'fee_categories', { category_code: prefix, category_name: note, category_kind: 'tuition' });
  fixture.record = await insert(curator, 'content_records', { record_kind: 'fee_schedule', record_key: prefix });
  await insert(curator, 'fee_scopes', { record_id: fixture.record, offering_id: offering, intake_id: intake, category_id: category, currency_code: 'SYN' });
  fixture.version = await createDraft(1);
  await transition(fixture.version, 'submit', fixture.author);
  assert.deepEqual(await student.readPublishedFeeSchedules(scope), []);
});

test('stale accessibility, self-review and an unapproved publication fail through existing procedures', async () => {
  await curator.execute(`INSERT INTO source_url_checks (source_id,checked_at,http_status,\`accessible\`,outcome_note)
    VALUES (?, UTC_TIMESTAMP(6)-INTERVAL 2 DAY,200,TRUE,?)`, [fixture.source, note]);
  await assert.rejects(review('verified', fixture.author), { code: 'ER_SIGNAL_EXCEPTION' });
  await review('verified');
  await assert.rejects(transition(fixture.version, 'approve', fixture.author), { code: 'ER_SIGNAL_EXCEPTION' });
  await assert.rejects(transition(fixture.version, 'approve', fixture.reviewer), { code: 'ER_SIGNAL_EXCEPTION' });
  await assert.rejects(transition(fixture.version, 'publish', fixture.publisher), { code: 'ER_SIGNAL_EXCEPTION' });
  await assert.rejects(transition(fixture.version, 'publish', fixture.author), { code: 'ROLE_REQUIRED' });
});

test('independent approval and publication are visible only through the test reader', async () => {
  const verification = await mockVerification(200);
  assert.deepEqual(await persist(verification, fixture.author), { outcome: 'unchanged', snapshotAdded: false });
  await transition(fixture.version, 'approve', fixture.reviewer);
  await transition(fixture.version, 'publish', fixture.publisher);
  const [schedule] = await student.readPublishedFeeSchedules(scope);
  assert.equal(schedule.versionId, fixture.version);
  assert.equal(schedule.currency, 'SYN');
  assert.deepEqual(await student.readPublishedFeeSchedules({ ...scope, categoryCode: 'wrong' }), []);
  assert.deepEqual(await devStudent.readPublishedFeeSchedules(scope), []);
  assert.equal(await devStudent.readPublishedProgrammeObservation(), null);
});

test('rejection and uncertain factual review preserve the audit and withhold publication', async () => {
  const sibling = await createDraft(2);
  await transition(sibling, 'submit', fixture.author);
  await transition(sibling, 'reject', fixture.reviewer);
  await assert.rejects(transition(sibling, 'publish', fixture.publisher), { code: 'ER_SIGNAL_EXCEPTION' });
  assert((await testRepo.audit(page)).items.some(row => row.subjectId === sibling && row.toState === 'rejected'));
  await review('uncertain');
  assert.deepEqual(await student.readPublishedFeeSchedules(scope), []);
  await review('verified');
  assert.equal((await student.readPublishedFeeSchedules(scope)).length, 1);
});

test('broken and changed sources suppress test publication with append-only history', async () => {
  const broken = await mockVerification(404);
  assert.deepEqual(await persist(broken, fixture.author), { outcome: 'broken', snapshotAdded: false });
  assert.deepEqual(await student.readPublishedFeeSchedules(scope), []);
  assert.deepEqual(await persist(await mockVerification(200), fixture.author), { outcome: 'unchanged', snapshotAdded: false });
  assert.equal((await student.readPublishedFeeSchedules(scope)).length, 1);
  const changed = await mockVerification(200, Buffer.from(`SYNTHETIC changed source ${prefix}`));
  assert.deepEqual(await persist(changed, fixture.author), { outcome: 'changed', snapshotAdded: true });
  assert.deepEqual(await student.readPublishedFeeSchedules(scope), []);
  const { items } = await testRepo.sourceHistory(fixture.source, 'snapshots', page);
  assert.equal(items.length, 2);
  assert.equal(items[0].sha256, changed.result.contentSha256);
  assert.equal(items[1].sha256, bytesHash(baseline));
  assert.equal(bytesHash(fs.readFileSync(path.join(artifacts, `${items[0].sha256}.bin`))), items[0].sha256);
  const checks = (await testRepo.sourceHistory(fixture.source, 'checks', page)).items;
  assert.equal(checks[0].outcome, 'changed');
  assert(checks.some(item => item.outcome === 'broken'));
});

test('student roles cannot access private records and development remains unpublished', async () => {
  for (const connection of [devReader, testReader]) {
    await assert.rejects(connection.execute('SELECT observation_version_id FROM official_observation_versions LIMIT 1'), { code: 'ER_TABLEACCESS_DENIED_ERROR' });
    await assert.rejects(connection.execute('SELECT observation_evidence_id FROM official_observation_evidence LIMIT 1'), { code: 'ER_TABLEACCESS_DENIED_ERROR' });
  }
  const dashboard = await repo.dashboard();
  assert.deepEqual(dashboard.inventory, { urlChecks: 65, snapshots: 65, evidenceLinks: 190, governedDecisions: 0, factualReviews: 0,
    publications: 0, freshnessEnabled: false });
});
