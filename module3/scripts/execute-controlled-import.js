'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const localMysql = require('./local-mysql');
const { expectedHistory, verifiedWindowsIdentity } = require('./provenance-operations');
const { loadBundle } = require('./check-consolidated-datasets');
const { batchId, bytesHash, canonicalJSON, hashValue, readArtifactFrom, readFrozenBatch, targets, utc, validateImport } = require('./controlled-import-batch');
const { findRemainingBatch, readRegistry } = require('./prepare-remaining-imports');

const validatedProvenanceMigration = 'c81338a0438c5ecf0cee9927a6c9f96f0c036e6b693e20fbd5c208f26bd5f528';
// Phase 2D-B2-C consolidated authorization applies to these exact frozen batches.
const authorizedRemainingHashes = new Map([
  ['batch-02-remaining-source-metadata', '68e850c0c609589490e6bb705311a75b388c408d3994da93c4354151eec25637'],
  ['batch-03-academic-observations', '0268224c89016b91757754ae5447b5f8f14ee15b344691c344e47c6cd8659780'],
  ['batch-04-financial-observations', '1893622d30bdb14d8dfa756e1c4b78c8b4d4146ce8da2b82a7efa83b55c0d956'],
  ['batch-05-award-observations', '61fe9e59d352facd7e73d67dc5378b5bedb6b6def06eff37a7744b1309ba4ec9'],
  ['batch-06-financial-assistance', '1149f4b5df2820931660b27defb86e2e1768216b3f9a4dfa96f1dfcb08d0a9f6']
]);

const sqlTime = column => `DATE_FORMAT(${column},'%Y-%m-%d %H:%i:%s.%f')`;
const sqlDate = column => `DATE_FORMAT(${column},'%Y-%m-%d')`;

async function select(conn, sql, args = []) {
  const [rows] = await conn.execute(sql, args);
  return rows;
}

async function insert(conn, sql, args) {
  const [result] = await conn.execute(sql, args);
  return String(result.insertId);
}

function assertDedicated(info, expectedUuid, expectedDirectory = localMysql.data) {
  assert(typeof expectedUuid === 'string' && /^[a-f0-9-]{36}$/i.test(expectedUuid), 'Missing saved dedicated server UUID');
  assert(info.uuid === expectedUuid && Number(info.port) === 3307 && info.version === '8.4.9' && info.bindAddress === '127.0.0.1' &&
    path.resolve(info.datadir).toLowerCase() === path.resolve(expectedDirectory).toLowerCase(), 'Incorrect dedicated MySQL server identity');
}

function provenanceMatches(existing, stableKey) {
  return typeof existing === 'string' && /^sha256:[a-f0-9]{64}:/.test(existing) && existing.slice(72) === stableKey;
}

