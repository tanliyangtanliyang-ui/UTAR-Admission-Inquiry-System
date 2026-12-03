-- ============================================================================
-- UCCA2513 Mini Project: AI Chatbot for University Admission Inquiry System
-- Module 5: Admission Status Tracking & Contact Support Module
-- Team: UTAR Our Choices | Student: Foo Yu Hao (2402722, IG Programme)
-- ============================================================================
-- Schema Design : 8 Clean Core Tables aligned with Assignment 1 & 2
-- Target DBMS   : XAMPP / phpMyAdmin (MariaDB 10.4+) & MySQL 8.0+ Compatible
-- Charset       : utf8mb4 / utf8mb4_unicode_ci
-- Timezone      : +08:00 (Asia/Kuala_Lumpur)
-- ID Format     : Xxxxx (1 Uppercase Prefix + 4 Random Digits):
--                 Axxxx (applicants), Fxxxx (faculties), Oxxxx (officers),
--                 Pxxxx (applications), Hxxxx (status history),
--                 Sxxxx (support requests), Mxxxx (messages), Exxxx (emails)
-- Ref No Format : ADM-YYYYMM-XXXX | Session ID Format: C-yymm-hhmm
-- ============================================================================

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
SET time_zone = "+08:00";
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS `utar_admission_chatbot_m5`
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `utar_admission_chatbot_m5`;

-- ============================================================================
-- CLEAN RE-IMPORT (Drops any older tables/views cleanly before recreating)
-- ============================================================================
DROP VIEW IF EXISTS `vw_email_notification_queue`;
DROP VIEW IF EXISTS `vw_live_chat_queue`;
DROP VIEW IF EXISTS `vw_application_status_details`;

DROP TABLE IF EXISTS `enquiry_logs`;
DROP TABLE IF EXISTS `programmes`;

DROP TABLE IF EXISTS `email_notifications`;
DROP TABLE IF EXISTS `conversation_messages`;
DROP TABLE IF EXISTS `support_requests`;
DROP TABLE IF EXISTS `application_status_history`;
DROP TABLE IF EXISTS `applications`;
DROP TABLE IF EXISTS `admissions_officers`;
DROP TABLE IF EXISTS `faculties`;
DROP TABLE IF EXISTS `applicants`;

