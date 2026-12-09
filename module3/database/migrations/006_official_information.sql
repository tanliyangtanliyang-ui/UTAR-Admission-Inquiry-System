-- M3-5A-3. SOURCE ONLY; apply after 005 only with separate DBA authorization.
-- No data, approval, policy activation, grants or development database execution.
-- Reuses source snapshots/checks/factual reviews, admin roles and governance_policy.
-- Reader: SELECT only on v_student_information and v_student_information_sources.
-- Curator: draft detail/child columns plus submit wrapper; NO state/pointer/review DML.
-- Authenticated governance backend: EXECUTE sp_transition_information, not direct DML.
-- Server supplies p_actor; these routines do not authenticate a person.

CREATE TABLE information_records (
  record_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  record_key VARCHAR(120) NOT NULL UNIQUE,
  resource_kind ENUM('programme','indicative_fee','fee_group','scholarship_information','financial_assistance') NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE information_versions (
  version_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  record_id BIGINT UNSIGNED NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  state ENUM('draft','pending_review','approved','published','rejected','inactive') NOT NULL DEFAULT 'draft',
  publication_from DATE NOT NULL COMMENT 'Information visibility period; never implies an admission intake',
  publication_to DATE NULL,
  payload JSON NOT NULL COMMENT 'Reviewed public information-v1 representation; no private paths or executable rules',
  limitations JSON NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE (record_id, version_number),
  UNIQUE (record_id, version_id),
  CONSTRAINT ck_info_revision CHECK (version_number > 0),
  CONSTRAINT ck_info_period CHECK (publication_to IS NULL OR publication_to >= publication_from),
  CONSTRAINT ck_info_payload CHECK (JSON_TYPE(payload) = 'OBJECT' AND JSON_TYPE(limitations) = 'ARRAY' AND JSON_LENGTH(limitations) > 0),
  FOREIGN KEY (record_id) REFERENCES information_records(record_id),
  FOREIGN KEY (created_by) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE information_scopes (
  scope_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL,
  offering_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  study_variant VARCHAR(120) NOT NULL,
  intake_scope ENUM('confirmed','unknown','not_applicable') NOT NULL,
  intake_id BIGINT UNSIGNED NULL,
  CONSTRAINT ck_info_intake CHECK ((intake_scope = 'confirmed' AND intake_id IS NOT NULL) OR (intake_scope <> 'confirmed' AND intake_id IS NULL)),
  FOREIGN KEY (version_id) REFERENCES information_versions(version_id),
  FOREIGN KEY (offering_id) REFERENCES programme_offerings(offering_id),
  FOREIGN KEY (category_id) REFERENCES student_categories(category_id),
  FOREIGN KEY (intake_id) REFERENCES intakes(intake_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE information_contributors (
  version_id BIGINT UNSIGNED NOT NULL,
  admin_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (version_id, admin_id),
  FOREIGN KEY (version_id) REFERENCES information_versions(version_id),
  FOREIGN KEY (admin_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE information_evidence (
  version_id BIGINT UNSIGNED NOT NULL,
  snapshot_id BIGINT UNSIGNED NOT NULL,
  field_coverage VARCHAR(500) NOT NULL,
  PRIMARY KEY (version_id, snapshot_id),
  FOREIGN KEY (version_id) REFERENCES information_versions(version_id),
  FOREIGN KEY (snapshot_id) REFERENCES source_snapshots(snapshot_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE information_reviews (
  version_id BIGINT UNSIGNED PRIMARY KEY,
  reviewer_id BIGINT UNSIGNED NOT NULL,
  decision ENUM('approved','rejected') NOT NULL,
  decided_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  reason VARCHAR(1000) NOT NULL,
  FOREIGN KEY (version_id) REFERENCES information_versions(version_id),
  FOREIGN KEY (reviewer_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE information_publications (
  record_id BIGINT UNSIGNED PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL UNIQUE,
  published_by BIGINT UNSIGNED NOT NULL,
  published_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (record_id, version_id) REFERENCES information_versions(record_id, version_id),
  FOREIGN KEY (published_by) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE information_events (
  event_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  from_state VARCHAR(32) NOT NULL,
  to_state VARCHAR(32) NOT NULL,
  occurred_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  reason VARCHAR(1000) NOT NULL,
  FOREIGN KEY (version_id) REFERENCES information_versions(version_id),
  FOREIGN KEY (actor_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE VIEW v_verified_information_evidence AS
SELECT ve.version_id, ss.snapshot_id, os.source_id, os.source_url,
       ss.source_title, ss.content_sha256, ss.collected_at, ve.field_coverage,
       uc.checked_at AS last_url_check, fr.reviewed_at AS last_factual_review,
       fr.reviewer_id, fr.valid_until
FROM information_evidence ve
JOIN information_versions cv ON cv.version_id = ve.version_id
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
  AND NOT (fr.reviewer_id <=> ss.collected_by) AND NOT (fr.reviewer_id <=> ss.recorded_by)
  AND NOT (fr.reviewer_id <=> os.collected_by) AND NOT (fr.reviewer_id <=> os.recorded_by)
  AND NOT (os.approved_by <=> ss.collected_by) AND NOT (os.approved_by <=> ss.recorded_by)
  AND NOT EXISTS (SELECT 1 FROM source_url_checks actor_check WHERE actor_check.source_id = os.source_id
                  AND actor_check.recorded_by IN (os.approved_by,fr.reviewer_id))
  AND fr.reviewer_id <> cv.created_by
  AND NOT EXISTS (SELECT 1 FROM information_contributors vc WHERE vc.version_id = cv.version_id AND vc.admin_id = fr.reviewer_id)
  AND fr.reviewed_at <= UTC_TIMESTAMP(6)
  AND fr.reviewed_at >= ss.collected_at
  AND (ss.collection_method <> 'automated_http' OR fr.reviewed_at >= ss.recorded_at)
  AND (os.collection_method <> 'automated_http' OR fr.reviewed_at >= os.recorded_at)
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


CREATE VIEW v_student_information AS
SELECT ir.record_id, ir.record_key, ir.resource_kind, iv.version_id, iv.version_number,
       iv.payload, iv.limitations, iv.created_by, iv.publication_from, iv.publication_to,
       ip.published_at, rv.reviewer_id, rv.decided_at,
       p.programme_key, sc.category_code, scope.study_variant, scope.intake_scope, i.intake_code,
       COALESCE((SELECT JSON_ARRAYAGG(ic.admin_id) FROM information_contributors ic WHERE ic.version_id=iv.version_id), JSON_ARRAY()) AS contributor_ids
FROM information_publications ip
JOIN information_records ir ON ir.record_id=ip.record_id
JOIN information_versions iv ON iv.record_id=ip.record_id AND iv.version_id=ip.version_id
JOIN information_reviews rv ON rv.version_id=iv.version_id
JOIN information_scopes scope ON scope.version_id=iv.version_id
JOIN programme_offerings po ON po.offering_id=scope.offering_id
JOIN programmes p ON p.programme_id=po.programme_id
JOIN campuses ca ON ca.campus_id=po.campus_id
JOIN student_categories sc ON sc.category_id=scope.category_id
LEFT JOIN intakes i ON i.intake_id=scope.intake_id
LEFT JOIN offering_intakes oi ON oi.offering_id=scope.offering_id AND oi.intake_id=scope.intake_id
WHERE iv.state='published' AND rv.decision='approved'
  AND rv.decided_at <= UTC_TIMESTAMP(6) AND ip.published_at <= UTC_TIMESTAMP(6)
  AND rv.reviewer_id <> iv.created_by
  AND NOT EXISTS (SELECT 1 FROM information_contributors x WHERE x.version_id=iv.version_id AND x.admin_id=rv.reviewer_id)
  AND iv.publication_from <= DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', '+08:00'))
  AND (iv.publication_to IS NULL OR iv.publication_to >= DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', '+08:00')))
  AND po.active=TRUE AND p.active=TRUE AND ca.active=TRUE AND sc.active=TRUE
  AND (scope.intake_scope <> 'confirmed' OR (i.confirmed=TRUE AND oi.active=TRUE))
  AND EXISTS (SELECT 1 FROM information_evidence e WHERE e.version_id=iv.version_id)
  AND NOT EXISTS (SELECT 1 FROM information_evidence e WHERE e.version_id=iv.version_id
                  AND NOT EXISTS (SELECT 1 FROM v_verified_information_evidence good WHERE good.version_id=e.version_id AND good.snapshot_id=e.snapshot_id));

CREATE VIEW v_student_information_sources AS
SELECT DISTINCT good.*, gp.url_max_age_hours, gp.factual_max_age_days
FROM v_verified_information_evidence good JOIN governance_policy gp ON gp.policy_id=1
WHERE EXISTS (SELECT 1 FROM v_student_information visible WHERE visible.version_id=good.version_id);

DELIMITER $$
CREATE PROCEDURE sp_assert_information_draft(IN p_version BIGINT UNSIGNED)
SQL SECURITY DEFINER
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_versions WHERE version_id=p_version AND state='draft') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Submitted information is immutable; create a new version';
  END IF;
END$$

CREATE PROCEDURE sp_assert_information_ready(IN p_version BIGINT UNSIGNED)
SQL SECURITY DEFINER
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_scopes WHERE version_id=p_version)
     OR NOT EXISTS (SELECT 1 FROM information_evidence WHERE version_id=p_version)
     OR EXISTS (SELECT 1 FROM information_evidence e WHERE e.version_id=p_version AND
        NOT EXISTS (SELECT 1 FROM v_verified_information_evidence good WHERE good.version_id=e.version_id AND good.snapshot_id=e.snapshot_id))
     OR EXISTS (SELECT 1 FROM information_scopes s JOIN programme_offerings po ON po.offering_id=s.offering_id
       JOIN programmes p ON p.programme_id=po.programme_id JOIN campuses ca ON ca.campus_id=po.campus_id
       JOIN student_categories sc ON sc.category_id=s.category_id
       LEFT JOIN intakes i ON i.intake_id=s.intake_id
       LEFT JOIN offering_intakes oi ON oi.offering_id=s.offering_id AND oi.intake_id=s.intake_id
       WHERE s.version_id=p_version AND (po.active=FALSE OR p.active=FALSE OR ca.active=FALSE OR sc.active=FALSE
         OR (s.intake_scope='confirmed' AND (i.confirmed=FALSE OR oi.active IS NULL OR oi.active=FALSE)))) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Information needs reviewed scope and current independently verified evidence';
  END IF;
END$$

CREATE PROCEDURE sp_transition_information(IN p_version BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED, IN p_action VARCHAR(20), IN p_reason VARCHAR(1000))
SQL SECURITY DEFINER
BEGIN
  DECLARE v_record BIGINT UNSIGNED;
  DECLARE v_lock BIGINT UNSIGNED;
  DECLARE v_old BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_author BIGINT UNSIGNED;
  DECLARE v_state VARCHAR(32);
  DECLARE v_target VARCHAR(32);
  DECLARE v_role VARCHAR(32);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
  SET v_role=CASE p_action WHEN 'submit' THEN 'CURATOR' WHEN 'approve' THEN 'REVIEWER' WHEN 'reject' THEN 'REVIEWER' WHEN 'publish' THEN 'PUBLISHER' WHEN 'retire' THEN 'PUBLISHER' ELSE NULL END;
  IF v_role IS NULL OR p_reason IS NULL OR CHAR_LENGTH(TRIM(p_reason))=0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Valid lifecycle action and reason required';
  END IF;
  START TRANSACTION;
  IF NOT EXISTS (SELECT 1 FROM admin_users a JOIN admin_user_roles r ON r.admin_id=a.admin_id WHERE a.admin_id=p_actor AND a.active=TRUE AND r.role_code=v_role) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='An active authorized administrator is required';
  END IF;
  SELECT record_id INTO v_record FROM information_versions WHERE version_id=p_version;
  IF v_record IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Information version not found'; END IF;
  SELECT record_id INTO v_lock FROM information_records WHERE record_id=v_record FOR UPDATE;
  SELECT state,created_by INTO v_state,v_author FROM information_versions WHERE version_id=p_version FOR UPDATE;
  IF p_action='submit' AND v_state='draft' THEN
    IF NOT EXISTS (SELECT 1 FROM information_evidence WHERE version_id=p_version) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Submission requires linked evidence';
    END IF;
    SET v_target='pending_review';
  ELSEIF p_action IN ('approve','reject') AND v_state='pending_review' THEN
    IF p_actor=v_author OR EXISTS (SELECT 1 FROM information_contributors WHERE version_id=p_version AND admin_id=p_actor)
       OR EXISTS (SELECT 1 FROM information_evidence e JOIN source_snapshots ss ON ss.snapshot_id=e.snapshot_id
        JOIN official_sources os ON os.source_id=ss.source_id WHERE e.version_id=p_version
        AND ((p_actor <=> ss.collected_by) OR (p_actor <=> ss.recorded_by) OR (p_actor <=> os.collected_by) OR (p_actor <=> os.recorded_by)
         OR EXISTS (SELECT 1 FROM source_url_checks uc WHERE uc.source_id=os.source_id AND uc.recorded_by=p_actor))) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Review must be independent of information and source contributors';
    END IF;
    IF p_action='approve' THEN CALL sp_assert_information_ready(p_version); END IF;
    SET v_target=IF(p_action='approve','approved','rejected');
    INSERT INTO information_reviews (version_id,reviewer_id,decision,reason) VALUES (p_version,p_actor,v_target,p_reason);
  ELSEIF p_action='publish' AND v_state='approved' THEN
    CALL sp_assert_information_ready(p_version);
    IF NOT EXISTS (SELECT 1 FROM information_reviews WHERE version_id=p_version AND decision='approved')
       OR NOT EXISTS (SELECT 1 FROM information_versions WHERE version_id=p_version AND publication_from<=DATE(CONVERT_TZ(UTC_TIMESTAMP(6),'+00:00','+08:00')) AND (publication_to IS NULL OR publication_to>=DATE(CONVERT_TZ(UTC_TIMESTAMP(6),'+00:00','+08:00')))) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Independent approval and current information visibility period required';
    END IF;
    SELECT version_id INTO v_old FROM information_publications WHERE record_id=v_record FOR UPDATE;
    IF v_old IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM information_versions previous JOIN information_versions target ON target.version_id=p_version WHERE previous.version_id=v_old AND previous.version_number>=target.version_number) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Publish a newer reviewed revision';
      END IF;
      UPDATE information_versions SET state='inactive' WHERE version_id=v_old;
      INSERT INTO information_events (version_id,actor_id,from_state,to_state,reason) VALUES (v_old,p_actor,'published','inactive','Replaced by newer reviewed information');
    END IF;
    INSERT INTO information_publications (record_id,version_id,published_by) VALUES (v_record,p_version,p_actor)
      ON DUPLICATE KEY UPDATE version_id=p_version,published_by=p_actor,published_at=UTC_TIMESTAMP(6);
    SET v_target='published';
  ELSEIF p_action='retire' AND v_state IN ('approved','published') THEN
    DELETE FROM information_publications WHERE record_id=v_record AND version_id=p_version;
    SET v_target='inactive';
  ELSE SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Invalid information lifecycle transition';
  END IF;
  UPDATE information_versions SET state=v_target WHERE version_id=p_version;
  INSERT INTO information_events (version_id,actor_id,from_state,to_state,reason) VALUES (p_version,p_actor,v_state,v_target,p_reason);
  COMMIT;
END$$

CREATE PROCEDURE sp_submit_information(IN p_version BIGINT UNSIGNED, IN p_actor BIGINT UNSIGNED, IN p_reason VARCHAR(1000))
SQL SECURITY DEFINER
BEGIN CALL sp_transition_information(p_version,p_actor,'submit',p_reason); END$$

CREATE TRIGGER trg_info_version_insert BEFORE INSERT ON information_versions FOR EACH ROW
BEGIN
  IF NEW.state <> 'draft' OR NOT EXISTS (SELECT 1 FROM admin_users a JOIN admin_user_roles r ON r.admin_id=a.admin_id WHERE a.admin_id=NEW.created_by AND a.active=TRUE AND r.role_code='CURATOR') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='New information must be a curator draft';
  END IF;
END$$
CREATE TRIGGER trg_info_version_update BEFORE UPDATE ON information_versions FOR EACH ROW
BEGIN
  IF NOT (NEW.version_id <=> OLD.version_id) OR NOT (NEW.record_id <=> OLD.record_id) OR NOT (NEW.version_number <=> OLD.version_number) OR NOT (NEW.created_by <=> OLD.created_by) OR NOT (NEW.created_at <=> OLD.created_at) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Information identity and authorship are immutable';
  END IF;
  IF OLD.state <> 'draft' AND (NOT (NEW.payload <=> OLD.payload) OR NOT (NEW.limitations <=> OLD.limitations) OR NOT (NEW.publication_from <=> OLD.publication_from) OR NOT (NEW.publication_to <=> OLD.publication_to)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Submitted information is immutable';
  END IF;
  IF NEW.state<>OLD.state AND NOT ((OLD.state='draft' AND NEW.state='pending_review') OR (OLD.state='pending_review' AND NEW.state IN ('approved','rejected')) OR (OLD.state='approved' AND NEW.state IN ('published','inactive')) OR (OLD.state='published' AND NEW.state='inactive')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Invalid information state transition';
  END IF;
END$$
CREATE TRIGGER trg_information_scopes_insert BEFORE INSERT ON information_scopes FOR EACH ROW
BEGIN CALL sp_assert_information_draft(NEW.version_id); END$$
CREATE TRIGGER trg_information_scopes_update BEFORE UPDATE ON information_scopes FOR EACH ROW
BEGIN CALL sp_assert_information_draft(OLD.version_id); CALL sp_assert_information_draft(NEW.version_id); END$$
CREATE TRIGGER trg_information_scopes_delete BEFORE DELETE ON information_scopes FOR EACH ROW
BEGIN CALL sp_assert_information_draft(OLD.version_id); END$$
CREATE TRIGGER trg_information_evidence_insert BEFORE INSERT ON information_evidence FOR EACH ROW
BEGIN CALL sp_assert_information_draft(NEW.version_id); END$$
CREATE TRIGGER trg_information_evidence_update BEFORE UPDATE ON information_evidence FOR EACH ROW
BEGIN CALL sp_assert_information_draft(OLD.version_id); CALL sp_assert_information_draft(NEW.version_id); END$$
CREATE TRIGGER trg_information_evidence_delete BEFORE DELETE ON information_evidence FOR EACH ROW
BEGIN CALL sp_assert_information_draft(OLD.version_id); END$$
CREATE TRIGGER trg_info_review_insert BEFORE INSERT ON information_reviews FOR EACH ROW
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_versions v JOIN admin_users a ON a.admin_id=NEW.reviewer_id
       JOIN admin_user_roles r ON r.admin_id=a.admin_id WHERE v.version_id=NEW.version_id AND v.state='pending_review'
       AND v.created_by<>NEW.reviewer_id AND a.active=TRUE AND r.role_code='REVIEWER')
     OR EXISTS (SELECT 1 FROM information_contributors c WHERE c.version_id=NEW.version_id AND c.admin_id=NEW.reviewer_id)
     OR EXISTS (SELECT 1 FROM information_evidence e JOIN source_snapshots ss ON ss.snapshot_id=e.snapshot_id
       JOIN official_sources os ON os.source_id=ss.source_id WHERE e.version_id=NEW.version_id
       AND ((NEW.reviewer_id <=> ss.collected_by) OR (NEW.reviewer_id <=> ss.recorded_by)
         OR (NEW.reviewer_id <=> os.collected_by) OR (NEW.reviewer_id <=> os.recorded_by)
         OR EXISTS (SELECT 1 FROM source_url_checks uc WHERE uc.source_id=os.source_id AND uc.recorded_by=NEW.reviewer_id))) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Information review requires an independent active reviewer';
  END IF;
END$$
CREATE TRIGGER trg_info_contributor_insert BEFORE INSERT ON information_contributors FOR EACH ROW
BEGIN CALL sp_assert_information_draft(NEW.version_id); END$$
CREATE TRIGGER trg_information_records_update BEFORE UPDATE ON information_records FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_records_delete BEFORE DELETE ON information_records FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_versions_delete BEFORE DELETE ON information_versions FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_contributors_update BEFORE UPDATE ON information_contributors FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_contributors_delete BEFORE DELETE ON information_contributors FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_reviews_update BEFORE UPDATE ON information_reviews FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_reviews_delete BEFORE DELETE ON information_reviews FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_events_update BEFORE UPDATE ON information_events FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
CREATE TRIGGER trg_information_events_delete BEFORE DELETE ON information_events FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preserve information history'; END$$
DELIMITER ;

INSERT INTO schema_migrations (migration_id) VALUES ('006_official_information');
