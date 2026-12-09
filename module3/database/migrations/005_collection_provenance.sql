-- Preserve legacy human attribution; NULL recording fields on legacy rows mean unknown.
-- New captures keep method, historical collector, current recorder and immutable provenance separate.
-- Run only on a verified Module 3 database after migration 004. DDL commits implicitly.

ALTER TABLE official_sources
  DROP CHECK ck_source_approval,
  MODIFY collected_by BIGINT UNSIGNED NULL,
  ADD COLUMN collection_method ENUM('human','automated_http') NOT NULL DEFAULT 'human',
  ADD COLUMN recorded_by BIGINT UNSIGNED NULL,
  ADD COLUMN recorded_at DATETIME(6) NULL,
  ADD COLUMN provenance_ref VARCHAR(180) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD FOREIGN KEY (recorded_by) REFERENCES admin_users(admin_id),
  ADD CONSTRAINT ck_source_provenance CHECK (
    (collection_method = 'human' AND collected_by IS NOT NULL AND
     ((recorded_by IS NULL AND recorded_at IS NULL AND provenance_ref IS NULL) OR
      (recorded_by IS NOT NULL AND recorded_at IS NOT NULL AND provenance_ref IS NOT NULL))) OR
    (collection_method = 'automated_http' AND collected_by IS NULL AND recorded_by IS NOT NULL AND recorded_at IS NOT NULL AND provenance_ref IS NOT NULL)
  ),
  ADD CONSTRAINT ck_source_approval CHECK (source_status <> 'approved' OR (
    approved_by IS NOT NULL AND approved_at IS NOT NULL AND
    NOT (approved_by <=> collected_by) AND NOT (approved_by <=> recorded_by)
  ));

ALTER TABLE source_snapshots
  MODIFY collected_by BIGINT UNSIGNED NULL,
  ADD COLUMN collection_method ENUM('human','automated_http') NOT NULL DEFAULT 'human',
  ADD COLUMN recorded_by BIGINT UNSIGNED NULL,
  ADD COLUMN recorded_at DATETIME(6) NULL,
  ADD COLUMN provenance_ref VARCHAR(180) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD FOREIGN KEY (recorded_by) REFERENCES admin_users(admin_id),
  ADD UNIQUE KEY uq_snapshot_capture_time (source_id, collected_at),
  ADD CONSTRAINT ck_snapshot_provenance CHECK (
    (collection_method = 'human' AND collected_by IS NOT NULL AND
     ((recorded_by IS NULL AND recorded_at IS NULL AND provenance_ref IS NULL) OR
      (recorded_by IS NOT NULL AND recorded_at IS NOT NULL AND provenance_ref IS NOT NULL))) OR
    (collection_method = 'automated_http' AND collected_by IS NULL AND recorded_by IS NOT NULL AND recorded_at IS NOT NULL AND provenance_ref IS NOT NULL)
  );

ALTER TABLE source_url_checks
  ADD COLUMN check_method ENUM('unspecified','automated_http') NOT NULL DEFAULT 'unspecified',
  ADD COLUMN recorded_by BIGINT UNSIGNED NULL,
  ADD COLUMN recorded_at DATETIME(6) NULL,
  ADD COLUMN provenance_ref VARCHAR(180) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD FOREIGN KEY (recorded_by) REFERENCES admin_users(admin_id),
  ADD UNIQUE KEY uq_url_check_time (source_id, checked_at),
  ADD CONSTRAINT ck_url_check_provenance CHECK (
    (check_method = 'unspecified' AND recorded_by IS NULL AND recorded_at IS NULL AND provenance_ref IS NULL) OR
    (check_method = 'automated_http' AND recorded_by IS NOT NULL AND recorded_at IS NOT NULL AND provenance_ref IS NOT NULL)
  );