-- ============================================================================
-- TABLE 1: applicants (40 Malaysian mock records, ID format: Axxxx)
-- ============================================================================
CREATE TABLE `applicants` (
  `applicant_id` VARCHAR(10)  NOT NULL COMMENT 'Format: Axxxx (e.g. A4829)',
  `full_name`    VARCHAR(120) NOT NULL,
  `email`        VARCHAR(150) NOT NULL COMMENT 'Registered email (name@utar.my)',
  `phone_number` VARCHAR(15)  NOT NULL COMMENT 'Malaysia phone format 0xx-xxxxxxx / 011-xxxxxxxx',
  `created_at`   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`applicant_id`),
  UNIQUE KEY `uk_applicants_email` (`email`),
  UNIQUE KEY `uk_applicants_phone` (`phone_number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Synthetic applicant records for identity verification and email alerts';

-- ============================================================================
-- TABLE 2: faculties (11 UTAR official records: 9 Faculties + 2 Campus DACE)
-- ============================================================================
CREATE TABLE `faculties` (
  `faculty_id`          VARCHAR(10)  NOT NULL COMMENT 'Format: Fxxxx (e.g. F3074)',
  `faculty_code`        VARCHAR(20)  NOT NULL COMMENT 'e.g. FICT, LKC FES, DACE-KPR, DACE-SL',
  `faculty_name`        VARCHAR(150) NOT NULL,
  `campus`              VARCHAR(50)  NOT NULL COMMENT 'Kampar Campus or Sungai Long Campus',
  `contact_email`       VARCHAR(150) NOT NULL COMMENT 'Official @utar.edu.my email',
  `phone_number`        VARCHAR(20)  NOT NULL COMMENT 'Official Malaysia enquiry hotline (0xx-xxxxxxx)',
  `office_hours`        VARCHAR(100) NOT NULL,
  `is_general_fallback` TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1 = General Admissions Office (DACE) fallback',
  PRIMARY KEY (`faculty_id`),
  UNIQUE KEY `uk_faculties_code` (`faculty_code`),
  UNIQUE KEY `uk_faculties_name` (`faculty_name`),
  KEY `idx_faculties_fallback` (`is_general_fallback`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Official UTAR faculty & campus general admissions hotlines';

-- ============================================================================
-- TABLE 3: admissions_officers (8 officer records, ID format: Oxxxx)
-- ============================================================================
CREATE TABLE `admissions_officers` (
  `officer_id`          VARCHAR(10)  NOT NULL COMMENT 'Format: Oxxxx (e.g. O6381)',
  `full_name`           VARCHAR(120) NOT NULL,
  `email`               VARCHAR(150) NOT NULL,
  `faculty_id`          VARCHAR(10)  DEFAULT NULL COMMENT 'Assigned faculty or campus DACE office',
  `availability_status` ENUM('Online', 'Busy', 'Offline') NOT NULL DEFAULT 'Offline',
  PRIMARY KEY (`officer_id`),
  UNIQUE KEY `uk_officers_email` (`email`),
  KEY `idx_officers_faculty` (`faculty_id`),
  KEY `idx_officers_status` (`availability_status`),
  CONSTRAINT `fk_officers_faculty`
    FOREIGN KEY (`faculty_id`) REFERENCES `faculties` (`faculty_id`)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Admissions officers who update statuses and handle Socket.io live chats';

-- ============================================================================
-- TABLE 4: applications (42 records, ID format: Pxxxx, Ref: ADM-YYYYMM-XXXX)
-- ============================================================================
CREATE TABLE `applications` (
  `application_id`     VARCHAR(10)  NOT NULL COMMENT 'Format: Pxxxx (e.g. P6195)',
  `applicant_id`       VARCHAR(10)  NOT NULL,
  `faculty_id`         VARCHAR(10)  NOT NULL,
  `reference_number`   VARCHAR(30)  NOT NULL COMMENT 'Format: ADM-YYYYMM-XXXX',
  `programme_name`     VARCHAR(180) NOT NULL,
  `intake_session`     VARCHAR(30)  NOT NULL COMMENT 'June 2026 / October 2026 / January 2027',
  `application_status` ENUM(
                         'Submitted',
                         'Under Review',
                         'Additional Documents Required',
                         'Approved',
                         'Rejected'
                       ) NOT NULL DEFAULT 'Submitted',
  `remarks`            VARCHAR(255) DEFAULT NULL,
  `last_updated`       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`application_id`),
  UNIQUE KEY `uk_applications_ref_no` (`reference_number`),
  KEY `idx_applications_applicant` (`applicant_id`),
  KEY `idx_applications_faculty` (`faculty_id`),
  KEY `idx_applications_status` (`application_status`),
  CONSTRAINT `fk_applications_applicant`
    FOREIGN KEY (`applicant_id`) REFERENCES `applicants` (`applicant_id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_applications_faculty`
    FOREIGN KEY (`faculty_id`) REFERENCES `faculties` (`faculty_id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Admission applications supporting real-time status tracking';

-- ============================================================================
-- TABLE 5: application_status_history (95 records, ID format: Hxxxx)
-- ============================================================================
CREATE TABLE `application_status_history` (
  `history_id`            VARCHAR(10)  NOT NULL COMMENT 'Format: Hxxxx (e.g. H8412)',
  `application_id`        VARCHAR(10)  NOT NULL,
  `old_status`            ENUM(
                            'Submitted',
                            'Under Review',
                            'Additional Documents Required',
                            'Approved',
                            'Rejected'
                          ) DEFAULT NULL COMMENT 'NULL on initial submission',
  `new_status`            ENUM(
                            'Submitted',
                            'Under Review',
                            'Additional Documents Required',
                            'Approved',
                            'Rejected'
                          ) NOT NULL,
  `updated_by_officer_id` VARCHAR(10)  DEFAULT NULL COMMENT 'NULL = Applicant/System initial submission; Oxxxx = Officer update',
  `remarks`               VARCHAR(255) DEFAULT NULL,
  `updated_at`            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`history_id`),
  KEY `idx_history_app_date` (`application_id`, `updated_at`),
  KEY `idx_history_officer` (`updated_by_officer_id`),
  CONSTRAINT `fk_history_application`
    FOREIGN KEY (`application_id`) REFERENCES `applications` (`application_id`)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT `fk_history_officer`
    FOREIGN KEY (`updated_by_officer_id`) REFERENCES `admissions_officers` (`officer_id`)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Chronological audit log of application status transitions';

-- ============================================================================
-- TABLE 6: support_requests (18 records, ID: Sxxxx, Session: C-yymm-hhmm)
-- ============================================================================
CREATE TABLE `support_requests` (
  `request_id`      VARCHAR(10)  NOT NULL COMMENT 'Format: Sxxxx (e.g. S2953)',
  `session_id`      VARCHAR(20)  NOT NULL COMMENT 'Format: C-yymm-hhmm (Socket.io room ID)',
  `applicant_id`    VARCHAR(10)  NOT NULL,
  `application_id`  VARCHAR(10)  NOT NULL,
  `faculty_id`      VARCHAR(10)  NOT NULL,
  `officer_id`      VARCHAR(10)  DEFAULT NULL COMMENT 'NULL while Pending; Oxxxx once assigned',
  `enquiry_details` VARCHAR(255) NOT NULL,
  `request_status`  ENUM('Pending', 'Assigned', 'In Progress', 'Resolved') NOT NULL DEFAULT 'Pending',
  `created_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `resolved_at`     DATETIME     DEFAULT NULL COMMENT 'NULL until request_status = Resolved',
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `uk_support_session_id` (`session_id`),
  KEY `idx_support_status_created` (`request_status`, `created_at`),
  KEY `idx_support_applicant` (`applicant_id`),
  KEY `idx_support_application` (`application_id`),
  KEY `idx_support_faculty` (`faculty_id`),
  KEY `idx_support_officer` (`officer_id`),
  CONSTRAINT `fk_support_applicant`
    FOREIGN KEY (`applicant_id`) REFERENCES `applicants` (`applicant_id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_support_application`
    FOREIGN KEY (`application_id`) REFERENCES `applications` (`application_id`)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT `fk_support_faculty`
    FOREIGN KEY (`faculty_id`) REFERENCES `faculties` (`faculty_id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_support_officer`
    FOREIGN KEY (`officer_id`) REFERENCES `admissions_officers` (`officer_id`)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Human-agent escalation tickets and Socket.io live chat sessions';

-- ============================================================================
-- TABLE 7: conversation_messages (72 records, ID format: Mxxxx)
-- ============================================================================
CREATE TABLE `conversation_messages` (
  `message_id`   VARCHAR(10)  NOT NULL COMMENT 'Format: Mxxxx (e.g. M7506)',
  `request_id`   VARCHAR(10)  NOT NULL,
  `sender_type`  ENUM('Applicant', 'Chatbot', 'Officer', 'System') NOT NULL,
  `sender_name`  VARCHAR(120) NOT NULL,
  `message_text` TEXT         NOT NULL,
  `sent_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`message_id`),
  KEY `idx_messages_request_sent` (`request_id`, `sent_at`),
  CONSTRAINT `fk_messages_request`
    FOREIGN KEY (`request_id`) REFERENCES `support_requests` (`request_id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Chat history transferred on escalation & live Socket.io conversation transcript';

-- ============================================================================
-- TABLE 8: email_notifications (40 records, ID format: Exxxx)
-- ============================================================================
CREATE TABLE `email_notifications` (
  `notification_id` VARCHAR(10)  NOT NULL COMMENT 'Format: Exxxx (e.g. E5318)',
  `application_id`  VARCHAR(10)  NOT NULL,
  `recipient_email` VARCHAR(150) NOT NULL,
  `subject`         VARCHAR(200) NOT NULL,
  `message_body`    TEXT         NOT NULL,
  `delivery_status` ENUM('Queued', 'Sent', 'Delivered', 'Failed') NOT NULL DEFAULT 'Queued',
  `error_message`   VARCHAR(255) DEFAULT NULL COMMENT 'SMTP error details when delivery_status = Failed',
  `sent_at`         DATETIME     DEFAULT NULL,
  `created_at`      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`notification_id`),
  KEY `idx_notifications_application` (`application_id`),
  KEY `idx_notifications_status` (`delivery_status`, `created_at`),
  CONSTRAINT `fk_notifications_application`
    FOREIGN KEY (`application_id`) REFERENCES `applications` (`application_id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Automated Nodemailer email notifications and delivery status log';

-- ============================================================================
-- SEED DATA INSERTION (ALL 8 TABLES POPULATED & NATURALLY SHUFFLED)
-- ============================================================================

-- 1. Applicants (40 records)
INSERT INTO `applicants`
(`applicant_id`, `full_name`, `email`, `phone_number`, `created_at`)
VALUES

('A5088', 'Harith Daniel bin Yusof', 'harithdanielyusof@utar.my', '013-4251126', '2026-09-03 12:29:40'),
('A3583', 'Keshav a/l Mohan', 'keshavmohan@utar.my', '018-4351696', '2026-06-14 12:17:03'),
('A6434', 'Ooi Sheng Yang', 'ooishengyang@utar.my', '013-2045946', '2026-10-23 10:29:43'),
('A3556', 'Yap Zi Qing', 'yapziqing@utar.my', '010-6322801', '2026-09-25 12:04:48'),
('A7137', 'Ng Jia Xuan', 'ngjiaxuan@utar.my', '012-6096018', '2026-05-06 09:06:12'),
('A3995', 'Sim Kai Wen', 'simkaiwen@utar.my', '013-7596944', '2026-05-01 15:40:33'),
('A6578', 'Teoh Yong Kang', 'teohyongkang@utar.my', '012-9374549', '2026-09-08 10:22:27'),
('A4513', 'Kok Jun Xian', 'kokjunxian@utar.my', '010-1612751', '2026-08-29 11:13:53'),
('A4847', 'Haziq Irfan bin Mazlan', 'haziqirfanmazlan@utar.my', '011-43736364', '2026-09-01 10:38:58'),
('A9575', 'Muhammad Danish bin Hakim', 'muhammaddanish@utar.my', '011-35072343', '2026-01-18 13:25:06'),
('A4085', 'Foong Kah Yee', 'foongkahyee@utar.my', '010-0539230', '2026-07-12 08:50:48'),
('A6704', 'Aina Sofea binti Ridzuan', 'ainasofearidzuan@utar.my', '016-3426074', '2026-05-26 10:17:14'),
('A5628', 'Lau Boon Hin', 'lauboonhin@utar.my', '011-06181820', '2026-08-09 09:47:53'),
('A2367', 'Cheong Hui Min', 'cheonghuimin@utar.my', '019-7425632', '2026-09-20 11:22:56'),
('A8116', 'Lee Zhi Hao', 'leezhihao@utar.my', '018-8614024', '2026-03-28 11:19:56'),
('A6021', 'Arvind Kumar a/l Rajan', 'arvindkumarrajan@utar.my', '011-54533155', '2026-02-23 08:35:37'),
('A8408', 'Chua Xin Yi', 'chuaxinyi@utar.my', '017-0212725', '2026-01-29 11:06:52'),
('A3224', 'Khoo Yi Ting', 'khooyiting@utar.my', '011-31846840', '2026-03-11 12:26:35'),
('A2443', 'Puteri Balqis binti Faizal', 'puteribalqisfaizal@utar.my', '011-69668921', '2026-07-10 15:46:20'),
('A3902', 'Nurul Huda binti Ahmad', 'nurulhudaahmad@utar.my', '011-44410411', '2026-02-03 15:33:13'),
('A5541', 'Siti Aisyah binti Zulkifli', 'sitiaisyahzulkifli@utar.my', '014-5291741', '2026-03-13 13:39:59'),
('A6629', 'Heng Wei Loon', 'hengweiloon@utar.my', '011-59442011', '2026-07-15 10:31:27'),
('A7034', 'Chan Pei Shan', 'chanpeishan@utar.my', '014-0977629', '2026-07-26 12:53:07'),
('A8041', 'Amirul Asyraf bin Roslan', 'amirulasyrafroslan@utar.my', '014-7261650', '2026-09-02 15:23:33'),
('A8659', 'Nur Syahirah binti Kamal', 'nursyahirahkamal@utar.my', '011-76511937', '2026-08-01 12:14:52'),
('A6144', 'Navin Raj a/l Krishnan', 'navinrajkrishnan@utar.my', '011-07698435', '2026-02-08 09:15:08'),
('A4990', 'Thinesh a/l Bala', 'thineshbala@utar.my', '017-3003348', '2026-08-25 15:03:10'),
('A9383', 'Divya Shree a/p Ganesan', 'divyashreeganesan@utar.my', '011-17698971', '2026-07-13 14:48:05'),
('A3694', 'Lim Jun Kai', 'limjunkai@utar.my', '011-09947181', '2026-08-26 09:58:44'),
('A6371', 'Suresh a/l Vikneswaran', 'sureshvikneswaran@utar.my', '017-6200850', '2026-09-26 14:41:24'),
('A1789', 'Farah Nadia binti Salleh', 'farahnadiasalleh@utar.my', '011-84635804', '2026-08-13 09:40:09'),
('A9696', 'Liew Wen Xuan', 'liewwenxuan@utar.my', '018-3516015', '2026-07-11 11:26:22'),
('A9874', 'Shalini a/p Selvam', 'shaliniselvam@utar.my', '014-5386896', '2026-07-12 15:02:29'),
('A2308', 'Tan Wei Jie', 'tanweijie@utar.my', '016-8932224', '2026-05-02 15:47:32'),
('A8186', 'Zainab binti Osman', 'zainabosman@utar.my', '012-1142213', '2026-09-01 12:43:52'),
('A4493', 'Goh Kar Sheng', 'gohkarsheng@utar.my', '014-0553738', '2026-04-21 08:49:25'),
('A8534', 'Loh Pei Wen', 'lohpeiwen@utar.my', '019-7203534', '2026-05-27 11:32:26'),
('A3110', 'Izzat Firdaus bin Azman', 'izzatfirdausazman@utar.my', '010-7031063', '2026-09-02 10:12:09'),
('A2893', 'Wong Mei Ling', 'wongmeiling@utar.my', '010-4183343', '2026-01-29 09:56:17'),
('A4162', 'Pang Jia Wei', 'pangjiawei@utar.my', '017-2625172', '2026-06-30 11:52:47');

-- 2. Faculties (11 records: 9 UTAR Faculties + 2 DACE Campus Offices)
INSERT INTO `faculties`
(`faculty_id`, `faculty_code`, `faculty_name`, `campus`, `contact_email`,
 `phone_number`, `office_hours`, `is_general_fallback`)
VALUES

('F9759', 'FEGT', 'Faculty of Engineering and Green Technology', 'Kampar Campus', 'fegt@utar.edu.my', '012-5452884', 'Monday - Friday, 8:30 AM - 5:30 PM', 0),
('F2986', 'FSc', 'Faculty of Science', 'Kampar Campus', 'kwansk@utar.edu.my', '011-33472258', 'Monday - Friday, 8:30 AM - 5:30 PM', 0),
('F3333', 'DACE-SL', 'Division of Admissions and Credit Evaluation (Sungai Long)', 'Sungai Long Campus', 'admission@utar.edu.my', '018-2953100', 'Monday - Friday, 8:30 AM - 5:30 PM', 1),
('F3014', 'FICT', 'Faculty of Information and Communication Technology', 'Kampar Campus', 'wanmp@utar.edu.my', '018-2863100', 'Monday - Friday, 8:30 AM - 5:30 PM', 0),
('F1982', 'FAS', 'Faculty of Arts and Social Science', 'Kampar Campus', 'fas@utar.edu.my', '018-2662808', 'Monday - Friday, 8:30 AM - 5:30 PM', 0),
('F1416', 'MK FMHS', 'M. Kandiah Faculty of Medicine and Health Sciences', 'Sungai Long Campus', 'info@utar.edu.my', '011-10872258', 'Monday - Friday, 8:30 AM - 5:30 PM', 0),
('F1509', 'THP FBF', 'Teh Hong Piow Faculty of Business and Finance', 'Kampar Campus', 'fbfinfo@utar.edu.my', '018-2762655', 'Monday - Friday, 8:30 AM - 5:30 PM', 0),
('F1882', 'DACE-KPR', 'Division of Admissions and Credit Evaluation (Kampar)', 'Kampar Campus', 'admission@utar.edu.my', '016-2233562', 'Monday - Friday, 8:30 AM - 5:30 PM', 1),
('F8381', 'FAM', 'Faculty of Accountancy and Management', 'Sungai Long Campus', 'fam@utar.edu.my', '018-2199405', 'Monday - Friday, 8:30 AM - 5:30 PM', 0),
('F3806', 'FCI', 'Faculty of Creative Industries', 'Sungai Long Campus', 'info@utar.edu.my', '011-10623465', 'Monday - Friday, 8:00 AM - 5:30 PM', 0),
('F4260', 'LKC FES', 'Lee Kong Chian Faculty of Engineering and Science', 'Sungai Long Campus', 'lkcfes@utar.edu.my', '018-2213100', 'Monday - Friday, 8:30 AM - 5:30 PM', 0);

-- 3. Admissions Officers (8 records)
INSERT INTO `admissions_officers`
(`officer_id`, `full_name`, `email`, `faculty_id`, `availability_status`)
VALUES

('O3962', 'Kavitha a/p Murugan', 'kavithamurugan@utar.my', 'F2986', 'Offline'),
('O1307', 'Chong Wei Ming', 'chongweiming@utar.my', 'F3014', 'Online'),
('O6250', 'Daniel Wong Kah Chun', 'danielwong@utar.my', 'F1416', 'Offline'),
('O7995', 'Nurul Aina binti Razak', 'nurulaina@utar.my', 'F1882', 'Online'),
('O1240', 'Muhammad Syafiq bin Ismail', 'syafiqismail@utar.my', 'F1509', 'Busy'),
('O1479', 'Priya Nair a/p Subramaniam', 'priyanair@utar.my', 'F4260', 'Busy'),
('O7677', 'Lim Jia Hui', 'limjiahui@utar.my', 'F8381', 'Online'),
('O7172', 'Tan Siew Ling', 'tansiewling@utar.my', 'F3333', 'Online');

-- 4. Applications (42 records)
INSERT INTO `applications`
(`application_id`, `applicant_id`, `faculty_id`, `reference_number`, `programme_name`,
 `intake_session`, `application_status`, `remarks`, `last_updated`)
VALUES

('P5714', 'A2308', 'F3014', 'ADM-202606-7348', 'Bachelor of Information Systems (Honours) Information Systems Engineering', 'June 2026', 'Approved', 'Offer letter issued for Information Systems Engineering (Kampar Campus).', '2026-05-21 09:29:35'),
('P8563', 'A2443', 'F9759', 'ADM-202701-1783', 'Bachelor of Engineering (Honours) Petrochemical Engineering', 'January 2027', 'Under Review', 'Checking Chemistry credit and STPM CGPA for Petrochemical Engineering.', '2026-07-11 12:46:09'),
('P3302', 'A9874', 'F4260', 'ADM-202701-9410', 'Bachelor of Science (Honours) Architecture', 'January 2027', 'Under Review', 'Architecture portfolio under assessment by LKC FES panel.', '2026-07-18 15:20:07'),
('P9111', 'A4990', 'F4260', 'ADM-202701-5109', 'Bachelor of Science (Honours) Software Engineering', 'January 2027', 'Submitted', 'Application submitted. Pending initial DACE screening.', '2026-08-26 19:15:33'),
('P3204', 'A3902', 'F4260', 'ADM-202606-6437', 'Bachelor of Science (Honours) Software Engineering', 'June 2026', 'Approved', 'Additional document verified. Admission approved and offer letter issued.', '2026-02-10 12:58:08'),
('P1684', 'A6371', 'F3014', 'ADM-202701-5144', 'Bachelor of Computer Science (Honours)', 'January 2027', 'Under Review', 'DACE verifying Diploma in Computer Science equivalency.', '2026-10-03 12:05:11'),
('P1544', 'A8534', 'F1416', 'ADM-202610-8271', 'Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.)', 'October 2026', 'Rejected', 'MBBS intake quota reached and interview score below threshold.', '2026-06-02 10:15:34'),
('P1294', 'A5541', 'F8381', 'ADM-202606-6449', 'Bachelor of Accounting (Honours)', 'June 2026', 'Approved', 'Admission approved for Sungai Long Campus.', '2026-03-20 15:33:41'),
('P8731', 'A2893', 'F2986', 'ADM-202701-6766', 'Bachelor of Science (Honours) Food Science', 'January 2027', 'Submitted', 'Second programme application submitted by existing applicant.', '2026-08-20 09:45:27'),
('P4048', 'A8659', 'F4260', 'ADM-202701-6334', 'Bachelor of Science (Honours) Software Engineering', 'January 2027', 'Additional Documents Required', 'Please upload certified true copy of SPM certificate and MyKad.', '2026-08-11 12:37:31'),
('P1354', 'A4847', 'F3014', 'ADM-202701-2886', 'Bachelor of Information Systems (Honours) Information Systems Engineering', 'January 2027', 'Under Review', 'Application is currently under review by FICT Admissions Committee.', '2026-09-12 15:09:18'),
('P2106', 'A1789', 'F1509', 'ADM-202610-6894', 'Bachelor of Business Administration (Honours)', 'October 2026', 'Additional Documents Required', 'Please provide official completion letter from previous institution.', '2026-08-29 14:19:38'),
('P6827', 'A6021', 'F1509', 'ADM-202606-6344', 'Bachelor of Finance (Honours)', 'June 2026', 'Approved', 'Admission approved for THP FBF Kampar Campus.', '2026-03-10 12:25:20'),
('P5683', 'A2308', 'F3014', 'ADM-202701-5333', 'Bachelor of Computer Science (Honours)', 'January 2027', 'Submitted', 'Second programme application submitted by existing applicant.', '2026-10-31 19:10:56'),
('P7672', 'A3110', 'F8381', 'ADM-202701-4823', 'Bachelor of Building and Property Management (Honours)', 'January 2027', 'Under Review', 'Checking Building and Property Management entry requirements.', '2026-09-11 15:10:36'),
('P3348', 'A3556', 'F4260', 'ADM-202701-6003', 'Bachelor of Science (Honours) Actuarial Science', 'January 2027', 'Under Review', 'Evaluating Actuarial Science Mathematics prerequisites.', '2026-10-06 08:45:16'),
('P3138', 'A4162', 'F3014', 'ADM-202610-1377', 'Bachelor of Computer Science (Honours)', 'October 2026', 'Approved', 'Admission approved. Offer letter issued via student portal.', '2026-07-14 11:26:14'),
('P3991', 'A5088', 'F1982', 'ADM-202701-9356', 'Bachelor of Communication (Honours) Public Relations', 'January 2027', 'Under Review', 'Evaluating English credit for Public Relations programme.', '2026-09-07 13:16:50'),
('P4558', 'A2893', 'F2986', 'ADM-202606-9061', 'Bachelor of Science (Honours) Biomedical Science', 'June 2026', 'Approved', 'Admission approved for Faculty of Science.', '2026-02-07 09:28:25'),
('P2149', 'A3995', 'F8381', 'ADM-202610-9008', 'Bachelor of Accounting (Honours)', 'October 2026', 'Rejected', 'CGPA below minimum threshold for direct entry. Foundation pathway recommended.', '2026-05-13 12:06:44'),
('P9139', 'A9383', 'F1416', 'ADM-202610-8966', 'Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.)', 'October 2026', 'Approved', 'Passed MBBS interview panel. Conditional offer letter issued.', '2026-07-24 15:39:11'),
('P7698', 'A6434', 'F3014', 'ADM-202701-5534', 'Bachelor of Information Technology (Honours) Computer Engineering', 'January 2027', 'Under Review', 'Verifying A-Level Mathematics and Physics results.', '2026-11-03 15:39:51'),
('P3333', 'A3224', 'F1416', 'ADM-202606-8141', 'Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.)', 'June 2026', 'Rejected', 'Does not meet minimum Chemistry/Biology grade requirement for MBBS. Biomedical Science suggested.', '2026-03-25 15:25:24'),
('P2198', 'A2367', 'F3014', 'ADM-202701-8165', 'Bachelor of Information Systems (Honours) Business Information Systems', 'January 2027', 'Submitted', 'Application submitted. Pending initial DACE screening.', '2026-09-20 19:17:15'),
('P7254', 'A3583', 'F9759', 'ADM-202610-2170', 'Bachelor of Engineering (Honours) Environmental Engineering', 'October 2026', 'Additional Documents Required', 'Please submit certified copy of Matriculation final semester results.', '2026-06-20 15:59:19'),
('P5950', 'A4085', 'F1509', 'ADM-202701-8222', 'Bachelor of Finance (Honours)', 'January 2027', 'Submitted', 'Application submitted. Pending initial DACE screening.', '2026-07-13 14:27:01'),
('P1445', 'A8116', 'F3014', 'ADM-202606-4156', 'Bachelor of Computer Science (Honours)', 'June 2026', 'Approved', 'Offer letter issued. Please complete acceptance before deadline.', '2026-04-07 12:31:58'),
('P7882', 'A4513', 'F8381', 'ADM-202701-7363', 'Bachelor of Accounting (Honours)', 'January 2027', 'Additional Documents Required', 'Please submit latest MUET result slip (minimum Band 3).', '2026-09-10 08:51:39'),
('P9466', 'A6578', 'F1509', 'ADM-202701-1732', 'Bachelor of Marketing (Honours)', 'January 2027', 'Under Review', 'Reviewing UEC qualifications for Marketing programme.', '2026-09-18 15:57:28'),
('P4723', 'A6629', 'F1982', 'ADM-202701-8587', 'Bachelor of Social Science (Honours) Psychology', 'January 2027', 'Submitted', 'Application submitted. Pending initial DACE screening.', '2026-07-27 14:37:51'),
('P9648', 'A9575', 'F1982', 'ADM-202606-7804', 'Bachelor of Social Science (Honours) Psychology', 'June 2026', 'Approved', 'Offer letter issued for FAS Kampar Campus.', '2026-01-29 11:53:45'),
('P1592', 'A8408', 'F3806', 'ADM-202606-4362', 'Bachelor of Arts (Honours) Digital Animation', 'June 2026', 'Approved', 'Portfolio accepted. Offer letter issued for FCI Sungai Long Campus.', '2026-02-12 14:23:34'),
('P5535', 'A5628', 'F3014', 'ADM-202701-3281', 'Bachelor of Computer Science (Honours)', 'January 2027', 'Submitted', 'Application submitted. Pending initial DACE screening.', '2026-08-21 14:32:19'),
('P2039', 'A4493', 'F8381', 'ADM-202610-5145', 'Bachelor of International Business (Honours)', 'October 2026', 'Additional Documents Required', 'Missing MUET result slip. Please submit MUET Band 3 or equivalent.', '2026-04-29 12:38:59'),
('P9425', 'A3694', 'F3014', 'ADM-202610-7855', 'Bachelor of Information Technology (Honours) Communications and Networking', 'October 2026', 'Approved', 'Approved with Year 1 credit transfer assessment complete.', '2026-09-03 16:21:09'),
('P9525', 'A8186', 'F2986', 'ADM-202701-6563', 'Bachelor of Science (Honours) Biomedical Science', 'January 2027', 'Submitted', 'Application submitted. Pending initial DACE screening.', '2026-09-01 20:02:41'),
('P6843', 'A7137', 'F4260', 'ADM-202610-9803', 'Bachelor of Mechanical Engineering with Honours', 'October 2026', 'Additional Documents Required', 'Uploaded STPM transcript is blurry. Please re-upload a clear PDF scan.', '2026-05-25 13:00:23'),
('P4086', 'A7034', 'F2986', 'ADM-202610-7312', 'Bachelor of Science (Honours) Biotechnology', 'October 2026', 'Additional Documents Required', 'Please upload passport-sized photo and signed declaration form.', '2026-08-04 15:52:52'),
('P4916', 'A8041', 'F3014', 'ADM-202610-9140', 'Bachelor of Information Systems (Honours) Business Information Systems', 'October 2026', 'Additional Documents Required', 'Please upload certified copy of SPM English certificate and IC copy.', '2026-09-11 14:21:25'),
('P6031', 'A6144', 'F4260', 'ADM-202606-2598', 'Bachelor of Mechanical Engineering with Honours', 'June 2026', 'Rejected', 'Minimum Mathematics and Physics grade requirement not met for direct degree entry.', '2026-02-20 12:47:38'),
('P4579', 'A9696', 'F2986', 'ADM-202701-9664', 'Bachelor of Science (Honours) Food Science', 'January 2027', 'Under Review', 'Faculty of Science admissions review in progress.', '2026-07-20 08:56:05'),
('P1892', 'A6704', 'F4260', 'ADM-202610-4960', 'Bachelor of Science (Honours) Architecture', 'October 2026', 'Rejected', 'Did not pass mandatory Architecture interview/portfolio assessment.', '2026-06-03 08:48:55');

-- 5. Application Status History (95 records)
INSERT INTO `application_status_history`
(`history_id`, `application_id`, `old_status`, `new_status`,
 `updated_by_officer_id`, `remarks`, `updated_at`)
VALUES

('H5439', 'P7698', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-10-31 11:44:06'),
('H1485', 'P4558', 'Submitted', 'Under Review', 'O3962', 'Verifying Biology and Chemistry credits.', '2026-02-06 16:13:35'),
('H4194', 'P9139', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-07-15 18:54:58'),
('H5609', 'P7254', 'Submitted', 'Additional Documents Required', 'O7172', 'Please submit certified copy of Matriculation final semester results.', '2026-06-20 15:59:19'),
('H9625', 'P6031', 'Under Review', 'Rejected', 'O1479', 'Minimum Mathematics and Physics grade requirement not met for direct degree entry.', '2026-02-20 12:47:38'),
('H6090', 'P4048', 'Under Review', 'Additional Documents Required', 'O7995', 'Please upload certified true copy of SPM certificate and MyKad.', '2026-08-11 12:37:31'),
('H3461', 'P3333', 'Submitted', 'Under Review', 'O6250', 'Evaluating MBBS minimum entry requirements (MMC guidelines).', '2026-03-20 13:34:11'),
('H1327', 'P8731', NULL, 'Submitted', NULL, 'Second programme application submitted by existing applicant.', '2026-08-20 09:45:27'),
('H9235', 'P2039', 'Under Review', 'Additional Documents Required', 'O7677', 'Missing MUET result slip. Please submit MUET Band 3 or equivalent.', '2026-04-29 12:38:59'),
('H1760', 'P3991', 'Submitted', 'Under Review', 'O7172', 'Evaluating English credit for Public Relations programme.', '2026-09-07 13:16:50'),
('H6964', 'P1294', 'Submitted', 'Under Review', 'O7677', 'Checking FAM Accounting entry criteria.', '2026-03-15 11:59:58'),
('H7702', 'P2039', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-04-26 09:54:38'),
('H4761', 'P1544', 'Submitted', 'Rejected', 'O6250', 'MBBS intake quota reached and interview score below threshold.', '2026-06-02 10:15:34'),
('H3382', 'P1445', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-03-30 17:47:33'),
('H6981', 'P1354', 'Submitted', 'Under Review', 'O1307', 'Application is currently under review by FICT Admissions Committee.', '2026-09-12 15:09:18'),
('H5481', 'P7882', 'Submitted', 'Additional Documents Required', 'O7677', 'Please submit latest MUET result slip (minimum Band 3).', '2026-09-10 08:51:39'),
('H9959', 'P2106', 'Under Review', 'Additional Documents Required', 'O1240', 'Please provide official completion letter from previous institution.', '2026-08-29 14:19:38'),
('H9607', 'P1684', 'Submitted', 'Under Review', 'O7995', 'DACE verifying Diploma in Computer Science equivalency.', '2026-10-03 12:05:11'),
('H7263', 'P6843', 'Submitted', 'Under Review', 'O1479', 'Reviewing Physics and Additional Mathematics grades.', '2026-05-20 08:48:24'),
('H5823', 'P1592', 'Under Review', 'Approved', 'O7995', 'Portfolio accepted. Offer letter issued for FCI Sungai Long Campus.', '2026-02-12 14:23:34'),
('H1871', 'P9648', 'Submitted', 'Under Review', 'O7172', 'Reviewing Psychology programme eligibility.', '2026-01-24 15:33:46'),
('H2464', 'P9648', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-01-20 13:44:20'),
('H1076', 'P2149', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-05-07 17:16:35'),
('H3130', 'P3348', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-10-05 19:13:45'),
('H7218', 'P1354', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-09-10 12:21:31'),
('H7694', 'P6827', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-03-05 15:03:55'),
('H1549', 'P3204', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-02-05 16:38:39'),
('H2845', 'P5535', NULL, 'Submitted', NULL, 'Application submitted. Pending initial DACE screening.', '2026-08-21 14:32:19'),
('H9324', 'P2106', 'Submitted', 'Under Review', 'O1240', 'Application under THP FBF review.', '2026-08-24 11:45:09'),
('H7508', 'P1892', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-06-02 15:20:16'),
('H9016', 'P2106', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-08-21 12:34:40'),
('H3496', 'P9525', NULL, 'Submitted', NULL, 'Application submitted. Pending initial DACE screening.', '2026-09-01 20:02:41'),
('H4523', 'P3333', 'Under Review', 'Rejected', 'O6250', 'Does not meet minimum Chemistry/Biology grade requirement for MBBS. Biomedical Science suggested.', '2026-03-25 15:25:24'),
('H3045', 'P9466', 'Submitted', 'Under Review', 'O1240', 'Reviewing UEC qualifications for Marketing programme.', '2026-09-18 15:57:28'),
('H4469', 'P1445', 'Under Review', 'Approved', 'O1307', 'Offer letter issued. Please complete acceptance before deadline.', '2026-04-07 12:31:58'),
('H5735', 'P4579', 'Submitted', 'Under Review', 'O3962', 'Faculty of Science admissions review in progress.', '2026-07-20 08:56:05'),
('H5023', 'P3138', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-07-06 13:03:10'),
('H2282', 'P6827', 'Submitted', 'Under Review', 'O1240', 'Evaluating Foundation in Arts results.', '2026-03-09 09:53:26'),
('H7219', 'P9466', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-09-17 15:57:59'),
('H4458', 'P9425', 'Submitted', 'Under Review', 'O1307', 'Reviewing Diploma in IT credit transfer eligibility.', '2026-08-29 11:54:38'),
('H6934', 'P7254', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-06-19 14:47:53'),
('H7930', 'P5714', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-05-13 21:02:27'),
('H7854', 'P6031', 'Submitted', 'Under Review', 'O1479', 'Reviewing Engineering Mathematics prerequisites.', '2026-02-16 16:39:36'),
('H1714', 'P4916', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-09-02 22:56:54'),
('H4864', 'P3138', 'Under Review', 'Approved', 'O7995', 'Admission approved. Offer letter issued via student portal.', '2026-07-14 11:26:14'),
('H9104', 'P4723', NULL, 'Submitted', NULL, 'Application submitted. Pending initial DACE screening.', '2026-07-27 14:37:51'),
('H8164', 'P7882', NULL, 'Submitted', NULL, 'Online admission application submitted via portal.', '2026-09-09 16:26:58'),
('H1398', 'P9425', 'Under Review', 'Approved', 'O1307', 'Approved with Year 1 credit transfer assessment complete.', '2026-09-03 16:21:09'),
('H6647', 'P3348', 'Submitted', 'Under Review', 'O1479', 'Evaluating Actuarial Science Mathematics prerequisites.', '2026-10-06 08:45:16'),
('H4804', 'P7672', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-09-06 15:46:07'),
('H1210', 'P1684', NULL, 'Submitted', NULL, 'Online admission application received.', '2026-09-28 19:00:31'),
('H7125', 'P2149', 'Under Review', 'Rejected', 'O7677', 'CGPA below minimum threshold for direct entry. Foundation pathway recommended.', '2026-05-13 12:06:44'),
('H6962', 'P9139', 'Under Review', 'Approved', 'O6250', 'Passed MBBS interview panel. Conditional offer letter issued.', '2026-07-24 15:39:11'),
('H8434', 'P6843', 'Under Review', 'Additional Documents Required', 'O1479', 'Uploaded STPM transcript is blurry. Please re-upload a clear PDF scan.', '2026-05-25 13:00:23'),
('H3327', 'P5950', NULL, 'Submitted', NULL, 'Application submitted. Pending initial DACE screening.', '2026-07-13 14:27:01'),
('H7711', 'P9648', 'Under Review', 'Approved', 'O7172', 'Offer letter issued for FAS Kampar Campus.', '2026-01-29 11:53:45'),
('H3268', 'P9139', 'Submitted', 'Under Review', 'O6250', 'Shortlisted for MBBS admission interview.', '2026-07-19 13:26:15'),
('H5065', 'P9425', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-08-26 10:14:14'),
('H6504', 'P6843', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-05-16 13:41:09'),
('H1543', 'P3204', 'Additional Documents Required', 'Approved', 'O7995', 'Additional document verified. Admission approved and offer letter issued.', '2026-02-10 12:58:08'),
('H9913', 'P2039', 'Submitted', 'Under Review', 'O7677', 'Evaluating Diploma transcript for International Business.', '2026-04-27 14:46:25'),
('H5989', 'P4086', 'Submitted', 'Additional Documents Required', 'O3962', 'Please upload passport-sized photo and signed declaration form.', '2026-08-04 15:52:52'),
('H7114', 'P1892', 'Submitted', 'Rejected', 'O1479', 'Did not pass mandatory Architecture interview/portfolio assessment.', '2026-06-03 08:48:55'),
('H8946', 'P8563', 'Submitted', 'Under Review', 'O7172', 'Checking Chemistry credit and STPM CGPA for Petrochemical Engineering.', '2026-07-11 12:46:09'),
('H7806', 'P1294', 'Under Review', 'Approved', 'O7677', 'Admission approved for Sungai Long Campus.', '2026-03-20 15:33:41'),
('H6726', 'P4558', 'Under Review', 'Approved', 'O3962', 'Admission approved for Faculty of Science.', '2026-02-07 09:28:25'),
('H9457', 'P4086', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-08-03 17:57:55'),
('H9032', 'P1592', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-02-06 15:38:28'),
('H8493', 'P1445', 'Submitted', 'Under Review', 'O1307', 'Reviewing UEC and SPM qualifications.', '2026-04-04 13:24:16'),
('H8652', 'P6827', 'Under Review', 'Approved', 'O1240', 'Admission approved for THP FBF Kampar Campus.', '2026-03-10 12:25:20'),
('H4505', 'P3333', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-03-18 14:22:13'),
('H5550', 'P5714', 'Submitted', 'Under Review', 'O1307', 'Academic transcripts received and under FICT evaluation.', '2026-05-18 14:35:19'),
('H5334', 'P1294', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-03-14 20:20:16'),
('H2083', 'P4916', 'Submitted', 'Under Review', 'O1307', 'Initial document screening in progress.', '2026-09-06 11:05:24'),
('H6838', 'P8563', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-07-10 22:29:17'),
('H4385', 'P7672', 'Submitted', 'Under Review', 'O7677', 'Checking Building and Property Management entry requirements.', '2026-09-11 15:10:36'),
('H8436', 'P4048', NULL, 'Submitted', NULL, 'Online admission application submitted via portal.', '2026-08-02 16:58:08'),
('H8831', 'P2198', NULL, 'Submitted', NULL, 'Application submitted. Pending initial DACE screening.', '2026-09-20 19:17:15'),
('H1142', 'P3204', 'Submitted', 'Additional Documents Required', 'O1479', 'Please upload certified true copy of STPM Mathematics result.', '2026-02-07 10:26:09'),
('H6038', 'P4558', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-02-04 16:02:02'),
('H5749', 'P7698', 'Submitted', 'Under Review', 'O1307', 'Verifying A-Level Mathematics and Physics results.', '2026-11-03 15:39:51'),
('H8244', 'P9111', NULL, 'Submitted', NULL, 'Application submitted. Pending initial DACE screening.', '2026-08-26 19:15:33'),
('H2750', 'P5683', NULL, 'Submitted', NULL, 'Second programme application submitted by existing applicant.', '2026-10-31 19:10:56'),
('H9499', 'P4916', 'Under Review', 'Additional Documents Required', 'O1307', 'Please upload certified copy of SPM English certificate and IC copy.', '2026-09-11 14:21:25'),
('H5098', 'P3138', 'Submitted', 'Under Review', 'O7995', 'Verifying Foundation in Science CGPA and SPM credits.', '2026-07-09 14:20:51'),
('H5742', 'P2149', 'Submitted', 'Under Review', 'O7677', 'Checking Accounting entry criteria and credit transfer documents.', '2026-05-10 16:36:28'),
('H1634', 'P4048', 'Submitted', 'Under Review', 'O7995', 'Reviewing STPM transcript and Mathematics credit.', '2026-08-06 12:10:58'),
('H6990', 'P1592', 'Submitted', 'Under Review', 'O7172', 'Reviewing creative portfolio and academic transcripts.', '2026-02-08 16:42:47'),
('H9779', 'P1544', NULL, 'Submitted', NULL, 'Online MBBS application received.', '2026-05-31 13:27:58'),
('H7434', 'P4579', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-07-16 13:10:25'),
('H3319', 'P3302', 'Submitted', 'Under Review', 'O1479', 'Architecture portfolio under assessment by LKC FES panel.', '2026-07-18 15:20:07'),
('H8617', 'P6031', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-02-14 10:21:13'),
('H2231', 'P3991', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-09-05 20:52:51'),
('H3359', 'P5714', 'Under Review', 'Approved', 'O1307', 'Offer letter issued for Information Systems Engineering (Kampar Campus).', '2026-05-21 09:29:35'),
('H4924', 'P3302', NULL, 'Submitted', NULL, 'Online admission application submitted by applicant.', '2026-07-13 15:42:47');

-- 6. Support Requests (18 records)
INSERT INTO `support_requests`
(`request_id`, `session_id`, `applicant_id`, `application_id`, `faculty_id`,
 `officer_id`, `enquiry_details`, `request_status`, `created_at`, `resolved_at`)
VALUES

('S9714', 'C-2611-1544', 'A8659', 'P4048', 'F4260', 'O7995', 'Certified true copy stamping requirements for SPM certificate', 'Assigned', '2026-11-17 15:44:20', NULL),
('S9812', 'C-2611-1428', 'A8041', 'P4916', 'F3014', NULL, 'Clarification on certified copy of SPM English certificate', 'Pending', '2026-11-25 14:28:43', NULL),
('S3235', 'C-2606-0836', 'A2308', 'P5714', 'F3014', 'O1307', 'Confirming offer acceptance payment deadline for FICT IG', 'Resolved', '2026-06-01 08:36:20', '2026-06-01 09:16:55'),
('S7590', 'C-2611-1653', 'A1789', 'P2106', 'F1509', 'O1240', 'Official completion letter format required by THP FBF', 'In Progress', '2026-11-19 16:53:53', NULL),
('S6887', 'C-2611-0947', 'A4493', 'P2039', 'F8381', 'O7677', 'Can I submit MUET Band 3 slip after conditional offer?', 'Assigned', '2026-11-14 09:47:46', NULL),
('S1097', 'C-2611-1354', 'A6371', 'P1684', 'F3014', 'O7172', 'Diploma credit exemption eligibility for Computer Science', 'In Progress', '2026-11-15 13:54:53', NULL),
('S2182', 'C-2608-1223', 'A9575', 'P9648', 'F1982', 'O7172', 'Enquiry on merit scholarship eligibility for Psychology undergraduate', 'Resolved', '2026-08-17 12:23:18', '2026-08-17 13:12:02'),
('S5735', 'C-2608-1503', 'A9383', 'P9139', 'F1416', 'O6250', 'MBBS interview dress code and required original certificates', 'Resolved', '2026-08-06 15:03:43', '2026-08-06 15:34:15'),
('S2680', 'C-2611-0940', 'A2367', 'P2198', 'F3014', NULL, 'Checking estimated review time for Business Information Systems intake', 'Pending', '2026-11-22 09:40:31', NULL),
('S5436', 'C-2611-1409', 'A9874', 'P3302', 'F4260', 'O1479', 'Architecture portfolio submission format and interview schedule', 'In Progress', '2026-11-21 14:09:17', NULL),
('S5069', 'C-2611-1322', 'A7137', 'P6843', 'F4260', 'O1479', 'Cannot re-upload STPM transcript PDF due to file size error', 'Assigned', '2026-11-13 13:22:15', NULL),
('S7287', 'C-2609-1429', 'A3224', 'P3333', 'F1416', 'O6250', 'Appeal and alternative Science programme advice after MBBS rejection', 'Resolved', '2026-09-19 14:29:22', '2026-09-19 14:58:07'),
('S3390', 'C-2608-1311', 'A3902', 'P3204', 'F4260', 'O7995', 'Submitted STPM Mathematics certified copy - requesting status update', 'Resolved', '2026-08-26 13:11:29', '2026-08-26 13:33:46'),
('S7407', 'C-2611-1254', 'A6434', 'P7698', 'F3014', NULL, 'Enquiry on A-Level Mathematics equivalency for Computer Engineering', 'Pending', '2026-11-18 12:54:47', NULL),
('S6872', 'C-2611-1304', 'A4513', 'P7882', 'F8381', NULL, 'MUET Band 3 deadline extension request for January 2027 intake', 'Pending', '2026-11-16 13:04:36', NULL),
('S7335', 'C-2611-1200', 'A4847', 'P1354', 'F3014', 'O1307', 'Request update on FICT Information Systems Engineering review timeline', 'In Progress', '2026-11-17 12:00:34', NULL),
('S6415', 'C-2607-1423', 'A4162', 'P3138', 'F3014', 'O7995', 'Hostel registration steps after receiving offer letter', 'Resolved', '2026-07-15 14:23:25', '2026-07-15 15:13:53'),
('S6134', 'C-2609-0924', 'A3694', 'P9425', 'F3014', 'O1307', 'Diploma credit transfer subject exemption list for CN programme', 'Resolved', '2026-09-18 09:24:01', '2026-09-18 09:41:41');

-- 7. Conversation Messages (72 records)
INSERT INTO `conversation_messages`
(`message_id`, `request_id`, `sender_type`, `sender_name`, `message_text`, `sent_at`)
VALUES

('M9960', 'S6872', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-16 13:00:37'),
('M6453', 'S6887', 'System', 'System', 'Ticket C-2611-0947 assigned to Lim Jia Hui (O7677).', '2026-11-14 09:53:24'),
('M6774', 'S5069', 'System', 'System', 'Ticket C-2611-1322 assigned to Priya Nair a/p Subramaniam (O1479).', '2026-11-13 13:27:56'),
('M1966', 'S6872', 'System', 'System', 'Support request C-2611-1304 created (Status: Pending). Waiting for an available Admissions Officer.', '2026-11-16 13:04:36'),
('M9951', 'S5735', 'Officer', 'Daniel Wong Kah Chun', 'Hello Divya Shree a/p Ganesan, I have verified your enquiry regarding ''MBBS interview dress code and required original certificates'' and updated the required notes on your application.', '2026-08-06 15:09:16'),
('M5176', 'S7287', 'Officer', 'Daniel Wong Kah Chun', 'Hello Khoo Yi Ting, I have verified your enquiry regarding ''Appeal and alternative Science programme advice after MBBS rejection'' and updated the required notes on your application.', '2026-09-19 14:36:49'),
('M3850', 'S5735', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-08-06 14:59:14'),
('M3666', 'S9812', 'System', 'System', 'Support request C-2611-1428 created (Status: Pending). Waiting for an available Admissions Officer.', '2026-11-25 14:28:43'),
('M9937', 'S7407', 'Applicant', 'Ooi Sheng Yang', 'Okay, I will stay online while waiting for an officer to join.', '2026-11-18 12:57:09'),
('M9696', 'S2182', 'Applicant', 'Muhammad Danish bin Hakim', 'That answers everything clearly. Thank you so much!', '2026-08-17 13:09:35'),
('M1904', 'S3390', 'Officer', 'Nurul Aina binti Razak', 'Hello Nurul Huda binti Ahmad, I have verified your enquiry regarding ''Submitted STPM Mathematics certified copy - requesting status update'' and updated the required notes on your application.', '2026-08-26 13:15:15'),
('M3810', 'S5436', 'Applicant', 'Shalini a/p Selvam', 'Thank you! Could you confirm the next step and expected timeframe?', '2026-11-21 14:17:49'),
('M3310', 'S3390', 'Applicant', 'Nurul Huda binti Ahmad', 'That answers everything clearly. Thank you so much!', '2026-08-26 13:31:30'),
('M8641', 'S7590', 'Officer', 'Muhammad Syafiq bin Ismail', 'Hello Farah Nadia binti Salleh, I am Muhammad Syafiq bin Ismail from UTAR Admissions. I can see your earlier messages and am checking your case now.', '2026-11-19 16:58:20'),
('M2117', 'S6134', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-09-18 09:19:28'),
('M6202', 'S2680', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-22 09:35:29'),
('M7335', 'S1097', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-15 13:50:53'),
('M6137', 'S2182', 'Officer', 'Tan Siew Ling', 'Hello Muhammad Danish bin Hakim, I have verified your enquiry regarding ''Enquiry on merit scholarship eligibility for Psychology undergraduate'' and updated the required notes on your application.', '2026-08-17 12:31:03'),
('M8701', 'S9812', 'Applicant', 'Amirul Asyraf bin Roslan', 'Okay, I will stay online while waiting for an officer to join.', '2026-11-25 14:32:18'),
('M6819', 'S5069', 'Officer', 'Priya Nair a/p Subramaniam', 'Hello Ng Jia Xuan, I have received your chat history regarding ''Cannot re-upload STPM transcript PDF due to file size error''. Reviewing your record now.', '2026-11-13 13:29:09'),
('M4596', 'S1097', 'Officer', 'Tan Siew Ling', 'Hello Suresh a/l Vikneswaran, I am Tan Siew Ling from UTAR Admissions. I can see your earlier messages and am checking your case now.', '2026-11-15 13:57:14'),
('M2617', 'S5436', 'Officer', 'Priya Nair a/p Subramaniam', 'Hello Shalini a/p Selvam, I am Priya Nair a/p Subramaniam from UTAR Admissions. I can see your earlier messages and am checking your case now.', '2026-11-21 14:13:58'),
('M1905', 'S6415', 'Applicant', 'Pang Jia Wei', 'Hi, I need assistance regarding: Hostel registration steps after receiving offer letter.', '2026-07-15 14:19:01'),
('M1380', 'S3235', 'Officer', 'Chong Wei Ming', 'Hello Tan Wei Jie, I have verified your enquiry regarding ''Confirming offer acceptance payment deadline for FICT IG'' and updated the required notes on your application.', '2026-06-01 08:41:58'),
('M9968', 'S6887', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-14 09:43:50'),
('M4162', 'S7590', 'Applicant', 'Farah Nadia binti Salleh', 'Thank you! Could you confirm the next step and expected timeframe?', '2026-11-19 17:00:31'),
('M7270', 'S6415', 'Officer', 'Nurul Aina binti Razak', 'Hello Pang Jia Wei, I have verified your enquiry regarding ''Hostel registration steps after receiving offer letter'' and updated the required notes on your application.', '2026-07-15 14:29:33'),
('M5075', 'S6415', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-07-15 14:19:16'),
('M9117', 'S7335', 'Applicant', 'Haziq Irfan bin Mazlan', 'Hi, I need assistance regarding: Request update on FICT Information Systems Engineering review timeline.', '2026-11-17 11:56:03'),
('M6127', 'S2182', 'Applicant', 'Muhammad Danish bin Hakim', 'Hi, I need assistance regarding: Enquiry on merit scholarship eligibility for Psychology undergraduate.', '2026-08-17 12:17:43'),
('M1866', 'S6134', 'Applicant', 'Lim Jun Kai', 'Hi, I need assistance regarding: Diploma credit transfer subject exemption list for CN programme.', '2026-09-18 09:19:18'),
('M2354', 'S6872', 'Applicant', 'Kok Jun Xian', 'Hi, I need assistance regarding: MUET Band 3 deadline extension request for January 2027 intake.', '2026-11-16 13:00:09'),
('M8415', 'S6887', 'Officer', 'Lim Jia Hui', 'Hello Goh Kar Sheng, I have received your chat history regarding ''Can I submit MUET Band 3 slip after conditional offer?''. Reviewing your record now.', '2026-11-14 09:54:43'),
('M4765', 'S5735', 'Applicant', 'Divya Shree a/p Ganesan', 'That answers everything clearly. Thank you so much!', '2026-08-06 15:31:29'),
('M9417', 'S7335', 'Applicant', 'Haziq Irfan bin Mazlan', 'Thank you! Could you confirm the next step and expected timeframe?', '2026-11-17 12:06:27'),
('M7848', 'S2182', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-08-17 12:18:05'),
('M9866', 'S7407', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-18 12:50:44'),
('M9690', 'S9812', 'Applicant', 'Amirul Asyraf bin Roslan', 'Hi, I need assistance regarding: Clarification on certified copy of SPM English certificate.', '2026-11-25 14:24:22'),
('M7036', 'S9714', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-17 15:39:17'),
('M4930', 'S7287', 'Applicant', 'Khoo Yi Ting', 'That answers everything clearly. Thank you so much!', '2026-09-19 14:54:51'),
('M9693', 'S7287', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-09-19 14:25:26'),
('M9924', 'S9714', 'Applicant', 'Nur Syahirah binti Kamal', 'Hi, I need assistance regarding: Certified true copy stamping requirements for SPM certificate.', '2026-11-17 15:38:55'),
('M9383', 'S7590', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-19 16:48:39'),
('M6543', 'S7335', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-17 11:56:18'),
('M6908', 'S9812', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-25 14:24:43'),
('M2504', 'S3235', 'Applicant', 'Tan Wei Jie', 'That answers everything clearly. Thank you so much!', '2026-06-01 09:15:19'),
('M5291', 'S7287', 'Applicant', 'Khoo Yi Ting', 'Hi, I need assistance regarding: Appeal and alternative Science programme advice after MBBS rejection.', '2026-09-19 14:25:11'),
('M5910', 'S3390', 'Applicant', 'Nurul Huda binti Ahmad', 'Hi, I need assistance regarding: Submitted STPM Mathematics certified copy - requesting status update.', '2026-08-26 13:06:44'),
('M3345', 'S1097', 'Applicant', 'Suresh a/l Vikneswaran', 'Hi, I need assistance regarding: Diploma credit exemption eligibility for Computer Science.', '2026-11-15 13:50:41'),
('M6174', 'S1097', 'Applicant', 'Suresh a/l Vikneswaran', 'Thank you! Could you confirm the next step and expected timeframe?', '2026-11-15 14:01:22'),
('M1859', 'S6415', 'Applicant', 'Pang Jia Wei', 'That answers everything clearly. Thank you so much!', '2026-07-15 15:11:11'),
('M7627', 'S7335', 'Officer', 'Chong Wei Ming', 'Hello Haziq Irfan bin Mazlan, I am Chong Wei Ming from UTAR Admissions. I can see your earlier messages and am checking your case now.', '2026-11-17 12:04:03'),
('M6073', 'S5735', 'Applicant', 'Divya Shree a/p Ganesan', 'Hi, I need assistance regarding: MBBS interview dress code and required original certificates.', '2026-08-06 14:59:07'),
('M3671', 'S6887', 'Applicant', 'Goh Kar Sheng', 'Hi, I need assistance regarding: Can I submit MUET Band 3 slip after conditional offer?.', '2026-11-14 09:43:25'),
('M1528', 'S6872', 'Applicant', 'Kok Jun Xian', 'Okay, I will stay online while waiting for an officer to join.', '2026-11-16 13:07:53'),
('M7206', 'S9714', 'System', 'System', 'Ticket C-2611-1544 assigned to Nurul Aina binti Razak (O7995).', '2026-11-17 15:47:32'),
('M7955', 'S2680', 'System', 'System', 'Support request C-2611-0940 created (Status: Pending). Waiting for an available Admissions Officer.', '2026-11-22 09:40:31'),
('M7254', 'S5436', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-21 14:07:18'),
('M3118', 'S5069', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-11-13 13:18:56'),
('M3701', 'S2680', 'Applicant', 'Cheong Hui Min', 'Hi, I need assistance regarding: Checking estimated review time for Business Information Systems intake.', '2026-11-22 09:35:03'),
('M6629', 'S9714', 'Officer', 'Nurul Aina binti Razak', 'Hello Nur Syahirah binti Kamal, I have received your chat history regarding ''Certified true copy stamping requirements for SPM certificate''. Reviewing your record now.', '2026-11-17 15:49:17'),
('M3122', 'S3390', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-08-26 13:06:52'),
('M1856', 'S3235', 'Chatbot', 'UTAR Admission Bot', 'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.', '2026-06-01 08:33:04'),
('M2121', 'S3235', 'Applicant', 'Tan Wei Jie', 'Hi, I need assistance regarding: Confirming offer acceptance payment deadline for FICT IG.', '2026-06-01 08:32:39'),
('M9816', 'S5436', 'Applicant', 'Shalini a/p Selvam', 'Hi, I need assistance regarding: Architecture portfolio submission format and interview schedule.', '2026-11-21 14:06:50'),
('M9343', 'S7407', 'System', 'System', 'Support request C-2611-1254 created (Status: Pending). Waiting for an available Admissions Officer.', '2026-11-18 12:54:47'),
('M8561', 'S7407', 'Applicant', 'Ooi Sheng Yang', 'Hi, I need assistance regarding: Enquiry on A-Level Mathematics equivalency for Computer Engineering.', '2026-11-18 12:50:33'),
('M5196', 'S6134', 'Applicant', 'Lim Jun Kai', 'That answers everything clearly. Thank you so much!', '2026-09-18 09:38:17'),
('M4740', 'S5069', 'Applicant', 'Ng Jia Xuan', 'Hi, I need assistance regarding: Cannot re-upload STPM transcript PDF due to file size error.', '2026-11-13 13:18:30'),
('M9826', 'S2680', 'Applicant', 'Cheong Hui Min', 'Okay, I will stay online while waiting for an officer to join.', '2026-11-22 09:41:55'),
('M5119', 'S6134', 'Officer', 'Chong Wei Ming', 'Hello Lim Jun Kai, I have verified your enquiry regarding ''Diploma credit transfer subject exemption list for CN programme'' and updated the required notes on your application.', '2026-09-18 09:29:50'),
('M1485', 'S7590', 'Applicant', 'Farah Nadia binti Salleh', 'Hi, I need assistance regarding: Official completion letter format required by THP FBF.', '2026-11-19 16:48:12');

-- 8. Email Notifications (40 records)
INSERT INTO `email_notifications`
(`notification_id`, `application_id`, `recipient_email`, `subject`, `message_body`,
 `delivery_status`, `error_message`, `sent_at`, `created_at`)
VALUES

('E2453', 'P3302', 'shaliniselvam@utar.my', '[UTAR Admission Update] ADM-202701-9410 - Status Changed to Under Review', 'Dear Shalini a/p Selvam,

Your UTAR admission application (ADM-202701-9410) for Bachelor of Science (Honours) Architecture has been updated from ''Submitted'' to ''Under Review''.
Remarks: Architecture portfolio under assessment by LKC FES panel.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-07-18 15:20:37', '2026-07-18 15:20:10'),
('E2496', 'P4558', 'wongmeiling@utar.my', '[UTAR Admission Update] ADM-202606-9061 - Status Changed to Under Review', 'Dear Wong Mei Ling,

Your UTAR admission application (ADM-202606-9061) for Bachelor of Science (Honours) Biomedical Science has been updated from ''Submitted'' to ''Under Review''.
Remarks: Verifying Biology and Chemistry credits.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-02-06 16:14:10', '2026-02-06 16:13:49'),
('E5643', 'P1294', 'sitiaisyahzulkifli@utar.my', '[UTAR Admission Update] ADM-202606-6449 - Status Changed to Under Review', 'Dear Siti Aisyah binti Zulkifli,

Your UTAR admission application (ADM-202606-6449) for Bachelor of Accounting (Honours) has been updated from ''Submitted'' to ''Under Review''.
Remarks: Checking FAM Accounting entry criteria.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-03-15 12:00:23', '2026-03-15 12:00:13'),
('E7756', 'P5714', 'tanweijie@utar.my', '[UTAR Admission Update] ADM-202606-7348 - Status Changed to Under Review', 'Dear Tan Wei Jie,

Your UTAR admission application (ADM-202606-7348) for Bachelor of Information Systems (Honours) Information Systems Engineering has been updated from ''Submitted'' to ''Under Review''.
Remarks: Academic transcripts received and under FICT evaluation.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Failed', 'SMTP 421: Temporary mail server timeout during Nodemailer dispatch.', NULL, '2026-05-18 14:35:31'),
('E1820', 'P3333', 'khooyiting@utar.my', '[UTAR Admission Update] ADM-202606-8141 - Status Changed to Rejected', 'Dear Khoo Yi Ting,

Your UTAR admission application (ADM-202606-8141) for Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.) has been updated from ''Under Review'' to ''Rejected''.
Remarks: Does not meet minimum Chemistry/Biology grade requirement for MBBS. Biomedical Science suggested.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-03-25 15:25:57', '2026-03-25 15:25:40'),
('E8919', 'P5714', 'tanweijie@utar.my', '[UTAR Admission Update] ADM-202606-7348 - Status Changed to Approved', 'Dear Tan Wei Jie,

Your UTAR admission application (ADM-202606-7348) for Bachelor of Information Systems (Honours) Information Systems Engineering has been updated from ''Under Review'' to ''Approved''.
Remarks: Offer letter issued for Information Systems Engineering (Kampar Campus).

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Sent', NULL, '2026-05-21 09:30:30', '2026-05-21 09:29:52'),
('E1419', 'P3204', 'nurulhudaahmad@utar.my', '[UTAR Admission Update] ADM-202606-6437 - Status Changed to Additional Documents Required', 'Dear Nurul Huda binti Ahmad,

Your UTAR admission application (ADM-202606-6437) for Bachelor of Science (Honours) Software Engineering has been updated from ''Submitted'' to ''Additional Documents Required''.
Remarks: Please upload certified true copy of STPM Mathematics result.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Failed', 'SMTP 550: Test sandbox mailbox quota reached.', NULL, '2026-02-07 10:26:27'),
('E2582', 'P4086', 'chanpeishan@utar.my', '[UTAR Admission Update] ADM-202610-7312 - Status Changed to Additional Documents Required', 'Dear Chan Pei Shan,

Your UTAR admission application (ADM-202610-7312) for Bachelor of Science (Honours) Biotechnology has been updated from ''Submitted'' to ''Additional Documents Required''.
Remarks: Please upload passport-sized photo and signed declaration form.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Queued', NULL, NULL, '2026-08-04 15:53:03'),
('E8511', 'P6843', 'ngjiaxuan@utar.my', '[UTAR Admission Update] ADM-202610-9803 - Status Changed to Additional Documents Required', 'Dear Ng Jia Xuan,

Your UTAR admission application (ADM-202610-9803) for Bachelor of Mechanical Engineering with Honours has been updated from ''Under Review'' to ''Additional Documents Required''.
Remarks: Uploaded STPM transcript is blurry. Please re-upload a clear PDF scan.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-05-25 13:00:38', '2026-05-25 13:00:26'),
('E3955', 'P3204', 'nurulhudaahmad@utar.my', '[UTAR Admission Update] ADM-202606-6437 - Status Changed to Approved', 'Dear Nurul Huda binti Ahmad,

Your UTAR admission application (ADM-202606-6437) for Bachelor of Science (Honours) Software Engineering has been updated from ''Additional Documents Required'' to ''Approved''.
Remarks: Additional document verified. Admission approved and offer letter issued.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-02-10 12:59:03', '2026-02-10 12:58:26'),
('E1838', 'P9648', 'muhammaddanish@utar.my', '[UTAR Admission Update] ADM-202606-7804 - Status Changed to Approved', 'Dear Muhammad Danish bin Hakim,

Your UTAR admission application (ADM-202606-7804) for Bachelor of Social Science (Honours) Psychology has been updated from ''Under Review'' to ''Approved''.
Remarks: Offer letter issued for FAS Kampar Campus.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-01-29 11:54:35', '2026-01-29 11:53:56'),
('E7961', 'P9648', 'muhammaddanish@utar.my', '[UTAR Admission Update] ADM-202606-7804 - Status Changed to Under Review', 'Dear Muhammad Danish bin Hakim,

Your UTAR admission application (ADM-202606-7804) for Bachelor of Social Science (Honours) Psychology has been updated from ''Submitted'' to ''Under Review''.
Remarks: Reviewing Psychology programme eligibility.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Sent', NULL, '2026-01-24 15:34:04', '2026-01-24 15:33:53'),
('E7818', 'P6031', 'navinrajkrishnan@utar.my', '[UTAR Admission Update] ADM-202606-2598 - Status Changed to Rejected', 'Dear Navin Raj a/l Krishnan,

Your UTAR admission application (ADM-202606-2598) for Bachelor of Mechanical Engineering with Honours has been updated from ''Under Review'' to ''Rejected''.
Remarks: Minimum Mathematics and Physics grade requirement not met for direct degree entry.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-02-20 12:48:09', '2026-02-20 12:47:44'),
('E9214', 'P2039', 'gohkarsheng@utar.my', '[UTAR Admission Update] ADM-202610-5145 - Status Changed to Additional Documents Required', 'Dear Goh Kar Sheng,

Your UTAR admission application (ADM-202610-5145) for Bachelor of International Business (Honours) has been updated from ''Under Review'' to ''Additional Documents Required''.
Remarks: Missing MUET result slip. Please submit MUET Band 3 or equivalent.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-04-29 12:39:29', '2026-04-29 12:39:06'),
('E3858', 'P9139', 'divyashreeganesan@utar.my', '[UTAR Admission Update] ADM-202610-8966 - Status Changed to Under Review', 'Dear Divya Shree a/p Ganesan,

Your UTAR admission application (ADM-202610-8966) for Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.) has been updated from ''Submitted'' to ''Under Review''.
Remarks: Shortlisted for MBBS admission interview.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-07-19 13:26:52', '2026-07-19 13:26:19'),
('E3131', 'P1544', 'lohpeiwen@utar.my', '[UTAR Admission Update] ADM-202610-8271 - Status Changed to Rejected', 'Dear Loh Pei Wen,

Your UTAR admission application (ADM-202610-8271) for Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.) has been updated from ''Submitted'' to ''Rejected''.
Remarks: MBBS intake quota reached and interview score below threshold.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-06-02 10:15:56', '2026-06-02 10:15:44'),
('E5541', 'P1684', 'sureshvikneswaran@utar.my', '[UTAR Admission Update] ADM-202701-5144 - Status Changed to Under Review', 'Dear Suresh a/l Vikneswaran,

Your UTAR admission application (ADM-202701-5144) for Bachelor of Computer Science (Honours) has been updated from ''Submitted'' to ''Under Review''.
Remarks: DACE verifying Diploma in Computer Science equivalency.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-10-03 12:05:47', '2026-10-03 12:05:30'),
('E7642', 'P1592', 'chuaxinyi@utar.my', '[UTAR Admission Update] ADM-202606-4362 - Status Changed to Under Review', 'Dear Chua Xin Yi,

Your UTAR admission application (ADM-202606-4362) for Bachelor of Arts (Honours) Digital Animation has been updated from ''Submitted'' to ''Under Review''.
Remarks: Reviewing creative portfolio and academic transcripts.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Queued', NULL, NULL, '2026-02-08 16:43:15'),
('E8635', 'P2039', 'gohkarsheng@utar.my', '[UTAR Admission Update] ADM-202610-5145 - Status Changed to Under Review', 'Dear Goh Kar Sheng,

Your UTAR admission application (ADM-202610-5145) for Bachelor of International Business (Honours) has been updated from ''Submitted'' to ''Under Review''.
Remarks: Evaluating Diploma transcript for International Business.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-04-27 14:47:08', '2026-04-27 14:46:38'),
('E8672', 'P6843', 'ngjiaxuan@utar.my', '[UTAR Admission Update] ADM-202610-9803 - Status Changed to Under Review', 'Dear Ng Jia Xuan,

Your UTAR admission application (ADM-202610-9803) for Bachelor of Mechanical Engineering with Honours has been updated from ''Submitted'' to ''Under Review''.
Remarks: Reviewing Physics and Additional Mathematics grades.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-05-20 08:48:55', '2026-05-20 08:48:28'),
('E8075', 'P4048', 'nursyahirahkamal@utar.my', '[UTAR Admission Update] ADM-202701-6334 - Status Changed to Additional Documents Required', 'Dear Nur Syahirah binti Kamal,

Your UTAR admission application (ADM-202701-6334) for Bachelor of Science (Honours) Software Engineering has been updated from ''Under Review'' to ''Additional Documents Required''.
Remarks: Please upload certified true copy of SPM certificate and MyKad.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Sent', NULL, '2026-08-11 12:38:06', '2026-08-11 12:37:42'),
('E8262', 'P1294', 'sitiaisyahzulkifli@utar.my', '[UTAR Admission Update] ADM-202606-6449 - Status Changed to Approved', 'Dear Siti Aisyah binti Zulkifli,

Your UTAR admission application (ADM-202606-6449) for Bachelor of Accounting (Honours) has been updated from ''Under Review'' to ''Approved''.
Remarks: Admission approved for Sungai Long Campus.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Sent', NULL, '2026-03-20 15:34:06', '2026-03-20 15:33:45'),
('E8759', 'P7698', 'ooishengyang@utar.my', '[UTAR Admission Update] ADM-202701-5534 - Status Changed to Under Review', 'Dear Ooi Sheng Yang,

Your UTAR admission application (ADM-202701-5534) for Bachelor of Information Technology (Honours) Computer Engineering has been updated from ''Submitted'' to ''Under Review''.
Remarks: Verifying A-Level Mathematics and Physics results.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-11-03 15:40:07', '2026-11-03 15:39:55'),
('E4566', 'P7672', 'izzatfirdausazman@utar.my', '[UTAR Admission Update] ADM-202701-4823 - Status Changed to Under Review', 'Dear Izzat Firdaus bin Azman,

Your UTAR admission application (ADM-202701-4823) for Bachelor of Building and Property Management (Honours) has been updated from ''Submitted'' to ''Under Review''.
Remarks: Checking Building and Property Management entry requirements.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Sent', NULL, '2026-09-11 15:11:24', '2026-09-11 15:10:45'),
('E9683', 'P4916', 'amirulasyrafroslan@utar.my', '[UTAR Admission Update] ADM-202610-9140 - Status Changed to Under Review', 'Dear Amirul Asyraf bin Roslan,

Your UTAR admission application (ADM-202610-9140) for Bachelor of Information Systems (Honours) Business Information Systems has been updated from ''Submitted'' to ''Under Review''.
Remarks: Initial document screening in progress.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Queued', NULL, NULL, '2026-09-06 11:05:27'),
('E9809', 'P4558', 'wongmeiling@utar.my', '[UTAR Admission Update] ADM-202606-9061 - Status Changed to Approved', 'Dear Wong Mei Ling,

Your UTAR admission application (ADM-202606-9061) for Bachelor of Science (Honours) Biomedical Science has been updated from ''Under Review'' to ''Approved''.
Remarks: Admission approved for Faculty of Science.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-02-07 09:28:34', '2026-02-07 09:28:28'),
('E8817', 'P9425', 'limjunkai@utar.my', '[UTAR Admission Update] ADM-202610-7855 - Status Changed to Under Review', 'Dear Lim Jun Kai,

Your UTAR admission application (ADM-202610-7855) for Bachelor of Information Technology (Honours) Communications and Networking has been updated from ''Submitted'' to ''Under Review''.
Remarks: Reviewing Diploma in IT credit transfer eligibility.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-08-29 11:55:05', '2026-08-29 11:54:40'),
('E7788', 'P3348', 'yapziqing@utar.my', '[UTAR Admission Update] ADM-202701-6003 - Status Changed to Under Review', 'Dear Yap Zi Qing,

Your UTAR admission application (ADM-202701-6003) for Bachelor of Science (Honours) Actuarial Science has been updated from ''Submitted'' to ''Under Review''.
Remarks: Evaluating Actuarial Science Mathematics prerequisites.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Sent', NULL, '2026-10-06 08:45:28', '2026-10-06 08:45:23'),
('E3914', 'P4916', 'amirulasyrafroslan@utar.my', '[UTAR Admission Update] ADM-202610-9140 - Status Changed to Additional Documents Required', 'Dear Amirul Asyraf bin Roslan,

Your UTAR admission application (ADM-202610-9140) for Bachelor of Information Systems (Honours) Business Information Systems has been updated from ''Under Review'' to ''Additional Documents Required''.
Remarks: Please upload certified copy of SPM English certificate and IC copy.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-09-11 14:22:01', '2026-09-11 14:21:29'),
('E6836', 'P9425', 'limjunkai@utar.my', '[UTAR Admission Update] ADM-202610-7855 - Status Changed to Approved', 'Dear Lim Jun Kai,

Your UTAR admission application (ADM-202610-7855) for Bachelor of Information Technology (Honours) Communications and Networking has been updated from ''Under Review'' to ''Approved''.
Remarks: Approved with Year 1 credit transfer assessment complete.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-09-03 16:21:48', '2026-09-03 16:21:13'),
('E3559', 'P4579', 'liewwenxuan@utar.my', '[UTAR Admission Update] ADM-202701-9664 - Status Changed to Under Review', 'Dear Liew Wen Xuan,

Your UTAR admission application (ADM-202701-9664) for Bachelor of Science (Honours) Food Science has been updated from ''Submitted'' to ''Under Review''.
Remarks: Faculty of Science admissions review in progress.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-07-20 08:56:58', '2026-07-20 08:56:20'),
('E1326', 'P1445', 'leezhihao@utar.my', '[UTAR Admission Update] ADM-202606-4156 - Status Changed to Under Review', 'Dear Lee Zhi Hao,

Your UTAR admission application (ADM-202606-4156) for Bachelor of Computer Science (Honours) has been updated from ''Submitted'' to ''Under Review''.
Remarks: Reviewing UEC and SPM qualifications.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Failed', 'SMTP ECONNECTION: Connection reset by peer while sending alert.', NULL, '2026-04-04 13:24:30'),
('E3511', 'P1592', 'chuaxinyi@utar.my', '[UTAR Admission Update] ADM-202606-4362 - Status Changed to Approved', 'Dear Chua Xin Yi,

Your UTAR admission application (ADM-202606-4362) for Bachelor of Arts (Honours) Digital Animation has been updated from ''Under Review'' to ''Approved''.
Remarks: Portfolio accepted. Offer letter issued for FCI Sungai Long Campus.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-02-12 14:24:10', '2026-02-12 14:23:45'),
('E5756', 'P1445', 'leezhihao@utar.my', '[UTAR Admission Update] ADM-202606-4156 - Status Changed to Approved', 'Dear Lee Zhi Hao,

Your UTAR admission application (ADM-202606-4156) for Bachelor of Computer Science (Honours) has been updated from ''Under Review'' to ''Approved''.
Remarks: Offer letter issued. Please complete acceptance before deadline.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-04-07 12:32:26', '2026-04-07 12:32:15'),
('E2309', 'P9139', 'divyashreeganesan@utar.my', '[UTAR Admission Update] ADM-202610-8966 - Status Changed to Approved', 'Dear Divya Shree a/p Ganesan,

Your UTAR admission application (ADM-202610-8966) for Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.) has been updated from ''Under Review'' to ''Approved''.
Remarks: Passed MBBS interview panel. Conditional offer letter issued.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-07-24 15:39:51', '2026-07-24 15:39:24'),
('E5634', 'P3991', 'harithdanielyusof@utar.my', '[UTAR Admission Update] ADM-202701-9356 - Status Changed to Under Review', 'Dear Harith Daniel bin Yusof,

Your UTAR admission application (ADM-202701-9356) for Bachelor of Communication (Honours) Public Relations has been updated from ''Submitted'' to ''Under Review''.
Remarks: Evaluating English credit for Public Relations programme.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-09-07 13:17:33', '2026-09-07 13:17:06'),
('E3207', 'P8563', 'puteribalqisfaizal@utar.my', '[UTAR Admission Update] ADM-202701-1783 - Status Changed to Under Review', 'Dear Puteri Balqis binti Faizal,

Your UTAR admission application (ADM-202701-1783) for Bachelor of Engineering (Honours) Petrochemical Engineering has been updated from ''Submitted'' to ''Under Review''.
Remarks: Checking Chemistry credit and STPM CGPA for Petrochemical Engineering.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-07-11 12:46:45', '2026-07-11 12:46:13'),
('E7303', 'P9466', 'teohyongkang@utar.my', '[UTAR Admission Update] ADM-202701-1732 - Status Changed to Under Review', 'Dear Teoh Yong Kang,

Your UTAR admission application (ADM-202701-1732) for Bachelor of Marketing (Honours) has been updated from ''Submitted'' to ''Under Review''.
Remarks: Reviewing UEC qualifications for Marketing programme.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-09-18 15:57:45', '2026-09-18 15:57:39'),
('E1758', 'P6031', 'navinrajkrishnan@utar.my', '[UTAR Admission Update] ADM-202606-2598 - Status Changed to Under Review', 'Dear Navin Raj a/l Krishnan,

Your UTAR admission application (ADM-202606-2598) for Bachelor of Mechanical Engineering with Honours has been updated from ''Submitted'' to ''Under Review''.
Remarks: Reviewing Engineering Mathematics prerequisites.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Delivered', NULL, '2026-02-16 16:40:08', '2026-02-16 16:39:45'),
('E2431', 'P7254', 'keshavmohan@utar.my', '[UTAR Admission Update] ADM-202610-2170 - Status Changed to Additional Documents Required', 'Dear Keshav a/l Mohan,

Your UTAR admission application (ADM-202610-2170) for Bachelor of Engineering (Honours) Environmental Engineering has been updated from ''Submitted'' to ''Additional Documents Required''.
Remarks: Please submit certified copy of Matriculation final semester results.

Regards,
UTAR Division of Admissions and Credit Evaluation (DACE)', 'Failed', 'SMTP 450: Mailbox temporarily unavailable; pending retry.', NULL, '2026-06-20 15:59:37');

SET FOREIGN_KEY_CHECKS = 1;
