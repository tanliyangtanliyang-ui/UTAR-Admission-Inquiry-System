'use strict';

const { bytesHash, canonicalJSON, hashValue, utc } = require('../../scripts/controlled-import-batch');

const roles = Object.freeze({ submit: 'CURATOR', approve: 'REVIEWER', reject: 'REVIEWER', publish: 'PUBLISHER', retire: 'PUBLISHER' });

async function assertTestAccount(connection, role) {
  const [[session]] = await connection.execute('SELECT DATABASE() AS db,CURRENT_USER() AS principal');
  if (session.db !== 'utar_module3_test' || session.principal !== `m3_test_${role}@127.0.0.1`) throw new Error('Governance write requires the isolated test account');
}

function assertRole(actor, role) {
  if (!actor?.roles.includes(role)) throw Object.assign(new Error('Administrator role required'), { code: 'ROLE_REQUIRED' });
}

function createTestGovernance({ curator, governor }) {
  return {
    async transition(versionId, action, reason, actor) {
      if (!Object.hasOwn(roles, action)) throw new Error('Unsupported content transition');
      assertRole(actor, roles[action]);
      const db = action === 'submit' ? curator : governor;
      await assertTestAccount(db, action === 'submit' ? 'curator' : 'governor');
      if (action === 'submit') await db.execute('CALL sp_submit_content(?,?,?)', [versionId, actor.id, reason]);
      else await db.execute('CALL sp_transition_content(?,?,?,?)', [versionId, actor.id, action, reason]);
    },
    async factualReview(snapshotId, { outcome, validUntil, reason }, actor) {
      assertRole(actor, 'REVIEWER');
      if (!['verified', 'uncertain', 'rejected'].includes(outcome)) throw new Error('Unsupported factual review outcome');
      await assertTestAccount(governor, 'governor');
      await governor.execute(`INSERT INTO factual_reviews (snapshot_id,reviewer_id,reviewed_at,review_outcome,valid_until,review_note)
        VALUES (?,?,UTC_TIMESTAMP(6),?,?,?)`, [snapshotId, actor.id, outcome, utc(validUntil), reason]);
    }
  };
}

// Test only. Curators keep URL checks and changed captures append-only. Identical
// content adds an accessibility check without superseding a reviewed snapshot.
function createTestVerificationWriter({ curator, retain }) {
  return async function persist({ result, body }, actor) {
    assertRole(actor, 'CURATOR');
    await assertTestAccount(curator, 'curator');
    const { sourceId, requestedUrl, finalUrl, httpStatus, checkedAt, contentType, contentSha256, outcome } = result;
    if (body !== null && (!Buffer.isBuffer(body) || bytesHash(body) !== contentSha256)) throw new Error('Verification bytes differ');
    const lock = 'utar_module3_test:source-verification';
    const [[guard]] = await curator.execute('SELECT GET_LOCK(?,5) AS acquired', [lock]);
    if (Number(guard.acquired) !== 1) throw new Error('Verification writer is busy');
    try {
      await curator.beginTransaction();
      try {
        const [sources] = await curator.execute('SELECT source_url,authority_name FROM official_sources WHERE source_id=?', [sourceId]);
        if (sources[0]?.source_url !== requestedUrl) throw new Error('Registered source changed');
        const [snapshots] = await curator.execute(`SELECT content_sha256 FROM source_snapshots
          WHERE source_id=? ORDER BY collected_at DESC LIMIT 1`, [sourceId]);
        const latest = snapshots[0];
        const time = utc(checkedAt);
        const hasNewBytes = body !== null && latest?.content_sha256 !== contentSha256;
        const classification = body === null ? outcome : hasNewBytes ? latest ? 'changed' : 'retrieved' : 'unchanged';
        const note = canonicalJSON({ contentSha256, contentType, outcome: classification, redirectCount: result.redirectCount });
        const digest = hashValue({ sourceId, checkedAt, finalUrl, httpStatus, note, actorId: actor.id });
        const ref = (kind, key) => `sha256:${digest}:${kind}:${hashValue(key)}`;
        await curator.execute(`INSERT INTO source_url_checks (source_id,checked_at,http_status,\`accessible\`,final_url,outcome_note,check_method,recorded_by,provenance_ref)
          VALUES (?,?,?,?,?,?,'automated_http',?,?)`, [sourceId, time, httpStatus, body !== null, finalUrl, note, actor.id, ref('check', [requestedUrl, checkedAt])]);
        if (hasNewBytes) {
          const artifactRef = await retain(body, contentSha256);
          if (artifactRef !== `test-verification:${contentSha256}`) throw new Error('Invalid test artifact reference');
          await curator.execute(`INSERT INTO source_snapshots (source_id,source_title,content_sha256,collected_at,evidence_locator,collection_method,recorded_by,provenance_ref)
            VALUES (?,?,?,?,?,'automated_http',?,?)`, [sourceId, `${sources[0].authority_name.slice(0, 220)} — source verification`, contentSha256, time,
            canonicalJSON({ artifactRef, method: 'test_source_verification' }), actor.id, ref('snapshot', [requestedUrl, checkedAt, contentSha256])]);
        }
        await curator.commit();
        return { outcome: classification, snapshotAdded: hasNewBytes };
      } catch (error) { await curator.rollback(); throw error; }
    } finally { await curator.execute('SELECT RELEASE_LOCK(?)', [lock]); }
  };
}

module.exports = { createTestGovernance, createTestVerificationWriter, roles };
