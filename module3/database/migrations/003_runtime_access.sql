-- Targeted Phase 2B runtime corrections. No financial data or account grants.
-- Keep the original governance model; close discovery and partial-schedule gaps.

CREATE OR REPLACE VIEW v_student_fee_schedules AS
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
  AND (lp.effective_to IS NULL OR i.starts_on <= lp.effective_to)
  AND EXISTS (SELECT 1 FROM fee_rules r WHERE r.version_id = lp.version_id)
  AND NOT EXISTS (
    SELECT 1 FROM fee_rules r WHERE r.version_id = lp.version_id
      AND (i.starts_on < r.effective_from OR (r.effective_to IS NOT NULL AND i.starts_on > r.effective_to))
  );

CREATE VIEW v_student_programmes AS
SELECT sf.version_id, sf.offering_id, p.programme_id, p.programme_key, p.programme_name,
       p.study_level, po.study_mode, po.duration_semesters, po.duration_years, po.total_credits,
       ca.campus_id, ca.campus_code, ca.campus_name, i.intake_id, i.intake_code,
       i.intake_label, i.starts_on, sc.category_id, sc.category_code, sc.category_name,
       sf.currency_code
FROM v_student_fee_schedules sf
JOIN programme_offerings po ON po.offering_id = sf.offering_id
JOIN programmes p ON p.programme_id = po.programme_id
JOIN campuses ca ON ca.campus_id = po.campus_id
JOIN intakes i ON i.intake_id = sf.intake_id
JOIN student_categories sc ON sc.category_id = sf.category_id;

CREATE VIEW v_student_programme_identifiers AS
SELECT sp.version_id, pi.offering_id, pi.identifier_scheme, pi.identifier_value,
       pi.effective_from, pi.effective_to
FROM v_student_programmes sp
JOIN programme_identifiers pi ON pi.offering_id = sp.offering_id
WHERE sp.starts_on >= pi.effective_from AND (pi.effective_to IS NULL OR sp.starts_on <= pi.effective_to);

CREATE VIEW v_student_qualifications AS
SELECT DISTINCT qt.qualification_id, qt.qualification_code, qt.qualification_name
FROM v_student_eligibility_values ev
JOIN qualification_types qt ON qt.qualification_id = ev.qualification_id;

CREATE VIEW v_student_fee_categories AS
SELECT DISTINCT fc.fee_category_id, fc.category_code, fc.category_name, fc.category_kind
FROM fee_categories fc JOIN v_student_fee_rules r ON r.fee_category_id = fc.fee_category_id
UNION
SELECT DISTINCT fc.fee_category_id, fc.category_code, fc.category_name, fc.category_kind
FROM fee_categories fc JOIN v_student_scholarship_benefits sb ON sb.fee_category_id = fc.fee_category_id;

DELIMITER $$
-- Curator EXECUTE is limited to this wrapper; the action cannot be supplied by
-- its caller. General review/publication routines remain governance-only.
CREATE PROCEDURE sp_submit_content(IN p_version BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED, IN p_reason VARCHAR(1000))
SQL SECURITY DEFINER
BEGIN
  CALL sp_transition_content(p_version, p_actor, 'submit', p_reason);
END$$
DELIMITER ;

INSERT INTO schema_migrations (migration_id) VALUES ('003_runtime_access');