async function importSource(conn, source, context) {
  const { actorId, batchHash, totals, snapshots, checks, verifyOnly, official } = context;
  const sourceKey = source.key ?? `source:${hashValue(source.url)}`;
  const createdFrom = `sha256:${batchHash}:`;
  const [previous] = await select(conn, `SELECT source_id,authority_name,source_status,approved_by,approved_at,collection_method,collected_by,recorded_by,
    ${sqlTime('recorded_at')} AS recorded_at,provenance_ref FROM official_sources WHERE source_url=?`, [source.url]);
  let sourceId;
  if (previous) {
    assert(previous.authority_name === source.authority && previous.collection_method === 'automated_http' && previous.collected_by === null &&
      previous.recorded_by && previous.recorded_at && provenanceMatches(previous.provenance_ref, sourceKey), 'Existing source attribution conflicts with this batch');
    if (official) assert(previous.source_status === 'pending_review' && previous.approved_by === null && previous.approved_at === null &&
      previous.provenance_ref === createdFrom + sourceKey, 'Official source state or original batch differs');
    sourceId = String(previous.source_id);
  } else {
    assert(!verifyOnly, `Expected official source is missing: ${source.id}`);
    sourceId = await insert(conn, `INSERT INTO official_sources (source_url,authority_name,source_status,collected_by,collection_method,recorded_by,provenance_ref)
      VALUES (?,?,'pending_review',NULL,'automated_http',?,?)`, [source.url, source.authority, actorId, createdFrom + sourceKey]);
    totals.sources++;
  }

  for (const item of source.checks) {
    const checkKey = item.key ?? `check:${hashValue([source.url, item.checkedAt])}`;
    const outcome = canonicalJSON({ requestedURL: item.requestedURL, method: source.collectionMethod });
    assert(outcome.length <= 500, 'Check provenance exceeds column width');
    const at = utc(item.checkedAt);
    const past = await select(conn, `SELECT check_id,http_status,\`accessible\`,final_url,outcome_note,check_method,recorded_by,
      ${sqlTime('recorded_at')} AS recorded_at,provenance_ref FROM source_url_checks WHERE source_id=? AND checked_at=?`,
      [sourceId, at]);
    let checkId;
    if (past.length) {
      assert(past.length === 1 && past[0].http_status === item.status && Boolean(past[0].accessible) === item.accessible &&
        past[0].final_url === item.finalURL && past[0].outcome_note === outcome && past[0].check_method === 'automated_http' &&
        past[0].recorded_by && past[0].recorded_at >= at && provenanceMatches(past[0].provenance_ref, checkKey), 'Conflicting URL check at the same timestamp');
      if (official) assert.equal(past[0].provenance_ref, createdFrom + checkKey, 'URL check origin differs');
      checkId = String(past[0].check_id);
    } else {
      assert(!verifyOnly, `Expected URL check is missing: ${source.id} at ${item.checkedAt}`);
      checkId = await insert(conn, 'INSERT INTO source_url_checks (source_id,checked_at,http_status,`accessible`,final_url,outcome_note,check_method,recorded_by,provenance_ref) VALUES (?,?,?,?,?,?,\'automated_http\',?,?)',
        [sourceId, at, item.status, item.accessible, item.finalURL, outcome, actorId, createdFrom + checkKey]);
      totals.checks++;
    }
    checks.set(checkKey, checkId);
  }

  for (const item of source.snapshots) {
    const at = utc(item.collectedAt);
    const locator = canonicalJSON({ method: source.collectionMethod, artifactRef: item.artifactRef, sourceLocator: item.locator });
    assert(locator.length <= 500, 'Snapshot provenance exceeds column width');
    const past = await select(conn, `SELECT snapshot_id, source_title, content_sha256, collected_by, evidence_locator, collection_method, recorded_by,
      ${sqlTime('recorded_at')} AS recorded_at, provenance_ref,
      ${sqlDate('published_on')} AS published, ${sqlDate('effective_from')} AS effectiveFrom, ${sqlDate('effective_to')} AS effectiveTo
      FROM source_snapshots WHERE source_id=? AND collected_at=?`, [sourceId, at]);
    let snapshotId;
    if (past.length) {
      const [row] = past;
      assert(past.length === 1 && row.content_sha256 === item.sha256 && row.source_title === item.title && row.collected_by === null &&
        row.evidence_locator === locator && row.published === item.publishedOn && row.effectiveFrom === item.effectiveFrom && row.effectiveTo === item.effectiveTo &&
        row.collection_method === 'automated_http' && row.recorded_by && row.recorded_at >= at && provenanceMatches(row.provenance_ref, item.key),
      'Conflicting source snapshot at the same timestamp');
      if (official) assert.equal(row.provenance_ref, createdFrom + item.key, 'Snapshot origin differs');
      snapshotId = String(row.snapshot_id);
    } else {
      assert(!verifyOnly, `Expected snapshot is missing: ${source.id} at ${item.collectedAt}`);
      snapshotId = await insert(conn, `INSERT INTO source_snapshots (source_id,source_title,content_sha256,collected_at,collected_by,published_on,effective_from,effective_to,evidence_locator,collection_method,recorded_by,provenance_ref)
        VALUES (?,?,?,?,NULL,?,?,?,?,'automated_http',?,?)`, [sourceId, item.title, item.sha256, at, item.publishedOn, item.effectiveFrom, item.effectiveTo,
        locator, actorId, createdFrom + item.key]);
      totals.snapshots++;
    }
    snapshots.set(item.key, snapshotId);
  }
  return sourceId;
}

