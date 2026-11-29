'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadBundle } = require('./check-consolidated-datasets');
const { buildPlan } = require('./plan-controlled-import');
const { hashValue, readArtifactFrom, readFrozenBatch, targets, utc, validateImport } = require('./controlled-import-batch');

const registryPath = path.join(__dirname, '../data/consolidated/remaining-import-batches.json');
const batchIds = ['batch-02-remaining-source-metadata', 'batch-03-academic-observations', 'batch-04-financial-observations',
  'batch-05-award-observations', 'batch-06-financial-assistance'];

// Corrections based on retained headings, document metadata, or independently
// corroborated descriptions in the pinned historical review. Never alter captures.
const titleNotes = {
  'utar-calendar-2026': ['Academic Calendar Year 2026', 'Retained UTAR calendar heading'],
  'review-dsfa-quotes': ['Department of Scholarships and Financial Aid (DSFA)', 'Title from the earlier UTAR DSFA FAQ capture with the same SHA-256'],
  'review-dfn-other-fees': ['Billing of Other Fees', 'Visible UTAR Finance page heading'],
  'review-dfn-caution': ['Refund of Caution Money', 'Visible UTAR Finance page heading'],
  'review-fict-credit-form': ['Application for Credit Transfer — FM-DACE-027', 'Physical p. 1, form title and reference'],
  'review-fict-oct-action': ['Action Plan for October 2026 Trimester (For Student)', 'Physical p. 1, FICT heading'],
  'review-fict-ig-timetable': ['Information Systems Engineering (IG) — FICT October 2026 Timetable', 'Physical p. 1, programme header and teaching period'],
  'review-fict-oct-masterlist': ['FICT October 2026 Timetable Masterlist Overview', 'Retained PDF document title and p. 1 session'],
  'review-dsfa-bridging': ['UTAR Student Bridging Loan', 'Retained PDF and DSFA internal-loans link label corroborated by A review'],
  'review-dsfa-loans-form': ['Student Loan/Student Bridging Loan Application Form — FM-DSFA-204', 'Physical p. 1, printed form title'],
  'review-dsfa-standard-loan': ['UTAR Loans', 'Physical p. 1, publication heading'],
  'utar-sibling-faq-2026': ['UTAR Sibling/Parent Study Grant — FAQ', 'Retained poster FAQ and historical review'],
  'utar-prihatin-june-2026': ['UTAR Prihatin Grant — June 2026', 'Retained dated grant poster and historical review'],
  'utar-prihatin-october-2026': ['UTAR Prihatin Grant — October 2026', 'Retained dated grant poster and historical review'],
  'utar-international-rebate-poster': ['International Students Fee Rebate', 'Retained poster and matching UTAR fee rebate page'],
  'utar-uec-poster': ['UTAR UEC Scholarship', 'Retained award poster and DSFA catalogue'],
  'utar-heng-hua-kian': ['Heng Hua Kian-UTAR Care Scholarships', 'Retained award poster and DSFA catalogue'],
  'utar-muhibbah': ['Muhibbah Students Programme (MSP)', 'Retained award poster and DSFA catalogue'],
  'utar-he-group': ['HE Group-UTAR Scholarship', 'Retained award poster and historical review'],
  'utar-datuk-sim': ['Datuk Sim Mow Yu-UTAR Scholarship Fund', 'Retained physical p. 1, award heading and DSFA catalogue'],
  'utar-ng-chin-kiat-poster': ['Ng Chin Kiat SMJ Scholarship', 'Retained award poster and linked DSFA award page']
};

const archive = {
  'utar-top-achievers-undergraduate': 'Failed retrieval; the working route is already in Batch 01.',
  'review-dsfa-guide-index': 'Failed text-viewer retrieval.',
  'review-dsfa-guide-config': 'Viewer configuration without award terms.',
  'review-dsfa-guide': 'Viewer wrapper without retained award text.',
  'review-dsfa-types-graphic': 'Guide cover only; the adjacent DSFA page is retained separately.',
  'review-utar-dfn-home': 'Generic navigation without an identifiable document heading or policy statement.',
  'review-dfn-faq': 'Navigation index; the linked billing and caution-money articles are separate sources.',
  'utar-cim-brochure': 'Embedded booklet wrapper; the booklet bytes are not retained.',
  'utar-top-achievers-poster': 'Title graphic only; the substantive criteria page is in Batch 01.',
  'utar-care-booklet-2022': 'Historical booklet without a verified printed title or an applicable 2026 observation.',
  'utar-fict-orientation': 'General FICT orientation navigation; substantive timetable and notices are retained separately.'
};

