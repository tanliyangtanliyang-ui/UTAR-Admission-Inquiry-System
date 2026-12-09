'use strict';

// Append-only fixture runs against the dedicated test schema. No grants or cleanup DDL.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const localMysql = require('./local-mysql');
const { assertDedicated, executeFixtureImport } = require('./execute-controlled-import');
const { bytesHash, canonicalJSON, hashValue, targets, validateImport } = require('./controlled-import-batch');

const database = targets.fixture;
const prefix = `SYNTH_${crypto.randomBytes(6).toString('hex')}`;
const time = '2025-02-01T12:15:20.500Z';
const later = '2025-02-02T12:15:20.500Z';
const proof = new Map();
let actorId;
const results = [];

function fixtureSource(label) {
  const url = `https://${prefix.toLowerCase()}.invalid/${label}`;
  const artifactRef = `fixture:${prefix}:${label}`;
  const bytes = Buffer.from(`SYNTHETIC evidence for ${prefix}/${label}`);
  proof.set(artifactRef, bytes);
  const sha256 = bytesHash(bytes);
  return { id: `${prefix}_${label}`, url, authority: 'Synthetic fixture only', status: 'pending_review',
    collectionMethod: 'synthetic_fixture', historicalCollectorActorId: null,
    checks: [{ checkedAt: time, status: 200, accessible: true, finalURL: url, requestedURL: url }],
    snapshots: [{ key: `snapshot:${hashValue([url, time, sha256])}`, title: `SYNTHETIC document ${label}`,
      sha256, collectedAt: time, artifactRef, locator: 'Synthetic evidence section A', publishedOn: null, effectiveFrom: null, effectiveTo: null }] };
}

function fixtureBatch(label, sources, observations = []) {
  return { id: `${prefix}_${label}`, formatVersion: 1, classification: 'synthetic_test_fixture', target: database, sources, observations };
}

function fixtureObservation(snapshot) {
  const privateArtifactKey = `course-form:${prefix.toUpperCase()}_C1`;
  const bytes = Buffer.from('SYNTHETIC course form, no student information');
  proof.set(privateArtifactKey, bytes);
  return { key: `${prefix}_OBS`.toLowerCase().replace(/^synth_/, 'SYNTH_'), kind: 'indicative_fee', observedAt: time,
    payload: { classification: 'synthetic_test_fixture', amount: '10.00', intake: null },
    offeringId: null, intakeId: null, categoryId: null, effectiveFrom: null, effectiveTo: null,
    evidence: [{ snapshotKey: snapshot.key, privateArtifactKey: null, sha256: snapshot.sha256, locator: 'Synthetic fee row', fieldPaths: ['$.amount'] },
      { snapshotKey: null, privateArtifactKey, sha256: bytesHash(bytes), locator: 'Synthetic private form, p. 1', fieldPaths: ['$'] }] };
}

function options(batch, changes = {}) {
  return { execution: true, database, batch, actorId, approvedHash: hashValue(batch), readArtifact: artifact => proof.get(artifact), ...changes };
}

async function test(name, run) {
  await run();
  results.push(name);
}

async function rows(conn, sql, binds = []) { return (await conn.execute(sql, binds))[0]; }
async function count(conn, sql, binds = []) { return Number(Object.values((await rows(conn, sql, binds))[0])[0]); }
const denied = { code: 'ER_TABLEACCESS_DENIED_ERROR' };
const signal = { code: 'ER_SIGNAL_EXCEPTION' };
const constraint = { code: 'ER_CHECK_CONSTRAINT_VIOLATED' };