async function importObservation(conn, item, { actorId, totals, snapshots, verifyOnly }) {
  const [previous] = await select(conn, `SELECT observation_version_id, observation_kind, payload_json, evidence_set_sha256, expected_evidence_count,
    offering_id, intake_id, category_id, recording_actor_id, ${sqlTime('recorded_at')} AS recordedAt, ${sqlTime('observed_at')} AS observedAt, ${sqlDate('effective_from')} AS effectiveFrom,
    ${sqlDate('effective_to')} AS effectiveTo FROM official_observation_versions WHERE observation_key=? AND payload_sha256=?`,
  [item.key, item.payloadHash]);
  const links = item.evidence.map((link, index) => {
    const snapshotId = link.snapshotKey === null ? null : snapshots.get(link.snapshotKey);
    if (link.snapshotKey !== null) assert(snapshotId, 'Snapshot dependency was not resolved in this batch');
    return [index + 1, link.key, snapshotId, link.privateArtifactKey, link.sha256, canonicalJSON(link.fieldPaths), link.locator];
  });
  if (previous) {
    assert.equal(canonicalJSON(previous.payload_json), canonicalJSON(item.payload), 'Stored payload differs from canonical version');
    assert(previous.evidence_set_sha256 === item.evidenceHash && previous.expected_evidence_count === links.length && previous.observation_kind === item.kind &&
      previous.observedAt === utc(item.observedAt) && previous.recording_actor_id && previous.recordedAt >= previous.observedAt &&
      previous.effectiveFrom === item.effectiveFrom && previous.effectiveTo === item.effectiveTo &&
      (previous.offering_id === null ? null : String(previous.offering_id)) === item.offeringId &&
      (previous.intake_id === null ? null : String(previous.intake_id)) === item.intakeId &&
      (previous.category_id === null ? null : String(previous.category_id)) === item.categoryId, 'Existing observation or sealed evidence disagrees with this batch');
    const existing = await select(conn, `SELECT evidence_position,evidence_key,source_snapshot_id,private_artifact_key,evidence_sha256,field_paths,source_locator
      FROM official_observation_evidence WHERE observation_version_id=? ORDER BY evidence_position`, [previous.observation_version_id]);
    assert.deepEqual(existing.map(row => [row.evidence_position, row.evidence_key, row.source_snapshot_id === null ? null : String(row.source_snapshot_id),
      row.private_artifact_key, row.evidence_sha256, canonicalJSON(row.field_paths), row.source_locator]), links,
    'Historical evidence links are incomplete or differ');
    return String(previous.observation_version_id);
  }
  assert(!verifyOnly, `Expected observation version is missing: ${item.key}`);
  const versionId = await insert(conn, `INSERT INTO official_observation_versions
    (observation_key,observation_kind,payload_sha256,payload_json,evidence_set_sha256,expected_evidence_count,offering_id,intake_id,category_id,effective_from,effective_to,observed_at,recording_actor_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [item.key, item.kind, item.payloadHash, canonicalJSON(item.payload), item.evidenceHash,
    links.length, item.offeringId, item.intakeId, item.categoryId, item.effectiveFrom, item.effectiveTo, utc(item.observedAt), actorId]);
  totals.observations++;
  for (const link of links) {
    await insert(conn, `INSERT INTO official_observation_evidence
      (observation_version_id,evidence_position,evidence_key,source_snapshot_id,private_artifact_key,evidence_sha256,field_paths,source_locator)
      VALUES (?,?,?,?,?,?,?,?)`, [versionId, ...link]);
    totals.evidence++;
  }
  return versionId;
}

async function countsAt(conn) {
  const [counts] = await select(conn, `SELECT (SELECT COUNT(*) FROM official_sources) AS sources,
    (SELECT COUNT(*) FROM source_url_checks) AS checks,(SELECT COUNT(*) FROM source_snapshots) AS snapshots,
    (SELECT COUNT(*) FROM official_observation_versions) AS observations,(SELECT COUNT(*) FROM official_observation_evidence) AS evidence,
    (SELECT COUNT(*) FROM factual_reviews) AS factualReviews,(SELECT COUNT(*) FROM review_decisions) AS reviewDecisions,
    (SELECT COUNT(*) FROM record_publications) AS publications,(SELECT enabled FROM governance_policy WHERE policy_id=1) AS freshness,
    (SELECT COUNT(*) FROM official_sources WHERE source_status <> 'pending_review' OR approved_by IS NOT NULL OR approved_at IS NOT NULL) AS nonPending,
    (SELECT COUNT(*) FROM content_records) AS executableRecords,
    (SELECT COUNT(*) FROM fee_schedule_versions) AS executableSchedules,
    (SELECT COUNT(*) FROM scholarship_versions) AS executableAwards`);
  return Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)]));
}

async function addDependencies(conn, batch, snapshots) {
  for (const dep of batch.snapshotDependencies ?? []) {
    const [row] = await select(conn, `SELECT ss.snapshot_id,ss.content_sha256,ss.collection_method,ss.collected_by,ss.recorded_by,
      ss.provenance_ref,${sqlTime('ss.recorded_at')} AS recorded_at,os.provenance_ref AS source_ref
      FROM source_snapshots ss JOIN official_sources os ON os.source_id=ss.source_id WHERE os.source_url=? AND ss.collected_at=?`,
    [dep.sourceURL, utc(dep.collectedAt)]);
    assert(row && row.content_sha256 === dep.sha256 && row.collection_method === 'automated_http' && row.collected_by === null && row.recorded_by &&
      row.recorded_at >= utc(dep.collectedAt) && row.provenance_ref === `sha256:${dep.provenanceBatchHash}:${dep.key}` &&
      provenanceMatches(row.source_ref, dep.sourceKey), `Missing or conflicting exact snapshot dependency: ${dep.key}`);
    snapshots.set(dep.key, String(row.snapshot_id));
  }
}

const emptyTotals = () => ({ sources: 0, checks: 0, snapshots: 0, observations: 0, evidence: 0 });

async function reconcile(conn, batch, prepared, context) {
  const resolved = { sources: [], observations: [] };
  await addDependencies(conn, batch, context.snapshots);
  for (const source of batch.sources) {
    resolved.sources.push({ id: source.id, sourceId: await importSource(conn, source, context) });
  }
  for (const observation of prepared) {
    resolved.observations.push({ key: observation.key, versionId: await importObservation(conn, observation, context) });
  }
  resolved.checks = [...context.checks].map(([key, checkId]) => ({ key, checkId }));
  resolved.snapshots = [...context.snapshots].map(([key, snapshotId]) => ({ key, snapshotId }));
  return resolved;
}

function verifyDelta(before, after, totals, batch, official) {
  for (const [name, count] of Object.entries(totals)) assert.equal(after[name] - before[name], count, `Unexpected ${name} delta`);
  if (!official) return;
  for (const name of ['factualReviews','reviewDecisions','publications','freshness','nonPending','executableRecords','executableSchedules','executableAwards']) {
    assert.equal(before[name], 0, `Official import requires a review-free, unpublished baseline: ${name}`);
    assert.equal(after[name], 0, `Official import altered a protected count: ${name}`);
  }
  const expected = batch.expectedNew ?? { sources: batch.sources.length, checks: batch.sources.flatMap(row => row.checks).length,
    snapshots: batch.sources.flatMap(row => row.snapshots).length, observations: 0, evidence: 0 };
  if (Object.values(totals).some(Boolean)) assert.deepEqual(totals, expected, 'Inserted changes differ from the approved batch delta');
}

async function runImport(options, account, expectedRole) {
  const prepared = validateImport(options);
  const { batch, actorId, database, approvedHash, mode } = options;
  if (mode === 'official') {
    if (batch.id !== batchId) assert.equal(authorizedRemainingHashes.get(batch.id), approvedHash, 'The remaining batch hash has not been authorized');
    const migration = fs.readFileSync(path.join(localMysql.project, 'database/migrations/005_collection_provenance.sql'));
    assert.equal(bytesHash(migration), validatedProvenanceMigration, 'Official execution requires the isolated-tested provenance migration');
  }
  assert((mode === 'fixture' && account === 'test_curator') || (mode === 'official' && account === 'dev_curator'));
  const windowsSubject = mode === 'official' ? verifiedWindowsIdentity().subject : null;
  const { uuid } = JSON.parse(fs.readFileSync(path.join(localMysql.local, 'instance.json'), 'utf8'));
  const conn = await localMysql.connection(account, database);
  const lock = `${database}:controlled-import`;
  let locked = false;
  try {
    const info = await localMysql.identity(conn);
    assertDedicated(info, uuid);
    const [session] = await select(conn, 'SELECT DATABASE() AS target, CURRENT_USER() AS principal, CURRENT_ROLE() AS role');
    assert.equal(session.target, database, 'Incorrect connected database');
    assert.equal(session.principal, `${localMysql.secrets().accounts[account].user}@127.0.0.1`, 'Unauthorized connected account');
    assert.equal(session.role, expectedRole, 'Unexpected active database role');
    const history = await select(conn, 'SELECT migration_id FROM schema_migrations ORDER BY migration_id');
    assert.deepEqual(history.map(row => row.migration_id), expectedHistory, 'Incorrect applied migrations');
    const [guard] = await select(conn, 'SELECT GET_LOCK(?,5) AS acquired', [lock]);
    assert.equal(Number(guard.acquired), 1, 'Another controlled import is active');
    locked = true;
    await conn.query("SET SESSION time_zone='+00:00'");
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    const official = mode === 'official';
    const totals = emptyTotals();
    const context = { actorId, batchHash: approvedHash, official, totals, snapshots: new Map(), checks: new Map() };
    const verify = () => reconcile(conn, batch, prepared, { ...context, verifyOnly: true, totals: emptyTotals(), snapshots: new Map(), checks: new Map() });
    let resolved;
    let verifiedCounts;
    let committedAt;
    let commitAttempted = false;
    try {
      const actors = await select(conn, `SELECT a.admin_id FROM admin_users a JOIN admin_user_roles r ON a.admin_id=r.admin_id
        WHERE a.admin_id=? AND a.active=TRUE AND r.role_code='CURATOR' AND (? IS NULL OR a.auth_subject=?)`, [actorId, windowsSubject, windowsSubject]);
      assert.equal(actors.length, 1, 'An active curator actor is required');
      const [clock] = await select(conn, `SELECT ${sqlTime('UTC_TIMESTAMP(6)')} AS nowUtc`);
      const before = await countsAt(conn);
      for (const source of batch.sources) {
        assert(source.checks.every(row => utc(row.checkedAt) <= clock.nowUtc) && source.snapshots.every(row => utc(row.collectedAt) <= clock.nowUtc), 'Capture time is in the future');
      }
      resolved = await reconcile(conn, batch, prepared, context);
      verifiedCounts = await countsAt(conn);
      verifyDelta(before, verifiedCounts, totals, batch, official);
      assert.deepEqual(await verify(), resolved, 'Pre-commit record-level verification disagrees');
      commitAttempted = true;
      await conn.commit();
      committedAt = new Date().toISOString();
    } catch (error) {
      if (commitAttempted) throw new Error(`Commit acknowledgement uncertain for ${batch.id}; reconcile the exact batch before retrying: ${error.message}`, { cause: error });
      await conn.rollback();
      throw error;
    }
    try {
      assert.deepEqual(await verify(), resolved, 'Committed record identities differ from pre-commit verification');
      assert.deepEqual(await countsAt(conn), verifiedCounts, 'Committed inventory differs from pre-commit verification');
    } catch (error) {
      throw new Error(`${batch.id} committed at ${committedAt}, but post-commit verification failed: ${error.message}`, { cause: error });
    }
    return { batchId: batch.id, batchSha256: approvedHash, database, serverUuid: info.uuid, principal: session.principal,
      recordingActorId: actorId, committedAt, outcome: 'committed', inserted: totals,
      resolved: { ...resolved, verifiedCounts } };
  } finally {
    try { if (locked) await select(conn, 'SELECT RELEASE_LOCK(?)', [lock]); }
    finally { await conn.end(); }
  }
}

// Synthetic fixtures exercise the same restricted curator write path as development.
function executeFixtureImport(options) {
  return runImport({ ...options, mode: 'fixture' }, 'test_curator', 'NONE');
}

async function readOnlyDevelopmentBaseline() {
  const bundle = loadBundle();
  const frozen = readFrozenBatch(bundle);
  const { uuid } = JSON.parse(fs.readFileSync(path.join(localMysql.local, 'instance.json'), 'utf8'));
  const conn = await localMysql.connection('dev_curator', targets.official);
  try {
    assertDedicated(await localMysql.identity(conn), uuid);
    const [who] = await select(conn, 'SELECT DATABASE() AS db,CURRENT_USER() AS principal');
    assert.equal(who.db, targets.official);
    assert.equal(who.principal, `${localMysql.secrets().accounts.dev_curator.user}@127.0.0.1`);
    assert.deepEqual((await select(conn, 'SELECT migration_id FROM schema_migrations ORDER BY migration_id')).map(row => row.migration_id), expectedHistory);
    await conn.query("SET SESSION time_zone='+00:00'");
    await conn.query('START TRANSACTION READ ONLY');
    const resolved = await reconcile(conn, frozen.batch, [], { batchHash: frozen.sha256, verifyOnly: true, official: true,
      totals: emptyTotals(), snapshots: new Map(), checks: new Map() });
    const counts = await countsAt(conn);
    verifyDelta(counts, counts, emptyTotals(), frozen.batch, true);
    console.log(JSON.stringify({ readOnly: true, database: targets.official, batch01Verified: resolved.sources.length === 5 && resolved.snapshots.length === 5 && resolved.checks.length === 5, counts }));
  } finally { await conn.end(); }
}

async function verifyRemainingDevelopment(reconcileAll) {
  const database = targets.official;
  const actorId = '1';
  const subject = verifiedWindowsIdentity().subject;
  localMysql.assertPaths();
  fs.accessSync(localMysql.local, fs.constants.W_OK);
  const bundle = loadBundle();
  const first = readFrozenBatch(bundle);
  const { batches } = readRegistry(bundle);
  assert.deepEqual(batches.map(({ batch, sha256 }) => [batch.id, sha256]), [...authorizedRemainingHashes]);
  const evidence = new Map();
  const planned = [first, ...batches].map(({ batch, sha256 }) => {
    for (const dep of batch.snapshotDependencies ?? []) {
      assert.deepEqual(dep, evidence.get(dep.key), `Missing preceding batch snapshot: ${dep.key}`);
    }
    for (const source of batch.sources) for (const snapshot of source.snapshots) {
      assert(!evidence.has(snapshot.key), 'Repeated snapshot identity in the approved manifests');
      evidence.set(snapshot.key, { key: snapshot.key, sourceKey: source.key, sourceURL: source.url,
        artifactRef: snapshot.artifactRef, collectedAt: snapshot.collectedAt, sha256: snapshot.sha256,
        originatingBatch: batch.id, provenanceBatchHash: sha256 });
    }
    const prepared = validateImport({ execution: true, mode: 'official', actorId, database, batch, approvedHash: sha256,
      readArtifact: ref => readArtifactFrom(bundle, ref) });
    return { batch, sha256, prepared };
  });
  const { uuid } = JSON.parse(fs.readFileSync(path.join(localMysql.local, 'instance.json'), 'utf8'));
  const conn = await localMysql.connection('dev_curator', database);
  let counts;
  let batch01;
  let evidenceCounts;
  try {
    assertDedicated(await localMysql.identity(conn), uuid);
    const [session] = await select(conn, 'SELECT DATABASE() AS db,CURRENT_USER() AS principal,CURRENT_ROLE() AS role');
    assert.equal(session.db, database);
    assert.equal(session.principal, `${localMysql.secrets().accounts.dev_curator.user}@127.0.0.1`);
    assert.equal(session.role, 'NONE');
    assert.deepEqual((await select(conn, 'SELECT migration_id FROM schema_migrations ORDER BY migration_id')).map(row => row.migration_id), expectedHistory);
    const migration = fs.readFileSync(path.join(localMysql.project, 'database/migrations/005_collection_provenance.sql'));
    assert.equal(bytesHash(migration), validatedProvenanceMigration);
    await conn.query("SET SESSION time_zone='+00:00'");
    await conn.query('START TRANSACTION READ ONLY');
    const [actor] = await select(conn, `SELECT a.admin_id, a.display_name, a.active, r.role_code FROM admin_users a
      JOIN admin_user_roles r ON r.admin_id=a.admin_id WHERE a.auth_subject=?`, [subject]);
    assert(actor && String(actor.admin_id) === actorId && actor.display_name === 'Module 3 Curator' && actor.active === 1 && actor.role_code === 'CURATOR',
      'The existing curator does not match the verified Windows identity');
    assert.equal((await select(conn, 'SELECT COUNT(*) AS count FROM admin_users'))[0].count.toString(), '1');
    const grants = (await select(conn, 'SHOW GRANTS')).map(row => Object.values(row)[0]);
    assert(grants.every(grant => (grant.startsWith('GRANT USAGE ON *.* ') || grant.includes(`\`${database}\`.`)) && !grant.includes('WITH GRANT OPTION')),
      'Curator has unexpected privileges outside the approved schema or grant scope');
    const importTables = ['official_sources', 'source_url_checks', 'source_snapshots', 'official_observation_versions', 'official_observation_evidence'];
    for (const table of importTables) {
      const expected = `GRANT INSERT ON \`${database}\`.\`${table}\` TO `;
      assert.deepEqual(grants.filter(grant => grant.includes(`\`${database}\`.\`${table}\` `)).map(grant => grant.slice(0, grant.indexOf(' TO ') + 4)), [expected],
        `Unexpected curator write grant for ${table}`);
    }
    const tables = await select(conn, `SELECT TABLE_NAME, ENGINE FROM information_schema.TABLES
      WHERE TABLE_SCHEMA=? AND TABLE_NAME IN (?, ?, ?, ?, ?)`, [database, ...importTables]);
    assert(tables.length === importTables.length && tables.every(table => table.ENGINE === 'InnoDB'), 'An import table is missing or lacks transactional storage');
    const [clock] = await select(conn, `SELECT ${sqlTime('UTC_TIMESTAMP(6)')} AS nowUtc`);
    for (const { batch } of planned) {
      const timestamps = batch.sources.flatMap(source => [...source.checks.map(row => row.checkedAt), ...source.snapshots.map(row => row.collectedAt)]);
      timestamps.push(...batch.observations.map(row => row.observedAt));
      assert(timestamps.every(stamp => utc(stamp) <= clock.nowUtc), `Future observation or capture in ${batch.id}`);
    }
    for (const { batch, sha256, prepared } of reconcileAll ? planned : planned.slice(0, 1)) {
      const result = await reconcile(conn, batch, prepared, { batchHash: sha256, verifyOnly: true, official: true,
        totals: emptyTotals(), snapshots: new Map(), checks: new Map() });
      if (batch.id === batchId) batch01 = result;
    }
    if (!reconcileAll) for (const { batch } of planned) {
      await addDependencies(conn, { snapshotDependencies: (batch.snapshotDependencies ?? []).filter(dep => dep.originatingBatch === batchId) }, new Map());
    }
    counts = await countsAt(conn);
    verifyDelta(counts, counts, emptyTotals(), first.batch, true);
    const expected = { sources: 5, checks: 5, snapshots: 5, observations: 0, evidence: 0 };
    if (reconcileAll) for (const { batch } of batches) {
      for (const name of Object.keys(expected)) expected[name] += batch.expectedNew[name];
    }
    assert.deepEqual(Object.fromEntries(Object.keys(expected).map(name => [name, counts[name]])), expected, 'Development inventory differs from the approved stage');
    for (const [table, field] of [...importTables.slice(0, 3).map(table => [table, 'recorded_by']), ['official_observation_versions', 'recording_actor_id']]) {
      const [wrong] = await select(conn, `SELECT COUNT(*) AS count FROM ${table} WHERE NOT (${field} <=> ?)`, [actorId]);
      assert.equal(Number(wrong.count), 0, `Recording attribution differs in ${table}`);
    }
    const [links] = await select(conn, `SELECT COUNT(source_snapshot_id) AS publicSnapshots, COUNT(private_artifact_key) AS privateArtifacts
      FROM official_observation_evidence`);
    evidenceCounts = Object.fromEntries(Object.entries(links).map(([name, count]) => [name, Number(count)]));
    const receiptRoot = localMysql.local;
    const original = fs.readdirSync(receiptRoot).filter(file => /^receipt-batch-01-[a-f0-9-]+\.json$/.test(file))
      .map(file => JSON.parse(fs.readFileSync(path.join(receiptRoot, file), 'utf8')))
      .find(receipt => receipt.batchSha256 === first.sha256 && receipt.inserted.sources === 5);
    assert(original && original.database === database && original.serverUuid === uuid && original.recordingActorId === actorId, 'Original Batch 01 receipt is unavailable or differs');
    for (const kind of ['sources', 'snapshots']) assert.deepEqual(batch01[kind], original.resolved[kind], `Original Batch 01 ${kind} identifiers differ`);
  } finally { await conn.end(); }
  const reader = await localMysql.connection('dev_reader', database);
  try {
    assertDedicated(await localMysql.identity(reader), uuid);
    const denied = { code: 'ER_TABLEACCESS_DENIED_ERROR' };
    await assert.rejects(select(reader, 'SELECT observation_version_id FROM official_observation_versions LIMIT 1'), denied);
    await assert.rejects(select(reader, 'SELECT observation_evidence_id FROM official_observation_evidence LIMIT 1'), denied);
    const [visible] = await select(reader, 'SELECT COUNT(*) AS count FROM v_student_sources');
    assert.equal(Number(visible.count), 0, 'A pending source is visible to the student reader');
  } finally { await reader.end(); }
  console.log(JSON.stringify({ readOnly: true, stage: reconcileAll ? 'reconciled' : 'preflight_passed', database, counts, evidenceCounts,
    actorId, batch01Preserved: true, studentPrivateAccessDenied: true, restrictedCurator: true }));
}