function envelope(batch) {
  return { sha256: hashValue(batch), batch };
}

function prepareMetadata(bundle, plan, first) {
  const importedURLs = new Set(first.batch.sources.map(source => source.url));
  const sources = [];
  const deferred = [];
  for (const row of plan.records.sources) {
    if (importedURLs.has(row.canonicalURL)) {
      const original = first.batch.sources.find(source => source.url === row.canonicalURL);
      assert.deepEqual(row.sourceIds, [original.id], 'Additional captures for a Batch 01 source need explicit planning');
      continue;
    }
    for (const id of row.sourceIds) if (archive[id]) deferred.push({ id, category: 'source_reference_only', reason: archive[id] });
    const allowed = row.sourceIds.filter(id => !archive[id]);
    if (!allowed.length || row.disposition === 'reference_only') continue;
    const included = new Set();
    const snapshots = [];
    for (const capture of row.snapshots.filter(item => allowed.includes(item.sourceId))) {
      const source = bundle.sources.get(capture.sourceId);
      const [title, locator] = titleNotes[capture.sourceId] ?? [capture.value.title,
        bundle.manifest.sourceNotes?.[capture.sourceId]?.title ? 'Physical p. 1, retained document heading' : 'Retained document or page title'];
      if (!title || (source.title_note && !titleNotes[capture.sourceId])) {
        deferred.push({ id: capture.sourceId, category: 'source_title_unresolved', reason: 'No reliable title in retained evidence.' });
        continue;
      }
      included.add(capture.sourceId);
      snapshots.push({ key: capture.key, ...capture.value, title, locator, artifactRef: `retained-source:${capture.sourceId}` });
    }
    if (!snapshots.length) continue;
    const checks = row.checks.flatMap(check => {
      const source = row.sourceIds.filter(id => included.has(id)).map(id => bundle.sources.get(id))
        .find(item => item.url_check.checked_at === check.value.checkedAt);
      return source ? [{ ...check.value, key: check.key, requestedURL: source.requested_url }] : [];
    });
    assert.equal(snapshots.length, checks.length, `Retained capture/check imbalance: ${row.canonicalURL}`);
    sources.push({ id: row.sourceIds[0], key: row.key, url: row.canonicalURL, authority: row.authority, status: 'pending_review',
      collectionMethod: 'codex_automated_http_capture', historicalCollectorActorId: null, checks, snapshots });
  }
  return { sources, deferred };
}

function cleanRecord(value) {
  const { field_evidence, local_file, sha256, import_ready, independent_approval, reviewer_decision, ...observation } = value ?? {};
  return observation;
}

const supplementalFields = {
  'ig-alias-and-teaching-window': {
    'review-fict-ig-timetable': ['observedAlias', 'teachesFrom', 'teachesTo', 'year', 'trimester'],
    'review-fict-oct-masterlist': ['corroboratingTeachingSession']
  },
  'fict-october-2026-course-registration': {
    'review-fict-oct-registration': ['publishedOn', 'registrationFrom', 'registrationTo', 'scope', 'maximumCreditsNormal', 'maximumCreditsFullTimeProbation']
  },
  'october-billing-and-refunds': { 'review-dfn-bill': ['paymentInstructionsReference'] },
  'utar-standard-study-loan': {
    'review-dsfa-standard-loan': ['type', 'currency', 'maximumAnnualAmount', 'interestPercent'],
    'review-dsfa-internal-loans': ['type']
  },
  'utar-bridging-loans': {
    'review-dsfa-standard-loan': ['type', 'routes'], 'review-dsfa-bridging': ['type'], 'review-dsfa-loans-form': ['type']
  }
};

