-- Phase 2A DESIGN ONLY. Apply after 001_schema.sql in an empty Phase 2B database.
-- Privilege contract for Phase 2B (not yet provisioned):
-- * Migration owner owns DEFINER routines/views/triggers; runtime accounts get no DDL.
-- * Public reader: SELECT ONLY on v_student_* views; NEVER on underlying tables.
-- * Trusted admin backend: EXECUTE sp_transition_content, plus narrowly scoped draft
--   editing/source-collection privileges. NO direct UPDATE state, publication pointer,
--   review_decisions, lifecycle_events or governance_policy privileges.
-- * Source approval, academic masters, role assignment and policy changes belong to
--   separately authorized administration. Source status/policy changes use the
--   audited routines below; account/role provisioning remains a DBA/auth-service task.
-- * p_actor is supplied by authenticated server context, NEVER by browser JSON.
--   These routines validate roles; they do not implement login or authenticate humans.
-- * Every draft-edit transaction records its actor in version_contributors before edits.
-- * CALL sp_transition_content as a standalone transaction, not inside another one.
-- * A new version is required after submission/rejection/retirement; no reopening.
-- No financial data is inserted. The disabled policy deliberately fails closed.

INSERT INTO admin_roles (role_code, description) VALUES
  ('CURATOR', 'Prepare and submit draft information'),
  ('REVIEWER', 'Independently review factual evidence and financial versions'),
  ('PUBLISHER', 'Publish or retire independently approved content');

INSERT INTO governance_policy (policy_id, enabled) VALUES (1, FALSE);

CREATE VIEW v_verified_evidence AS
SELECT ve.version_id, ss.snapshot_id, os.source_id, os.source_url,
       ss.source_title, ss.content_sha256, ss.collected_at, ve.field_coverage,
       uc.checked_at AS last_url_check, fr.reviewed_at AS last_factual_review,
       fr.reviewer_id, fr.valid_until
FROM version_evidence ve
JOIN source_snapshots ss ON ss.snapshot_id = ve.snapshot_id
JOIN official_sources os ON os.source_id = ss.source_id
JOIN source_url_checks uc ON uc.source_id = os.source_id
JOIN factual_reviews fr ON fr.snapshot_id = ss.snapshot_id
JOIN governance_policy gp ON gp.policy_id = 1
WHERE os.source_status = 'approved'
  AND gp.enabled = TRUE
  AND gp.approved_at <= UTC_TIMESTAMP(6)
  AND uc.accessible = TRUE
  AND uc.checked_at <= UTC_TIMESTAMP(6)
  AND uc.checked_at >= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL gp.url_max_age_hours HOUR)
  AND fr.review_outcome = 'verified'
  AND fr.reviewer_id <> ss.collected_by
  AND fr.reviewed_at <= UTC_TIMESTAMP(6)
  AND fr.reviewed_at >= ss.collected_at
  AND fr.reviewed_at >= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL gp.factual_max_age_days DAY)
  AND fr.valid_until >= UTC_TIMESTAMP(6)
  AND NOT EXISTS (
    SELECT 1 FROM source_url_checks newer
    WHERE newer.source_id = uc.source_id
      AND (newer.checked_at > uc.checked_at OR (newer.checked_at = uc.checked_at AND newer.check_id > uc.check_id))
  )
  AND NOT EXISTS (
    SELECT 1 FROM factual_reviews newer
    WHERE newer.snapshot_id = fr.snapshot_id
      AND (newer.reviewed_at > fr.reviewed_at OR (newer.reviewed_at = fr.reviewed_at AND newer.factual_review_id > fr.factual_review_id))
  )
  AND NOT EXISTS (
    SELECT 1 FROM source_snapshots newer
    WHERE newer.source_id = ss.source_id
      AND (newer.collected_at > ss.collected_at OR (newer.collected_at = ss.collected_at AND newer.snapshot_id > ss.snapshot_id))
  );

CREATE VIEW v_verified_versions AS
SELECT cv.version_id, cv.record_id, cv.record_kind, cv.state,
       cv.effective_from, cv.effective_to, cv.applicability_timezone, cv.assumptions
FROM content_versions cv
WHERE EXISTS (SELECT 1 FROM version_evidence ve WHERE ve.version_id = cv.version_id)
  AND NOT EXISTS (
    SELECT 1 FROM version_evidence ve
    WHERE ve.version_id = cv.version_id
      AND NOT EXISTS (
        SELECT 1 FROM v_verified_evidence good
        WHERE good.version_id = ve.version_id AND good.snapshot_id = ve.snapshot_id
      )
  );

CREATE VIEW v_live_publications AS
SELECT vv.*, rp.published_at
FROM record_publications rp
JOIN v_verified_versions vv ON vv.record_id = rp.record_id AND vv.version_id = rp.version_id
JOIN review_decisions rd ON rd.version_id = vv.version_id
WHERE vv.state = 'published' AND rd.decision = 'approved';

-- Fee effective dates refer to the requested intake, not the date of today's query.
-- Historical 2026 cohorts can remain supported while their reviewed rules are current.
CREATE VIEW v_student_fee_schedules AS
SELECT lp.version_id, fs.record_id, fs.offering_id, po.programme_id, po.campus_id,
       fs.intake_id, fs.category_id, fs.currency_code, fsv.schedule_title,
       fsv.rounding_mode, fsv.rounding_note, lp.effective_from, lp.effective_to,
       lp.assumptions, lp.published_at
