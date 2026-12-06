'use strict';

const groups = Object.freeze({
  academic: ['programme_identity', 'academic_context', 'course_observation', 'academic_policy'],
  financial: ['indicative_fee', 'grouped_fee_range', 'financial_policy'],
  awards: ['award_observation'],
  financial_assistance: ['financial_assistance']
});
const statuses = ['pending_review', 'approved', 'inactive'];
const readableText = column => `CONVERT(${column} USING utf8mb4) COLLATE utf8mb4_0900_ai_ci`;
const textJSON = path => readableText(`JSON_VALUE(o.payload_json, '${path}')`);
const label = `COALESCE(${['official_name', 'name', 'fee_name', 'provider'].map(key => textJSON(`$.data.observation.${key}`)).join(', ')}, ${readableText('o.observation_key')})`;
const observationColumns = `o.observation_version_id AS id, o.observation_key AS observationKey, o.observation_kind AS kind,
  ${label} AS title, o.expected_evidence_count AS expectedEvidence, o.observed_at AS observedAt, o.recorded_at AS recordedAt,
  o.effective_from AS effectiveFrom, o.effective_to AS effectiveTo`;
const sourceColumns = `s.source_id AS id, s.source_url AS url, s.authority_name AS authority, s.source_status AS reviewStatus,
  s.collection_method AS collectionMethod, s.recorded_at AS recordedAt, s.approved_at AS sourceApprovedAt`;
const asLike = value => `%${value.replace(/[!%_]/g, '!$&')}%`;

