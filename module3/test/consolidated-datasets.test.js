'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadBundle, validateBundle } = require('../scripts/check-consolidated-datasets');
const { buildPlan } = require('../scripts/plan-controlled-import');

const bundle = loadBundle();
const plan = buildPlan(bundle);

test('pinned baseline separates source observations, model assets and test fixtures', () => {
  assert.equal(bundle.summary.retainedSources, 74);
  assert.equal(bundle.summary.awardObservations, 18);
  assert.deepEqual(bundle.summary.model, { courses: 45, selectedCourses: 27, plannedCredits: 124, terms: 9, unassignedCredits: 36, awards: 6 });
  assert.equal(bundle.manifest.completion.officialInformation, 'partial');
});

test('tampered provenance hashes and classification crossover are rejected', () => {
  const changedHash = structuredClone(bundle.manifest);
  changedHash.artifacts.fees.sha256 = '0'.repeat(64);
  assert.throws(() => validateBundle(changedHash), /Integrity mismatch/);
  const misclassified = structuredClone(bundle.manifest);
  misclassified.datasets.A.artifacts.push('model');
  assert.throws(() => validateBundle(misclassified), /Dataset separation/);
});

test('approval claims and unavailable evidence cannot be smuggled into a draft observation', () => {
  const claim = structuredClone(bundle.manifest);
  claim.supplement[0].independent_approval = 'approved';
  assert.throws(() => validateBundle(claim), /unauthenticated decision/);
  const unavailable = structuredClone(bundle.manifest);
  unavailable.supplement[0].evidence[0].sourceId = 'review-dsfa-guide-index';
  assert.throws(() => validateBundle(unavailable), /Invalid evidence reference/);
});

test('normalization preserves unknowns and rejects machine currency numbers', () => {
  const range = bundle.observations.find(row => row.id === 'international-2026-group-range').value;
  assert.equal(range.individual_ig_amount, null);
  assert.equal(range.total_min_amount, '75500.00');
  const malformed = structuredClone(bundle.manifest);
  malformed.supplement.find(row => row.id === 'utar-standard-study-loan').value.maximumAnnualAmount = 15000;
  assert.throws(() => validateBundle(malformed), /Invalid decimal/);
});

test('dry run deduplicates canonical source identity and retains distinct historical captures', () => {
  const faq = plan.records.sources.find(row => row.sourceIds.includes('utar-dsfa-faq'));
  assert.deepEqual(faq.sourceIds, ['utar-dsfa-faq', 'review-dsfa-quotes']);
  assert.equal(faq.checks.length, 2);
  assert.equal(faq.snapshots.length, 2);
  assert.equal(faq.snapshots[0].value.sha256, faq.snapshots[1].value.sha256);
  assert.notEqual(faq.snapshots[0].key, faq.snapshots[1].key);
  assert.equal(faq.proposedSourceStatus, 'pending_review');
  assert.equal(faq.collectorId, null);
});

test('dry run is deterministic, restricted to development, and cannot produce publication or fee rules', () => {
  assert.deepEqual(buildPlan(bundle), plan);
  assert.throws(() => buildPlan(bundle, 'utar_module3_test'), /restricted/);
  assert.equal(plan.writesAuthorized, false);
  assert.equal(plan.publicationEligibleRecords, 0);
  assert(plan.records.observations.every(row => !row.publicationEligible && !row.executableFinancialRecord));
  const grouped = plan.records.observations.find(row => row.id === 'international-2026-group-range');
  assert(grouped.requiresDraftStore);
  assert(!grouped.tables.includes('fee_rules'));
  const course = plan.records.observations.find(row => row.id === 'UCCA3053');
  assert.equal(course.evidence.find(row => row.type === 'private_supplied_document').sourceURL, null);
});