async function main(args) {
  if (args.length === 1 && args[0] === '--verify-development-baseline') return readOnlyDevelopmentBaseline();
  if (args.length === 1 && ['--preflight-remaining', '--verify-development-imports'].includes(args[0])) {
    return verifyRemainingDevelopment(args[0] === '--verify-development-imports');
  }
  const [flag, targetFlag, database, batchFlag, requestedBatch, hashFlag, approvedHash, actorFlag, actorId] = args;
  assert(args.length === 9 && flag === '--execute' && targetFlag === '--target' && database === targets.official &&
    batchFlag === '--batch' && hashFlag === '--sha256' && actorFlag === '--actor',
  'Use --execute --target utar_module3_dev --batch <registered batch ID> --sha256 <approved hash> --actor <authorized actor id>');
  const bundle = loadBundle();
  const frozen = requestedBatch === batchId ? readFrozenBatch(bundle) : findRemainingBatch(requestedBatch, bundle);
  const readArtifact = ref => readArtifactFrom(bundle, ref);
  const receipt = await runImport({ execution: true, batch: frozen.batch, approvedHash, actorId, database, readArtifact, mode: 'official' }, 'dev_curator', 'NONE');
  const file = `receipt-${receipt.batchId.slice(0, 8)}-${crypto.randomUUID()}.json`;
  try { fs.writeFileSync(path.join(localMysql.local, file), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); }
  catch (error) { throw new Error(`${receipt.batchId} committed and verified at ${receipt.committedAt}, but receipt writing failed: ${error.message}`, { cause: error }); }
  console.log(JSON.stringify({ batchId: receipt.batchId, batchSha256: receipt.batchSha256, database, inserted: receipt.inserted,
    verifiedCounts: receipt.resolved.verifiedCounts, receipt: file }));
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(localMysql.redact(error.message).replace(/windows:S-1-[\d-]+/g, '[private Windows identity]'));
  process.exitCode = 1;
});
module.exports = { assertDedicated, executeFixtureImport };