DELIMITER $$
CREATE TRIGGER trg_source_provenance_insert BEFORE INSERT ON official_sources FOR EACH ROW FOLLOWS trg_source_insert
BEGIN
  IF NEW.recorded_at IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Recording time is database assigned'; END IF;
  IF NEW.collection_method = 'human' THEN
    IF NOT EXISTS (SELECT 1 FROM admin_users WHERE admin_id = NEW.collected_by AND active = TRUE) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Human collection requires an active historical collector';
    END IF;
    -- Legacy input shape asserts a human curator recording their own collection.
    SET NEW.recorded_by = COALESCE(NEW.recorded_by, NEW.collected_by);
    IF NEW.provenance_ref IS NULL AND NEW.recorded_by = NEW.collected_by THEN
      SET NEW.provenance_ref = CONCAT('human-self-recorded:source:', SHA2(NEW.source_url,256));
    END IF;
    IF NEW.provenance_ref IS NULL OR CHAR_LENGTH(TRIM(NEW.provenance_ref)) = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Human capture recorded by another curator needs a provenance reference';
    END IF;
  ELSEIF NEW.collected_by IS NOT NULL OR NEW.provenance_ref IS NULL OR
      NOT REGEXP_LIKE(NEW.provenance_ref, '^sha256:[a-f0-9]{64}:source:[a-f0-9]{64}$', 'c') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Automated source requires documented provenance and no human collector';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM admin_users a JOIN admin_user_roles r ON r.admin_id = a.admin_id
                 WHERE a.admin_id = NEW.recorded_by AND a.active = TRUE AND r.role_code = 'CURATOR') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source recording requires an active curator';
  END IF;
  SET NEW.recorded_at = UTC_TIMESTAMP(6);
END$$

CREATE TRIGGER trg_snapshot_provenance_insert BEFORE INSERT ON source_snapshots FOR EACH ROW
BEGIN
  IF NEW.recorded_at IS NOT NULL OR NEW.collected_at > UTC_TIMESTAMP(6) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Recording time is database assigned and collection cannot be in the future';
  END IF;
  IF NEW.collection_method = 'human' THEN
    IF NOT EXISTS (SELECT 1 FROM admin_users WHERE admin_id = NEW.collected_by AND active = TRUE) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Human collection requires an active historical collector';
    END IF;
    SET NEW.recorded_by = COALESCE(NEW.recorded_by, NEW.collected_by);
    IF NEW.provenance_ref IS NULL AND NEW.recorded_by = NEW.collected_by THEN
      SET NEW.provenance_ref = CONCAT('human-self-recorded:snapshot:', NEW.content_sha256);
    END IF;
    IF NEW.provenance_ref IS NULL OR CHAR_LENGTH(TRIM(NEW.provenance_ref)) = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Human capture recorded by another curator needs a provenance reference';
    END IF;
  ELSEIF NEW.collected_by IS NOT NULL OR NEW.provenance_ref IS NULL OR
      NOT REGEXP_LIKE(NEW.provenance_ref, '^sha256:[a-f0-9]{64}:snapshot:[a-f0-9]{64}$', 'c') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Automated snapshot requires documented provenance and no human collector';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM admin_users a JOIN admin_user_roles r ON r.admin_id = a.admin_id
                 WHERE a.admin_id = NEW.recorded_by AND a.active = TRUE AND r.role_code = 'CURATOR') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Snapshot recording requires an active curator';
  END IF;
  SET NEW.recorded_at = UTC_TIMESTAMP(6);
END$$

CREATE TRIGGER trg_url_check_provenance_insert BEFORE INSERT ON source_url_checks FOR EACH ROW
BEGIN
  IF NEW.check_method = 'automated_http' THEN
    IF NEW.recorded_at IS NOT NULL OR NEW.checked_at > UTC_TIMESTAMP(6) OR NEW.provenance_ref IS NULL OR
        NOT REGEXP_LIKE(NEW.provenance_ref, '^sha256:[a-f0-9]{64}:check:[a-f0-9]{64}$', 'c') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Automated URL check requires valid historical provenance and a database recording time';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM admin_users a JOIN admin_user_roles r ON r.admin_id = a.admin_id
                   WHERE a.admin_id = NEW.recorded_by AND a.active = TRUE AND r.role_code = 'CURATOR') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'URL check recording requires an active curator';
    END IF;
    SET NEW.recorded_at = UTC_TIMESTAMP(6);
  END IF;
END$$

