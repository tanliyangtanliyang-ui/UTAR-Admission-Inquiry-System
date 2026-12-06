'use strict';

// Only SYNTHETIC fixtures in utar_module3_test. Append-only runs; never reset.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2');
const { local, connection, identity, redact } = require('./local-mysql');
const { createDatabasePool } = require('../backend/database');
const db = 'utar_module3_test';
const prefix = `SYNTH_${crypto.randomBytes(5).toString('hex')}`;
const results = [];
const extended = process.argv.includes('--extended');
const sessions = [];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let owner, curator, governor, reader, root, fixture;

async function connect(account) {
  const c = await connection(account, db);
  await c.query("SET SESSION time_zone='+00:00'");
  sessions.push(c); return c;
}
async function insert(c, table, values) {
  const [r] = await c.query(`INSERT INTO ${mysql.escapeId(table)} SET ?`, values);
  return Number(r.insertId);
}
async function scalar(c, sql, values = []) { const [r] = await c.query(sql, values); return Object.values(r[0])[0]; }
async function denied(operation, codes = ['ER_TABLEACCESS_DENIED_ERROR', 'ER_COLUMNACCESS_DENIED_ERROR', 'ER_PROCACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR']) {
  try { await operation(); } catch (e) { assert.ok(codes.includes(e.code), `Unexpected error ${e.code}: ${e.message}`); return; }
  assert.fail('Operation unexpectedly succeeded');
}
const signal = (operation) => denied(operation, ['ER_SIGNAL_EXCEPTION']);
const constraint = (operation) => denied(operation, ['ER_CHECK_CONSTRAINT_VIOLATED']);
async function test(name, operation) {
  try { await operation(); results.push({ name, status: 'passed' }); }
  catch (e) { results.push({ name, status: 'failed', code: e.code, error: redact(e.message) }); throw new Error(`Test failed: ${name}: ${e.code || ''} ${redact(e.message)}`); }
}
async function actor(label, roles) {
  const id = await insert(owner, 'admin_users', { auth_subject: `${prefix}:${label}`, display_name: `SYNTHETIC ${label}` });
  for (const role of roles) await insert(owner, 'admin_user_roles', { admin_id: id, role_code: role });
  return id;
}
async function evidence(label, { review = true, staleUrl = false } = {}) {
  const source = await insert(curator, 'official_sources', { source_url: `https://${prefix.toLowerCase()}.invalid/${label}`, authority_name: 'SYNTHETIC fixture; not an official source', collected_by: fixture.author });
  await governor.query('CALL sp_set_source_status(?,?,?,?)', [source, fixture.publisher, 'approved', 'SYNTHETIC source provenance test']);
  await owner.query(`INSERT INTO source_url_checks (source_id,checked_at,http_status,\`accessible\`,outcome_note) VALUES (?,UTC_TIMESTAMP(6)-INTERVAL ${staleUrl ? '2 DAY' : '1 MINUTE'},200,TRUE,'SYNTHETIC response; no network request')`, [source]);
  const [snapshot] = await curator.query(`INSERT INTO source_snapshots (source_id,source_title,content_sha256,collected_at,collected_by,evidence_locator) VALUES (?,?,?,UTC_TIMESTAMP(6)-INTERVAL 3 HOUR,?,?)`, [source, `SYNTHETIC ${label}`, crypto.createHash('sha256').update(prefix + label).digest('hex'), fixture.author, 'SYNTHETIC fixture, not an official document']);
  const id = Number(snapshot.insertId);
  if (review) await governor.query(`INSERT INTO factual_reviews (snapshot_id,reviewer_id,reviewed_at,review_outcome,valid_until,review_note) VALUES (?,?,UTC_TIMESTAMP(6)-INTERVAL 2 HOUR,'verified',UTC_TIMESTAMP(6)+INTERVAL 1 DAY,'SYNTHETIC factual review')`, [id, fixture.reviewer]);
  return { source, snapshot: id };
}
async function fee(label, ev, record) {
  if (!record) {
    record = await insert(curator, 'content_records', { record_kind: 'fee_schedule', record_key: `${prefix}:${label}` });
    const intake = await insert(owner, 'intakes', { intake_code: `${prefix}:${label}`, intake_label: `SYNTHETIC ${label}`, starts_on: '2026-02-01', confirmed: 1 });
    await insert(owner, 'offering_intakes', { offering_id: fixture.offering, intake_id: intake });
    await insert(curator, 'fee_scopes', { record_id: record, offering_id: fixture.offering, intake_id: intake, category_id: fixture.category, currency_code: 'SYN' });
  }
  const number = Number(await scalar(owner, 'SELECT COALESCE(MAX(version_number),0)+1 FROM content_versions WHERE record_id=?', [record]));
  const version = await insert(curator, 'content_versions', { record_id: record, record_kind: 'fee_schedule', version_number: number, effective_from: '2026-01-01', effective_to: '2026-12-31', created_by: fixture.author, assumptions: 'SYNTHETIC test estimate only' });
  await insert(curator, 'fee_schedule_versions', { version_id: version, schedule_title: `SYNTHETIC ${label}`, completeness: 'complete', rounding_mode: 'per_line', rounding_note: 'SYNTHETIC rule' });
  await insert(curator, 'schedule_courses', { version_id: version, course_id: fixture.course, published_credit_hours: '3.00' });
  const rule = await insert(curator, 'fee_rules', { version_id: version, rule_key: 'SYNTHETIC_TUITION', fee_category_id: fixture.feeCategory, description: 'SYNTHETIC fee; not UTAR information', calculation_basis: 'per_course', rate_amount: '100.2500', course_scope: 'listed', charge_frequency: 'each_selected_course', effective_from: '2026-01-01', effective_to: '2026-12-31' });
  await insert(curator, 'fee_rule_courses', { rule_id: rule, version_id: version, course_id: fixture.course });
  if (ev) await insert(curator, 'version_evidence', { version_id: version, snapshot_id: ev.snapshot, field_coverage: 'All SYNTHETIC monetary and applicability fields' });
  return { version, record, rule };
}
const submit = (item, actorId = fixture.author, c = curator) => c.query('CALL sp_submit_content(?,?,?)', [item.version, actorId, 'SYNTHETIC submission']);
const transition = (item, action, actorId, c = governor) => c.query('CALL sp_transition_content(?,?,?,?)', [item.version, actorId, action, `SYNTHETIC ${action}`]);
async function approve(item) { await submit(item); await transition(item, 'approve', fixture.reviewer); }
async function visible(item) { return Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_fee_schedules WHERE version_id=?', [item.version])); }
async function checkUrl(ev, accessible) {
  await curator.query('INSERT INTO source_url_checks (source_id,checked_at,http_status,`accessible`,outcome_note) VALUES (?,UTC_TIMESTAMP(6),?,?,?)', [ev.source, accessible ? 200 : 503, accessible ? 1 : 0, 'SYNTHETIC URL check; no network request']);
}
async function review(ev, outcome, expired = false) {
  await governor.query(`INSERT INTO factual_reviews (snapshot_id,reviewer_id,reviewed_at,review_outcome,valid_until,review_note) VALUES (?,?,UTC_TIMESTAMP(6)-INTERVAL ${expired ? '1 HOUR' : '1 SECOND'},?,UTC_TIMESTAMP(6)${expired ? '-INTERVAL 30 MINUTE' : '+INTERVAL 1 DAY'},'SYNTHETIC review transition')`, [ev.snapshot, fixture.reviewer, outcome]);
}

async function scholarship(label, ev, fields = {}) {
  const provider = await insert(owner, 'scholarship_providers', { provider_name: `${prefix}:${label} SYNTHETIC provider` });
  const record = await insert(curator, 'content_records', { record_kind: 'scholarship', record_key: `${prefix}:award:${label}` });
  const version = await insert(curator, 'content_versions', { record_id: record, record_kind: 'scholarship', version_number: 1, effective_from: '2026-01-01', effective_to: '2027-12-31', applicability_timezone: fields.timezone || 'Asia/Kuala_Lumpur', created_by: fixture.author, assumptions: 'SYNTHETIC award; not UTAR information', ...fields.version });
  await insert(curator, 'scholarship_versions', { version_id: version, scholarship_name: `SYNTHETIC ${label}`, provider_id: provider, programme_scope: 'all', category_scope: 'all', intake_scope: 'all', deadline_note: 'SYNTHETIC deadline information', terms_note: 'SYNTHETIC conditions only', ...fields.award });
  await insert(curator, 'version_evidence', { version_id: version, snapshot_id: ev.snapshot, field_coverage: 'SYNTHETIC award conditions and values' });
  return { version, record };
}

async function extendedTests(ev) {
  await governor.query('CALL sp_set_governance_policy(?,?,?,?)', [168, 30, fixture.publisher, 'SYNTHETIC boundary-test intervals; test database only']);
  await governor.query("INSERT INTO factual_reviews (snapshot_id,reviewer_id,reviewed_at,review_outcome,valid_until,review_note) VALUES (?,?,UTC_TIMESTAMP(6)-INTERVAL 1 SECOND,'verified',UTC_TIMESTAMP(6)+INTERVAL 7 DAY,'SYNTHETIC boundary-test review')", [ev.snapshot, fixture.reviewer]);
  await test('named Malaysia timezone matches trusted 2026 reference', async () => {
    assert.equal(await scalar(reader, "SELECT DATE_FORMAT(CONVERT_TZ('2026-01-01 00:00:00','UTC','Asia/Kuala_Lumpur'),'%Y-%m-%d %H:%i:%s')"), '2026-01-01 08:00:00');
  });
  await test('Malaysia calendar switches at local midnight', async () => {
    const [rows] = await reader.query("SELECT DATE_FORMAT(CONVERT_TZ('2026-06-15 15:59:59','UTC','Asia/Kuala_Lumpur'),'%Y-%m-%d') AS beforeDate, DATE_FORMAT(CONVERT_TZ('2026-06-15 16:00:00','UTC','Asia/Kuala_Lumpur'),'%Y-%m-%d') AS afterDate");
    assert.equal(rows[0].beforeDate, '2026-06-15'); assert.equal(rows[0].afterDate, '2026-06-16');
  });
  const award = await scholarship('criteria', ev);
  await test('invalid scholarship percentage rejected', () => constraint(() => insert(curator, 'scholarship_benefits', { version_id: award.version, benefit_key: 'INVALID_SYNTHETIC', reduction_kind: 'percentage', percentage_rate: '101', coverage_kind: 'tuition', reduction_period: 'semester', allocation_note: 'SYNTHETIC invalid percentage' })));
  await test('unknown eligibility and coverage remain explicit', async () => {
    const [rows] = await curator.query('SELECT deadline_kind,eligibility_completeness,stacking_mode FROM scholarship_versions WHERE version_id=?', [award.version]);
    assert.deepEqual({ ...rows[0] }, { deadline_kind: 'unknown', eligibility_completeness: 'unknown', stacking_mode: 'unknown' });
  });
  await test('complete eligibility without initial criteria rejected', async () => {
    const item = await scholarship('missing-criteria', ev, { award: { eligibility_completeness: 'complete' } }); await submit(item); await signal(() => transition(item, 'approve', fixture.reviewer));
  });
  await test('typed eligibility condition requires comparison values', async () => {
    const item = await scholarship('missing-values', ev, { award: { eligibility_completeness: 'complete' } });
    const group = await insert(curator, 'eligibility_groups', { version_id: item.version, group_number: 1, purpose: 'initial' });
    await insert(curator, 'eligibility_conditions', { group_id: group, condition_number: 1, attribute_code: 'SYNTHETIC_RESULT', comparison_operator: 'gte', value_kind: 'number', unit_or_scale: 'SYNTHETIC scale', condition_explanation: 'SYNTHETIC missing value' });
    await submit(item); await signal(() => transition(item, 'approve', fixture.reviewer));
  });
  await test('rejection preserves immutable submitted version', async () => {
    const item = await fee('rejected', ev); await submit(item); await transition(item, 'reject', fixture.reviewer);
    assert.equal(await scalar(owner, 'SELECT state FROM content_versions WHERE version_id=?', [item.version]), 'rejected');
    await signal(() => submit(item)); await signal(() => curator.query('UPDATE fee_rules SET rate_amount=1 WHERE rule_id=?', [item.rule]));
  });
  await test('unauthorized actor cannot publish through governance account', async () => {
    const item = await fee('unauthorized-actor', ev); await approve(item); await signal(() => transition(item, 'publish', fixture.author));
  });
  await test('published criteria and qualifications available through restricted views', async () => {
    const qualification = await insert(owner, 'qualification_types', { qualification_code: prefix, qualification_name: 'SYNTHETIC qualification' });
    const group = await insert(curator, 'eligibility_groups', { version_id: award.version, group_number: 1, purpose: 'initial' });
    const condition = await insert(curator, 'eligibility_conditions', { group_id: group, condition_number: 1, attribute_code: 'SYNTHETIC_QUALIFICATION', comparison_operator: 'eq', value_kind: 'qualification', condition_explanation: 'SYNTHETIC qualification requirement' });
    await insert(curator, 'eligibility_values', { condition_id: condition, value_number: 1, qualification_id: qualification });
    await curator.query("UPDATE scholarship_versions SET eligibility_completeness='complete',deadline_kind='date_only',application_close_on='2026-06-15',deadline_timezone='Asia/Kuala_Lumpur',stacking_mode='non_stackable' WHERE version_id=?", [award.version]);
    await insert(curator, 'scholarship_benefits', { version_id: award.version, benefit_key: 'SYNTHETIC_TUITION', reduction_kind: 'fixed', fixed_amount: '80', currency_code: 'SYN', coverage_kind: 'tuition', reduction_period: 'semester', allocation_note: 'SYNTHETIC semester-only benefit' });
    await approve(award); await transition(award, 'publish', fixture.publisher);
    assert.equal(Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_qualifications WHERE qualification_id=?', [qualification])), 1);
    assert.equal(Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_scholarship_benefits WHERE version_id=?', [award.version])), 1);
  });
  await test('date-only scholarship deadline includes closing day but excludes next day', async () => {
    const [rows] = await reader.query("SELECT DATE(CONVERT_TZ('2026-06-15 15:59:59','UTC',deadline_timezone)) <= application_close_on AS beforeClose, DATE(CONVERT_TZ('2026-06-15 16:00:00','UTC',deadline_timezone)) <= application_close_on AS afterClose FROM v_student_scholarships WHERE version_id=?", [award.version]);
    assert.equal(rows.length, 1); assert.equal(Number(rows[0].beforeClose), 1); assert.equal(Number(rows[0].afterClose), 0);
  });
  await test('unavailable award timezone prevents publication', async () => {
    const item = await scholarship('unknown-zone', ev, { timezone: 'SYNTHETIC/Unavailable' }); await approve(item); await signal(() => transition(item, 'publish', fixture.publisher));
    assert.equal(Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_scholarships WHERE version_id=?', [item.version])), 0);
  });
  await test('scholarship applicability obeys Malaysia date boundary', async () => {
    const day = await scalar(owner, "SELECT DATE_FORMAT(DATE(CONVERT_TZ(UTC_TIMESTAMP(),'UTC','Asia/Kuala_Lumpur')) + INTERVAL 1 DAY,'%Y-%m-%d')");
    const item = await scholarship('boundary', ev, { version: { effective_from: day, effective_to: day } }); await approve(item);
    const [instants] = await owner.query("SELECT UNIX_TIMESTAMP(CONVERT_TZ(CONCAT(?,' 23:59:59'),'Asia/Kuala_Lumpur','UTC')) AS beforeEnd, UNIX_TIMESTAMP(CONVERT_TZ(CONCAT(?,' 00:00:00'),'Asia/Kuala_Lumpur','UTC')+INTERVAL 1 DAY) AS afterEnd", [day, day]);
    try {
      await governor.query('SET SESSION timestamp=?', [Number(instants[0].beforeEnd)]);
      await transition(item, 'publish', fixture.publisher);
      await reader.query('SET SESSION timestamp=?', [Number(instants[0].beforeEnd)]);
      assert.equal(Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_scholarships WHERE version_id=?', [item.version])), 1);
      await reader.query('SET SESSION timestamp=?', [Number(instants[0].afterEnd)]);
      assert.equal(Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_scholarships WHERE version_id=?', [item.version])), 0);
    } finally { await governor.query('SET SESSION timestamp=DEFAULT'); await reader.query('SET SESSION timestamp=DEFAULT'); }
  });
  await test('bounded query timeout cleans up the pooled connection', async () => {
    const config = require('../backend/config'); const pool = createDatabasePool(config.database, { queryTimeoutMs: 50 });
    try { await denied(() => pool.query('SELECT SLEEP(1)'), ['PROTOCOL_SEQUENCE_TIMEOUT']); } finally { await pool.end(); }
  });
  await test('read-only pool initializes UTC on each checkout', async () => {
    const config = require('../backend/config'); const pool = createDatabasePool(config.database);
    try { assert.equal(await scalar(pool, 'SELECT @@session.time_zone'), '+00:00'); await denied(() => pool.query('SELECT * FROM content_versions')); } finally { await pool.end(); }
  });
  await test('duplicate primary key rejected independently of natural keys', async () => {
    const campus = await scalar(owner, 'SELECT campus_id FROM programme_offerings WHERE offering_id=?', [fixture.offering]);
    await denied(() => insert(owner, 'campuses', { campus_id: campus, campus_code: `${prefix}_DUP_PK`, campus_name: 'SYNTHETIC duplicate primary key' }), ['ER_DUP_ENTRY']);
  });
  await test('pool acquisition is bounded and late leases are cleaned up', async () => {
    const config = require('../backend/config'); const pool = createDatabasePool(config.database, { acquireTimeoutMs: 80, queryTimeoutMs: 1000 });
    try {
      const workers = Promise.allSettled(Array.from({ length: 5 }, () => pool.query('SELECT SLEEP(0.3)')));
      await denied(() => pool.query('SELECT 1'), ['DB_ACQUIRE_TIMEOUT']);
      assert.ok((await workers).every((outcome) => outcome.status === 'fulfilled'));
    } finally { await pool.end(); }
  });
}

async function run() {
  root = await connection(); sessions.push(root); await identity(root);
  owner = await connect('test_owner'); curator = await connect('test_curator');
  governor = await connect('test_governor'); reader = await connect('test_reader');
  assert.equal(await scalar(owner, 'SELECT DATABASE()'), db);
  fixture = {};
  fixture.author = await actor('author', ['CURATOR', 'REVIEWER']);
  fixture.reviewer = await actor('reviewer', ['REVIEWER']);
  fixture.publisher = await actor('publisher', ['PUBLISHER']);
  fixture.contributor = await actor('contributor', ['CURATOR', 'REVIEWER']);
  const campus = await insert(owner, 'campuses', { campus_code: prefix, campus_name: 'SYNTHETIC campus' });
  const programme = await insert(owner, 'programmes', { programme_key: prefix, programme_name: 'SYNTHETIC programme', study_level: 'SYNTHETIC undergraduate' });
  fixture.offering = await insert(owner, 'programme_offerings', { programme_id: programme, campus_id: campus, study_mode: 'SYNTHETIC full-time', duration_years: '3.00' });
  await insert(owner, 'programme_identifiers', { offering_id: fixture.offering, identifier_scheme: 'SYNTHETIC alias', identifier_value: prefix, effective_from: '2026-01-01' });
  fixture.category = await insert(owner, 'student_categories', { category_code: prefix, category_name: 'SYNTHETIC category' });
  if (!Number(await scalar(owner, "SELECT COUNT(*) FROM currencies WHERE currency_code='SYN'"))) await insert(owner, 'currencies', { currency_code: 'SYN', minor_units: 2 });
  fixture.course = await insert(owner, 'courses', { course_code: prefix, course_name: 'SYNTHETIC course' });
  fixture.feeCategory = await insert(owner, 'fee_categories', { category_code: prefix, category_name: 'SYNTHETIC tuition', category_kind: 'tuition' });
  if (!extended) await owner.query('UPDATE governance_policy SET enabled=FALSE WHERE policy_id=1'); // Explicit synthetic fixture setup; never development.
  const ev = await evidence('main'); const main = await fee('main', ev); const sibling = await fee('sibling', ev, main.record);
  if (extended) {
    await extendedTests(ev);
    console.log(JSON.stringify({ status: 'passed', run: prefix, subset: 'scholarship/timezone/connectivity', passed: results.length }));
    return;
  }

  await test('duplicate fee scope rejected', async () => {
    const record = await insert(curator, 'content_records', { record_kind: 'fee_schedule', record_key: `${prefix}:duplicate` });
    const [rows] = await owner.query('SELECT * FROM fee_scopes WHERE record_id=?', [main.record]);
    await denied(() => insert(curator, 'fee_scopes', { ...rows[0], record_id: record }), ['ER_DUP_ENTRY']);
  });
  await test('orphan course foreign key rejected', () => denied(() => insert(curator, 'schedule_courses', { version_id: main.version, course_id: 999999999 }), ['ER_NO_REFERENCED_ROW_2']));
  await test('invalid effective period rejected', () => constraint(() => curator.query('UPDATE content_versions SET effective_to=? WHERE version_id=?', ['2025-01-01', main.version])));
  await test('negative fee amount rejected', () => constraint(() => curator.query('UPDATE fee_rules SET rate_amount=-1 WHERE rule_id=?', [main.rule])));
  await test('cross-version course mapping rejected', async () => {
    const course = await insert(owner, 'courses', { course_code: `${prefix}_OTHER`, course_name: 'SYNTHETIC cross-version course' });
    await insert(curator, 'schedule_courses', { version_id: sibling.version, course_id: course, published_credit_hours: '3' });
    await denied(() => insert(curator, 'fee_rule_courses', { rule_id: main.rule, version_id: sibling.version, course_id: course }), ['ER_NO_REFERENCED_ROW_2']);
  });
  await test('submission without evidence rejected', async () => { const item = await fee('no-evidence'); await signal(() => submit(item)); });
  await submit(main);
  await test('self approval rejected despite reviewer role', () => signal(() => transition(main, 'approve', fixture.author)));
  await test('disabled freshness policy fails closed', () => signal(() => transition(main, 'approve', fixture.reviewer)));
  await governor.query('CALL sp_set_governance_policy(?,?,?,?)', [24, 30, fixture.publisher, 'SYNTHETIC TEST DATABASE ONLY freshness intervals']);
  await test('independent review and publication succeeds', async () => { await transition(main, 'approve', fixture.reviewer); await transition(main, 'publish', fixture.publisher); assert.equal(await visible(main), 1); });
  await test('submitted rule immutability enforced', () => signal(() => curator.query('UPDATE fee_rules SET rate_amount=9 WHERE rule_id=?', [main.rule])));
  await test('invalid repeated publication rejected', () => signal(() => transition(main, 'publish', fixture.publisher)));
  await test('contributor approval rejected', async () => { await insert(curator, 'version_contributors', { version_id: sibling.version, admin_id: fixture.contributor }); await submit(sibling); await signal(() => transition(sibling, 'approve', fixture.contributor)); });
  await test('students denied protected financial tables', () => denied(() => reader.query('SELECT * FROM content_versions')));
  await test('students denied financial writes', () => denied(() => reader.query('UPDATE fee_rules SET rate_amount=0')));
  await test('students denied development schema', () => denied(() => reader.query('SELECT * FROM utar_module3_dev.content_versions')));
  await test('curator cannot directly change publication state', () => denied(() => curator.query("UPDATE content_versions SET state='published' WHERE version_id=?", [sibling.version])));
  await test('curator cannot execute general governance routine', () => denied(() => transition(sibling, 'approve', fixture.reviewer, curator)));
  await test('curator cannot manipulate publication pointer', () => denied(() => curator.query('DELETE FROM record_publications WHERE record_id=?', [main.record])));
  await test('governor cannot directly modify review history', () => denied(() => governor.query("UPDATE review_decisions SET reason='tampered' WHERE version_id=?", [main.version])));
  await test('runtime accounts cannot edit audit history', () => denied(() => curator.query("UPDATE lifecycle_events SET reason='tampered'")));
  await test('owner also cannot delete append-only review history', () => signal(() => owner.query('DELETE FROM review_decisions WHERE version_id=?', [main.version])));
  await test('runtime accounts cannot modify freshness table directly', () => denied(() => governor.query('UPDATE governance_policy SET enabled=0 WHERE policy_id=1')));
  await test('reader lookup views expose approved labels and identifiers', async () => { assert.equal(Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_programmes WHERE version_id=? AND programme_name=?', [main.version, 'SYNTHETIC programme'])), 1); assert.equal(Number(await scalar(reader, 'SELECT COUNT(*) FROM v_student_programme_identifiers WHERE version_id=?', [main.version])), 1); });
  await test('HTTP success without factual review is insufficient', async () => { const e = await evidence('no-facts', { review: false }); const item = await fee('no-facts', e); await submit(item); await signal(() => transition(item, 'approve', fixture.reviewer)); });
  await test('stale URL evidence prevents approval', async () => { const e = await evidence('stale-url', { staleUrl: true }); const item = await fee('stale-url', e); await submit(item); await signal(() => transition(item, 'approve', fixture.reviewer)); });
  await test('broken URL suppresses existing publication', async () => { await checkUrl(ev, false); assert.equal(await visible(main), 0); await checkUrl(ev, true); assert.equal(await visible(main), 1); });
  await test('expired factual review suppresses publication', async () => { await review(ev, 'verified', true); assert.equal(await visible(main), 0); await review(ev, 'verified'); assert.equal(await visible(main), 1); });
  await test('uncertain factual review suppresses publication', async () => { await review(ev, 'uncertain'); assert.equal(await visible(main), 0); await review(ev, 'verified'); assert.equal(await visible(main), 1); });
  await test('rejected factual review suppresses publication', async () => { await review(ev, 'rejected'); assert.equal(await visible(main), 0); await review(ev, 'verified'); assert.equal(await visible(main), 1); });
  await test('missing course relationships prevent approval', async () => { const item = await fee('missing-mapping', ev); await curator.query('DELETE FROM fee_rule_courses WHERE rule_id=?', [item.rule]); await submit(item); await signal(() => transition(item, 'approve', fixture.reviewer)); });
  await test('partially applicable schedule is hidden in full', async () => { const item = await fee('partial-period', ev); await insert(curator, 'fee_rules', { version_id: item.version, rule_key: 'SYNTHETIC_FUTURE_CHARGE', fee_category_id: fixture.feeCategory, description: 'SYNTHETIC future rule', calculation_basis: 'per_semester', rate_amount: '10', course_scope: 'not_applicable', charge_frequency: 'each_semester', effective_from: '2027-01-01' }); await approve(item); await transition(item, 'publish', fixture.publisher); assert.equal(await visible(item), 0); });
  await test('competing sibling publications preserve one current version', async () => {
    const a = await fee('race-a', ev, main.record), b = await fee('race-b', ev, main.record); await approve(a); await approve(b);
    const c1 = await connect('test_governor'), c2 = await connect('test_governor');
    const outcomes = await Promise.allSettled([transition(a, 'publish', fixture.publisher, c1), transition(b, 'publish', fixture.publisher, c2)]);
    assert.ok(outcomes.some((outcome) => outcome.status === 'fulfilled'));
    for (const outcome of outcomes) if (outcome.status === 'rejected') assert.equal(outcome.reason.code, 'ER_SIGNAL_EXCEPTION');
    assert.equal(Number(await scalar(owner, "SELECT COUNT(*) FROM content_versions WHERE record_id=? AND state='published'", [main.record])), 1);
    assert.equal(Number(await scalar(owner, 'SELECT COUNT(*) FROM record_publications WHERE record_id=?', [main.record])), 1);
    assert.equal(await scalar(owner, 'SELECT state FROM content_versions WHERE version_id=?', [main.version]), 'inactive');
  });
  await test('draft edit and submission serialize without lost update', async () => {
    const item = await fee('edit-race', ev); const c1 = await connect('test_curator'), c2 = await connect('test_curator');
    await c1.beginTransaction(); await c1.query('UPDATE fee_rules SET rate_amount=123 WHERE rule_id=?', [item.rule]);
    const started = Date.now(); const submission = submit(item, fixture.author, c2); await wait(150); await c1.commit(); await submission;
    assert.ok(Date.now() - started >= 140); assert.equal(await scalar(owner, 'SELECT state FROM content_versions WHERE version_id=?', [item.version]), 'pending_review');
    assert.equal(await scalar(owner, 'SELECT rate_amount FROM fee_rules WHERE rule_id=?', [item.rule]), '123.0000');
  });
  await test('lock-wait failure rolls back; bounded second attempt succeeds', async () => {
    const item = await fee('lock-retry', ev); const c1 = await connect('test_curator'), c2 = await connect('test_curator');
    await c1.beginTransaction(); await c1.query('UPDATE fee_rules SET rate_amount=124 WHERE rule_id=?', [item.rule]); await c2.query('SET SESSION innodb_lock_wait_timeout=1');
    await denied(() => submit(item, fixture.author, c2), ['ER_LOCK_WAIT_TIMEOUT']); await c1.rollback();
    assert.equal(await scalar(owner, 'SELECT state FROM content_versions WHERE version_id=?', [item.version]), 'draft');
    await submit(item, fixture.author, c2); assert.equal(await scalar(owner, 'SELECT state FROM content_versions WHERE version_id=?', [item.version]), 'pending_review');
  });
  await test('deadlock victim is detectable and transactions remain consistent', async () => {
    const a = await fee('deadlock-a', ev), b = await fee('deadlock-b', ev); const c1 = await connect('test_curator'), c2 = await connect('test_curator');
    await c1.beginTransaction(); await c2.beginTransaction();
    await c1.query('UPDATE content_versions SET assumptions=? WHERE version_id=?', ['SYNTHETIC A', a.version]);
    await c2.query('UPDATE content_versions SET assumptions=? WHERE version_id=?', ['SYNTHETIC B', b.version]);
    const outcomes = await Promise.allSettled([c1.query('UPDATE content_versions SET assumptions=? WHERE version_id=?', ['SYNTHETIC A2', b.version]), c2.query('UPDATE content_versions SET assumptions=? WHERE version_id=?', ['SYNTHETIC B2', a.version])]);
    assert.equal(outcomes.filter((value) => value.status === 'rejected' && value.reason.code === 'ER_LOCK_DEADLOCK').length, 1);
    await c1.commit(); await c2.commit();
  });
  await test('concurrent evidence invalidation fails closed after publication', async () => {
    const item = await fee('evidence-race', ev); await approve(item); const blocker = await connect('test_owner'), publisher = await connect('test_governor');
    await blocker.beginTransaction(); await blocker.query('SELECT record_id FROM content_records WHERE record_id=? FOR UPDATE', [item.record]);
    const publication = transition(item, 'publish', fixture.publisher, publisher).then(() => 'published', (error) => { assert.equal(error.code, 'ER_SIGNAL_EXCEPTION'); return 'rejected'; });
    await wait(150); await checkUrl(ev, false); await blocker.commit(); await publication; assert.equal(await visible(item), 0); await checkUrl(ev, true);
  });
  await test('superseded source snapshot suppresses earlier evidence', async () => {
    const current = await scalar(owner, 'SELECT version_id FROM record_publications WHERE record_id=?', [main.record]);
    await curator.query("INSERT INTO source_snapshots (source_id,source_title,content_sha256,collected_at,collected_by,evidence_locator) VALUES (?,?,?,UTC_TIMESTAMP(6),?,?)", [ev.source, 'SYNTHETIC superseding document', crypto.createHash('sha256').update(prefix + 'superseded').digest('hex'), fixture.author, 'SYNTHETIC replacement']);
    assert.equal(await visible({ version: current }), 0);
  });
  await test('UTC sessions are explicit', async () => { assert.equal(await scalar(reader, 'SELECT @@session.time_zone'), '+00:00'); });
  await test('unknown timezone returns NULL', async () => { assert.equal(await scalar(reader, "SELECT CONVERT_TZ('2026-01-01','UTC','SYNTHETIC/Unknown')"), null); });
  await test('development policy remains disabled and financial records absent', async () => { assert.equal(Number(await scalar(root, 'SELECT enabled FROM utar_module3_dev.governance_policy WHERE policy_id=1')), 0); assert.equal(Number(await scalar(root, 'SELECT COUNT(*) FROM utar_module3_dev.content_records')), 0); });
  console.log(JSON.stringify({ status: 'passed', run: prefix, passed: results.length, timezoneMalaysia: 'covered by --extended subset' }));
}

run().catch((error) => { console.error(redact(error.message)); process.exitCode = 1; }).finally(async () => {
  await Promise.allSettled(sessions.map((c) => c.end()));
  fs.writeFileSync(path.join(local, `runtime-tests-${prefix}.json`), JSON.stringify({ run: prefix, database: db, subset: extended ? 'extended' : 'core', results, at: new Date().toISOString() }, null, 2));
});
