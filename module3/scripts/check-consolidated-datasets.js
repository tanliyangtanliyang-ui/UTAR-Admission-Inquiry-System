'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { cents, scaled } = require('../backend/finance/money');

const root = path.resolve(__dirname, '..');
const defaultManifest = 'data/consolidated/manifest.json';
const dispositions = ['existing_schema_candidate', 'draft_store_required', 'reference_only'];
const artifactClasses = {
  A: ['official_observation', 'source_index', 'review_metadata'],
  B: ['synthetic_simulation'], C: ['test_fixture']
};

function relativeFile(relative, prefixes) {
  assert(typeof relative === 'string' && !path.isAbsolute(relative) && !relative.includes('\\') && !relative.split('/').includes('..'),
    'Expected a workspace-relative artifact path');
  const resolved = fs.realpathSync(path.join(root, relative));
  const actual = path.relative(root, resolved).split(path.sep).join('/');
  assert(!actual.startsWith('../') && !path.isAbsolute(actual) && prefixes.some(prefix => actual.startsWith(prefix)), 'Artifact outside its designated dataset directory');
  return resolved;
}

function readPinned(relative, hash, prefixes) {
  assert(typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash), 'Missing or invalid evidence SHA-256');
  const resolved = relativeFile(relative, prefixes);
  const bytes = fs.readFileSync(resolved);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), hash, `Integrity mismatch: ${relative}`);
  return { resolved, bytes };
}

function officialURL(value) {
  const url = new URL(value);
  assert(url.protocol === 'https:' && !url.username && !url.password && !url.hash && !url.port &&
    ['utar.edu.my', 'mqa.gov.my', 'customs.gov.my'].some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain)),
  'Unexpected public source URL');
  assert(url.href.length <= 2048, 'Source URL exceeds MySQL field limit');
  return url.href;
}

function uniqueMap(rows, key, label) {
  const result = new Map();
  for (const row of rows) {
    const id = key(row);
    assert(typeof id === 'string' && id.length > 0 && !result.has(id), `Missing or duplicate ${label}: ${id}`);
    result.set(id, row);
  }
  return result;
}

function recordsAt(document, section) {
  assert(Object.hasOwn(document, section), `Missing dataset section: ${section}`);
  return Array.isArray(document[section]) ? document[section] : [document[section]];
}

function collectObservations(manifest, documents) {
  const records = manifest.observationGroups.flatMap(group => {
    assert(artifactClasses.A.includes(manifest.artifacts[group.artifact]?.class));
    assert(dispositions.includes(group.disposition));
    return group.sections.flatMap(section => recordsAt(documents[group.artifact], section).map(value => ({
      id: value.internal_id ?? value.record_id, kind: group.kind, disposition: group.disposition,
      pointer: { artifact: group.artifact, section }, review: group.review, value
    })));
  });
  for (const supplement of manifest.supplement) {
    assert(dispositions.includes(supplement.disposition));
    records.push({ ...supplement, pointer: { artifact: 'manifest', section: 'supplement' } });
  }
  uniqueMap(records, record => record.id, 'observation ID');
  return records;
}

// The consolidated files are an evidence bundle, not a trusted approval channel.
// Real approval will come from authenticated governance records, never from JSON.
function checkNoApprovalClaim(node, context) {
  for (const [name, value] of Object.entries(node)) {
    if (['independent_approval', 'reviewer_decision', 'independentApproval'].includes(name)) assert.equal(value, null, `${context} has an unauthenticated decision`);
    if (['independentlyApproved', 'database_import_authorized', 'publication_authorized', 'import_ready', 'publicationEligible', 'writesAuthorized'].includes(name)) {
      assert.equal(value, false, `${context} cannot authorize import or publication`);
    }
  }
}

function walk(value, visit, context = 'root') {
  if (Array.isArray(value)) return value.forEach((child, i) => walk(child, visit, `${context}[${i}]`));
  if (!value || typeof value !== 'object') return;
  visit(value, context);
  for (const [key, child] of Object.entries(value)) walk(child, visit, `${context}.${key}`);
}

