'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadBundle, officialURL } = require('./check-consolidated-datasets');
const { buildPlan } = require('./plan-controlled-import');

const batchPath = path.join(__dirname, '../data/consolidated/batch-01-metadata.json');
const batchId = 'batch-01-core-official-evidence';
const targets = { official: 'utar_module3_dev', fixture: 'utar_module3_test' };

// Sorted object keys, original array order, no added whitespace, UTF-8 bytes.
// Preserve string spelling and decimal scale. Only safe integer JSON numbers are allowed.
function canonicalJSON(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${Array.from(value, canonicalJSON).join(',')}]`;
  assert(value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value)), 'Only canonical JSON values are supported');
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJSON(value[key])}`).join(',')}}`;
}

function bytesHash(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

const hashValue = value => bytesHash(canonicalJSON(value));

const selected = {
  'utar-programme': ['Bachelor of Information Systems (Honours) (Information Systems Engineering)', 'Programme heading and Programme Details'],
  'mqr-fa14998': ['Malaysian Qualification Register — Information Systems Engineering (MQA/FA14998)', 'Qualification and reference number table'],
  'utar-international-fees': ['Undergraduate Programme Fees for International Students (2026 February Intake Onwards)', 'Physical p. 1, title and Computing, IT and Mathematics table'],
  'utar-top-achievers-current': ['UTAR Scholarship for Top Achievers (Undergraduate)', 'Undergraduate criteria table; title corroborated by DSFA scholarship catalogue'],
  'utar-credit-policy-r20': ['Credit Transfer and Course Exemption — POL-DACE-001 R20', 'Physical p. 1, policy title, revision and effective date']
};

function buildBatch01(bundle = loadBundle()) {
  const byId = new Map(buildPlan(bundle).records.sources.flatMap(row => row.sourceIds.map(id => [id, row])));
  const sources = Object.entries(selected).map(([id, [title, locator]]) => {
    const retained = bundle.sources.get(id);
    const plan = byId.get(id);
    assert(retained?.evidence_file && plan?.target === targets.official && plan.sourceIds.length === 1 &&
      plan.snapshots.length === 1 && plan.checks.length === 1, `Batch 01 evidence is missing or ambiguous: ${id}`);
    const value = plan.snapshots[0].value;
    const expectedPublished = id === 'utar-international-fees' ? null : value.publishedOn;
    return {
      id, key: plan.key, url: plan.canonicalURL, authority: plan.authority, status: 'pending_review',
      collectionMethod: 'codex_automated_http_capture', historicalCollectorActorId: null,
      checks: [{ ...plan.checks[0].value, key: plan.checks[0].key, requestedURL: retained.requested_url }],
      snapshots: [{ key: plan.snapshots[0].key, collectedAt: value.collectedAt, sha256: value.sha256, title, locator,
        artifactRef: `retained-source:${id}`, publishedOn: expectedPublished, publishedOnAsCollected: value.publishedOnAsCollected,
        effectiveFrom: id === 'utar-credit-policy-r20' ? '2025-06-05' : null, effectiveTo: null,
        effectivePeriodAsCollected: value.effectivePeriodAsCollected }]
    };
  });
  const batch = { formatVersion: 1, id: batchId, classification: 'official_metadata', target: targets.official,
    baselineId: bundle.manifest.baselineId, sources, observations: [] };
  return { sha256: hashValue(batch), batch };
}

function readFrozenBatch(bundle) {
  const frozen = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
  assert.deepEqual(frozen, buildBatch01(bundle), 'Frozen Batch 01 differs from the current validated evidence baseline');
  return frozen;
}

function utc(value) {
  assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && new Date(value).toISOString() === value,
    'Expected an exact UTC timestamp with milliseconds');
  return value.slice(0, -1).replace('T', ' ') + '000';
}

function calendarDate(value) {
  if (value === null) return null;
  assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'Invalid calendar date');
  utc(`${value}T00:00:00.000Z`);
  return value;
}

function id(value, label) {
  assert(typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n, `Missing or invalid ${label}`);
  return value;
}

function text(value, max, label) {
  assert(typeof value === 'string' && value.trim().length > 0 && value.length <= max, `Missing or invalid ${label}`);
}

function evidenceBytes(readArtifact, artifactRef, expected) {
  assert(typeof expected === 'string' && /^[a-f0-9]{64}$/.test(expected), 'Invalid evidence hash format');
  const bytes = readArtifact(artifactRef);
  assert(Buffer.isBuffer(bytes) && bytes.length > 0, 'Missing retained evidence bytes');
  assert.equal(bytesHash(bytes), expected, 'Retained evidence hash mismatch');
}

function readArtifactFrom(bundle, ref) {
  const project = path.resolve(__dirname, '..');
  if (ref.startsWith('retained-source:')) {
    const source = bundle.sources.get(ref.slice('retained-source:'.length));
    return source?.evidence_file ? fs.readFileSync(path.join(project, source.evidence_file)) : null;
  }
  if (ref.startsWith('course-form:')) {
    const code = ref.slice('course-form:'.length);
    const form = bundle.documents.review.it_course_observations.find(row => row.course_code === code);
    return form ? fs.readFileSync(path.join(project, form.local_file)) : null;
  }
  return null;
}

function normalizeEvidence(rows) {
  assert(Array.isArray(rows) && rows.length > 0 && rows.length <= 128, 'Invalid evidence count');
  const entries = rows.map(row => {
    const publicLink = row.snapshotKey !== null;
    assert(publicLink !== (row.privateArtifactKey !== null), 'Evidence must have exactly one link type');
    if (publicLink) assert(/^snapshot:[a-f0-9]{64}$/.test(row.snapshotKey));
    else assert(/^course-form:[A-Z0-9_-]{1,100}$/.test(row.privateArtifactKey), 'Invalid private artifact identifier');
    text(row.locator, 500, 'source locator');
    assert(Array.isArray(row.fieldPaths) && row.fieldPaths.length > 0 && row.fieldPaths.every(value => typeof value === 'string' && /^\$(?:[.\[\]A-Za-z0-9_]+)?$/.test(value) && value.length <= 200), 'Invalid field paths');
    assert(/^[a-f0-9]{64}$/.test(row.sha256), 'Invalid evidence SHA-256');
    const entry = { snapshotKey: row.snapshotKey, privateArtifactKey: row.privateArtifactKey, sha256: row.sha256,
      locator: row.locator, fieldPaths: [...new Set(row.fieldPaths)].sort() };
    return { ...entry, key: hashValue(entry) };
  }).sort((a, b) => a.key.localeCompare(b.key));
  assert.equal(new Set(entries.map(row => row.key)).size, entries.length, 'Duplicate evidence link');
  return entries;
}

function verifyEvidencePaths(entries, payload) {
  for (const entry of entries) for (const field of entry.fieldPaths) {
    const parts = field.slice(1).match(/[^.\[\]]+/g) ?? [];
    let node = { data: payload };
    for (const name of parts) {
      assert(node !== null && typeof node === 'object' && Object.hasOwn(node, name), `Evidence path does not identify a field: ${field}`);
      node = node[name];
    }
  }
}

function validateImport({ execution, batch, approvedHash, actorId, database, readArtifact, mode }) {
  assert(execution === true, 'Explicit execution flag required');
  assert(Object.hasOwn(targets, mode) && database === targets[mode] && batch.target === database, 'Incorrect import database target');
  id(actorId, 'recording actor ID');
  assert.equal(batch.formatVersion, 1);
  assert.equal(hashValue(batch), approvedHash, 'Approved batch hash does not match canonical JSON');
  assert((mode === 'official' ? ['official_metadata', 'private_official_observations'] : ['synthetic_test_fixture']).includes(batch.classification),
    'Import classification is incompatible with target');
  if (mode === 'official') {
    const frozen = batch.id === batchId ? readFrozenBatch() : require('./prepare-remaining-imports').findRemainingBatch(batch.id);
    assert.equal(approvedHash, frozen.sha256, 'Record keys or values differ from the frozen batch');
    assert.equal(batch.publicationEligibility ?? 0, 0);
  } else {
    assert(/^SYNTH_[a-f0-9]{12}_[a-z0-9_-]+$/.test(batch.id), 'Fixture batches require a synthetic ID');
  }
  assert(Array.isArray(batch.sources) && batch.sources.length <= 100);
  assert(Array.isArray(batch.observations) && batch.observations.length <= 100);
  assert(batch.sources.length + batch.observations.length > 0, 'Empty batch');
  if (mode === 'official') assert(batch.classification === 'official_metadata' ? batch.observations.length === 0 : batch.sources.length === 0);
  const urls = new Set();
  const captures = new Map();
  for (const dep of batch.snapshotDependencies ?? []) {
    utc(dep.collectedAt);
    assert(/^snapshot:[a-f0-9]{64}$/.test(dep.key) && !captures.has(dep.key), 'Duplicate or invalid dependency key');
    assert.equal(dep.key, `snapshot:${hashValue([dep.sourceURL, dep.collectedAt, dep.sha256])}`);
    if (mode === 'official') assert.equal(officialURL(dep.sourceURL), dep.sourceURL);
    else assert(new URL(dep.sourceURL).hostname.endsWith('.invalid'), 'Fixture dependencies must use a reserved .invalid host');
    assert.equal(dep.sourceKey, `source:${hashValue(dep.sourceURL)}`);
    assert(/^[a-f0-9]{64}$/.test(dep.provenanceBatchHash), 'Invalid dependency batch hash');
    evidenceBytes(readArtifact, dep.artifactRef, dep.sha256);
    captures.set(dep.key, dep.sha256);
  }
  for (const source of batch.sources) {
    const verifyURL = mode === 'official' ? officialURL : value => {
      const url = new URL(value);
      assert(url.protocol === 'https:' && url.hostname.endsWith('.invalid') && !url.username && !url.password && !url.port && !url.hash,
        'Synthetic test fixture URL must use a reserved .invalid host');
      return url.href;
    };
    assert.equal(verifyURL(source.url), source.url);
    if (source.key !== undefined) assert.equal(source.key, `source:${hashValue(source.url)}`);
    assert(!urls.has(source.url), 'Duplicate source in batch');
    urls.add(source.url);
    assert.equal(source.status, 'pending_review');
    assert.equal(source.collectionMethod, mode === 'official' ? 'codex_automated_http_capture' : 'synthetic_fixture');
    assert.equal(source.historicalCollectorActorId, null);
    text(source.authority, 255, 'authority');
    assert(Array.isArray(source.checks) && source.checks.length > 0 && Array.isArray(source.snapshots) && source.snapshots.length > 0);
    for (const check of source.checks) {
      utc(check.checkedAt);
      if (check.key !== undefined) assert.equal(check.key, `check:${hashValue([source.url, check.checkedAt])}`);
      assert.equal(verifyURL(check.requestedURL), source.url);
      if (check.finalURL !== null) verifyURL(check.finalURL);
      assert(check.status === null || (Number.isInteger(check.status) && check.status >= 100 && check.status <= 599));
      assert(typeof check.accessible === 'boolean' && (!check.accessible || (check.status >= 200 && check.status <= 399)));
    }
    for (const snapshot of source.snapshots) {
      utc(snapshot.collectedAt);
      text(snapshot.title, 255, 'title');
      text(snapshot.locator, 500, 'snapshot locator');
      calendarDate(snapshot.publishedOn); calendarDate(snapshot.effectiveFrom); calendarDate(snapshot.effectiveTo);
      assert.equal(snapshot.key, `snapshot:${hashValue([source.url, snapshot.collectedAt, snapshot.sha256])}`);
      assert(!captures.has(snapshot.key), 'Duplicate stable snapshot key');
      evidenceBytes(readArtifact, snapshot.artifactRef, snapshot.sha256);
      captures.set(snapshot.key, snapshot.sha256);
    }
  }
  const keys = new Set();
  const prepared = batch.observations.map(observation => {
    const keyValid = mode === 'fixture' ? /^SYNTH_[a-f0-9]{12}_[a-z0-9_-]+$/.test(observation.key) : /^observed:[A-Za-z0-9_-]{1,110}$/.test(observation.key);
    assert(keyValid, 'Invalid observation key for target');
    assert(!keys.has(observation.key), 'Duplicate observation key');
    keys.add(observation.key);
    assert(observation.payload && !Array.isArray(observation.payload) && observation.payload.classification ===
      (mode === 'fixture' ? 'synthetic_test_fixture' : 'official_observation'), 'Invalid observation payload');
    utc(observation.observedAt);
    calendarDate(observation.effectiveFrom); calendarDate(observation.effectiveTo);
    for (const scope of ['offeringId', 'intakeId', 'categoryId']) if (observation[scope] !== null) id(observation[scope], scope);
    const evidence = normalizeEvidence(observation.evidence);
    if (mode === 'official') verifyEvidencePaths(evidence, observation.payload);
    for (const row of evidence) {
      if (row.snapshotKey !== null) assert.equal(captures.get(row.snapshotKey), row.sha256, 'Missing or mismatched public snapshot dependency');
      else evidenceBytes(readArtifact, row.privateArtifactKey, row.sha256);
    }
    // Metadata that changes scope or date is version content. Keep the evidence set separately sealed.
    const payload = { data: observation.payload, kind: observation.kind, observedAt: observation.observedAt,
      effectiveFrom: observation.effectiveFrom, effectiveTo: observation.effectiveTo,
      offeringId: observation.offeringId, intakeId: observation.intakeId, categoryId: observation.categoryId };
    return { ...observation, evidence, payload, payloadHash: hashValue(payload), evidenceHash: hashValue(evidence) };
  });
  return prepared;
}

if (require.main === module) {
  const [option] = process.argv.slice(2);
  assert(process.argv.length === 3 && ['--freeze', '--check'].includes(option), 'Use --freeze or --check');
  const frozen = option === '--check' ? readFrozenBatch() : buildBatch01();
  if (option === '--freeze') fs.writeFileSync(batchPath, JSON.stringify(frozen, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ id: frozen.batch.id, sha256: frozen.sha256, sources: frozen.batch.sources.length,
    checks: frozen.batch.sources.flatMap(row => row.checks).length, snapshots: frozen.batch.sources.flatMap(row => row.snapshots).length,
    observations: frozen.batch.observations.length, databaseAccess: false }));
}

module.exports = { batchId, bytesHash, canonicalJSON, hashValue, id, normalizeEvidence, readArtifactFrom, readFrozenBatch, targets, utc, validateImport, verifyEvidencePaths };