FROM v_live_publications lp
JOIN fee_scopes fs ON fs.record_id = lp.record_id
JOIN fee_schedule_versions fsv ON fsv.version_id = lp.version_id
JOIN programme_offerings po ON po.offering_id = fs.offering_id
JOIN programmes p ON p.programme_id = po.programme_id
JOIN campuses ca ON ca.campus_id = po.campus_id
JOIN student_categories sc ON sc.category_id = fs.category_id
JOIN offering_intakes oi ON oi.offering_id = fs.offering_id AND oi.intake_id = fs.intake_id
JOIN intakes i ON i.intake_id = fs.intake_id
WHERE lp.record_kind = 'fee_schedule' AND fsv.completeness = 'complete'
  AND po.active = TRUE AND p.active = TRUE AND ca.active = TRUE
  AND sc.active = TRUE AND oi.active = TRUE AND i.confirmed = TRUE
  AND i.starts_on >= lp.effective_from
  AND (lp.effective_to IS NULL OR i.starts_on <= lp.effective_to);

CREATE VIEW v_student_fee_rules AS
SELECT sf.version_id, sf.offering_id, sf.intake_id, sf.category_id, sf.currency_code,
       r.rule_id, r.rule_key, r.fee_category_id, fc.category_kind, r.description,
       r.calculation_basis, r.rate_amount, r.percentage_rate, r.course_scope,
       r.semester_number, r.charge_frequency, r.effective_from, r.effective_to
FROM v_student_fee_schedules sf
JOIN fee_rules r ON r.version_id = sf.version_id
JOIN fee_categories fc ON fc.fee_category_id = r.fee_category_id
JOIN intakes i ON i.intake_id = sf.intake_id
WHERE i.starts_on >= r.effective_from AND (r.effective_to IS NULL OR i.starts_on <= r.effective_to);

CREATE VIEW v_student_fee_rule_courses AS
SELECT r.version_id, c.rule_id, c.course_id, co.course_code, co.course_name, sc.published_credit_hours
FROM v_student_fee_rules r
JOIN fee_rule_courses c ON c.rule_id = r.rule_id
JOIN schedule_courses sc ON sc.version_id = c.version_id AND sc.course_id = c.course_id
JOIN courses co ON co.course_id = c.course_id;

CREATE VIEW v_student_schedule_courses AS
SELECT sc.*, co.course_code, co.course_name FROM schedule_courses sc
JOIN v_student_fee_schedules sf ON sf.version_id = sc.version_id
JOIN courses co ON co.course_id = sc.course_id;

CREATE VIEW v_student_fee_rule_bases AS
SELECT r.version_id, b.rule_id, b.base_category_id
FROM v_student_fee_rules r JOIN fee_rule_bases b ON b.rule_id = r.rule_id;

CREATE VIEW v_student_exemption_rules AS
SELECT r.version_id, e.rule_id, e.exemption_kind, e.tuition_effect,
       e.approval_required, e.max_reducible_credits, e.policy_note
FROM v_student_fee_rules r JOIN fee_exemption_rules e ON e.rule_id = r.rule_id;

-- This is information discovery, NOT an eligibility/award decision.
-- Unknown deadlines/restrictions remain explicit. The future matcher must evaluate
-- dates (including date-only timezone semantics), scope, criteria, coverage and caps.
CREATE VIEW v_student_scholarships AS
SELECT lp.record_id, lp.version_id, sv.scholarship_name, sv.provider_id, provider.provider_name,
       sv.programme_scope, sv.category_scope, sv.intake_scope,
       sv.application_open_at_utc, sv.deadline_kind, sv.application_close_at_utc,
       sv.application_close_on, sv.deadline_timezone, sv.deadline_note,
       sv.eligibility_completeness, sv.stacking_mode, sv.terms_note,
       lp.effective_from, lp.effective_to, lp.applicability_timezone, lp.assumptions