function exactDecimals(node, context) {
  if (context.includes('.field_evidence')) return;
  for (const [key, value] of Object.entries(node)) {
    if (value === null || !/^(?:amount|percent|cap)$|(?:_amount|_percent|Amount|Percent)$/.test(key)) continue;
    // Some published qualitative conditions explicitly say that the amount depends on a tier.
    if (key === 'percentage_depends_on_qualification') continue;
    assert(typeof value === 'string' && /^\d{1,11}\.\d{2,4}$/.test(value), `Invalid decimal at ${context}.${key}`);
    if (/percent/i.test(key)) assert(scaled(value, 4) <= 1000000n, `Percentage out of range: ${context}.${key}`);
  }
}

function validateModel(model, catalogue, observations, version, academic) {
  assert.equal(model.classification, 'synthetic_simulation');
  assert.equal(catalogue.classification, 'synthetic_simulation');
  assert.equal(model.modelVersion, version);
  assert.equal(catalogue.modelVersion, version);
  const forms = uniqueMap(observations, row => row.course_code.toUpperCase(), 'observed course code');
  assert.equal(Object.keys(model.courses).length, forms.size);
  for (const [code, course] of Object.entries(model.courses)) {
    const form = forms.get(code);
    assert(form && course.code === code && course.name === form.name && course.credits === form.credits_as_printed, `Model course does not match academic observation: ${code}`);
    assert.equal(course.academicEvidence.sha256, form.sha256);
    for (const price of Object.values(course.prices)) {
      assert.equal(price.classification, 'synthetic_simulation');
      assert.equal(price.modelVersion, version);
      assert(price.assumptionIds.every(id => Object.hasOwn(model.assumptions, id)));
      cents(price.suggestedCourseTuition);
    }
  }
  const slots = model.terms.flatMap(term => term.slots);
  for (const [id, group] of Object.entries(model.electiveGroups)) {
    const groupSlots = slots.filter(slot => slot.startsWith(id + ':'));
    assert.equal(new Set(group.codes).size, group.codes.length);
    assert.deepEqual(groupSlots.slice().sort(), Array.from({ length: group.count }, (_, index) => `${id}:${index}`).sort());
    assert.equal(group.defaultCodes.length, group.count);
    assert.equal(new Set(group.defaultCodes).size, group.count);
    assert(group.defaultCodes.every(code => group.codes.includes(code)));
    assert(group.codes.every(code => model.courses[code]?.electiveGroup === id));
    assert.equal(new Set(group.codes.map(code => model.courses[code].credits)).size, 1);
  }
  const selected = [];
  const credits = model.terms.reduce((total, term, index) => {
    assert.equal(term.term, index + 1);
    assert(Number.isInteger(term.unassignedCredits) && term.unassignedCredits >= 0);
    const codes = term.slots.map(slot => {
      if (!slot.includes(':')) return slot;
      const [group, position] = slot.split(':');
      return model.electiveGroups[group]?.defaultCodes[Number(position)];
    });
    selected.push(...codes);
    const named = codes.reduce((sum, code) => sum + model.courses[code].credits, 0);
    assert.equal(named + term.unassignedCredits, term.targetCredits);
    return total + term.targetCredits;
  }, 0);
  assert.equal(new Set(selected).size, selected.length);
  assert.equal(credits, model.programme.credits);
  assert.equal(credits, academic.programme.published_total_credits);
  const awards = uniqueMap(catalogue.awards, award => award.id, 'simulated award');
  for (const award of awards.values()) {
    assert(award.id.startsWith('sim-'));
    const tiers = uniqueMap(award.tiers, tier => tier.id, 'simulated tier');
    for (const tier of tiers.values()) {
      assert(Object.hasOwn(award.benefits, tier.benefitId), `Unmapped award tier: ${award.id}/${tier.id}`);
      assert(tier.groups.length > 0 && tier.groups.every(group => Array.isArray(group) && group.length > 0));
    }
    for (const benefit of Object.values(award.benefits)) {
      if (benefit.valueStatus === 'advertised_maximum_only') assert(benefit.amount == null && benefit.percent == null, 'A cap-only benefit has a guaranteed value');
      if (benefit.amount != null) cents(benefit.amount);
      if (benefit.cap != null) cents(benefit.cap);
      if (benefit.percent != null) assert(scaled(benefit.percent, 2) <= 10000n);
    }
  }
  for (const set of catalogue.stackSets) {
    assert(set.authorized === true && set.awardIds.length >= 2 && new Set(set.awardIds).size === set.awardIds.length);
    assert(set.awardIds.every(id => awards.get(id)?.stacking === 'explicit_only'));
  }
  return { courses: forms.size, selectedCourses: selected.length, plannedCredits: credits, terms: model.terms.length,
    unassignedCredits: model.terms.reduce((sum, term) => sum + term.unassignedCredits, 0), awards: awards.size };
}