function resultPage(rows, limit, offset) {
  return { items: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
}

function createAdminRepository(db) {
  const rows = async (sql, parameters = []) => (await db.execute(sql, parameters))[0];
  const one = async (sql, parameters) => (await rows(sql, parameters))[0] ?? null;
  async function list(sql, filters, order, limit, offset) {
    const where = filters.length ? ` WHERE ${filters.map(filter => filter[0]).join(' AND ')}` : '';
    const found = await rows(`${sql}${where} ORDER BY ${order} LIMIT ? OFFSET ?`, [...filters.flatMap(filter => filter.slice(1)), limit + 1, offset]);
    return resultPage(found, limit, offset);
  }
  return {
    async actor(subject) {
      const found = await rows(`SELECT a.admin_id AS id, a.display_name AS displayName, r.role_code AS role
        FROM admin_users a JOIN admin_user_roles r ON r.admin_id=a.admin_id WHERE a.auth_subject=? AND a.active=TRUE ORDER BY r.role_code`, [subject]);
      return found.length ? { id: String(found[0].id), displayName: found[0].displayName, roles: found.map(row => row.role) } : null;
    },
    async dashboard() {
      const [inventory, sources, observations] = await Promise.all([
        one(`SELECT (SELECT COUNT(*) FROM source_url_checks) AS urlChecks, (SELECT COUNT(*) FROM source_snapshots) AS snapshots,
          (SELECT COUNT(*) FROM official_observation_evidence) AS evidenceLinks, (SELECT COUNT(*) FROM review_decisions) AS governedDecisions,
          (SELECT COUNT(*) FROM factual_reviews) AS factualReviews, (SELECT COUNT(*) FROM record_publications) AS publications,
          (SELECT enabled FROM governance_policy WHERE policy_id=1) AS freshnessEnabled`),
        rows('SELECT source_status AS status, COUNT(*) AS count FROM official_sources GROUP BY source_status'),
        rows('SELECT observation_kind AS kind, COUNT(*) AS count FROM official_observation_versions GROUP BY observation_kind')
      ]);
      const sourceCounts = Object.fromEntries(statuses.map(status => [status, Number(sources.find(row => row.status === status)?.count ?? 0)]));
      const observationCounts = Object.fromEntries(Object.entries(groups).map(([group, kinds]) => [group,
        observations.filter(row => kinds.includes(row.kind)).reduce((sum, row) => sum + Number(row.count), 0)]));
      return { inventory: Object.fromEntries(Object.entries(inventory).map(([key, value]) => [key, key === 'freshnessEnabled' ? value === 1 : Number(value)])),
        sourceCounts, observationCounts };
    },
    sources({ reviewStatus, q, limit, offset }) {
      const filters = [];
      if (reviewStatus) filters.push(['s.source_status=?', reviewStatus]);
      if (q) filters.push([`(${readableText('s.source_url')} LIKE ? ESCAPE '!' OR s.authority_name LIKE ? ESCAPE '!')`, asLike(q), asLike(q)]);
      return list(`SELECT ${sourceColumns} FROM official_sources s`, filters, 's.source_id', limit, offset);
    },
    source(id) {
      return one(`SELECT ${sourceColumns}, (SELECT MIN(collected_at) FROM source_snapshots WHERE source_id=s.source_id) AS firstCaptureAt,
        (SELECT MAX(collected_at) FROM source_snapshots WHERE source_id=s.source_id) AS latestSnapshotAt,
        (SELECT MAX(retrievedAt) FROM (
          SELECT source_id, collected_at AS retrievedAt FROM source_snapshots
          UNION ALL SELECT source_id, checked_at FROM source_url_checks
          WHERE IF(JSON_VALID(outcome_note), JSON_TYPE(JSON_EXTRACT(outcome_note,'$.contentSha256'))='STRING', FALSE)
        ) retrievals WHERE retrievals.source_id=s.source_id) AS latestRetrievalAt,
        (SELECT MAX(checked_at) FROM source_url_checks WHERE source_id=s.source_id) AS latestCheckedAt,
        (SELECT MAX(f.reviewed_at) FROM factual_reviews f JOIN source_snapshots ss ON ss.snapshot_id=f.snapshot_id WHERE ss.source_id=s.source_id) AS latestFactualReviewAt,
        (SELECT MAX(le.occurred_at) FROM lifecycle_events le JOIN version_evidence ve ON ve.version_id=le.version_id
          JOIN source_snapshots ss ON ss.snapshot_id=ve.snapshot_id WHERE ss.source_id=s.source_id AND le.to_state='published') AS latestPublicationAt,
        (SELECT content_sha256 FROM source_snapshots WHERE source_id=s.source_id ORDER BY collected_at DESC, snapshot_id DESC LIMIT 1) AS latestHash
        FROM official_sources s WHERE s.source_id=?`, [id]);
    },
    sourceHistory(id, kind, { limit, offset }) {
      if (kind === 'checks') return list(`SELECT check_id AS id, checked_at AS checkedAt, http_status AS httpStatus,
        \`accessible\` AS \`accessible\`, final_url AS finalUrl, check_method AS method, recorded_at AS recordedAt,
        IF(JSON_VALID(outcome_note), JSON_EXTRACT(outcome_note,'$.outcome'), NULL) AS outcome,
        IF(JSON_VALID(outcome_note), JSON_EXTRACT(outcome_note,'$.contentSha256'), NULL) AS contentSha256,
        IF(JSON_VALID(outcome_note), JSON_EXTRACT(outcome_note,'$.contentType'), NULL) AS contentType,
        IF(JSON_VALID(outcome_note), JSON_EXTRACT(outcome_note,'$.redirectCount'), NULL) AS redirectCount
        FROM source_url_checks`, [['source_id=?', id]], 'checked_at DESC, check_id DESC', limit, offset);
      if (kind === 'reviews') return list(`SELECT f.factual_review_id AS id, f.snapshot_id AS snapshotId, f.reviewed_at AS reviewedAt,
        f.review_outcome AS outcome, f.valid_until AS validUntil FROM factual_reviews f JOIN source_snapshots ss ON ss.snapshot_id=f.snapshot_id`,
      [['ss.source_id=?', id]], 'f.reviewed_at DESC, f.factual_review_id DESC', limit, offset);
      return list(`SELECT snapshot_id AS id, source_title AS title, content_sha256 AS sha256,
        collected_at AS collectedAt, recorded_at AS recordedAt, published_on AS publishedOn, collection_method AS collectionMethod,
        effective_from AS effectiveFrom, effective_to AS effectiveTo FROM source_snapshots`, [['source_id=?', id]], 'collected_at DESC, snapshot_id DESC', limit, offset);
    },
    observations({ category, sourceId, sourceStatus, q, limit, offset }) {
      const filters = [];
      if (category) filters.push([`o.observation_kind IN (${groups[category].map(() => '?').join(',')})`, ...groups[category]]);
      if (q) filters.push([`(${readableText('o.observation_key')} LIKE ? ESCAPE '!' OR ${readableText('o.payload_json')} LIKE ? ESCAPE '!')`, asLike(q), asLike(q)]);
      if (sourceId || sourceStatus) {
        const where = ['e.observation_version_id=o.observation_version_id'];
        const parameters = [];
        if (sourceId) { where.push('ss.source_id=?'); parameters.push(sourceId); }
        if (sourceStatus) { where.push('s.source_status=?'); parameters.push(sourceStatus); }
        filters.push([`EXISTS (SELECT 1 FROM official_observation_evidence e JOIN source_snapshots ss ON ss.snapshot_id=e.source_snapshot_id
          JOIN official_sources s ON s.source_id=ss.source_id WHERE ${where.join(' AND ')})`, ...parameters]);
      }
      return list(`SELECT ${observationColumns} FROM official_observation_versions o`, filters, 'o.observation_version_id DESC', limit, offset);
    },
    observation(id) {
      return one(`SELECT ${observationColumns}, o.payload_json AS payload, o.payload_sha256 AS payloadHash, o.evidence_set_sha256 AS evidenceHash,
        o.offering_id AS offeringId, o.intake_id AS intakeId, o.category_id AS categoryId
        FROM official_observation_versions o WHERE o.observation_version_id=?`, [id]);
    },
    versions(key, { limit, offset }) {
      return list(`SELECT ${observationColumns} FROM official_observation_versions o`, [['o.observation_key=?', key]], 'o.observation_version_id DESC', limit, offset);
    },
    evidence(id) {
      return rows(`SELECT e.evidence_position AS position, e.evidence_key AS evidenceKey, e.source_snapshot_id AS snapshotId,
        e.private_artifact_key AS privateArtifactKey, e.evidence_sha256 AS sha256, e.field_paths AS fieldPaths, e.source_locator AS locator,
        ss.content_sha256 AS snapshotHash, ss.provenance_ref AS snapshotProvenance, ss.evidence_locator AS retainedEvidence,
        ss.collected_at AS collectedAt, ss.source_title AS sourceTitle, s.source_id AS sourceId, s.source_url AS sourceUrl,
        s.source_status AS sourceReviewStatus FROM official_observation_evidence e
        LEFT JOIN source_snapshots ss ON ss.snapshot_id=e.source_snapshot_id LEFT JOIN official_sources s ON s.source_id=ss.source_id
        WHERE e.observation_version_id=? ORDER BY e.evidence_position LIMIT 129`, [id]);
    },
    audit({ limit, offset }) {
      const sql = `SELECT * FROM (
        SELECT administrative_event_id AS id, subject_kind AS subject, subject_id AS subjectId, occurred_at AS occurredAt,
          NULL AS fromState, NULL AS toState FROM administrative_events
        UNION ALL SELECT event_id, 'content_version', version_id, occurred_at, from_state, to_state FROM lifecycle_events
        UNION ALL SELECT factual_review_id, 'factual_review', snapshot_id, reviewed_at, NULL, review_outcome FROM factual_reviews
        UNION ALL SELECT decision_id, 'review_decision', version_id, decided_at, NULL, decision FROM review_decisions) events`;
      return list(sql, [], 'occurredAt DESC, subject, id DESC', limit, offset);
    }
  };
}

module.exports = { createAdminRepository, groups, statuses };