FROM v_live_publications lp JOIN scholarship_versions sv ON sv.version_id = lp.version_id
JOIN scholarship_providers provider ON provider.provider_id = sv.provider_id
WHERE lp.record_kind = 'scholarship'
  AND DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', lp.applicability_timezone)) >= lp.effective_from
  AND (lp.effective_to IS NULL OR DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', lp.applicability_timezone)) <= lp.effective_to);

CREATE VIEW v_student_scholarship_offerings AS
SELECT so.* FROM scholarship_offerings so JOIN v_student_scholarships sv ON sv.version_id = so.version_id;
CREATE VIEW v_student_scholarship_categories AS
SELECT sc.* FROM scholarship_categories sc JOIN v_student_scholarships sv ON sv.version_id = sc.version_id;
CREATE VIEW v_student_scholarship_intakes AS
SELECT si.* FROM scholarship_intakes si JOIN v_student_scholarships sv ON sv.version_id = si.version_id;
CREATE VIEW v_student_scholarship_benefits AS
SELECT sb.* FROM scholarship_benefits sb JOIN v_student_scholarships sv ON sv.version_id = sb.version_id;
CREATE VIEW v_student_eligibility_conditions AS
SELECT g.version_id, g.group_id, g.group_number, g.purpose, c.condition_id,
       c.condition_number, c.attribute_code, c.comparison_operator,
       c.value_kind, c.unit_or_scale, c.condition_explanation
FROM eligibility_groups g
JOIN eligibility_conditions c ON c.group_id = g.group_id
JOIN v_student_scholarships sv ON sv.version_id = g.version_id;
CREATE VIEW v_student_eligibility_values AS
SELECT ec.version_id, ev.* FROM eligibility_values ev
JOIN v_student_eligibility_conditions ec ON ec.condition_id = ev.condition_id;

CREATE VIEW v_student_stack_sets AS
SELECT lp.record_id, ss.*
FROM v_live_publications lp JOIN scholarship_stack_sets ss ON ss.version_id = lp.version_id
WHERE lp.record_kind = 'stacking_set'
  AND DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', lp.applicability_timezone)) >= lp.effective_from
  AND (lp.effective_to IS NULL OR DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', lp.applicability_timezone)) <= lp.effective_to)
  AND (SELECT COUNT(*) FROM scholarship_stack_members sm WHERE sm.stack_version_id = ss.version_id) >= 2
  AND NOT EXISTS (
    SELECT 1 FROM scholarship_stack_members sm
    WHERE sm.stack_version_id = ss.version_id
      AND NOT EXISTS (
        SELECT 1 FROM v_student_scholarships sv
        WHERE sv.version_id = sm.scholarship_version_id AND sv.stacking_mode = 'explicit_sets'
      )
  );
CREATE VIEW v_student_stack_members AS
SELECT sm.* FROM scholarship_stack_members sm JOIN v_student_stack_sets ss ON ss.version_id = sm.stack_version_id;

CREATE VIEW v_student_sources AS
SELECT good.* FROM v_verified_evidence good
JOIN v_live_publications lp ON lp.version_id = good.version_id
WHERE EXISTS (SELECT 1 FROM v_student_fee_schedules sf WHERE sf.version_id = lp.version_id)
   OR EXISTS (SELECT 1 FROM v_student_scholarships sv WHERE sv.version_id = lp.version_id)
   OR EXISTS (SELECT 1 FROM v_student_stack_sets ss WHERE ss.version_id = lp.version_id);

DELIMITER $$

CREATE PROCEDURE sp_assert_draft(IN p_version BIGINT UNSIGNED)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_state VARCHAR(32) DEFAULT NULL;
  -- Locking serializes child edits with submission; a nonlocking check is unsafe.
  SELECT state INTO v_state FROM content_versions WHERE version_id = p_version FOR UPDATE;
  IF v_state IS NULL OR v_state <> 'draft' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only draft content can be edited; create a new version';
  END IF;
END$$

CREATE PROCEDURE sp_set_source_status(
  IN p_source BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED,
  IN p_status VARCHAR(32), IN p_reason VARCHAR(1000)
)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_status VARCHAR(32) DEFAULT NULL;
  DECLARE v_collector BIGINT UNSIGNED;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
  START TRANSACTION;
  IF NOT EXISTS (
    SELECT 1 FROM admin_users au JOIN admin_user_roles ur ON ur.admin_id = au.admin_id
    WHERE au.admin_id = p_actor AND au.active = TRUE AND ur.role_code = 'PUBLISHER'
  ) OR p_status IS NULL OR p_status NOT IN ('approved','inactive')
    OR p_reason IS NULL OR CHAR_LENGTH(TRIM(p_reason)) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source status requires an authorized publisher, valid action and reason';
  END IF;
  SELECT source_status, collected_by INTO v_status, v_collector
    FROM official_sources WHERE source_id = p_source FOR UPDATE;
  IF v_status IS NULL OR v_status = p_status THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source not found or status unchanged';
  END IF;
  IF p_status = 'approved' AND p_actor = v_collector THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source provenance needs independent approval';
  END IF;
  UPDATE official_sources SET source_status = p_status,
    approved_by = IF(p_status = 'approved', p_actor, approved_by),
    approved_at = IF(p_status = 'approved', UTC_TIMESTAMP(6), approved_at)
    WHERE source_id = p_source;
  INSERT INTO administrative_events (subject_kind, subject_id, actor_id, reason, old_values, new_values)
    VALUES ('source', p_source, p_actor, p_reason,
      JSON_OBJECT('status', v_status), JSON_OBJECT('status', p_status));
  COMMIT;
END$$

CREATE PROCEDURE sp_set_governance_policy(
  IN p_url_hours INT UNSIGNED, IN p_factual_days INT UNSIGNED,
  IN p_actor BIGINT UNSIGNED, IN p_reason VARCHAR(1000)
)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_previous JSON DEFAULT NULL;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
  START TRANSACTION;
  IF NOT EXISTS (
    SELECT 1 FROM admin_users au JOIN admin_user_roles ur ON ur.admin_id = au.admin_id
    WHERE au.admin_id = p_actor AND au.active = TRUE AND ur.role_code = 'PUBLISHER'
  ) OR p_url_hours IS NULL OR p_url_hours = 0 OR p_factual_days IS NULL OR p_factual_days = 0
    OR p_reason IS NULL OR CHAR_LENGTH(TRIM(p_reason)) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Freshness policy needs an authorized publisher, positive intervals and reason';
  END IF;
  -- The technical bootstrap row exists but remains disabled until reviewed.
  SELECT JSON_OBJECT('enabled', enabled, 'urlMaxAgeHours', url_max_age_hours, 'factualMaxAgeDays', factual_max_age_days)
    INTO v_previous FROM governance_policy WHERE policy_id = 1 FOR UPDATE;
  IF v_previous IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Governance policy bootstrap row is missing'; END IF;
  UPDATE governance_policy SET enabled = TRUE, url_max_age_hours = p_url_hours, factual_max_age_days = p_factual_days,
    approved_by = p_actor, approved_at = UTC_TIMESTAMP(6) WHERE policy_id = 1;
  INSERT INTO administrative_events (subject_kind, subject_id, actor_id, reason, old_values, new_values)
    VALUES ('governance_policy', 1, p_actor, p_reason, v_previous,
      JSON_OBJECT('enabled', TRUE, 'urlMaxAgeHours', p_url_hours, 'factualMaxAgeDays', p_factual_days));
  COMMIT;
END$$

CREATE PROCEDURE sp_assert_ready(IN p_version BIGINT UNSIGNED)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_kind VARCHAR(32);
  SELECT record_kind INTO v_kind FROM content_versions WHERE version_id = p_version;
  IF NOT EXISTS (SELECT 1 FROM v_verified_versions WHERE version_id = p_version) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'All linked evidence must be current, factually verified and independently reviewed';
  END IF;
  IF v_kind = 'fee_schedule' THEN
    IF NOT EXISTS (
      SELECT 1 FROM fee_schedule_versions fsv
      JOIN content_versions cv ON cv.version_id = fsv.version_id
      JOIN fee_scopes fs ON fs.record_id = cv.record_id
      JOIN programme_offerings po ON po.offering_id = fs.offering_id
      JOIN programmes p ON p.programme_id = po.programme_id
      JOIN campuses ca ON ca.campus_id = po.campus_id
      JOIN student_categories sc ON sc.category_id = fs.category_id
      JOIN offering_intakes oi ON oi.offering_id = fs.offering_id AND oi.intake_id = fs.intake_id
      JOIN intakes i ON i.intake_id = fs.intake_id
      WHERE fsv.version_id = p_version AND fsv.completeness = 'complete'
        AND po.active = TRUE AND p.active = TRUE AND ca.active = TRUE
        AND sc.active = TRUE AND oi.active = TRUE AND i.confirmed = TRUE
        AND i.starts_on >= cv.effective_from AND (cv.effective_to IS NULL OR i.starts_on <= cv.effective_to)
    ) OR NOT EXISTS (
      SELECT 1 FROM fee_rules r JOIN content_versions cv ON cv.version_id = r.version_id
      JOIN fee_scopes fs ON fs.record_id = cv.record_id JOIN intakes i ON i.intake_id = fs.intake_id
      WHERE r.version_id = p_version AND i.starts_on >= r.effective_from
        AND (r.effective_to IS NULL OR i.starts_on <= r.effective_to)
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fee schedule needs a complete, active, confirmed scope and fee rules';
    END IF;
    IF EXISTS (
      SELECT 1 FROM fee_rules r WHERE r.version_id = p_version
        AND ((r.course_scope = 'listed' AND NOT EXISTS (SELECT 1 FROM fee_rule_courses rc WHERE rc.rule_id = r.rule_id))
          OR (r.calculation_basis IN ('per_credit','per_course') AND r.course_scope = 'not_applicable')
          OR (r.calculation_basis IN ('per_credit','per_course') AND NOT EXISTS (SELECT 1 FROM schedule_courses sc WHERE sc.version_id = r.version_id))
          OR (r.course_scope <> 'listed' AND EXISTS (SELECT 1 FROM fee_rule_courses rc WHERE rc.rule_id = r.rule_id))
          OR (r.calculation_basis = 'percentage_of_categories' AND NOT EXISTS (SELECT 1 FROM fee_rule_bases rb WHERE rb.rule_id = r.rule_id))
          OR (r.calculation_basis <> 'percentage_of_categories' AND EXISTS (SELECT 1 FROM fee_rule_bases rb WHERE rb.rule_id = r.rule_id))
          OR EXISTS (SELECT 1 FROM fee_rule_bases rb WHERE rb.rule_id = r.rule_id AND rb.base_category_id = r.fee_category_id))
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fee rule course/base mappings are incomplete or self-referential';
    END IF;
    -- Percentage rules apply only to non-percentage line subtotals, not to each
    -- other. This eliminates dependency cycles/implicit tax compounding.
    IF EXISTS (
      SELECT 1 FROM fee_rules r JOIN fee_rule_bases b ON b.rule_id = r.rule_id
      JOIN fee_rules other ON other.version_id = r.version_id AND other.fee_category_id = b.base_category_id
      WHERE r.version_id = p_version AND other.calculation_basis = 'percentage_of_categories'
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Compounding percentage rules require a later reviewed model extension';
    END IF;
  ELSEIF v_kind = 'scholarship' THEN
    IF NOT EXISTS (SELECT 1 FROM scholarship_versions WHERE version_id = p_version) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Scholarship detail is missing';
    END IF;
    IF EXISTS (
      SELECT 1 FROM scholarship_versions sv WHERE sv.version_id = p_version
        AND ((sv.programme_scope = 'listed' AND NOT EXISTS (SELECT 1 FROM scholarship_offerings so WHERE so.version_id = sv.version_id))
          OR (sv.programme_scope <> 'listed' AND EXISTS (SELECT 1 FROM scholarship_offerings so WHERE so.version_id = sv.version_id))
          OR (sv.category_scope = 'listed' AND NOT EXISTS (SELECT 1 FROM scholarship_categories sc WHERE sc.version_id = sv.version_id))
          OR (sv.category_scope <> 'listed' AND EXISTS (SELECT 1 FROM scholarship_categories sc WHERE sc.version_id = sv.version_id))
          OR (sv.intake_scope = 'listed' AND NOT EXISTS (SELECT 1 FROM scholarship_intakes si WHERE si.version_id = sv.version_id))
          OR (sv.intake_scope <> 'listed' AND EXISTS (SELECT 1 FROM scholarship_intakes si WHERE si.version_id = sv.version_id)))
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Scholarship scope flags and restriction rows disagree';
    END IF;
    IF EXISTS (
      SELECT 1 FROM scholarship_versions sv WHERE sv.version_id = p_version AND sv.eligibility_completeness = 'complete'
        AND NOT EXISTS (SELECT 1 FROM eligibility_groups eg WHERE eg.version_id = sv.version_id AND eg.purpose = 'initial')
    ) OR EXISTS (
      SELECT 1 FROM eligibility_groups eg WHERE eg.version_id = p_version
        AND NOT EXISTS (SELECT 1 FROM eligibility_conditions ec WHERE ec.group_id = eg.group_id)
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Complete eligibility requires nonempty, explicit initial criteria';
    END IF;
    IF EXISTS (
      SELECT 1 FROM eligibility_conditions ec JOIN eligibility_groups eg ON eg.group_id = ec.group_id
      WHERE eg.version_id = p_version AND (
        NOT EXISTS (SELECT 1 FROM eligibility_values ev WHERE ev.condition_id = ec.condition_id)
        OR (ec.comparison_operator NOT IN ('in','not_in') AND (SELECT COUNT(*) FROM eligibility_values ev WHERE ev.condition_id = ec.condition_id) <> 1)
        OR EXISTS (
          SELECT 1 FROM eligibility_values ev WHERE ev.condition_id = ec.condition_id
            AND NOT ((ec.value_kind = 'text' AND ev.text_value IS NOT NULL)
              OR (ec.value_kind = 'number' AND ev.numeric_value IS NOT NULL AND ec.unit_or_scale IS NOT NULL)
              OR (ec.value_kind = 'date' AND ev.date_value IS NOT NULL)
              OR (ec.value_kind = 'qualification' AND ev.qualification_id IS NOT NULL))
        )
      )
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Eligibility values, comparator arity or numeric scale are invalid';
    END IF;
  ELSEIF v_kind = 'stacking_set' THEN
    IF NOT EXISTS (SELECT 1 FROM scholarship_stack_sets WHERE version_id = p_version)
       OR (SELECT COUNT(*) FROM scholarship_stack_members WHERE stack_version_id = p_version) < 2 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An explicit stacking set needs at least two award versions';
    END IF;
    IF EXISTS (
      SELECT 1 FROM scholarship_stack_members sm
      WHERE sm.stack_version_id = p_version AND NOT EXISTS (
        SELECT 1 FROM v_student_scholarships sv
        WHERE sv.version_id = sm.scholarship_version_id AND sv.stacking_mode = 'explicit_sets'
      )
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Every stacking member must be a current published award permitting explicit combinations';
    END IF;
  ELSE
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unsupported content kind';
  END IF;
END$$

CREATE PROCEDURE sp_transition_content(
  IN p_version BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED,
  IN p_action VARCHAR(20), IN p_reason VARCHAR(1000)
)
SQL SECURITY DEFINER
BEGIN
  DECLARE v_record BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_old_publication BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_state VARCHAR(32);
  DECLARE v_kind VARCHAR(32);
  DECLARE v_author BIGINT UNSIGNED;
  DECLARE v_target VARCHAR(32);
  DECLARE v_role VARCHAR(32);
  DECLARE v_lock BIGINT UNSIGNED;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  IF p_reason IS NULL OR CHAR_LENGTH(TRIM(p_reason)) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A review/publication reason is required';
  END IF;
  SET v_role = CASE p_action WHEN 'submit' THEN 'CURATOR'
    WHEN 'approve' THEN 'REVIEWER' WHEN 'reject' THEN 'REVIEWER'
    WHEN 'publish' THEN 'PUBLISHER' WHEN 'retire' THEN 'PUBLISHER' ELSE NULL END;
  IF v_role IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unknown lifecycle action'; END IF;

  START TRANSACTION;
  IF NOT EXISTS (
    SELECT 1 FROM admin_users au JOIN admin_user_roles ur ON ur.admin_id = au.admin_id
    WHERE au.admin_id = p_actor AND au.active = TRUE AND ur.role_code = v_role
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An active authorized administrator is required'; END IF;

  SELECT record_id INTO v_record FROM content_versions WHERE version_id = p_version;
  IF v_record IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Content version not found'; END IF;
  -- Lock the stable identity first. Concurrent publication of sibling versions
  -- serializes even when a publication-pointer row does not exist yet.
  SELECT record_id INTO v_lock FROM content_records WHERE record_id = v_record FOR UPDATE;
  SELECT state, record_kind, created_by INTO v_state, v_kind, v_author
    FROM content_versions WHERE version_id = p_version FOR UPDATE;

  IF p_action = 'submit' AND v_state = 'draft' THEN
    -- Independent evidence may be added later only by cloning this frozen version.
    IF NOT EXISTS (SELECT 1 FROM version_evidence WHERE version_id = p_version) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Submission requires linked official evidence';
    END IF;
    SET v_target = 'pending_review';
  ELSEIF p_action IN ('approve','reject') AND v_state = 'pending_review' THEN
    IF p_actor = v_author OR EXISTS (SELECT 1 FROM version_contributors WHERE version_id = p_version AND admin_id = p_actor) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An author or contributor cannot review their own version';
    END IF;
    IF p_action = 'approve' THEN CALL sp_assert_ready(p_version); END IF;
    SET v_target = IF(p_action = 'approve', 'approved', 'rejected');
    INSERT INTO review_decisions (version_id, reviewer_id, decision, reason)
      VALUES (p_version, p_actor, v_target, p_reason);
  ELSEIF p_action = 'publish' AND v_state = 'approved' THEN
    CALL sp_assert_ready(p_version);
    IF NOT EXISTS (SELECT 1 FROM review_decisions WHERE version_id = p_version AND decision = 'approved') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Independent approval is required before publication';
    END IF;
    IF v_kind <> 'fee_schedule' AND NOT EXISTS (
      SELECT 1 FROM content_versions WHERE version_id = p_version
        AND effective_from <= DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', applicability_timezone))
        AND (effective_to IS NULL OR effective_to >= DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', applicability_timezone)))
    ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Award/stacking applicability is not current'; END IF;
    -- Locking read sees the latest committed pointer after a concurrent publisher
    -- releases the record lock, even under InnoDB REPEATABLE READ.
    SELECT version_id INTO v_old_publication FROM record_publications WHERE record_id = v_record FOR UPDATE;
    IF v_old_publication IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM content_versions previous JOIN content_versions target ON target.version_id = p_version
        WHERE previous.version_id = v_old_publication AND previous.version_number >= target.version_number
      ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Publish a newer revision; restoration requires a new reviewed version'; END IF;
      UPDATE content_versions SET state = 'inactive' WHERE version_id = v_old_publication;
      INSERT INTO lifecycle_events (version_id, actor_id, from_state, to_state, reason)
        VALUES (v_old_publication, p_actor, 'published', 'inactive', 'Replaced atomically by a newly approved version');
    END IF;
    SET v_target = 'published';
    INSERT INTO record_publications (record_id, version_id, published_by)
      VALUES (v_record, p_version, p_actor)
      ON DUPLICATE KEY UPDATE version_id = p_version, published_by = p_actor, published_at = UTC_TIMESTAMP(6);
  ELSEIF p_action = 'retire' AND v_state IN ('approved','published') THEN
    DELETE FROM record_publications WHERE record_id = v_record AND version_id = p_version;
    SET v_target = 'inactive';
  ELSE
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid content state transition';
  END IF;

  UPDATE content_versions SET state = v_target WHERE version_id = p_version;
  INSERT INTO lifecycle_events (version_id, actor_id, from_state, to_state, reason)
    VALUES (p_version, p_actor, v_state, v_target, p_reason);
  COMMIT;
END$$

CREATE TRIGGER trg_version_insert BEFORE INSERT ON content_versions FOR EACH ROW
BEGIN
  IF NEW.state <> 'draft' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New versions must start as draft'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM admin_users au JOIN admin_user_roles ur ON ur.admin_id = au.admin_id
    WHERE au.admin_id = NEW.created_by AND au.active = TRUE AND ur.role_code = 'CURATOR'
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft creation requires an active curator'; END IF;
END$$

CREATE TRIGGER trg_version_update BEFORE UPDATE ON content_versions FOR EACH ROW
BEGIN
  IF NOT (NEW.version_id <=> OLD.version_id) OR NOT (NEW.record_id <=> OLD.record_id)
    OR NOT (NEW.record_kind <=> OLD.record_kind) OR NOT (NEW.version_number <=> OLD.version_number)
    OR NOT (NEW.created_by <=> OLD.created_by) OR NOT (NEW.created_at <=> OLD.created_at) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Version identity and authorship are immutable';
  END IF;
  IF OLD.state <> 'draft' AND (NOT (NEW.effective_from <=> OLD.effective_from)
    OR NOT (NEW.effective_to <=> OLD.effective_to) OR NOT (NEW.applicability_timezone <=> OLD.applicability_timezone)
    OR NOT (NEW.assumptions <=> OLD.assumptions)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Submitted version contents are immutable';
  END IF;
  IF NEW.state <> OLD.state AND NOT (
    (OLD.state = 'draft' AND NEW.state = 'pending_review')
    OR (OLD.state = 'pending_review' AND NEW.state IN ('approved','rejected'))
    OR (OLD.state = 'approved' AND NEW.state IN ('published','inactive'))
    OR (OLD.state = 'published' AND NEW.state = 'inactive')
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid content state transition'; END IF;
END$$

CREATE TRIGGER trg_version_delete BEFORE DELETE ON content_versions FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve version history; retire instead of deleting'; END$$

CREATE TRIGGER trg_source_update BEFORE UPDATE ON official_sources FOR EACH ROW
BEGIN
  IF NOT (NEW.source_url <=> OLD.source_url) OR NOT (NEW.source_id <=> OLD.source_id)
    OR NOT (NEW.collected_by <=> OLD.collected_by) OR NOT (NEW.authority_name <=> OLD.authority_name) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source identity is immutable; create a replacement source';
  END IF;
END$$

CREATE TRIGGER trg_source_insert BEFORE INSERT ON official_sources FOR EACH ROW
BEGIN
  IF NEW.source_status <> 'pending_review' OR NEW.approved_by IS NOT NULL OR NEW.approved_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New sources must start unapproved';
  END IF;
END$$

CREATE TRIGGER trg_factual_review_insert BEFORE INSERT ON factual_reviews FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM source_snapshots ss JOIN admin_users au ON au.admin_id = NEW.reviewer_id
    JOIN admin_user_roles ur ON ur.admin_id = au.admin_id AND ur.role_code = 'REVIEWER'
    WHERE ss.snapshot_id = NEW.snapshot_id AND au.active = TRUE
      AND ss.collected_by <> NEW.reviewer_id AND NEW.reviewed_at >= ss.collected_at
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Factual reviews require an independent active reviewer'; END IF;
END$$

-- Draft-child and append-only history guards follow below.

CREATE TRIGGER trg_administrative_events_update BEFORE UPDATE ON administrative_events FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve append-only administrative history'; END$$
CREATE TRIGGER trg_administrative_events_delete BEFORE DELETE ON administrative_events FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve append-only administrative history'; END$$
CREATE TRIGGER trg_fee_schedule_versions_insert BEFORE INSERT ON fee_schedule_versions FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_fee_schedule_versions_update BEFORE UPDATE ON fee_schedule_versions FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_fee_schedule_versions_delete BEFORE DELETE ON fee_schedule_versions FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_schedule_courses_insert BEFORE INSERT ON schedule_courses FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_schedule_courses_update BEFORE UPDATE ON schedule_courses FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_schedule_courses_delete BEFORE DELETE ON schedule_courses FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_fee_rules_insert BEFORE INSERT ON fee_rules FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_fee_rules_update BEFORE UPDATE ON fee_rules FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_fee_rules_delete BEFORE DELETE ON fee_rules FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_version_evidence_insert BEFORE INSERT ON version_evidence FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_version_evidence_update BEFORE UPDATE ON version_evidence FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_version_evidence_delete BEFORE DELETE ON version_evidence FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_scholarship_versions_insert BEFORE INSERT ON scholarship_versions FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_scholarship_versions_update BEFORE UPDATE ON scholarship_versions FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_scholarship_versions_delete BEFORE DELETE ON scholarship_versions FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_scholarship_offerings_insert BEFORE INSERT ON scholarship_offerings FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_scholarship_offerings_update BEFORE UPDATE ON scholarship_offerings FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_scholarship_offerings_delete BEFORE DELETE ON scholarship_offerings FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_scholarship_categories_insert BEFORE INSERT ON scholarship_categories FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_scholarship_categories_update BEFORE UPDATE ON scholarship_categories FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_scholarship_categories_delete BEFORE DELETE ON scholarship_categories FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_scholarship_intakes_insert BEFORE INSERT ON scholarship_intakes FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_scholarship_intakes_update BEFORE UPDATE ON scholarship_intakes FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_scholarship_intakes_delete BEFORE DELETE ON scholarship_intakes FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_eligibility_groups_insert BEFORE INSERT ON eligibility_groups FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_eligibility_groups_update BEFORE UPDATE ON eligibility_groups FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_eligibility_groups_delete BEFORE DELETE ON eligibility_groups FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_scholarship_benefits_insert BEFORE INSERT ON scholarship_benefits FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_scholarship_benefits_update BEFORE UPDATE ON scholarship_benefits FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_scholarship_benefits_delete BEFORE DELETE ON scholarship_benefits FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_scholarship_stack_sets_insert BEFORE INSERT ON scholarship_stack_sets FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.version_id);
END$$

CREATE TRIGGER trg_scholarship_stack_sets_update BEFORE UPDATE ON scholarship_stack_sets FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
  IF NOT (NEW.version_id <=> OLD.version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_scholarship_stack_sets_delete BEFORE DELETE ON scholarship_stack_sets FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.version_id);
END$$

CREATE TRIGGER trg_fee_rule_courses_insert BEFORE INSERT ON fee_rule_courses FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = NEW.rule_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_fee_rule_courses_update BEFORE UPDATE ON fee_rule_courses FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = OLD.rule_id;
  CALL sp_assert_draft(v_version);
  IF NOT (NEW.rule_id <=> OLD.rule_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_fee_rule_courses_delete BEFORE DELETE ON fee_rule_courses FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = OLD.rule_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_fee_rule_bases_insert BEFORE INSERT ON fee_rule_bases FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = NEW.rule_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_fee_rule_bases_update BEFORE UPDATE ON fee_rule_bases FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = OLD.rule_id;
  CALL sp_assert_draft(v_version);
  IF NOT (NEW.rule_id <=> OLD.rule_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_fee_rule_bases_delete BEFORE DELETE ON fee_rule_bases FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = OLD.rule_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_fee_exemption_rules_insert BEFORE INSERT ON fee_exemption_rules FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = NEW.rule_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_fee_exemption_rules_update BEFORE UPDATE ON fee_exemption_rules FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = OLD.rule_id;
  CALL sp_assert_draft(v_version);
  IF NOT (NEW.rule_id <=> OLD.rule_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_fee_exemption_rules_delete BEFORE DELETE ON fee_exemption_rules FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM fee_rules WHERE rule_id = OLD.rule_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_eligibility_conditions_insert BEFORE INSERT ON eligibility_conditions FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM eligibility_groups WHERE group_id = NEW.group_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_eligibility_conditions_update BEFORE UPDATE ON eligibility_conditions FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM eligibility_groups WHERE group_id = OLD.group_id;
  CALL sp_assert_draft(v_version);
  IF NOT (NEW.group_id <=> OLD.group_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_eligibility_conditions_delete BEFORE DELETE ON eligibility_conditions FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT version_id INTO v_version FROM eligibility_groups WHERE group_id = OLD.group_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_eligibility_values_insert BEFORE INSERT ON eligibility_values FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT eg.version_id INTO v_version FROM eligibility_conditions ec JOIN eligibility_groups eg ON eg.group_id = ec.group_id WHERE ec.condition_id = NEW.condition_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_eligibility_values_update BEFORE UPDATE ON eligibility_values FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT eg.version_id INTO v_version FROM eligibility_conditions ec JOIN eligibility_groups eg ON eg.group_id = ec.group_id WHERE ec.condition_id = OLD.condition_id;
  CALL sp_assert_draft(v_version);
  IF NOT (NEW.condition_id <=> OLD.condition_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_eligibility_values_delete BEFORE DELETE ON eligibility_values FOR EACH ROW
BEGIN
  DECLARE v_version BIGINT UNSIGNED DEFAULT NULL;
  SELECT eg.version_id INTO v_version FROM eligibility_conditions ec JOIN eligibility_groups eg ON eg.group_id = ec.group_id WHERE ec.condition_id = OLD.condition_id;
  CALL sp_assert_draft(v_version);
END$$

CREATE TRIGGER trg_scholarship_stack_members_insert BEFORE INSERT ON scholarship_stack_members FOR EACH ROW
BEGIN
  CALL sp_assert_draft(NEW.stack_version_id);
END$$

CREATE TRIGGER trg_scholarship_stack_members_update BEFORE UPDATE ON scholarship_stack_members FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.stack_version_id);
  IF NOT (NEW.stack_version_id <=> OLD.stack_version_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Draft child cannot be moved to another parent'; END IF;
END$$

CREATE TRIGGER trg_scholarship_stack_members_delete BEFORE DELETE ON scholarship_stack_members FOR EACH ROW
BEGIN
  CALL sp_assert_draft(OLD.stack_version_id);
END$$

CREATE TRIGGER trg_contributor_insert BEFORE INSERT ON version_contributors FOR EACH ROW
BEGIN CALL sp_assert_draft(NEW.version_id); END$$

CREATE TRIGGER trg_content_records_update BEFORE UPDATE ON content_records FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_content_records_delete BEFORE DELETE ON content_records FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_fee_scopes_update BEFORE UPDATE ON fee_scopes FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_fee_scopes_delete BEFORE DELETE ON fee_scopes FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_source_url_checks_update BEFORE UPDATE ON source_url_checks FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_source_url_checks_delete BEFORE DELETE ON source_url_checks FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_source_snapshots_update BEFORE UPDATE ON source_snapshots FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_source_snapshots_delete BEFORE DELETE ON source_snapshots FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_factual_reviews_update BEFORE UPDATE ON factual_reviews FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_factual_reviews_delete BEFORE DELETE ON factual_reviews FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_review_decisions_update BEFORE UPDATE ON review_decisions FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_review_decisions_delete BEFORE DELETE ON review_decisions FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_lifecycle_events_update BEFORE UPDATE ON lifecycle_events FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_lifecycle_events_delete BEFORE DELETE ON lifecycle_events FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_version_contributors_update BEFORE UPDATE ON version_contributors FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$

CREATE TRIGGER trg_version_contributors_delete BEFORE DELETE ON version_contributors FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Preserve identities and append-only governance history'; END$$


DELIMITER ;

INSERT INTO schema_migrations (migration_id) VALUES ('002_governance');
