'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const directory = path.join(__dirname, '..', 'data', 'simulation');
const privateModel = path.join(directory, 'ig-model.json');
const portableModel = path.join(directory, 'ig-model.portable.json');

function publicReference({ sourceId, url, sha256, collectedAt, effectivePeriod }) {
  const destination = new URL(url);
  assert(destination.protocol === 'https:' && !destination.username && !destination.password &&
    ['utar.edu.my', 'mqa.gov.my', 'customs.gov.my'].some(domain => destination.hostname === domain || destination.hostname.endsWith(`.${domain}`)),
  'Unexpected programme reference destination');
  return { sourceId, url, sha256, collectedAt, effectivePeriod };
}

function projectModel(full) {
  assert(full.classification === 'synthetic_simulation' && full.independentlyApproved === false);
  const model = structuredClone(full);
  model.references.sources = full.references.sources.map(publicReference);
  for (const course of Object.values(model.courses)) {
    const { id, classification, officialFormUrl, timetableSourceId } = course.academicEvidence;
    if (officialFormUrl !== null) publicReference({ url: officialFormUrl });
    course.academicEvidence = { id, classification, officialFormUrl, timetableSourceId };
  }
  assert.doesNotMatch(JSON.stringify(model), /[A-Za-z]+['’]s IG information|UTAR Financial Aids? .+Scholarships|database[\\/](?:local|staging|evidence)|file:\/\/|(?:^|[\s"])[A-Z]:[\\/]/i,
    'The portable model contains a local evidence reference');
  return model;
}

if (require.main === module) {
  const option = process.argv[2];
  assert(process.argv.length === 3 && ['--write', '--check'].includes(option), 'Use --write or --check');
  const full = JSON.parse(fs.readFileSync(privateModel, 'utf8'));
  const expected = projectModel(full);
  if (option === '--write') fs.writeFileSync(portableModel, `${JSON.stringify(expected, null, 2)}\n`);
  else assert.deepEqual(JSON.parse(fs.readFileSync(portableModel, 'utf8')), expected, 'Portable model differs from its canonical projection');
  console.log(`Portable ${expected.modelVersion} projection checked (${Object.keys(expected.courses).length} courses).`);
}

module.exports = { projectModel };
