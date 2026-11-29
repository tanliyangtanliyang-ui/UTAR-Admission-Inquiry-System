-- Phase 2D-B2-A. Run once with the authorized owner on the selected database.
-- DDL commits implicitly. Record migration history only after all objects exist.
-- The private store has no student views, publication states or grants.

CREATE TABLE official_observation_versions (
  observation_version_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  observation_key VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  observation_kind ENUM('programme_identity','academic_context','academic_policy','course_observation','indicative_fee','grouped_fee_range','financial_policy','award_observation','financial_assistance') NOT NULL,
  payload_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload_json JSON NOT NULL,
  evidence_set_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expected_evidence_count SMALLINT UNSIGNED NOT NULL,
  offering_id BIGINT UNSIGNED NULL,
  intake_id BIGINT UNSIGNED NULL,
  category_id BIGINT UNSIGNED NULL,
  effective_from DATE NULL,
  effective_to DATE NULL,
  observed_at DATETIME(6) NOT NULL,
  recorded_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  recording_actor_id BIGINT UNSIGNED NOT NULL,
  UNIQUE (observation_key, payload_sha256),
  CONSTRAINT ck_observation_payload CHECK (JSON_TYPE(payload_json) = 'OBJECT'),
  CONSTRAINT ck_observation_hashes CHECK (CHAR_LENGTH(payload_sha256) = 64 AND UNHEX(payload_sha256) IS NOT NULL AND LOWER(payload_sha256) = payload_sha256 AND CHAR_LENGTH(evidence_set_sha256) = 64 AND UNHEX(evidence_set_sha256) IS NOT NULL AND LOWER(evidence_set_sha256) = evidence_set_sha256),
  CONSTRAINT ck_observation_evidence_count CHECK (expected_evidence_count BETWEEN 1 AND 128),
  CONSTRAINT ck_observation_effective CHECK (effective_from IS NULL OR effective_to IS NULL OR effective_from <= effective_to),
  CONSTRAINT ck_observation_intake_scope CHECK (intake_id IS NULL OR offering_id IS NOT NULL),
  FOREIGN KEY (recording_actor_id) REFERENCES admin_users(admin_id),
  FOREIGN KEY (offering_id) REFERENCES programme_offerings(offering_id),
  FOREIGN KEY (offering_id, intake_id) REFERENCES offering_intakes(offering_id, intake_id),
  FOREIGN KEY (category_id) REFERENCES student_categories(category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE official_observation_evidence (
  observation_evidence_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  observation_version_id BIGINT UNSIGNED NOT NULL,
  evidence_position SMALLINT UNSIGNED NOT NULL,
  evidence_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_snapshot_id BIGINT UNSIGNED NULL,
  private_artifact_key VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NULL,
  evidence_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  field_paths JSON NOT NULL,
  source_locator VARCHAR(500) NOT NULL,
  UNIQUE (observation_version_id, evidence_key),
  UNIQUE (observation_version_id, evidence_position),
  CONSTRAINT ck_observation_evidence_form CHECK ((source_snapshot_id IS NULL) <> (private_artifact_key IS NULL)),
  CONSTRAINT ck_observation_evidence_hash CHECK (CHAR_LENGTH(evidence_key) = 64 AND UNHEX(evidence_key) IS NOT NULL AND LOWER(evidence_key) = evidence_key AND CHAR_LENGTH(evidence_sha256) = 64 AND UNHEX(evidence_sha256) IS NOT NULL AND LOWER(evidence_sha256) = evidence_sha256),
  CONSTRAINT ck_observation_evidence_position CHECK (evidence_position BETWEEN 1 AND 128),
  CONSTRAINT ck_observation_evidence_paths CHECK (JSON_TYPE(field_paths) = 'ARRAY' AND JSON_LENGTH(field_paths) > 0),
  CONSTRAINT ck_observation_evidence_locator CHECK (CHAR_LENGTH(TRIM(source_locator)) > 0),
  CONSTRAINT ck_observation_artifact_key CHECK (private_artifact_key IS NULL OR (private_artifact_key LIKE 'course-form:%' AND CHAR_LENGTH(private_artifact_key) > 12)),
  FOREIGN KEY (observation_version_id) REFERENCES official_observation_versions(observation_version_id),
  FOREIGN KEY (source_snapshot_id) REFERENCES source_snapshots(snapshot_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

DELIMITER $$
CREATE TRIGGER trg_observation_versions_insert BEFORE INSERT ON official_observation_versions FOR EACH ROW
BEGIN
  IF NOT EXISTS (SELECT 1 FROM admin_users a JOIN admin_user_roles r ON r.admin_id = a.admin_id
                 WHERE a.admin_id = NEW.recording_actor_id AND a.active = TRUE AND r.role_code = 'CURATOR') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An active curator must record the observation';
  END IF;
  SET NEW.recorded_at = UTC_TIMESTAMP(6);
  IF NEW.observed_at > NEW.recorded_at THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Observation time cannot follow recording time';
  END IF;
END$$

CREATE TRIGGER trg_observation_versions_update BEFORE UPDATE ON official_observation_versions FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Observation versions are append-only'; END$$

CREATE TRIGGER trg_observation_versions_delete BEFORE DELETE ON official_observation_versions FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Observation versions are append-only'; END$$

CREATE TRIGGER trg_observation_evidence_insert BEFORE INSERT ON official_observation_evidence FOR EACH ROW
BEGIN
  IF EXISTS (SELECT 1 FROM official_observation_versions v WHERE v.observation_version_id = NEW.observation_version_id
             AND NEW.evidence_position > v.expected_evidence_count) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Evidence position exceeds the sealed set';
  END IF;
  IF NEW.source_snapshot_id IS NOT NULL AND EXISTS (SELECT 1 FROM source_snapshots s WHERE s.snapshot_id = NEW.source_snapshot_id
                                                      AND s.content_sha256 <> NEW.evidence_sha256) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Public evidence hash disagrees with the retained source snapshot';
  END IF;
END$$

CREATE TRIGGER trg_observation_evidence_update BEFORE UPDATE ON official_observation_evidence FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Observation evidence is append-only'; END$$

CREATE TRIGGER trg_observation_evidence_delete BEFORE DELETE ON official_observation_evidence FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Observation evidence is append-only'; END$$
DELIMITER ;

INSERT INTO schema_migrations (migration_id) VALUES ('004_private_observation_store');