async function run() {
  const handles = [];
  const connect = async role => {
    const conn = await localMysql.connection(role, database);
    handles.push(conn);
    const info = await localMysql.identity(conn);
    const { uuid } = JSON.parse(fs.readFileSync(path.join(localMysql.local, 'instance.json'), 'utf8'));
    assertDedicated(info, uuid);
    assert.equal((await rows(conn, 'SELECT DATABASE() AS db'))[0].db, database);
    return conn;
  };
  try {
    const owner = await connect('test_owner');
    const curator = await connect('test_curator');
    const reader = await connect('test_reader');
    const governor = await connect('test_governor');
    const grants = await rows(curator, 'SHOW GRANTS');
    assert.equal(grants.filter(row => /GRANT INSERT ON .*official_observation/.test(Object.values(row)[0])).length, 2);
    const baseHistory = await rows(owner, 'SELECT migration_id FROM schema_migrations ORDER BY migration_id');
    assert.equal(baseHistory.at(-1).migration_id, '005_collection_provenance');
    const protectedBefore = await rows(owner, `SELECT (SELECT COUNT(*) FROM review_decisions) AS reviews,
      (SELECT COUNT(*) FROM factual_reviews) AS factualReviews, (SELECT COUNT(*) FROM record_publications) AS publications,
      (SELECT COUNT(*) FROM content_records) AS content, (SELECT enabled FROM governance_policy WHERE policy_id=1) AS policy`);

    const [actor] = await owner.execute('INSERT INTO admin_users (auth_subject,display_name) VALUES (?,?)', [prefix, 'SYNTHETIC import curator']);
    actorId = String(actor.insertId);
    await owner.execute('INSERT INTO admin_user_roles (admin_id,role_code) VALUES (?,?)', [actorId, 'CURATOR']);
    const [secondActor] = await owner.execute('INSERT INTO admin_users (auth_subject,display_name) VALUES (?,?)', [`${prefix}:replay`, 'SYNTHETIC replay curator']);
    const replayActorId = String(secondActor.insertId);
    await owner.execute('INSERT INTO admin_user_roles (admin_id,role_code) VALUES (?,?)', [replayActorId, 'CURATOR']);

    const source = fixtureSource('fee');
    const metadata = fixtureBatch('metadata', [source]);
    const observation = fixtureObservation(source.snapshots[0]);
    const full = fixtureBatch('full', [source], [observation]);
    const privateRun = batch => executeFixtureImport(options(batch));
    let first, versions;
    await test('restricted test curator inserts pending metadata, URL check and snapshot', async () => {
      first = await executeFixtureImport(options(metadata));
      assert.deepEqual(first.inserted, { sources: 1, checks: 1, snapshots: 1, observations: 0, evidence: 0 });
      const [row] = await rows(curator, 'SELECT source_status, approved_by, approved_at FROM official_sources WHERE source_id=?', [first.resolved.sources[0].sourceId]);
      assert.deepEqual(row, { source_status: 'pending_review', approved_by: null, approved_at: null });
    });
    await test('snapshot hash and original collection timestamp are stored exactly', async () => {
      const [row] = await rows(curator, "SELECT content_sha256, DATE_FORMAT(collected_at,'%Y-%m-%d %H:%i:%s.%f') AS stamp FROM source_snapshots WHERE snapshot_id=?", [first.resolved.snapshots[0].snapshotId]);
      assert.deepEqual(row, { content_sha256: source.snapshots[0].sha256, stamp: '2025-02-01 12:15:20.500000' });
    });
    await test('restricted curator inserts one version with public and private evidence atomically', async () => {
      versions = await privateRun(full);
      assert.deepEqual(versions.inserted, { sources: 0, checks: 0, snapshots: 0, observations: 1, evidence: 2 });
      const links = await rows(owner, 'SELECT source_snapshot_id,private_artifact_key FROM official_observation_evidence WHERE observation_version_id=?', [versions.resolved.observations[0].versionId]);
      assert.equal(links.filter(row => row.source_snapshot_id !== null && row.private_artifact_key === null).length, 1);
      assert.equal(links.filter(row => row.source_snapshot_id === null && row.private_artifact_key === observation.evidence[1].privateArtifactKey).length, 1);
    });
    const versionId = () => versions.resolved.observations[0].versionId;
    await test('exact repeat and equivalent JSON object order are no-ops', async () => {
      const alteredOrder = structuredClone(full);
      alteredOrder.observations[0].payload = { intake: null, amount: '10.00', classification: 'synthetic_test_fixture' };
      assert.equal(hashValue(alteredOrder), hashValue(full));
      assert.deepEqual((await privateRun(alteredOrder)).inserted, { sources: 0, checks: 0, snapshots: 0, observations: 0, evidence: 0 });
    });
    await test('concurrent imports serialize and preserve the first recording curator', async () => {
      const fresh = fixtureSource('concurrent');
      const batch = fixtureBatch('concurrent', [fresh]);
      const receipts = await Promise.all([executeFixtureImport(options(batch)), executeFixtureImport(options(batch, { actorId: replayActorId }))]);
      const written = receipts.find(receipt => receipt.inserted.sources === 1);
      const replay = receipts.find(receipt => receipt.inserted.sources === 0);
      assert(written && replay && written.recordingActorId !== replay.recordingActorId);
      assert.deepEqual(written.inserted, { sources: 1, checks: 1, snapshots: 1, observations: 0, evidence: 0 });
      assert.deepEqual(replay.inserted, { sources: 0, checks: 0, snapshots: 0, observations: 0, evidence: 0 });
      const [attribution] = await rows(curator, `SELECT os.recorded_by AS sourceRecorder, ss.recorded_by AS snapshotRecorder, uc.recorded_by AS checkRecorder
        FROM official_sources os JOIN source_snapshots ss ON ss.source_id=os.source_id JOIN source_url_checks uc ON uc.source_id=os.source_id WHERE os.source_url=?`, [fresh.url]);
      assert(Object.values(attribution).every(value => String(value) === written.recordingActorId));
    });
    await test('changed payload creates a new immutable version without changing original', async () => {
      const newContent = structuredClone(full);
      newContent.observations[0].payload.amount = '11.25';
      const updated = await privateRun(newContent);
      assert.equal(updated.inserted.observations, 1);
      assert.notEqual(updated.resolved.observations[0].versionId, versionId());
      const [old] = await rows(owner, 'SELECT payload_json FROM official_observation_versions WHERE observation_version_id=?', [versionId()]);
      assert.equal(old.payload_json.data.amount, '10.00');
      assert.equal(old.payload_json.data.intake, null);
    });
    await test('identical source bytes captured on distinct dates retain both snapshots', async () => {
      const newer = structuredClone(source);
      newer.snapshots[0].collectedAt = later;
      newer.snapshots[0].key = `snapshot:${hashValue([newer.url, later, newer.snapshots[0].sha256])}`;
      const receipt = await executeFixtureImport(options(fixtureBatch('secondcapture', [newer])));
      assert.equal(receipt.inserted.snapshots, 1);
      assert.equal(await count(curator, 'SELECT COUNT(*) FROM source_snapshots WHERE source_id=?', [first.resolved.sources[0].sourceId]), 2);
    });
    const timeline = fixtureSource('timeline');
    const secondSnapshot = { ...timeline.snapshots[0], collectedAt: later,
      key: `snapshot:${hashValue([timeline.url, later, timeline.snapshots[0].sha256])}` };
    timeline.snapshots.push(secondSnapshot);
    timeline.checks.push({ ...timeline.checks[0], checkedAt: later });
    const timelineBatch = fixtureBatch('timeline', [timeline]);
    const linked = fixtureObservation(secondSnapshot);
    linked.key = `${prefix}_prior_snapshot`;
    const linkedBatch = { ...fixtureBatch('prior_snapshot', [], [linked]), snapshotDependencies: [{
      key: secondSnapshot.key, sourceKey: `source:${hashValue(timeline.url)}`, sourceURL: timeline.url,
      artifactRef: secondSnapshot.artifactRef, collectedAt: later, sha256: secondSnapshot.sha256,
      originatingBatch: timelineBatch.id, provenanceBatchHash: hashValue(timelineBatch)
    }] };
    let timelineReceipt, linkedReceipt;
    await test('missing database dependency rejects an otherwise valid observation-only batch', async () => {
      await assert.rejects(privateRun(linkedBatch), /Missing or conflicting exact snapshot dependency/);
      assert.equal(await count(curator, 'SELECT COUNT(*) FROM official_observation_versions WHERE observation_key=?', [linked.key]), 0);
    });
    await test('metadata batch imports multiple checks and snapshots into a populated database', async () => {
      timelineReceipt = await privateRun(timelineBatch);
      assert.deepEqual(timelineReceipt.inserted, { sources: 1, checks: 2, snapshots: 2, observations: 0, evidence: 0 });
      assert.equal(new Set(timelineReceipt.resolved.checks.map(row => row.checkId)).size, 2);
      assert.equal(new Set(timelineReceipt.resolved.snapshots.map(row => row.snapshotId)).size, 2);
    });
    await test('observation-only batch refers to the exact previously imported capture and origin', async () => {
      const wrongOrigin = structuredClone(linkedBatch);
      wrongOrigin.snapshotDependencies[0].provenanceBatchHash = '0'.repeat(64);
      await assert.rejects(privateRun(wrongOrigin), /Missing or conflicting exact snapshot dependency/);
      linkedReceipt = await privateRun(linkedBatch);
      assert.deepEqual(linkedReceipt.inserted, { sources: 0, checks: 0, snapshots: 0, observations: 1, evidence: 2 });
      const [{ source_snapshot_id: snapshotId }] = await rows(curator, 'SELECT source_snapshot_id FROM official_observation_evidence WHERE observation_version_id=? AND source_snapshot_id IS NOT NULL',
        [linkedReceipt.resolved.observations[0].versionId]);
      assert.equal(String(snapshotId), timelineReceipt.resolved.snapshots.find(row => row.key === secondSnapshot.key).snapshotId);
    });
    await test('older metadata and dependent observations replay with the same IDs and original recorder', async () => {
      for (const [batch, original] of [[metadata, first], [timelineBatch, timelineReceipt], [linkedBatch, linkedReceipt]]) {
        const replay = await executeFixtureImport(options(batch, { actorId: replayActorId }));
        assert.deepEqual(replay.inserted, { sources: 0, checks: 0, snapshots: 0, observations: 0, evidence: 0 });
        for (const name of ['sources', 'checks', 'snapshots', 'observations']) assert.deepEqual(replay.resolved[name], original.resolved[name]);
      }
      const [record] = await rows(curator, 'SELECT recording_actor_id FROM official_observation_versions WHERE observation_version_id=?',
        [linkedReceipt.resolved.observations[0].versionId]);
      assert.equal(String(record.recording_actor_id), actorId);
    });
    await test('conflicting URL result or snapshot metadata at the same timestamp is rejected', async () => {
      const conflict = structuredClone(metadata);
      conflict.sources[0].checks[0].status = 204;
      await assert.rejects(executeFixtureImport(options(conflict)), /Conflicting URL check/);
      const changed = structuredClone(metadata);
      changed.sources[0].snapshots[0].title = 'SYNTHETIC changed title';
      await assert.rejects(executeFixtureImport(options(changed)), /Conflicting source snapshot/);
    });
    await test('invalid source or private evidence bytes fail before any transaction', async () => {
      await assert.rejects(executeFixtureImport(options(metadata, { readArtifact: () => Buffer.from('wrong') })), /hash mismatch/);
      const badPrivate = options(full, { readArtifact: key => key.startsWith('course-form:') ? Buffer.from('wrong') : proof.get(key) });
      await assert.rejects(executeFixtureImport(badPrivate), /hash mismatch/);
    });
    await test('missing evidence bytes and missing public snapshot dependency fail closed', async () => {
      await assert.rejects(executeFixtureImport(options(metadata, { readArtifact: () => null })), /Missing retained evidence/);
      const missing = structuredClone(full);
      missing.observations[0].evidence[0].snapshotKey = `snapshot:${'0'.repeat(64)}`;
      await assert.rejects(privateRun(missing), /Missing or mismatched public snapshot/);
    });
    await test('incorrect target is rejected before opening a connection', async () => {
      await assert.rejects(executeFixtureImport(options(metadata, { database: targets.official })), /Incorrect import database target/);
    });
    await test('incorrect server UUID, port and data directory are rejected', async () => {
      const info = await localMysql.identity(owner);
      assert.throws(() => assertDedicated({ ...info, uuid: '00000000-0000-0000-0000-000000000000' }, info.uuid), /Incorrect dedicated/);
      assert.throws(() => assertDedicated({ ...info, port: 3306 }, info.uuid), /Incorrect dedicated/);
      assert.throws(() => assertDedicated({ ...info, datadir: path.join(localMysql.local, 'another-directory') }, info.uuid), /Incorrect dedicated/);
    });
    await test('execution flag and exact batch hash are both required', async () => {
      await assert.rejects(executeFixtureImport(options(metadata, { execution: false })), /Explicit execution flag/);
      await assert.rejects(executeFixtureImport(options(metadata, { approvedHash: '0'.repeat(64) })), /Approved batch hash/);
    });
    await test('missing and nonexistent curator actors are rejected', async () => {
      await assert.rejects(executeFixtureImport(options(metadata, { actorId: null })), /actor ID/);
      await assert.rejects(executeFixtureImport(options(metadata, { actorId: '18446744073709551615' })), /active curator actor/);
    });
    await test('curator has insert only, governor lacks insert access and student reader lacks select access', async () => {
      await assert.rejects(rows(reader, 'SELECT observation_version_id FROM official_observation_versions'), denied);
      await assert.rejects(rows(reader, 'SELECT observation_evidence_id FROM official_observation_evidence'), denied);
      await assert.rejects(rows(governor, 'INSERT INTO official_observation_versions (observation_key) VALUES (?)', [`${prefix}_unauthorized`]), denied);
      await assert.rejects(rows(curator, 'UPDATE official_observation_versions SET observed_at=recorded_at WHERE observation_version_id=?', [versionId()]), denied);
      await assert.rejects(rows(curator, 'DELETE FROM official_observation_evidence WHERE observation_version_id=?', [versionId()]), denied);
    });
    await test('late FK failure rolls back previously inserted source, check and snapshot rows', async () => {
      const fresh = fixtureSource('rollback');
      const bad = fixtureObservation(fresh.snapshots[0]);
      bad.key = `${prefix}_rollback`;
      bad.offeringId = '18446744073709551615';
      const before = await rows(owner, 'SELECT (SELECT COUNT(*) FROM official_sources) AS sources,(SELECT COUNT(*) FROM source_url_checks) AS checks,(SELECT COUNT(*) FROM source_snapshots) AS snapshots');
      await assert.rejects(privateRun(fixtureBatch('rollback', [fresh], [bad])), { code: 'ER_NO_REFERENCED_ROW_2' });
      assert.equal(await count(owner, 'SELECT COUNT(*) FROM official_sources WHERE source_url=?', [fresh.url]), 0);
      assert.deepEqual(await rows(owner, 'SELECT (SELECT COUNT(*) FROM official_sources) AS sources,(SELECT COUNT(*) FROM source_url_checks) AS checks,(SELECT COUNT(*) FROM source_snapshots) AS snapshots'), before);
    });
    await test('database rejects non-object payloads and backwards effective dates', async () => {
      const fail = (payload, from, to) => rows(owner, `INSERT INTO official_observation_versions (observation_key,observation_kind,payload_sha256,payload_json,
         evidence_set_sha256,expected_evidence_count,effective_from,effective_to,observed_at,recording_actor_id) VALUES (?, 'academic_context',?,?,?,?,?,?,?,?)`,
      [`${prefix}_constraint`, '0'.repeat(64), canonicalJSON(payload), '0'.repeat(64), 1, from, to, '2025-01-01 00:00:00.000000', actorId]);
      await assert.rejects(fail([], null, null), constraint);
      await assert.rejects(fail({}, '2025-02-01', '2025-01-01'), constraint);
    });
    await test('foreign-key, uniqueness, evidence form and public hash guards reject invalid links', async () => {
      const snapshot = first.resolved.snapshots[0].snapshotId;
      const add = (version, position, publicId, privateId, sha) => rows(owner, `INSERT INTO official_observation_evidence
        (observation_version_id,evidence_position,evidence_key,source_snapshot_id,private_artifact_key,evidence_sha256,field_paths,source_locator)
        VALUES (?,?,?,?,?,?,?,?)`, [version, position, '1'.repeat(64), publicId, privateId, sha, '["$"]', 'SYNTHETIC']);
      await assert.rejects(add('18446744073709551615', 1, snapshot, null, source.snapshots[0].sha256), { code: 'ER_NO_REFERENCED_ROW_2' });
      await assert.rejects(add(versionId(), 1, snapshot, null, source.snapshots[0].sha256), { code: 'ER_DUP_ENTRY' });
      await assert.rejects(add(versionId(), 1, snapshot, observation.evidence[1].privateArtifactKey, source.snapshots[0].sha256), constraint);
      await assert.rejects(add(versionId(), 1, snapshot, null, '0'.repeat(64)), signal);
      await assert.rejects(add(versionId(), 3, snapshot, null, source.snapshots[0].sha256), signal);
    });
    await test('version updates, evidence reassignment, deletion and hypothetical late evidence are rejected', async () => {
      await assert.rejects(rows(owner, 'UPDATE official_observation_versions SET observed_at=recorded_at WHERE observation_version_id=?', [versionId()]), signal);
      await assert.rejects(rows(owner, 'DELETE FROM official_observation_versions WHERE observation_version_id=?', [versionId()]), signal);
      await assert.rejects(rows(owner, 'UPDATE official_observation_evidence SET observation_version_id=observation_version_id WHERE observation_version_id=?', [versionId()]), signal);
      await assert.rejects(rows(owner, 'DELETE FROM official_observation_evidence WHERE observation_version_id=?', [versionId()]), signal);
      const revisedEvidence = structuredClone(full);
      revisedEvidence.observations[0].evidence[0].locator = 'Different synthetic locator';
      await assert.rejects(privateRun(revisedEvidence), /sealed evidence disagrees/);
    });
    await test('official path rejects synthetic records regardless of supplied hash', async () => {
      const misrouted = { ...metadata, target: targets.official };
      assert.throws(() => validateImport({ ...options(misrouted, { database: targets.official }), mode: 'official' }), /classification is incompatible/);
    });
    await test('a direct curator can stage an incomplete draft but it has no governance promotion path', async () => {
      await curator.beginTransaction();
      try {
        const [created] = await curator.execute(`INSERT INTO official_observation_versions (observation_key,observation_kind,payload_sha256,payload_json,
          evidence_set_sha256,expected_evidence_count,observed_at,recording_actor_id) VALUES (?, 'academic_context',?,?,?,1,?,?)`,
        [`${prefix}_incompleteness_probe`, '0'.repeat(64), '{}', '0'.repeat(64), '2025-01-01 00:00:00.000000', actorId]);
        assert.equal(await count(curator, 'SELECT COUNT(*) FROM official_observation_evidence WHERE observation_version_id=?', [created.insertId]), 0);
        assert.equal(await count(owner, `SELECT COUNT(*) FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE()
          AND (VIEW_DEFINITION LIKE '%official_observation_versions%' OR VIEW_DEFINITION LIKE '%official_observation_evidence%')`), 0);
        assert.equal(await count(owner, `SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE()
          AND REFERENCED_TABLE_NAME IN ('official_observation_versions','official_observation_evidence') AND TABLE_NAME <> 'official_observation_evidence'`), 0);
      } finally { await curator.rollback(); }
    });
    await test('import leaves review, publication, freshness and student-view exposure untouched', async () => {
      const protectedAfter = await rows(owner, `SELECT (SELECT COUNT(*) FROM review_decisions) AS reviews,
        (SELECT COUNT(*) FROM factual_reviews) AS factualReviews, (SELECT COUNT(*) FROM record_publications) AS publications,
        (SELECT COUNT(*) FROM content_records) AS content, (SELECT enabled FROM governance_policy WHERE policy_id=1) AS policy`);
      assert.deepEqual(protectedAfter, protectedBefore);
      assert.equal(await count(reader, 'SELECT COUNT(*) FROM v_student_sources WHERE source_url=?', [source.url]), 0);
    });
    console.log(JSON.stringify({ result: 'PASS', database, fixturePrefix: prefix, tests: results.length, checks: results,
      exampleReceipt: first, observationReceipt: versions, grantsChanged: false, publication: false }, null, 2));
  } finally {
    await Promise.allSettled(handles.map(conn => conn.end()));
  }
}

run().catch(error => { console.error(localMysql.redact(`${error.code ?? ''} ${error.stack ?? error.message}`)); process.exitCode = 1; });