function validateBundle(manifest) {
  assert.equal(manifest.formatVersion, 1);
  assert.equal(manifest.completion.publication, 'unapproved');
  const documents = {};
  const paths = new Set();
  const keys = new Set();
  for (const [partition, classes] of Object.entries(artifactClasses)) {
    const dataset = manifest.datasets[partition];
    assert.equal(dataset.class, partition === 'A' ? 'official_observation' : classes[0]);
    assert.equal(dataset.approval, null);
    for (const key of dataset.artifacts) {
      const artifact = manifest.artifacts[key];
      assert(artifact && classes.includes(artifact.class) && !keys.has(key) && !paths.has(artifact.file), `Dataset separation or duplicate artifact: ${key}`);
      keys.add(key);
      paths.add(artifact.file);
      const prefixes = partition === 'A' ? ['database/staging/'] : partition === 'B' ? ['data/simulation/'] : ['tests/', 'scripts/test-database.js'];
      const { resolved, bytes } = readPinned(artifact.file, artifact.sha256, prefixes);
      if (artifact.file.endsWith('.json')) documents[key] = JSON.parse(bytes.toString('utf8'));
      // Never load executable test fixtures. Only the pinned, trusted award data module is loaded.
      if (key === 'awardFixtures') {
        assert.equal(artifact.file, 'data/simulation/award-fixtures.js');
        documents[key] = require(resolved);
      }
    }
  }
  assert.equal(keys.size, Object.keys(manifest.artifacts).length);
  const sources = uniqueMap([...documents.sources.sources, ...documents.sourceSupplement], row => row.source_id, 'source ID');
  const sourceURLs = new Set();
  const retainedPaths = new Set();
  let retained = 0;
  for (const row of sources.values()) {
    sourceURLs.add(officialURL(row.requested_url));
    assert(row.source_authority && Number.isFinite(Date.parse(row.collected_at)) && Number.isFinite(Date.parse(row.url_check.checked_at)));
    assert.equal(row.independent_approval, null);
    if (row.url_check.final_url) officialURL(row.url_check.final_url);
    if (!row.evidence_file) {
      assert.equal(row.sha256, null);
      continue;
    }
    assert(row.url_check.accessible && row.url_check.http_status === 200);
    assert(!retainedPaths.has(row.evidence_file), 'Duplicate retained source file path');
    retainedPaths.add(row.evidence_file);
    const { bytes } = readPinned(row.evidence_file, row.sha256, ['database/evidence/']);
    assert.equal(bytes.length, row.byte_length);
    if (row.evidence_file.endsWith('.pdf')) assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    if (row.extracted_text_file) readPinned(row.extracted_text_file, row.extracted_text_sha256, ['database/evidence/']);
    if (row.matching_user_supplied_file) readPinned(row.matching_user_supplied_file, row.sha256, ["database/local/private-course-forms/"]);
    retained++;
  }

  function checkReference(sourceId, locator, localFile) {
    const source = sources.get(sourceId);
    assert(source?.evidence_file && typeof locator === 'string' && locator.trim().length > 0, `Invalid evidence reference: ${sourceId}`);
    if (localFile) assert.equal(localFile, source.evidence_file);
  }
  const reviewRecords = uniqueMap(documents.review.review_queue, row => row.record_id, 'priority review ID');
  for (const row of manifest.supplement) {
    assert(row.evidence?.length || row.reviewRecords?.length || (row.disposition === 'reference_only' && row.artifactPointer));
    for (const id of row.reviewRecords ?? []) assert(reviewRecords.has(id), `Unknown review record: ${id}`);
    if (row.artifactPointer) {
      const [artifact, section] = row.artifactPointer;
      const reference = recordsAt(documents[artifact], section)[0];
      officialURL(reference.url);
    }
  }
  for (const form of documents.review.it_course_observations) {
    assert(/^[A-Z]{3,5}\d{4,5}$/.test(form.course_code) && Number.isInteger(form.credits_as_printed) && form.credits_as_printed > 0);
    assert.equal(form.record_id, form.course_code);
    assert(form.name.trim() && form.field_locator.trim());
    readPinned(form.local_file, form.sha256, ["database/local/private-course-forms/"]);
    if (form.official_public_form_url !== null) officialURL(form.official_public_form_url);
    for (const mention of form.october_2026_timetable_code_mentions) {
      const timetable = sources.get(documents.review.programme_timetable.source_id);
      const pageCount = timetable.pdf_page_count ?? manifest.sourceNotes?.[timetable.source_id]?.physicalPageCount;
      assert(Number.isInteger(mention.page) && mention.page >= 1 && mention.page <= pageCount, 'Course timetable page outside retained document');
    }
  }
  const content = [documents.academic, documents.fees, documents.courses, documents.awards, documents.quality, documents.review, manifest.supplement];
  for (const dataset of content) walk(dataset, (node, context) => {
    checkNoApprovalClaim(node, context);
    exactDecimals(node, context);
    if (node.source_id && node.locator) checkReference(node.source_id, node.locator, node.local_file);
    if (node.sourceId && node.locator) checkReference(node.sourceId, node.locator, node.localFile);
    if (node.maximum_amount != null) assert.equal(node.guaranteed_amount, null);
    if (node.maximum_percent != null) assert.equal(node.guaranteed_percent, null);
  });
  const officialAwards = uniqueMap(documents.awards.awards, award => award.internal_id, 'official award observation');
  for (const [id, type] of Object.entries(manifest.awardTypeOverrides)) {
    assert(officialAwards.has(id) && ['scholarship', 'bursary', 'grant', 'rebate'].includes(type), `Unsupported award classification: ${id}`);
  }
  const grouped = documents.fees.international_2026_group_observation;
  if (grouped.value_kind === 'published_multi_programme_range') {
    assert.equal(grouped.individual_ig_amount, null, 'A grouped fee range cannot establish exact IG pricing');
    assert(cents(grouped.total_min_amount) <= cents(grouped.total_max_amount));
    assert(cents(grouped.tuition_min_amount) <= cents(grouped.tuition_max_amount));
  }
  for (const source of documents.model.references.sources) {
    const row = sources.get(source.sourceId);
    assert(row && source.sha256 === row.sha256 && source.url === row.url_check.final_url && source.file === row.evidence_file);
  }
  checkNoApprovalClaim(documents.model, 'model');
  const observations = collectObservations(manifest, documents);
  const model = validateModel(documents.model, documents.awardFixtures, documents.review.it_course_observations, manifest.datasets.B.modelVersion, documents.academic);
  return { manifest, documents, sources, observations, summary: { result: 'PASS', baseline: manifest.baselineId,
    completeness: manifest.completion, sourceAttempts: sources.size, distinctSourceURLs: sourceURLs.size, retainedSources: retained,
    observations: observations.length, awardObservations: documents.awards.awards.length, model,
    testArtifacts: manifest.datasets.C.artifacts.length, approvalVerification: 'requires_authenticated_governance_records', databaseAccess: false } };
}

function loadBundle() {
  return validateBundle(JSON.parse(fs.readFileSync(relativeFile(defaultManifest, ['data/consolidated/']), 'utf8')));
}

if (require.main === module) console.log(JSON.stringify(loadBundle().summary, null, 2));
module.exports = { loadBundle, validateBundle, officialURL };