CREATE TRIGGER trg_source_provenance_update BEFORE UPDATE ON official_sources FOR EACH ROW FOLLOWS trg_source_update
BEGIN
  IF NOT (NEW.collection_method <=> OLD.collection_method) OR NOT (NEW.recorded_by <=> OLD.recorded_by)
      OR NOT (NEW.recorded_at <=> OLD.recorded_at) OR NOT (NEW.provenance_ref <=> OLD.provenance_ref) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source recording provenance is immutable';
  END IF;
  -- Enforce independently at the mutation boundary without replacing the existing procedure or its grant.
  IF NEW.source_status = 'approved' AND (OLD.source_status <> 'approved' OR NOT (NEW.approved_by <=> OLD.approved_by) OR NOT (NEW.approved_at <=> OLD.approved_at)) THEN
    IF NEW.approved_by IS NULL OR (NEW.approved_by <=> NEW.collected_by) OR (NEW.approved_by <=> NEW.recorded_by)
       OR NOT EXISTS (SELECT 1 FROM admin_users a JOIN admin_user_roles r ON r.admin_id = a.admin_id
                      WHERE a.admin_id = NEW.approved_by AND a.active = TRUE AND r.role_code = 'PUBLISHER')
       OR EXISTS (SELECT 1 FROM source_snapshots ss WHERE ss.source_id = NEW.source_id AND
                  ((NEW.approved_by <=> ss.collected_by) OR (NEW.approved_by <=> ss.recorded_by)))
       OR EXISTS (SELECT 1 FROM source_url_checks uc WHERE uc.source_id = NEW.source_id AND NEW.approved_by = uc.recorded_by) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Source provenance needs independent approval';
    END IF;
  END IF;
END$$

DROP TRIGGER trg_factual_review_insert$$
CREATE TRIGGER trg_factual_review_insert BEFORE INSERT ON factual_reviews FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM source_snapshots ss JOIN official_sources os ON os.source_id = ss.source_id
    JOIN admin_users au ON au.admin_id = NEW.reviewer_id
    JOIN admin_user_roles ur ON ur.admin_id = au.admin_id AND ur.role_code = 'REVIEWER'
    WHERE ss.snapshot_id = NEW.snapshot_id AND au.active = TRUE
      AND NOT (NEW.reviewer_id <=> ss.collected_by) AND NOT (NEW.reviewer_id <=> ss.recorded_by)
      AND NOT (NEW.reviewer_id <=> os.collected_by) AND NOT (NEW.reviewer_id <=> os.recorded_by)
      AND NEW.reviewed_at >= ss.collected_at
      AND (ss.collection_method <> 'automated_http' OR NEW.reviewed_at >= ss.recorded_at)
      AND (os.collection_method <> 'automated_http' OR NEW.reviewed_at >= os.recorded_at)
      AND NOT EXISTS (SELECT 1 FROM source_url_checks uc WHERE uc.source_id = os.source_id AND uc.recorded_by = NEW.reviewer_id)
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Factual reviews require an independent active reviewer'; END IF;
END$$

CREATE TRIGGER trg_review_decision_provenance_insert BEFORE INSERT ON review_decisions FOR EACH ROW
BEGIN
  IF EXISTS (
    SELECT 1 FROM version_evidence ve JOIN source_snapshots ss ON ss.snapshot_id = ve.snapshot_id
    JOIN official_sources os ON os.source_id = ss.source_id WHERE ve.version_id = NEW.version_id
      AND ((NEW.reviewer_id <=> ss.collected_by) OR (NEW.reviewer_id <=> ss.recorded_by)
           OR (NEW.reviewer_id <=> os.collected_by) OR (NEW.reviewer_id <=> os.recorded_by)
           OR EXISTS (SELECT 1 FROM source_url_checks uc WHERE uc.source_id = os.source_id AND uc.recorded_by = NEW.reviewer_id))
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A source collector or recorder cannot review linked content'; END IF;
END$$
DELIMITER ;

CREATE OR REPLACE VIEW v_verified_evidence AS
SELECT ve.version_id, ss.snapshot_id, os.source_id, os.source_url,
       ss.source_title, ss.content_sha256, ss.collected_at, ve.field_coverage,
       uc.checked_at AS last_url_check, fr.reviewed_at AS last_factual_review,
       fr.reviewer_id, fr.valid_until
FROM version_evidence ve
JOIN content_versions cv ON cv.version_id = ve.version_id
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
  AND NOT EXISTS (SELECT 1 FROM version_contributors vc WHERE vc.version_id = cv.version_id AND vc.admin_id = fr.reviewer_id)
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

INSERT INTO schema_migrations (migration_id) VALUES ('005_collection_provenance');