function evidenceFields(raw, observation, review, link) {
  if (link.fields.includes('october_2026_timetable_code_mentions')) {
    const index = observation.october_2026_timetable_code_mentions.findIndex(mention => link.locator === `Physical p. ${mention.page}`);
    assert(index >= 0, `Missing timetable appearance for ${raw.id} at ${link.locator}`);
    return [`$.data.observation.october_2026_timetable_code_mentions[${index}]`];
  }
  const fields = link.fields.length ? link.fields : raw.kind === 'financial_assistance' && Object.hasOwn(observation, 'provider')
    ? ['type', 'provider'] : supplementalFields[raw.id]?.[link.sourceId];
  if (fields) return fields.map(key => `$.data.observation.${key}`);
  const paths = review.flatMap((row, i) => {
    if (!row.evidence.some(item => item.source_id === link.sourceId && item.locator === link.locator)) return [];
    const valuePath = `$.data.reviewContext[${i}].value`;
    if (row.record_id === 'ig-october-2026-billing-context') {
      if (link.sourceId === 'review-fict-oct-action') return [`${valuePath}.bill_generation`, `${valuePath}.payment_window`];
      if (link.sourceId === 'review-dfn-other-fees') return [`${valuePath}.tuition_collection_frequency`];
    }
    return [valuePath];
  });
  assert(paths.length > 0, `Missing field paths for ${raw.id} at ${link.locator}`);
  return paths;
}

function compileObservation(raw, planned, bundle, snapshots, preparedAt) {
  const observation = cleanRecord(raw.value);
  if (raw.id === 'ig-alias-and-teaching-window') observation.corroboratingTeachingSession = '202610';
  if (raw.id === 'october-billing-and-refunds') observation.paymentInstructionsReference = 'UTAR Finance student bill payment instructions';
  const reviewIds = new Set([raw.id, ...(raw.reviewRecords ?? [])]);
  const review = bundle.documents.review.review_queue.filter(row => reviewIds.has(row.record_id));
  const contextual = review.map(({ record_id, value, effective_period, uncertainty }) => ({ record_id, value, effective_period, uncertainty }));
  const payload = { classification: 'official_observation', baselineId: bundle.manifest.baselineId,
    captureTimeBasis: 'consolidation inspection time; original public capture times retained in exact snapshot references',
    baselineAsOfDate: bundle.manifest.asOfDate, observationId: raw.id, observation, reviewContext: contextual,
    limitations: planned.limitations, promotionGate: planned.promotionGate, suppliedCohortPlacementVerified: null };
  const evidence = planned.evidence.map(link => {
    const fieldPaths = evidenceFields(raw, observation, review, link);
    if (link.type === 'private_supplied_document') return { snapshotKey: null, privateArtifactKey: link.documentRef,
      sha256: link.sha256, locator: link.locator, fieldPaths };
    const snapshot = snapshots.get(link.sourceId);
    assert(snapshot && snapshot.sha256 === link.sha256 && snapshot.collectedAt === link.collectedAt, `Missing exact retained dependency: ${link.sourceId}`);
    return { snapshotKey: snapshot.key, privateArtifactKey: null, sha256: snapshot.sha256, locator: link.locator, fieldPaths };
  });
  assert(evidence.length > 0);
  const specificDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  return { key: planned.key, kind: raw.kind, payload, observedAt: preparedAt,
    offeringId: null, intakeId: null, categoryId: null, effectiveFrom: specificDate(observation.effective_from ?? observation.effectiveFrom),
    effectiveTo: specificDate(observation.effective_to ?? observation.effectiveTo), evidence };
}

