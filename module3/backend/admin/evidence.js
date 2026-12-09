'use strict';

const { bytesHash, hashValue, normalizeEvidence, verifyEvidencePaths, utc } = require('../../scripts/controlled-import-batch');

function snapshotReference(link) {
  const match = /^sha256:[a-f0-9]{64}:(snapshot:[a-f0-9]{64})$/.exec(link.snapshotProvenance ?? '');
  const details = JSON.parse(link.retainedEvidence ?? 'null');
  const timestamp = `${String(link.collectedAt).slice(0, 23).replace(' ', 'T')}Z`;
  if (!match || !details || !/^retained-source:[a-z0-9_-]+$/.test(details.artifactRef) ||
      link.snapshotHash !== link.sha256 || match[1] !== `snapshot:${hashValue([link.sourceUrl, timestamp, link.sha256])}`) {
    throw new Error('Snapshot identity differs');
  }
  return { key: match[1], artifact: details.artifactRef };
}

async function verifyObservation(observation, links, readArtifact) {
  const issues = new Set();
  const payload = observation.payload;
  try {
    if (payload.data.classification !== 'official_observation' || hashValue(payload) !== observation.payloadHash || payload.kind !== observation.kind ||
        utc(payload.observedAt) !== observation.observedAt || ['effectiveFrom', 'effectiveTo', 'offeringId', 'intakeId', 'categoryId']
          .some(key => payload[key] !== observation[key])) issues.add('payload_mismatch');
  } catch { issues.add('payload_mismatch'); }
  if (links.length !== observation.expectedEvidence || links.length < 1 || links.length > 128) issues.add('evidence_count_mismatch');
  const entries = [];
  for (const [index, link] of links.entries()) {
    if (link.position !== index + 1) issues.add('evidence_order_mismatch');
    let reference;
    try {
      if ((link.snapshotId === null) === (link.privateArtifactKey === null)) throw new Error('Ambiguous evidence');
      reference = link.snapshotId === null ? { key: null, artifact: link.privateArtifactKey } : snapshotReference(link);
      const [entry] = normalizeEvidence([{ snapshotKey: reference.key, privateArtifactKey: link.privateArtifactKey,
        sha256: link.sha256, fieldPaths: link.fieldPaths, locator: link.locator }]);
      entries.push(entry);
      if (entry.key !== link.evidenceKey) issues.add('evidence_identifier_mismatch');
      try { verifyEvidencePaths([entry], payload.data); }
      catch { issues.add('field_path_mismatch'); }
    } catch { issues.add('evidence_dependency_mismatch'); }
    if (reference) try {
      const bytes = await readArtifact(reference.artifact);
      if (!Buffer.isBuffer(bytes) || bytesHash(bytes) !== link.sha256) issues.add('retained_bytes_mismatch');
    } catch { issues.add('retained_bytes_unavailable'); }
  }
  if (hashValue(entries) !== observation.evidenceHash) issues.add('evidence_digest_mismatch');
  return { complete: issues.size === 0, expectedLinks: observation.expectedEvidence, actualLinks: links.length, issues: [...issues] };
}

function reviewReadiness(integrity) {
  return { assessment: integrity.complete ? 'evidence_complete' : 'evidence_incomplete',
    promotable: false, reason: integrity.complete ? 'governed_representation_and_review_required' : 'evidence_integrity_failed' };
}

module.exports = { verifyObservation, reviewReadiness };
