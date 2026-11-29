-- Phase 2A DESIGN ONLY. Target: MySQL 8.4 / InnoDB / utf8mb4.
-- Execute once, in order, ONLY against the empty database selected in Phase 2B.
-- No CREATE DATABASE, USE, accounts, credentials or financial seed records.
-- DDL implicitly commits: do not present this migration as transactionally reversible.
-- All operational DATETIME values are UTC; applicability intervals are inclusive DATEs.
-- Run the client/session with time_zone = '+00:00' in Phase 2B.

CREATE TABLE schema_migrations (
  migration_id VARCHAR(80) PRIMARY KEY,
  applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE admin_users (
  admin_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  auth_subject VARCHAR(191) NOT NULL UNIQUE COMMENT 'Identifier from the future authenticated admin service; no password stored here',
  display_name VARCHAR(160) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE admin_roles (
  role_code VARCHAR(32) PRIMARY KEY,
  description VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE admin_user_roles (
  admin_id BIGINT UNSIGNED NOT NULL,
  role_code VARCHAR(32) NOT NULL,
  PRIMARY KEY (admin_id, role_code),
  FOREIGN KEY (admin_id) REFERENCES admin_users(admin_id),
  FOREIGN KEY (role_code) REFERENCES admin_roles(role_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE governance_policy (
  policy_id TINYINT UNSIGNED PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  url_max_age_hours INT UNSIGNED NULL,
  factual_max_age_days INT UNSIGNED NULL,
  approved_by BIGINT UNSIGNED NULL,
  approved_at DATETIME(6) NULL,
  CONSTRAINT ck_policy_singleton CHECK (policy_id = 1),
  CONSTRAINT ck_policy_ages CHECK ((url_max_age_hours IS NULL OR url_max_age_hours > 0) AND (factual_max_age_days IS NULL OR factual_max_age_days > 0)),
  CONSTRAINT ck_policy_activation CHECK (enabled = FALSE OR (url_max_age_hours IS NOT NULL AND factual_max_age_days IS NOT NULL AND approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  FOREIGN KEY (approved_by) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE campuses (
  campus_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campus_code VARCHAR(40) NOT NULL UNIQUE,
  campus_name VARCHAR(160) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE programmes (
  programme_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  programme_key VARCHAR(80) NOT NULL UNIQUE COMMENT 'Controlled internal identifier, not a guessed official programme code',
  programme_name VARCHAR(255) NOT NULL,
  study_level VARCHAR(60) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE programme_offerings (
  offering_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  programme_id BIGINT UNSIGNED NOT NULL,
  campus_id BIGINT UNSIGNED NOT NULL,
  study_mode VARCHAR(40) NOT NULL,
  duration_semesters SMALLINT UNSIGNED NULL,
  duration_years DECIMAL(4,2) NULL,
  total_credits DECIMAL(6,2) NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (programme_id, campus_id, study_mode),
  CONSTRAINT ck_offering_duration CHECK ((duration_semesters IS NULL OR duration_semesters > 0) AND (duration_years IS NULL OR duration_years > 0)),
  CONSTRAINT ck_offering_credits CHECK (total_credits IS NULL OR total_credits > 0),
  FOREIGN KEY (programme_id) REFERENCES programmes(programme_id),
  FOREIGN KEY (campus_id) REFERENCES campuses(campus_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE programme_identifiers (
  identifier_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  offering_id BIGINT UNSIGNED NOT NULL,
  identifier_scheme VARCHAR(40) NOT NULL COMMENT 'Examples: official programme code, MQA reference, user alias',
  identifier_value VARCHAR(120) NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  UNIQUE (offering_id, identifier_scheme, identifier_value, effective_from),
  INDEX ix_identifier_lookup (identifier_scheme, identifier_value, effective_from, effective_to),
  CONSTRAINT ck_identifier_period CHECK (effective_to IS NULL OR effective_to >= effective_from),
  FOREIGN KEY (offering_id) REFERENCES programme_offerings(offering_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE intakes (
  intake_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  intake_code VARCHAR(60) NOT NULL UNIQUE,
  intake_label VARCHAR(160) NOT NULL,
  starts_on DATE NOT NULL,
  confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  INDEX ix_intake_start (starts_on, confirmed)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE offering_intakes (
  offering_id BIGINT UNSIGNED NOT NULL,
  intake_id BIGINT UNSIGNED NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (offering_id, intake_id),
  FOREIGN KEY (offering_id) REFERENCES programme_offerings(offering_id),
  FOREIGN KEY (intake_id) REFERENCES intakes(intake_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE student_categories (
  category_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_code VARCHAR(60) NOT NULL UNIQUE,
  category_name VARCHAR(160) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE currencies (
  currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  minor_units TINYINT UNSIGNED NOT NULL,
  CONSTRAINT ck_currency_units CHECK (minor_units <= 4)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE courses (
  course_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  course_code VARCHAR(60) NOT NULL UNIQUE,
  course_name VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE qualification_types (
  qualification_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  qualification_code VARCHAR(60) NOT NULL UNIQUE,
  qualification_name VARCHAR(160) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE official_sources (
  source_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_url VARCHAR(2048) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE COMMENT 'Canonical, percent-encoded official URL; replace URL with a new source identity',
  authority_name VARCHAR(255) NOT NULL,
  source_status ENUM('pending_review','approved','inactive') NOT NULL DEFAULT 'pending_review',
  collected_by BIGINT UNSIGNED NOT NULL,
  approved_by BIGINT UNSIGNED NULL,
  approved_at DATETIME(6) NULL,
  CONSTRAINT ck_source_approval CHECK (source_status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND approved_by <> collected_by)),
  FOREIGN KEY (collected_by) REFERENCES admin_users(admin_id),
  FOREIGN KEY (approved_by) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE source_url_checks (
  check_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_id BIGINT UNSIGNED NOT NULL,
  checked_at DATETIME(6) NOT NULL,
  http_status SMALLINT UNSIGNED NULL,
  `accessible` BOOLEAN NOT NULL,
  final_url VARCHAR(2048) CHARACTER SET ascii COLLATE ascii_bin NULL,
  outcome_note VARCHAR(500) NOT NULL,
  INDEX ix_url_check_latest (source_id, checked_at, check_id),
  CONSTRAINT ck_http_status CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
  CONSTRAINT ck_accessible_status CHECK (`accessible` = FALSE OR (http_status IS NOT NULL AND http_status BETWEEN 200 AND 399)),
  FOREIGN KEY (source_id) REFERENCES official_sources(source_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE source_snapshots (
  snapshot_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source_id BIGINT UNSIGNED NOT NULL,
  source_title VARCHAR(255) NOT NULL,
  content_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  collected_at DATETIME(6) NOT NULL,
  collected_by BIGINT UNSIGNED NOT NULL,
  published_on DATE NULL,
  effective_from DATE NULL,
  effective_to DATE NULL,
  evidence_locator VARCHAR(500) NOT NULL COMMENT 'Document/page/section locator; no student documents',
  UNIQUE (source_id, collected_at, content_sha256),
  INDEX ix_snapshot_latest (source_id, collected_at, snapshot_id),
  CONSTRAINT ck_snapshot_period CHECK (effective_from IS NULL OR effective_to IS NULL OR effective_to >= effective_from),
  FOREIGN KEY (source_id) REFERENCES official_sources(source_id),
  FOREIGN KEY (collected_by) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE factual_reviews (
  factual_review_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  snapshot_id BIGINT UNSIGNED NOT NULL,
  reviewer_id BIGINT UNSIGNED NOT NULL,
  reviewed_at DATETIME(6) NOT NULL,
  review_outcome ENUM('verified','uncertain','rejected') NOT NULL,
  valid_until DATETIME(6) NOT NULL,
  review_note VARCHAR(1000) NOT NULL,
  INDEX ix_factual_review_latest (snapshot_id, reviewed_at, factual_review_id),
  CONSTRAINT ck_factual_validity CHECK (valid_until >= reviewed_at),
  FOREIGN KEY (snapshot_id) REFERENCES source_snapshots(snapshot_id),
  FOREIGN KEY (reviewer_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE content_records (
  record_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  record_kind ENUM('fee_schedule','scholarship','stacking_set') NOT NULL,
  record_key VARCHAR(120) NOT NULL UNIQUE,
  UNIQUE (record_id, record_kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE content_versions (
  version_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  record_id BIGINT UNSIGNED NOT NULL,
  record_kind ENUM('fee_schedule','scholarship','stacking_set') NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  state ENUM('draft','pending_review','approved','published','rejected','inactive') NOT NULL DEFAULT 'draft',
  effective_from DATE NOT NULL COMMENT 'Fee: intake applicability. Scholarship/stacking set: award applicability',
  effective_to DATE NULL,
  applicability_timezone VARCHAR(64) NULL COMMENT 'Required for award/stacking calendar dates; use a reviewed IANA timezone',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  assumptions TEXT NOT NULL,
  UNIQUE (record_id, version_number),
  UNIQUE (version_id, record_kind),
  UNIQUE (record_id, version_id),
  INDEX ix_version_applicability (record_id, state, effective_from, effective_to),
  CONSTRAINT ck_version_number CHECK (version_number > 0),
  CONSTRAINT ck_version_period CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT ck_version_timezone CHECK (record_kind = 'fee_schedule' OR applicability_timezone IS NOT NULL),
  FOREIGN KEY (record_id, record_kind) REFERENCES content_records(record_id, record_kind),
  FOREIGN KEY (created_by) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE version_contributors (
  version_id BIGINT UNSIGNED NOT NULL,
  admin_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (version_id, admin_id),
  FOREIGN KEY (version_id) REFERENCES content_versions(version_id),
  FOREIGN KEY (admin_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE version_evidence (
  version_id BIGINT UNSIGNED NOT NULL,
  snapshot_id BIGINT UNSIGNED NOT NULL,
  field_coverage VARCHAR(500) NOT NULL COMMENT 'Which amounts, deadlines or rules this evidence supports',
  PRIMARY KEY (version_id, snapshot_id),
  FOREIGN KEY (version_id) REFERENCES content_versions(version_id),
  FOREIGN KEY (snapshot_id) REFERENCES source_snapshots(snapshot_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE review_decisions (
  decision_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL UNIQUE COMMENT 'One terminal review decision per submitted immutable version',
  reviewer_id BIGINT UNSIGNED NOT NULL,
  decision ENUM('approved','rejected') NOT NULL,
  decided_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  reason VARCHAR(1000) NOT NULL,
  FOREIGN KEY (version_id) REFERENCES content_versions(version_id),
  FOREIGN KEY (reviewer_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE lifecycle_events (
  event_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  from_state VARCHAR(32) NOT NULL,
  to_state VARCHAR(32) NOT NULL,
  occurred_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  reason VARCHAR(1000) NOT NULL,
  INDEX ix_audit_version (version_id, occurred_at, event_id),
  FOREIGN KEY (version_id) REFERENCES content_versions(version_id),
  FOREIGN KEY (actor_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE record_publications (
  record_id BIGINT UNSIGNED PRIMARY KEY COMMENT 'Exactly one current version per record; replacement is atomic',
  version_id BIGINT UNSIGNED NOT NULL UNIQUE,
  published_by BIGINT UNSIGNED NOT NULL,
  published_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (record_id, version_id) REFERENCES content_versions(record_id, version_id),
  FOREIGN KEY (published_by) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE administrative_events (
  administrative_event_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  subject_kind ENUM('source','governance_policy') NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  occurred_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  reason VARCHAR(1000) NOT NULL,
  old_values JSON NULL COMMENT 'Governance metadata only; never credentials or student information',
  new_values JSON NOT NULL,
  INDEX ix_admin_audit_subject (subject_kind, subject_id, occurred_at),
  FOREIGN KEY (actor_id) REFERENCES admin_users(admin_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fee_scopes (
  record_id BIGINT UNSIGNED PRIMARY KEY,
  record_kind ENUM('fee_schedule','scholarship','stacking_set') NOT NULL DEFAULT 'fee_schedule',
  offering_id BIGINT UNSIGNED NOT NULL,
  intake_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  UNIQUE (offering_id, intake_id, category_id, currency_code),
  INDEX ix_fee_category_intake (category_id, intake_id, offering_id),
  CONSTRAINT ck_fee_scope_kind CHECK (record_kind = 'fee_schedule'),
  FOREIGN KEY (record_id, record_kind) REFERENCES content_records(record_id, record_kind),
  FOREIGN KEY (offering_id, intake_id) REFERENCES offering_intakes(offering_id, intake_id),
  FOREIGN KEY (category_id) REFERENCES student_categories(category_id),
  FOREIGN KEY (currency_code) REFERENCES currencies(currency_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fee_schedule_versions (
  version_id BIGINT UNSIGNED PRIMARY KEY,
  record_kind ENUM('fee_schedule','scholarship','stacking_set') NOT NULL DEFAULT 'fee_schedule',
  schedule_title VARCHAR(255) NOT NULL,
  completeness ENUM('complete','partial','unknown') NOT NULL DEFAULT 'unknown',
  rounding_mode ENUM('per_line','final_total','unknown') NOT NULL DEFAULT 'unknown',
  rounding_note VARCHAR(500) NOT NULL,
  CONSTRAINT ck_fee_version_kind CHECK (record_kind = 'fee_schedule'),
  FOREIGN KEY (version_id, record_kind) REFERENCES content_versions(version_id, record_kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fee_categories (
  fee_category_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_code VARCHAR(60) NOT NULL UNIQUE,
  category_name VARCHAR(160) NOT NULL,
  category_kind ENUM('tuition','mandatory_other') NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fee_rules (
  rule_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL,
  rule_key VARCHAR(80) NOT NULL,
  fee_category_id BIGINT UNSIGNED NOT NULL,
  description VARCHAR(500) NOT NULL,
  calculation_basis ENUM('per_credit','per_course','per_semester','fixed_programme','percentage_of_categories') NOT NULL,
  rate_amount DECIMAL(15,4) NULL,
  percentage_rate DECIMAL(7,4) NULL COMMENT 'Percentage, not a decimal fraction; only for explicit published surcharge/tax rules',
  course_scope ENUM('all_selected','listed','not_applicable') NOT NULL,
  semester_number SMALLINT UNSIGNED NULL COMMENT 'NULL means all applicable semesters, never an assumed study-plan mapping',
  charge_frequency ENUM('each_selected_course','each_semester','once_per_programme') NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  UNIQUE (version_id, rule_key),
  UNIQUE (version_id, rule_id),
  INDEX ix_rule_period (version_id, effective_from, effective_to),
  CONSTRAINT ck_fee_rule_rate CHECK ((calculation_basis = 'percentage_of_categories' AND rate_amount IS NULL AND percentage_rate IS NOT NULL AND percentage_rate BETWEEN 0 AND 100) OR (calculation_basis <> 'percentage_of_categories' AND rate_amount IS NOT NULL AND rate_amount >= 0 AND percentage_rate IS NULL)),
  CONSTRAINT ck_fee_rule_semester CHECK (semester_number IS NULL OR semester_number > 0),
  CONSTRAINT ck_fee_rule_period CHECK (effective_to IS NULL OR effective_to >= effective_from),
  FOREIGN KEY (version_id) REFERENCES fee_schedule_versions(version_id),
  FOREIGN KEY (fee_category_id) REFERENCES fee_categories(fee_category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE schedule_courses (
  version_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NOT NULL,
  published_credit_hours DECIMAL(6,2) NULL COMMENT 'Only verified published credits; NULL is unknown, not zero',
  PRIMARY KEY (version_id, course_id),
  CONSTRAINT ck_course_credits CHECK (published_credit_hours IS NULL OR published_credit_hours > 0),
  FOREIGN KEY (version_id) REFERENCES fee_schedule_versions(version_id),
  FOREIGN KEY (course_id) REFERENCES courses(course_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fee_rule_courses (
  rule_id BIGINT UNSIGNED NOT NULL,
  version_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (rule_id, course_id),
  FOREIGN KEY (version_id, rule_id) REFERENCES fee_rules(version_id, rule_id),
  FOREIGN KEY (version_id, course_id) REFERENCES schedule_courses(version_id, course_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fee_rule_bases (
  rule_id BIGINT UNSIGNED NOT NULL,
  base_category_id BIGINT UNSIGNED NOT NULL COMMENT 'Explicit base categories for published percentage rules; percentages never compound implicitly',
  PRIMARY KEY (rule_id, base_category_id),
  FOREIGN KEY (rule_id) REFERENCES fee_rules(rule_id),
  FOREIGN KEY (base_category_id) REFERENCES fee_categories(fee_category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE fee_exemption_rules (
  rule_id BIGINT UNSIGNED NOT NULL,
  exemption_kind ENUM('credit_exemption','credit_transfer') NOT NULL,
  tuition_effect ENUM('reduce_chargeable_credits','no_fee_reduction','unknown') NOT NULL DEFAULT 'unknown',
  approval_required BOOLEAN NULL COMMENT 'NULL when the official policy does not establish this',
  max_reducible_credits DECIMAL(6,2) NULL,
  policy_note VARCHAR(1000) NOT NULL,
  PRIMARY KEY (rule_id, exemption_kind),
  CONSTRAINT ck_exemption_cap CHECK (max_reducible_credits IS NULL OR max_reducible_credits >= 0),
  FOREIGN KEY (rule_id) REFERENCES fee_rules(rule_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE scholarship_providers (
  provider_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  provider_name VARCHAR(255) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE scholarship_versions (
  version_id BIGINT UNSIGNED PRIMARY KEY,
  record_kind ENUM('fee_schedule','scholarship','stacking_set') NOT NULL DEFAULT 'scholarship',
  scholarship_name VARCHAR(255) NOT NULL,
  provider_id BIGINT UNSIGNED NOT NULL,
  programme_scope ENUM('all','listed','unknown') NOT NULL DEFAULT 'unknown',
  category_scope ENUM('all','listed','unknown') NOT NULL DEFAULT 'unknown',
  intake_scope ENUM('all','listed','unknown') NOT NULL DEFAULT 'unknown',
  application_open_at_utc DATETIME(6) NULL,
  deadline_kind ENUM('instant','date_only','not_applicable','unknown') NOT NULL DEFAULT 'unknown',
  application_close_at_utc DATETIME(6) NULL,
  application_close_on DATE NULL,
  deadline_timezone VARCHAR(64) NULL,
  deadline_note VARCHAR(500) NOT NULL,
  eligibility_completeness ENUM('complete','partial','unknown') NOT NULL DEFAULT 'unknown',
  stacking_mode ENUM('non_stackable','explicit_sets','unknown') NOT NULL DEFAULT 'unknown',
  terms_note TEXT NOT NULL,
  CONSTRAINT ck_scholarship_kind CHECK (record_kind = 'scholarship'),
  CONSTRAINT ck_scholarship_deadline CHECK ((deadline_kind = 'instant' AND application_close_at_utc IS NOT NULL AND application_close_on IS NULL) OR (deadline_kind = 'date_only' AND application_close_on IS NOT NULL AND application_close_at_utc IS NULL AND deadline_timezone IS NOT NULL) OR (deadline_kind IN ('not_applicable','unknown') AND application_close_at_utc IS NULL AND application_close_on IS NULL)),
  CONSTRAINT ck_application_period CHECK (application_open_at_utc IS NULL OR application_close_at_utc IS NULL OR application_close_at_utc >= application_open_at_utc),
  FOREIGN KEY (version_id, record_kind) REFERENCES content_versions(version_id, record_kind),
  FOREIGN KEY (provider_id) REFERENCES scholarship_providers(provider_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE scholarship_offerings (
  version_id BIGINT UNSIGNED NOT NULL,
  offering_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (version_id, offering_id),
  FOREIGN KEY (version_id) REFERENCES scholarship_versions(version_id),
  FOREIGN KEY (offering_id) REFERENCES programme_offerings(offering_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE scholarship_categories (
  version_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (version_id, category_id),
  FOREIGN KEY (version_id) REFERENCES scholarship_versions(version_id),
  FOREIGN KEY (category_id) REFERENCES student_categories(category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE scholarship_intakes (
  version_id BIGINT UNSIGNED NOT NULL,
  intake_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (version_id, intake_id),
  FOREIGN KEY (version_id) REFERENCES scholarship_versions(version_id),
  FOREIGN KEY (intake_id) REFERENCES intakes(intake_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Eligibility is OR across groups, AND across conditions within a group.
-- No groups, empty groups, unknown values, partial criteria or missing inputs => UNKNOWN.
-- Never translate UNKNOWN into eligible; qualification results carry an explicit unit/scale.
CREATE TABLE eligibility_groups (
  group_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL,
  group_number SMALLINT UNSIGNED NOT NULL,
  purpose ENUM('initial','continuation') NOT NULL,
  UNIQUE (version_id, purpose, group_number),
  FOREIGN KEY (version_id) REFERENCES scholarship_versions(version_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE eligibility_conditions (
  condition_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  group_id BIGINT UNSIGNED NOT NULL,
  condition_number SMALLINT UNSIGNED NOT NULL,
  attribute_code VARCHAR(80) NOT NULL COMMENT 'Controlled service vocabulary; qualification, result, category or optional income band',
  comparison_operator ENUM('eq','ne','gt','gte','lt','lte','in','not_in') NOT NULL,
  value_kind ENUM('text','number','date','qualification') NOT NULL,
  unit_or_scale VARCHAR(80) NULL,
  condition_explanation VARCHAR(1000) NOT NULL,
  UNIQUE (group_id, condition_number),
  FOREIGN KEY (group_id) REFERENCES eligibility_groups(group_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE eligibility_values (
  condition_id BIGINT UNSIGNED NOT NULL,
  value_number SMALLINT UNSIGNED NOT NULL,
  text_value VARCHAR(255) NULL,
  numeric_value DECIMAL(15,4) NULL,
  date_value DATE NULL,
  qualification_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (condition_id, value_number),
  CONSTRAINT ck_eligibility_one_value CHECK ((text_value IS NOT NULL) + (numeric_value IS NOT NULL) + (date_value IS NOT NULL) + (qualification_id IS NOT NULL) = 1),
  FOREIGN KEY (condition_id) REFERENCES eligibility_conditions(condition_id),
  FOREIGN KEY (qualification_id) REFERENCES qualification_types(qualification_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE scholarship_benefits (
  benefit_id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL,
  benefit_key VARCHAR(80) NOT NULL,
  reduction_kind ENUM('fixed','percentage','unknown') NOT NULL DEFAULT 'unknown',
  fixed_amount DECIMAL(15,4) NULL,
  percentage_rate DECIMAL(7,4) NULL,
  currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL,
  cap_amount DECIMAL(15,4) NULL,
  coverage_kind ENUM('tuition','fee_category','unknown') NOT NULL DEFAULT 'unknown',
  fee_category_id BIGINT UNSIGNED NULL,
  reduction_period ENUM('semester','academic_year','programme','unknown') NOT NULL DEFAULT 'unknown',
  allocation_note VARCHAR(1000) NOT NULL COMMENT 'No implicit allocation of an annual/programme award to a semester',
  UNIQUE (version_id, benefit_key),
  CONSTRAINT ck_benefit_reduction CHECK ((reduction_kind = 'fixed' AND fixed_amount IS NOT NULL AND fixed_amount >= 0 AND percentage_rate IS NULL AND currency_code IS NOT NULL) OR (reduction_kind = 'percentage' AND fixed_amount IS NULL AND percentage_rate IS NOT NULL AND percentage_rate BETWEEN 0 AND 100) OR (reduction_kind = 'unknown' AND fixed_amount IS NULL AND percentage_rate IS NULL)),
  CONSTRAINT ck_benefit_cap CHECK (cap_amount IS NULL OR (cap_amount >= 0 AND currency_code IS NOT NULL)),
  CONSTRAINT ck_benefit_coverage CHECK ((coverage_kind = 'fee_category' AND fee_category_id IS NOT NULL) OR (coverage_kind <> 'fee_category' AND fee_category_id IS NULL)),
  FOREIGN KEY (version_id) REFERENCES scholarship_versions(version_id),
  FOREIGN KEY (currency_code) REFERENCES currencies(currency_code),
  FOREIGN KEY (fee_category_id) REFERENCES fee_categories(fee_category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- An explicitly approved EXACT combination is required. Pairwise permission alone
-- does not authorize a larger combination. Members pin immutable award versions.
CREATE TABLE scholarship_stack_sets (
  version_id BIGINT UNSIGNED PRIMARY KEY,
  record_kind ENUM('fee_schedule','scholarship','stacking_set') NOT NULL DEFAULT 'stacking_set',
  set_name VARCHAR(255) NOT NULL,
  cap_amount DECIMAL(15,4) NULL,
  currency_code CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NULL,
  terms_note TEXT NOT NULL,
  CONSTRAINT ck_stack_set_kind CHECK (record_kind = 'stacking_set'),
  CONSTRAINT ck_stack_set_cap CHECK (cap_amount IS NULL OR (cap_amount >= 0 AND currency_code IS NOT NULL)),
  FOREIGN KEY (version_id, record_kind) REFERENCES content_versions(version_id, record_kind),
  FOREIGN KEY (currency_code) REFERENCES currencies(currency_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE scholarship_stack_members (
  stack_version_id BIGINT UNSIGNED NOT NULL,
  scholarship_version_id BIGINT UNSIGNED NOT NULL,
  application_order SMALLINT UNSIGNED NOT NULL,
  reduction_base ENUM('published_covered_gross','remaining_covered_balance') NOT NULL,
  PRIMARY KEY (stack_version_id, scholarship_version_id),
  UNIQUE (stack_version_id, application_order),
  CONSTRAINT ck_stack_order CHECK (application_order > 0),
  FOREIGN KEY (stack_version_id) REFERENCES scholarship_stack_sets(version_id),
  FOREIGN KEY (scholarship_version_id) REFERENCES scholarship_versions(version_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- No student/profile/enquiry/estimate-history tables: compute transiently.
-- FeeEstimate response contract (not persisted): scheduleVersionId, asOf,
-- programme/offering/intake/category IDs, selected courses, approved credit facts,
-- lineItems[{ruleId, quantity, unitRate, amount, currency, sourceSnapshotIds}],
-- tuitionTotal, otherFeesTotal, permittedReduction, netCost, assumptions,
-- preliminaryScholarshipResults[{versionId, matched|not_matched|unknown, reasons}],
-- sources[{url,title,lastUrlCheck,lastFactualReview}], estimate disclaimer.
-- Use exact decimal arithmetic in the future service; never JS Number for money.
-- No course-price inference from programme totals. Fixed programme fees are not
-- divided by credits/semesters unless an approved allocation rule explicitly allows it.

INSERT INTO schema_migrations (migration_id) VALUES ('001_schema');
