'use strict';

// Offline evidence/shape checks. This is not factual approval or DB import validation.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const staging = path.join(root, 'database/staging');
const files = ['academic.json', 'fees.json', 'courses-and-exemptions.json', 'scholarships.json', 'sources.json', 'quality.json'];
const docs = Object.fromEntries(files.map(file => [file, JSON.parse(fs.readFileSync(path.join(staging, file), 'utf8'))]));
const sources = new Map();
const evidenceHashes = new Set();
let retained = 0, derivatives = 0, references = 0, observations = 0;

function inside(relative) {
  assert.equal(typeof relative, 'string');
  const absolute = path.resolve(root, relative);
  assert(absolute.startsWith(root + path.sep), 'Evidence must remain inside module3');
  assert(relative.startsWith('database/evidence/'), 'Unexpected evidence directory');
  return absolute;
}
function digest(relative) {
  return crypto.createHash('sha256').update(fs.readFileSync(inside(relative))).digest('hex');
}
function official(url) {
  const host = new URL(url).hostname;
  return ['utar.edu.my', 'mqa.gov.my'].some(domain => host === domain || host.endsWith('.' + domain));
}
for (const source of docs['sources.json'].sources) {
  assert(!sources.has(source.source_id), 'Duplicate source ID');
  sources.set(source.source_id, source);
  assert(official(source.requested_url));
  assert(Number.isFinite(Date.parse(source.collected_at)));
  assert.equal(source.independent_approval, null);
  if (source.evidence_file) {
    assert(source.url_check.accessible && source.url_check.http_status === 200);
    assert(official(source.url_check.final_url));
    assert(Number.isFinite(Date.parse(source.url_check.checked_at)));
    assert.equal(digest(source.evidence_file), source.sha256, 'Original evidence hash changed: ' + source.source_id);
    assert.equal(fs.statSync(inside(source.evidence_file)).size, source.byte_length);
    assert(!evidenceHashes.has(source.sha256), 'Duplicate retained source bytes need review');
    evidenceHashes.add(source.sha256);
    retained++;
    if (source.extracted_text_file) {
      assert.equal(digest(source.extracted_text_file), source.extracted_text_sha256, 'Extraction derivative hash changed');
      derivatives++;
    }
  } else assert.equal(source.used_in_staging, false, 'Unavailable source cannot support a fact');
}

const nonObservationKeys = new Set(['internal_id', 'field_evidence', 'independent_approval', 'import_ready']);
const recordIds = new Set();
function walk(value, location) {
  if (Array.isArray(value)) return value.forEach((entry, i) => walk(entry, `${location}[${i}]`));
  if (!value || typeof value !== 'object') return;
  if (Object.hasOwn(value, 'independent_approval')) assert.equal(value.independent_approval, null);
  if (Object.hasOwn(value, 'import_ready')) assert.equal(value.import_ready, false);
  if (value.source_id && value.locator) {
    const source = sources.get(value.source_id);
    assert(source?.evidence_file && source.url_check.accessible, 'Unknown/unavailable evidence reference: ' + location);
    assert.equal(typeof value.locator, 'string');
    assert(value.locator.trim().length > 5);
    references++;
  }
  if (value.field_evidence) {
    assert(!recordIds.has(value.internal_id), 'Duplicate observation ID: ' + value.internal_id);
    recordIds.add(value.internal_id);
    observations++;
    for (const field of Object.keys(value)) {
      if (!nonObservationKeys.has(field)) assert(value.field_evidence[field], 'Missing field evidence: ' + location + '.' + field);
    }
  }
  for (const [key, child] of Object.entries(value)) {
    if (!location.includes('.field_evidence') && (key === 'amount' || key.endsWith('_amount') || key.endsWith('_percent')) && child !== null) {
      assert.equal(typeof child, 'string', 'Financial decimals must be strings: ' + location + '.' + key);
      assert(/^\d+\.\d{2,4}$/.test(child), 'Invalid financial decimal: ' + location + '.' + key);
    }
    walk(child, location + '.' + key);
  }
}
for (const file of files.filter(file => file !== 'sources.json')) {
  const doc = docs[file];
  assert.equal(doc.database_import_authorized, false);
  assert.equal(doc.publication_authorized, false);
  walk(doc, file);
}

const academic = docs['academic.json'];
assert.equal(academic.programme.official_code, null);
assert.equal(academic.confirmed_ig_2026_intakes.length, 0);
for (const course of docs['courses-and-exemptions.json'].courses) {
  assert.equal(course.course_code, null);
  assert.equal(course.published_credit_hours, null);
  assert.equal(course.semester_number, null);
}
const fees = docs['fees.json'];
assert.equal(fees.international_2026_group_observation.individual_ig_amount, null);
for (const rule of Object.values(fees.missing_rules)) assert.equal(rule, null);
const classifications = new Set(['confirmed_programme_inclusion', 'confirmed_non_applicability', 'potential', 'unknown']);
for (const award of docs['scholarships.json'].awards) {
  assert(classifications.has(award.programme_applicability));
  if (award.benefits?.maximum_amount || award.benefits?.maximum_percent) {
    assert(award.benefits.guaranteed_amount === null || award.benefits.guaranteed_percent === null);
  }
  if (award.direct_application_url) {
    const source = sources.get(award.field_evidence.direct_application_url.source_id);
    assert(source.discovered_links.some(link => link.url === award.direct_application_url), 'Application destination not in official evidence');
    assert.equal(award.application_destination_access_checked, null);
  }
  if (award.application_window_status_as_of_collection === 'closed') {
    assert(/^\d{4}-\d{2}-\d{2}$/.test(award.deadline));
    assert(award.deadline < docs['scholarships.json'].as_of_date);
  }
}
assert.equal(docs['quality.json'].phase_2c_complete, false);
console.log(JSON.stringify({ result: 'PASS', scope: 'offline evidence integrity and staging consistency only',
  staging_files: files.length, source_attempts: sources.size, retained_sources: retained,
  text_derivatives: derivatives, source_field_references: references, observations,
  course_names: docs['courses-and-exemptions.json'].courses.length,
  award_observations: docs['scholarships.json'].awards.length,
  unresolved_issues: docs['quality.json'].issues.length,
  independent_approvals: 0, database_access: false, phase_2c_complete: false }, null, 2));
