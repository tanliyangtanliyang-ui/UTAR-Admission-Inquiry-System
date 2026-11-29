'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadBundle, officialURL } = require('./check-consolidated-datasets');

const devTarget = 'utar_module3_dev';
const observationTables = ['official_observation_versions (proposed)', 'official_observation_evidence (proposed)'];
const suggestedMetadataSources = ['utar-programme', 'mqr-fa14998', 'utar-international-fees', 'utar-top-achievers-current', 'utar-credit-policy-r20'];
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

function dateOrNull(value) {
  // Month precision and textual periods stay in the pinned source observation.
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function sourcePlans(bundle) {
  const byURL = new Map();
  for (const source of bundle.sources.values()) {
    const url = officialURL(source.requested_url);
    if (!byURL.has(url)) byURL.set(url, []);
    byURL.get(url).push(source);
  }
  return [...byURL.entries()].map(([url, rows]) => {
    const diagnosticOnly = rows.every(row => !row.evidence_file || row.url_check.content_type?.includes('javascript'));
    const checks = new Map();
    const snapshots = new Map();
    for (const row of rows) {
      const checkedAt = row.url_check.checked_at;
      const check = { checkedAt, status: row.url_check.http_status, accessible: row.url_check.accessible,
        finalURL: row.url_check.final_url ? officialURL(row.url_check.final_url) : null };
      const key = `check:${hash([url, checkedAt])}`;
      if (checks.has(key)) assert.deepEqual(checks.get(key).value, check, 'Conflicting checks share a source and timestamp');
      else checks.set(key, { key, value: check });
      if (!row.evidence_file || diagnosticOnly) continue;
      const plannedKey = `snapshot:${hash([url, row.collected_at, row.sha256])}`;
      const metadata = bundle.manifest.sourceNotes?.[row.source_id];
      const snapshot = { collectedAt: row.collected_at, sha256: row.sha256,
        title: metadata?.title ?? row.document_title ?? null,
        publishedOn: dateOrNull(metadata?.publishedOn ?? row.published_on),
        publishedOnAsCollected: metadata?.publishedOn ?? row.published_on ?? null,
        effectivePeriodAsCollected: row.effective_period ?? null, effectiveFrom: null, effectiveTo: null };
      if (snapshots.has(plannedKey)) assert.deepEqual(snapshots.get(plannedKey).value, snapshot, 'Conflicting duplicate snapshot metadata');
      else snapshots.set(plannedKey, { key: plannedKey, sourceId: row.source_id, value: snapshot });
    }
    return { key: `source:${hash(url)}`, classification: 'source_observation', canonicalURL: url,
      sourceIds: rows.map(row => row.source_id), authority: rows[0].source_authority,
      disposition: diagnosticOnly ? 'reference_only' : 'existing_schema_candidate',
      target: diagnosticOnly ? 'frozen_evidence' : devTarget,
      tables: diagnosticOnly ? [] : ['official_sources', 'source_url_checks', 'source_snapshots'],
      proposedSourceStatus: diagnosticOnly ? null : 'pending_review', collectorId: null,
      checks: [...checks.values()], snapshots: [...snapshots.values()], independentApproval: null,
      openConditions: diagnosticOnly ? ['Evidence is a failed retrieval or viewer asset.']
        : ['Bind a genuine collecting actor and record collection provenance before inserting.',
          ...([...snapshots.values()].some(row => row.value.title === null) ? ['Supply or verify the document title for affected snapshots.'] : [])],
      publicationEligible: false };
  });
}

function recordEvidence(record, bundle) {
  const value = record.value ?? {};
  const links = new Map();
  function link(sourceId, locator, field) {
    const key = JSON.stringify([sourceId, locator]);
    if (!links.has(key)) {
      const source = bundle.sources.get(sourceId);
      assert(source?.evidence_file);
      links.set(key, { type: 'retained_public_source', sourceId, locator, fields: [],
        sourceURL: officialURL(source.url_check.final_url), collectedAt: source.collected_at, sha256: source.sha256 });
    }
    if (field && !links.get(key).fields.includes(field)) links.get(key).fields.push(field);
  }
  for (const [field, evidence] of Object.entries(value.field_evidence ?? {})) link(evidence.source_id, evidence.locator, field);
  for (const e of record.evidence ?? []) link(e.sourceId, e.locator);
  for (const e of value.evidence ?? []) if (e.source_id) link(e.source_id, e.locator);
  const review = bundle.documents.review;
  const priorities = [...(record.reviewRecords ?? []), record.id];
  for (const item of review.review_queue.filter(row => priorities.includes(row.record_id))) {
    for (const e of item.evidence) link(e.source_id, e.locator);
  }
  if (record.kind === 'course_observation') {
    for (const mention of value.october_2026_timetable_code_mentions) {
      link(review.programme_timetable.source_id, `Physical p. ${mention.page}`, 'october_2026_timetable_code_mentions');
    }
    links.set('course_form', { type: 'private_supplied_document', documentRef: `course-form:${value.course_code}`,
      sha256: value.sha256, locator: value.field_locator, sourceURL: value.official_public_form_url,
      fields: ['course_code', 'name', 'credits_as_printed'] });
  }
  if (record.artifactPointer) {
    const [artifact, field] = record.artifactPointer;
    const source = bundle.documents[artifact][field];
    links.set('external_reference', { type: 'unretained_reference', sourceURL: officialURL(source.url), locator: source.locator });
  }
  const entries = [...links.values()];
  assert(record.disposition === 'reference_only' || entries.some(row => row.type !== 'unretained_reference'), `Missing import evidence: ${record.id}`);
  return entries;
}

function observationPlan(record, bundle) {
  const { id, kind, disposition, pointer, value, review } = record;
  const evidence = recordEvidence(record, bundle);
  const masterTables = kind === 'programme_identity' ? ['campuses', 'programmes', 'programme_offerings', 'programme_identifiers']
    : kind === 'course_observation' ? ['courses'] : [];
  const priorityQueue = bundle.documents.review.review_queue;
  const reviewedValues = priorityQueue.filter(row => record.reviewRecords?.includes(row.record_id)).map(row => ({ id: row.record_id, value: row.value }));
  const index = priorityQueue.find(row => row.record_id === id) ??
    bundle.documents.review.additional_award_triage.find(row => row.record_id === id);
  const limitations = kind === 'award_observation' ? {
    aidType: id === 'general-one-scholarship' ? 'award_policy' : bundle.manifest.awardTypeOverrides[id] ?? 'scholarship',
    programmeApplicability: value?.programme_applicability ?? null,
    applicationWindow: value?.application_window_status_as_of_collection ?? null,
    studentCategories: value?.eligible_student_categories ?? null
  } : null;
  const reviewDecisions = index?.reviewer_options ?? value?.reviewer_options ??
    ['Verified with explicit limitations', 'Requires clarification', 'Rejected'];
  let promotionGate = 'independent_review_required';
  if (disposition === 'reference_only') promotionGate = 'reference_only';
  else if (['indicative_fee', 'grouped_fee_range', 'financial_policy', 'academic_policy'].includes(kind)) {
    promotionGate = 'executable_rules_blocked_by_scope_or_policy';
  } else if (kind === 'course_observation' || kind === 'academic_context') {
    promotionGate = 'cohort_claim_needs_independent_evidence';
  } else if (limitations?.programmeApplicability === 'confirmed_non_applicability') {
    promotionGate = 'review_exclusion_only';
  } else if (limitations?.applicationWindow?.startsWith('closed')) {
    promotionGate = 'historical_application_window';
  } else if (kind === 'award_observation' || kind === 'financial_assistance') {
    promotionGate = 'confirm_applicability_and_terms';
  }
  return { id, key: `observed:${id}`, classification: 'official_observation', kind, disposition,
    target: disposition === 'reference_only' ? 'frozen_evidence' : devTarget,
    tables: disposition === 'reference_only' ? [] : [...masterTables, ...observationTables], pointer,
    contentSha256: hash({ kind, value: value ?? null, reviewedValues, evidence, limitations }),
    evidence, limitations, review, reviewDecisions, promotionGate, independentApproval: null,
    requiresDraftStore: disposition !== 'reference_only', executableFinancialRecord: false, publicationEligible: false };
}

function buildPlan(bundle, target = devTarget) {
  assert.equal(target, devTarget, 'The official dry-run target is restricted to utar_module3_dev');
  const sources = sourcePlans(bundle);
  const observations = bundle.observations.map(row => observationPlan(row, bundle));
  const byDisposition = {};
  for (const row of observations) byDisposition[row.disposition] = (byDisposition[row.disposition] ?? 0) + 1;
  const gates = [
    'Explicit Phase 2D-B2 authorization for an individually identified batch',
    'Verified dedicated MySQL identity and intended database',
    'Genuine authenticated curator/collector and allowed restricted account',
    'Reviewed additive observation store for draft payloads and private evidence pointers',
    'Independent evidence and content review through authorized governance before any publication',
    'Policy freshness and applicability gates remain separate from draft ingestion'
  ];
  const summary = { baseline: bundle.manifest.baselineId, executionMode: 'dry_run', target, databaseAccess: false,
    writesAuthorized: false, publicationAuthorized: false, publicationEligibleRecords: 0, gates,
    sources: { currentUrls: sources.length, existingSchemaCandidates: sources.filter(row => row.target === devTarget).length,
      referenceOnly: sources.filter(row => row.target !== devTarget).length,
      proposedSnapshotsWithMissingTitle: sources.flatMap(row => row.snapshots).filter(row => row.value.title === null).length },
    observations: byDisposition,
    suggestedMetadataBatch: suggestedMetadataSources.filter(id => sources.some(source => source.target === devTarget &&
      source.snapshots.some(snapshot => snapshot.sourceId === id && snapshot.value.title !== null))),
    simulationTarget: 'versioned_local_artifact', testTarget: 'in_memory_or_utar_module3_test' };
  return { ...summary, records: { sources, observations },
    repositoryPlan: [
      { dataset: 'B', target: 'data/simulation', tables: [], classification: 'synthetic_simulation',
        artifactRefs: bundle.manifest.datasets.B.artifacts, publicationEligible: false },
      { dataset: 'C', target: 'in_memory_or_utar_module3_test', tables: [], classification: 'test_fixture',
        artifactRefs: bundle.manifest.datasets.C.artifacts, publicationEligible: false }
    ] };
}

if (require.main === module) {
  const flags = process.argv.slice(2);
  assert(flags.every(flag => flag === '--dry-run' || flag === '--details') && new Set(flags).size === flags.length,
    'Accepted options: --dry-run and --details. No database write mode exists.');
  const { records, repositoryPlan, ...summary } = buildPlan(loadBundle());
  console.log(JSON.stringify(flags.includes('--details') ? { ...summary, records, repositoryPlan } : summary, null, 2));
}

module.exports = { buildPlan };