function compileRegistry(preparedAt, bundle = loadBundle()) {
  utc(preparedAt);
  const plan = buildPlan(bundle);
  const first = readFrozenBatch(bundle);
  const { sources, deferred } = prepareMetadata(bundle, plan, first);
  const base = { formatVersion: 1, target: targets.official, baselineId: bundle.manifest.baselineId, publicationEligibility: 0 };
  const meta = envelope({ ...base, id: batchIds[0], classification: 'official_metadata', sources, observations: [], snapshotDependencies: [],
    expectedNew: { sources: sources.length, checks: sources.flatMap(row => row.checks).length,
      snapshots: sources.flatMap(row => row.snapshots).length, observations: 0, evidence: 0 } });
  const snapshots = new Map();
  const captureKey = new Map();
  for (const batch of [first, meta]) for (const source of batch.batch.sources) for (const item of source.snapshots) {
    const identity = { key: item.key, sourceKey: source.key, sourceURL: source.url, artifactRef: item.artifactRef,
      collectedAt: item.collectedAt, sha256: item.sha256, originatingBatch: batch.batch.id, provenanceBatchHash: batch.sha256 };
    snapshots.set(item.artifactRef.slice('retained-source:'.length), identity);
    assert(!captureKey.has(item.key), 'Duplicate stable snapshot key');
    captureKey.set(item.key, identity);
  }
  const rawById = new Map(bundle.observations.map(row => [row.id, row]));
  const groups = batchIds.slice(1).map(() => []);
  for (const row of plan.records.observations) {
    if (row.target !== targets.official) continue;
    const missing = row.evidence.filter(link => link.type === 'retained_public_source' && !snapshots.has(link.sourceId));
    if (missing.length) {
      deferred.push({ id: row.id, category: 'observation_dependency_unavailable', reason: `Missing exact snapshot(s): ${missing.map(link => link.sourceId).join(', ')}` });
      continue;
    }
    const group = ['programme_identity', 'academic_context', 'course_observation', 'academic_policy'].includes(row.kind) ? 0
      : ['indicative_fee', 'grouped_fee_range', 'financial_policy'].includes(row.kind) ? 1
        : row.kind === 'award_observation' ? 2 : row.kind === 'financial_assistance' ? 3 : -1;
    assert(group >= 0, 'Unclassified official observation');
    groups[group].push(compileObservation(rawById.get(row.id), row, bundle, snapshots, preparedAt));
  }
  const batches = [meta, ...groups.map((observations, i) => {
    const evidence = observations.flatMap(row => row.evidence);
    const dependencyKeys = [...new Set(evidence.map(row => row.snapshotKey).filter(Boolean))].sort();
    const snapshotDependencies = dependencyKeys.map(key => captureKey.get(key));
    return envelope({ ...base, id: batchIds[i + 1], classification: 'private_official_observations', sources: [], observations, snapshotDependencies,
      expectedNew: { sources: 0, checks: 0, snapshots: 0, observations: observations.length, evidence: evidence.length } });
  })];
  return { formatVersion: 1, baselineId: base.baselineId, target: base.target, publicationEligibility: 0, preparedAt,
    existingBatch01: { id: first.batch.id, sha256: first.sha256 }, deferred,
    existingReferenceObservationGroups: Object.fromEntries([...new Set(plan.records.observations.filter(row => row.target !== targets.official).map(row => row.kind))]
      .map(kind => [kind, plan.records.observations.filter(row => row.target !== targets.official && row.kind === kind).length])), batches };
}

function readRegistry(bundle = loadBundle()) {
  const frozen = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  assert.deepEqual(frozen, compileRegistry(frozen.preparedAt, bundle), 'Frozen batch registry differs from the pinned evidence');
  return frozen;
}

function findRemainingBatch(id, bundle) {
  assert(batchIds.includes(id), 'Batch is not on the fixed remaining-import allowlist');
  return readRegistry(bundle).batches.find(record => record.batch.id === id);
}

function summarize(registry) {
  return registry.batches.map(({ sha256, batch }) => ({ id: batch.id, sha256, expectedNew: batch.expectedNew,
    existingSnapshotDependencies: batch.snapshotDependencies.length,
    privateEvidence: batch.observations.flatMap(row => row.evidence).filter(row => row.privateArtifactKey !== null).length }));
}

module.exports = { batchIds, compileRegistry, findRemainingBatch, readRegistry, summarize };

if (require.main === module) {
  const [command] = process.argv.slice(2);
  assert(process.argv.length === 3 && ['--freeze', '--check'].includes(command), 'Use --freeze or --check');
  const bundle = loadBundle();
  const registry = command === '--freeze' ? compileRegistry(new Date().toISOString(), bundle) : readRegistry(bundle);
  if (command === '--freeze') fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2) + '\n', { flag: 'wx' });
  for (const { batch, sha256 } of registry.batches) validateImport({ execution: true, mode: 'official', batch,
    approvedHash: sha256, actorId: '1', database: registry.target, readArtifact: ref => readArtifactFrom(bundle, ref) });
  console.log(JSON.stringify({ target: registry.target, batches: summarize(registry), deferred: registry.deferred,
    referenceObservationGroups: registry.existingReferenceObservationGroups, publicationEligibility: 0, databaseAccess: false }, null, 2));
}
