CREATE TABLE IF NOT EXISTS programme (
  id VARCHAR(20) PRIMARY KEY, name VARCHAR(400) NOT NULL, university VARCHAR(80) NOT NULL,
  office_url VARCHAR(255) NULL);    -- where the fallback sends the user
CREATE TABLE IF NOT EXISTS qualification (
  id VARCHAR(20) PRIMARY KEY, name VARCHAR(100) NOT NULL);
CREATE TABLE IF NOT EXISTS requirement (
  id INT PRIMARY KEY AUTO_INCREMENT,
  programme_id VARCHAR(20) NOT NULL, qualification_id VARCHAR(20) NOT NULL,
  citizenship VARCHAR(15) NULL,     -- 'malaysian', 'international' or NULL for both
  criterion VARCHAR(30) NOT NULL,   -- slot name the user value comes from
  label VARCHAR(250) NOT NULL,
  kind VARCHAR(12) NOT NULL,        -- min | bool | list | exclude | equal | unpublished
  min_value DOUBLE NULL,            -- for kind 'min'
  value_list VARCHAR(200) NULL,     -- comma-separated values for 'list', 'exclude' and 'equal'
  grp VARCHAR(20) NULL,             -- rows sharing a group are alternatives: any one of them is enough
  note VARCHAR(300) NULL,           -- shown when the applicant passes through this row (e.g. must take MEC)
  fail_note VARCHAR(300) NULL,      -- shown when this row (or its group) is not met
  conditional TINYINT NOT NULL DEFAULT 0,  -- 1 = not meeting it leads to a conditional offer, not a rejection
  effective_from DATE NULL,         -- rule in force from this day (NULL = always)
  effective_to DATE NULL,           -- rule withdrawn after this day (NULL = still in force)
  verify TINYINT NOT NULL DEFAULT 0,
  source_url VARCHAR(255) NOT NULL, last_checked DATE NULL,
  FOREIGN KEY (programme_id) REFERENCES programme(id),
  FOREIGN KEY (qualification_id) REFERENCES qualification(id));
CREATE INDEX idx_requirement_pq ON requirement (programme_id, qualification_id);
CREATE TABLE IF NOT EXISTS application_step (
  id INT PRIMARY KEY AUTO_INCREMENT,
  pathway VARCHAR(20) NOT NULL,     -- 'malaysian' or 'international'
  channel VARCHAR(10) NOT NULL,     -- 'online' or 'offline'
  programme_id VARCHAR(20) NOT NULL,
  step_no INT NOT NULL, description VARCHAR(400) NOT NULL,
  verify TINYINT NOT NULL DEFAULT 0, source_url VARCHAR(255) NOT NULL, last_checked DATE NULL,
  FOREIGN KEY (programme_id) REFERENCES programme(id));
CREATE TABLE IF NOT EXISTS key_date (
  id INT PRIMARY KEY AUTO_INCREMENT,
  programme_id VARCHAR(20) NOT NULL, label VARCHAR(150) NOT NULL,
  kind VARCHAR(15) NOT NULL DEFAULT 'deadline',   -- 'deadline' (closing date) or 'commencement' (intake start)
  open_date DATE NULL, close_date DATE NULL, note VARCHAR(300) NULL,
  verify TINYINT NOT NULL DEFAULT 0, source_url VARCHAR(255) NOT NULL, last_checked DATE NULL,
  FOREIGN KEY (programme_id) REFERENCES programme(id));
CREATE TABLE IF NOT EXISTS document (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(200) NOT NULL,
  programme_id VARCHAR(20) NULL,    -- NULL = every programme
  scope_type VARCHAR(15) NOT NULL,  -- base, qualification, citizenship
  scope_value VARCHAR(30) NULL,
  verify TINYINT NOT NULL DEFAULT 0, source_url VARCHAR(255) NOT NULL, last_checked DATE NULL,
  FOREIGN KEY (programme_id) REFERENCES programme(id));
CREATE TABLE IF NOT EXISTS unanswered (
  id INT PRIMARY KEY AUTO_INCREMENT,
  message VARCHAR(500) NOT NULL, context VARCHAR(200) NULL, reason VARCHAR(60) NULL,
  created_at VARCHAR(30) NOT NULL, resolved TINYINT NOT NULL DEFAULT 0);
