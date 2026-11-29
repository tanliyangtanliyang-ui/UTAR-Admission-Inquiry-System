'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { connection, identity, redact } = require('./local-mysql');
const { expectedHistory } = require('./provenance-operations');

const db = 'utar_module3_test';
const label = `SYNTH_PROV_${crypto.randomBytes(5).toString('hex')}`;
const evidenceHash = '1'.repeat(64);
const ref = kind => `sha256:${'2'.repeat(64)}:${kind}:${'3'.repeat(64)}`;
const signal = { code: 'ER_SIGNAL_EXCEPTION' };

async function run() {
  const connections = [];
  const connect = async account => {
    const conn = await connection(account, db);
    connections.push(conn);
    await identity(conn);
    assert.equal((await conn.query('SELECT DATABASE() AS db'))[0][0].db, db);
    return conn;
  };
  const checks = [];
  const test = async (name, check) => { await check(); checks.push(name); };
  const select = async (conn, sql, args = []) => (await conn.execute(sql, args))[0];
  const insert = async (conn, sql, args) => String((await conn.execute(sql, args))[0].insertId);
  try {
    const owner = await connect('test_owner');
    const curator = await connect('test_curator');
    const governor = await connect('test_governor');
    const reader = await connect('test_reader');
    assert.deepEqual((await select(owner, 'SELECT migration_id FROM schema_migrations ORDER BY migration_id')).map(row => row.migration_id), expectedHistory);
    const createActor = async (name, roles) => {
      const id = await insert(owner, 'INSERT INTO admin_users(auth_subject,display_name) VALUES (?,?)', [`${label}:${name}`, `SYNTHETIC ${name}`]);
      for (const role of roles) await insert(owner, 'INSERT INTO admin_user_roles(admin_id,role_code) VALUES (?,?)', [id, role]);
      return id;
    };
    const recorder = await createActor('recorder', ['CURATOR','REVIEWER','PUBLISHER']);
    const otherRecorder = await createActor('snapshot-recorder', ['CURATOR','REVIEWER','PUBLISHER']);
    const collector = await createActor('human-collector', ['CURATOR','REVIEWER','PUBLISHER']);
    const independent = await createActor('independent', ['REVIEWER','PUBLISHER']);
    const author = await createActor('content-author', ['CURATOR','REVIEWER']);
    const [clock] = await select(owner, "SELECT DATE_FORMAT(UTC_TIMESTAMP(6)-INTERVAL 1 SECOND,'%Y-%m-%d %H:%i:%s.%f') AS checked");
    const url = name => `https://${label.toLowerCase()}.invalid/${name}`;
    const addSource = (name, method, collectedBy, recordedBy, provenance) => insert(curator,
      `INSERT INTO official_sources (source_url,authority_name,collection_method,collected_by,recorded_by,provenance_ref) VALUES (?,?,?,?,?,?)`,
      [url(name), 'SYNTHETIC provenance test', method, collectedBy, recordedBy, provenance]);
    const addSnapshot = (sourceId, method, collectedBy, recordedBy, provenance) => insert(curator, `INSERT INTO source_snapshots
      (source_id,source_title,content_sha256,collected_at,collected_by,collection_method,recorded_by,provenance_ref,evidence_locator)
      VALUES (?,'SYNTHETIC captured evidence',?,'2025-02-01 12:15:20.500000',?,?,?,?, 'SYNTHETIC p. 1')`,
    [sourceId, evidenceHash, collectedBy, method, recordedBy, provenance]);
    const approveSource = (sourceId, actor) => governor.execute("CALL sp_set_source_status(?,?,'approved','SYNTHETIC independent-source check')", [sourceId, actor]);
    const factReview = (snapshotId, actor) => insert(governor, `INSERT INTO factual_reviews
      (snapshot_id,reviewer_id,reviewed_at,review_outcome,valid_until,review_note)
      VALUES (?,?,UTC_TIMESTAMP(6),'verified',UTC_TIMESTAMP(6)+INTERVAL 1 DAY,'SYNTHETIC provenance review')`, [snapshotId, actor]);

    await test('legacy human collection retains its collector and leaves historic recording fields unknown', async () => {
      const legacy = await select(owner, "SELECT collected_by,recorded_at,provenance_ref FROM source_snapshots WHERE collection_method='human' AND recorded_by IS NULL LIMIT 1");
      assert(legacy.length === 1 && legacy[0].collected_by && legacy[0].recorded_at === null && legacy[0].provenance_ref === null);
    });
    const automated = await addSource('automated', 'automated_http', null, recorder, ref('source'));
    const snapshot = await addSnapshot(automated, 'automated_http', null, otherRecorder, ref('snapshot'));
    await insert(curator, `INSERT INTO source_url_checks(source_id,checked_at,http_status,\`accessible\`,final_url,outcome_note,check_method,recorded_by,provenance_ref)
      VALUES (?,?,200,TRUE,?,'SYNTHETIC automated check','automated_http',?,?)`, [automated, clock.checked, url('automated'), recorder, ref('check')]);
    const human = await addSource('human', 'human', collector, recorder, 'SYNTHETIC-human-source-document');
    const humanSnapshot = await addSnapshot(human, 'human', collector, recorder, 'SYNTHETIC-human-snapshot-document');
    await test('automated and human attribution are distinct and recordings get actual database timestamps', async () => {
      const [row] = await select(owner, `SELECT ss.collected_by, ss.recorded_by, os.source_status, ss.collection_method,
        ss.recorded_at > ss.collected_at AS recordedLater, ss.recorded_at <= UTC_TIMESTAMP(6) AS actualTime
        FROM source_snapshots ss JOIN official_sources os ON os.source_id=ss.source_id WHERE ss.snapshot_id=?`, [snapshot]);
      assert.equal(row.collected_by, null);
      assert.equal(String(row.recorded_by), otherRecorder);
      assert.equal(row.source_status, 'pending_review');
      assert.equal(row.collection_method, 'automated_http');
      assert(row.recordedLater && row.actualTime);
      const [humanRow] = await select(owner, 'SELECT collected_by,recorded_by FROM source_snapshots WHERE snapshot_id=?', [humanSnapshot]);
      assert.equal(String(humanRow.collected_by), collector);
      assert.equal(String(humanRow.recorded_by), recorder);
      const [check] = await select(owner, 'SELECT recorded_by,recorded_at >= checked_at AS recordedLater FROM source_url_checks WHERE source_id=?', [automated]);
      assert.equal(String(check.recorded_by), recorder);
      assert(check.recordedLater);
    });
    await test('missing automated provenance, fictitious human attribution and inactive recorder are rejected', async () => {
      await assert.rejects(addSource('no-reference', 'automated_http', null, recorder, null), signal);
      await assert.rejects(addSource('wrong-collector', 'automated_http', collector, recorder, ref('source')), signal);
      await assert.rejects(addSource('missing-human', 'human', null, recorder, 'SYNTHETIC'), signal);
      await assert.rejects(addSource('no-curator', 'automated_http', null, independent, ref('source')), signal);
      await assert.rejects(addSnapshot(automated, 'automated_http', null, null, ref('snapshot')), signal);
      await assert.rejects(addSnapshot(human, 'human', collector, otherRecorder, null), signal);
    });
    await test('explicit backdating and retrospective edits of source, snapshot and check provenance are rejected', async () => {
      await assert.rejects(owner.execute(`INSERT INTO official_sources (source_url,authority_name,collection_method,recorded_by,recorded_at,provenance_ref)
        VALUES (?,'SYNTHETIC','automated_http',?,'2025-01-01 00:00:00',?)`, [url('backdate'), recorder, ref('source')]), signal);
      await assert.rejects(owner.execute('UPDATE official_sources SET recorded_by=? WHERE source_id=?', [otherRecorder, automated]), signal);
      await assert.rejects(owner.execute('UPDATE source_snapshots SET provenance_ref=? WHERE snapshot_id=?', [ref('source'), snapshot]), signal);
      await assert.rejects(owner.execute('UPDATE source_url_checks SET recorded_by=? WHERE source_id=?', [otherRecorder, automated]), signal);
    });
    await test('source approvers cannot be collectors or recorders, and independent source approval works', async () => {
      await assert.rejects(approveSource(automated, recorder), signal);
      await assert.rejects(approveSource(automated, otherRecorder), signal);
      await assert.rejects(approveSource(human, collector), signal);
      await assert.rejects(approveSource(human, recorder), signal);
      await approveSource(automated, independent);
      await approveSource(human, independent);
    });
    await test('source and snapshot importers cannot independently review their evidence; independent automated and human reviews work', async () => {
      await assert.rejects(factReview(snapshot, recorder), signal);
      await assert.rejects(factReview(snapshot, otherRecorder), signal);
      await assert.rejects(factReview(humanSnapshot, recorder), signal);
      await assert.rejects(factReview(humanSnapshot, collector), signal);
      await factReview(snapshot, independent);
      await factReview(humanSnapshot, independent);
    });
    await test('competing timestamp identities are rejected at the database boundary', async () => {
      await assert.rejects(addSnapshot(automated, 'automated_http', null, recorder, ref('snapshot')), { code: 'ER_DUP_ENTRY' });
      await assert.rejects(insert(curator, "INSERT INTO source_url_checks (source_id,checked_at,http_status,`accessible`,outcome_note) VALUES (?,?,204,TRUE,'SYNTHETIC conflict')", [automated, clock.checked]), { code: 'ER_DUP_ENTRY' });
    });
    await test('verified-evidence view rejects absent evidence and contributors; pending metadata stays outside student views', async () => {
      const pending = await addSource('pending', 'automated_http', null, recorder, ref('source'));
      await addSnapshot(pending, 'automated_http', null, recorder, ref('snapshot'));
      const content = await insert(curator, "INSERT INTO content_records (record_kind,record_key) VALUES ('scholarship',?)", [label]);
      const version = await insert(curator, `INSERT INTO content_versions(record_id,record_kind,version_number,effective_from,applicability_timezone,created_by,assumptions)
        VALUES (?,'scholarship',1,'2025-01-01','Asia/Kuala_Lumpur',?,'SYNTHETIC evidence isolation test')`, [content, author]);
      await assert.rejects(curator.execute("CALL sp_submit_content(?,?,'SYNTHETIC missing evidence')", [version, author]), signal);
      await insert(curator, "INSERT INTO version_evidence(version_id,snapshot_id,field_coverage) VALUES (?,?,'SYNTHETIC coverage')", [version, snapshot]);
      await governor.execute("CALL sp_set_governance_policy(24,7,?,'SYNTHETIC test policy only')", [independent]);
      assert.equal((await select(owner, 'SELECT version_id FROM v_verified_evidence WHERE version_id=?', [version])).length, 1);
      await insert(curator, 'INSERT INTO version_contributors(version_id,admin_id) VALUES (?,?)', [version, independent]);
      assert.equal((await select(owner, 'SELECT version_id FROM v_verified_evidence WHERE version_id=?', [version])).length, 0);
      await curator.execute("CALL sp_submit_content(?,?,'SYNTHETIC submit for guarded rejection')", [version, author]);
      await assert.rejects(governor.execute("CALL sp_transition_content(?,?,'reject','SYNTHETIC importer cannot decide')", [version, otherRecorder]), signal);
      assert.equal((await select(reader, 'SELECT source_url FROM v_student_sources WHERE source_url=?', [url('pending')])).length, 0);
      assert.equal((await select(owner, 'SELECT record_id FROM record_publications WHERE record_id=?', [content])).length, 0);
    });
    console.log(JSON.stringify({ result: 'PASS', database: db, checks: checks.length, scenarios: checks }, null, 2));
  } finally { await Promise.allSettled(connections.map(conn => conn.end())); }
}

run().catch(error => { console.error(redact(`${error.code ?? ''} ${error.stack ?? error.message}`)); process.exitCode = 1; });
