CREATE DATABASE IF NOT EXISTS utar_admission_bot;
USE utar_admission_bot;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS program_change_logs;
DROP TABLE IF EXISTS career_prospects;
DROP TABLE IF EXISTS subjects;
DROP TABLE IF EXISTS programs;
DROP TABLE IF EXISTS faculties;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE faculties (
    faculty_id INT AUTO_INCREMENT PRIMARY KEY,
    faculty_code VARCHAR(20) NOT NULL UNIQUE,
    faculty_name VARCHAR(150) NOT NULL,
    description TEXT,
    official_url VARCHAR(255) NOT NULL
);

CREATE TABLE programs (
    program_id VARCHAR(20) PRIMARY KEY,
    program_code VARCHAR(30) NOT NULL UNIQUE,
    program_name VARCHAR(200) NOT NULL,
    faculty_id INT NOT NULL,
    study_level ENUM('Foundation', 'Diploma', 'Bachelor', 'Master', 'PhD') NOT NULL,
    study_mode VARCHAR(50) DEFAULT 'Full-time',
    duration VARCHAR(100) NULL,
    official_source_url VARCHAR(255) NOT NULL,
    source_publication_date DATE NULL,
    last_checked_date DATE NOT NULL,
    checked_by VARCHAR(100) NOT NULL,
    approval_status ENUM('approved', 'pending_review') DEFAULT 'pending_review',
    FOREIGN KEY (faculty_id) REFERENCES faculties(faculty_id)
);

CREATE TABLE subjects (
    subject_id INT AUTO_INCREMENT PRIMARY KEY,
    program_id VARCHAR(20) NOT NULL,
    subject_code VARCHAR(20) NULL,
    subject_name VARCHAR(150) NOT NULL,
    study_year VARCHAR(30) NULL,
    FOREIGN KEY (program_id) REFERENCES programs(program_id) ON DELETE CASCADE
);

CREATE TABLE career_prospects (
    career_id INT AUTO_INCREMENT PRIMARY KEY,
    program_id VARCHAR(20) NOT NULL,
    career_title VARCHAR(150) NOT NULL,
    FOREIGN KEY (program_id) REFERENCES programs(program_id) ON DELETE CASCADE
);

CREATE TABLE program_change_logs (
    log_id INT AUTO_INCREMENT PRIMARY KEY,
    program_id VARCHAR(20) NOT NULL,
    changed_by VARCHAR(100) NOT NULL,
    change_summary TEXT NOT NULL,
    source_used VARCHAR(255) NOT NULL,
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (program_id) REFERENCES programs(program_id) ON DELETE CASCADE
);

-- ============================================================
-- All Official UTAR Faculties & Academic Units
-- ============================================================
INSERT INTO faculties (faculty_code, faculty_name, description, official_url) VALUES
('FICT', 'Faculty of Information and Communication Technology', 'Computing, networking, cybersecurity, and information systems programmes (Kampar Campus).', 'https://fict.utar.edu.my/'),
('FAM', 'Faculty of Accountancy and Management', 'Accounting, finance, economics, and management programmes (Sungai Long Campus).', 'https://fam.utar.edu.my/'),
('FAS', 'Faculty of Arts and Social Science', 'Communication, psychology, counselling, and English language programmes (Kampar Campus).', 'https://fas.utar.edu.my/'),
('FBF', 'Teh Hong Piow Faculty of Business and Finance', 'Business administration, banking, finance, accounting, and marketing programmes (Kampar Campus).', 'https://fbf.utar.edu.my/'),
('FCI', 'Faculty of Creative Industries', 'Digital animation, game design, broadcasting, corporate communication, and media programmes (Sungai Long Campus).', 'https://fci.utar.edu.my/'),
('FCS', 'Faculty of Chinese Studies', 'Chinese studies and applied Chinese language programmes (Kampar & Sungai Long Campuses).', 'https://fcs.utar.edu.my/'),
('FE', 'Faculty of Education', 'TESL and early childhood education programmes (Sungai Long Campus).', 'https://study.utar.edu.my/ug-programme-faculty.php'),
('FEGT', 'Faculty of Engineering and Green Technology', 'Petrochemical, environmental, electronic, industrial engineering, and construction management programmes (Kampar Campus).', 'https://fegt.utar.edu.my/'),
('FSc', 'Faculty of Science', 'Agricultural, biological, biomedical, chemical, food science, and analytics programmes (Kampar Campus).', 'https://fsc.utar.edu.my/'),
('LKC FES', 'Lee Kong Chian Faculty of Engineering and Science', 'Engineering, architecture, quantity surveying, actuarial science, software engineering, and applied science programmes (Sungai Long Campus).', 'https://lkcfes.utar.edu.my/'),
('MK FMHS', 'M. Kandiah Faculty of Medicine and Health Sciences', 'Medicine (MBBS), Chinese medicine, nursing, and physiotherapy programmes (Sungai Long Campus).', 'https://fmhs.utar.edu.my/'),
('IPSR', 'Institute of Postgraduate Studies and Research', 'University-wide Master and PhD research and coursework programmes across Kampar & Sungai Long Campuses.', 'https://ipsr.utar.edu.my/'),
('CFS', 'Centre for Foundation Studies', 'Pre-university Foundation in Arts and Foundation in Science programmes (Kampar & Sungai Long Campuses).', 'https://cfs.utar.edu.my/');

-- ============================================================
-- Official UTAR Programmes (127 total: Foundation, Bachelor, Master, PhD, PG Diploma)
-- ============================================================
INSERT INTO programs (program_id, program_code, program_name, faculty_id, study_level, study_mode, duration, official_source_url, last_checked_date, checked_by, approval_status) VALUES
('P001', 'FIA', 'Foundation in Arts', 13, 'Foundation', 'Full-time', '1 year', 'https://study.utar.edu.my/foundation.php', '2026-11-29', 'Admin', 'approved'),
('P002', 'FIS', 'Foundation in Science', 13, 'Foundation', 'Full-time', '1 year', 'https://study.utar.edu.my/foundation.php', '2026-11-29', 'Admin', 'approved'),
('P003', 'ACC', 'Bachelor of Accounting (Honours)', 2, 'Bachelor', 'Full-time', '4 years', 'https://study.utar.edu.my/accounting.php', '2026-11-29', 'Admin', 'approved'),
('P004', 'BUILDING-PROPERTY-MA', 'Bachelor of Building and Property Management (Honours)', 2, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/building-property-management.php', '2026-11-29', 'Admin', 'approved'),
('P005', 'GLOBAL-ECONOMICS', 'Bachelor of Economics (Honours) Global Economics', 2, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/global-economics.php', '2026-11-29', 'Admin', 'approved'),
('P006', 'FINANCIAL-TECHNOLOGY', 'Bachelor of Finance (Financial Technology) with Honours', 2, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/financial-technology.php', '2026-11-29', 'Admin', 'approved'),
('P007', 'INTERNATIONAL-BUSINE', 'Bachelor of International Business (Honours)', 2, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/international-business.php', '2026-11-29', 'Admin', 'approved'),
('P008', 'ENGLISH-LANGUAGE', 'Bachelor of Arts (Honours) English Language', 3, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/english-language.php', '2026-11-29', 'Admin', 'approved'),
('P009', 'ADVERTISING', 'Bachelor of Communication (Honours) Advertising', 3, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/advertising.php', '2026-11-29', 'Admin', 'approved'),
('P010', 'JOURNALISM', 'Bachelor of Communication (Honours) Journalism', 3, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/journalism.php', '2026-11-29', 'Admin', 'approved'),
('P011', 'PUBLIC-RELATIONS', 'Bachelor of Communication (Honours) Public Relations', 3, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/public-relations.php', '2026-11-29', 'Admin', 'approved'),
('P012', 'GUIDANCE-COUNSELLING', 'Bachelor of Social Science (Honours) Guidance and Counselling', 3, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/guidance-counselling.php', '2026-11-29', 'Admin', 'approved'),
('P013', 'PSYCHOLOGY', 'Bachelor of Social Science (Honours) Psychology', 3, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/psychology.php', '2026-11-29', 'Admin', 'approved'),
('P014', 'DIGITAL-ANIMATION', 'Bachelor of Arts (Honours) Digital Animation', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/digital-animation.php', '2026-11-29', 'Admin', 'approved'),
('P015', 'GAME-DESIGN', 'Bachelor of Arts (Honours) Game Design', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/game-design.php', '2026-11-29', 'Admin', 'approved'),
('P016', 'GRAPHIC-DESIGN-MULTI', 'Bachelor of Arts (Honours) Graphic Design and Multimedia', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/graphic-design-multimedia.php', '2026-11-29', 'Admin', 'approved'),
('P017', 'JOURNALISM-CHINESE-M', 'Bachelor of Arts (Honours) Journalism in Chinese Media', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/journalism-chinese-media.php', '2026-11-29', 'Admin', 'approved'),
('P018', 'BROADCASTING', 'Bachelor of Communication (Honours) Broadcasting', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/broadcasting.php', '2026-11-29', 'Admin', 'approved'),
('P019', 'CORPORATE-COMMUNICAT', 'Bachelor in Corporate Communication (Honours)', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/corporate-communication.php', '2026-11-29', 'Admin', 'approved'),
('P020', 'MEDIA-CREATIVE-STUDI', 'Bachelor in Creative Media (Honours)', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/media-creative-studies.php', '2026-11-29', 'Admin', 'approved'),
('P021', 'GAME-DEVELOPMENT', 'Bachelor of Science (Honours) Game Development', 5, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/game-development.php', '2026-11-29', 'Admin', 'approved'),
('P022', 'ENGLISH-EDUCATION', 'Bachelor of Education in Teaching English as a Second Language (TESL) with Honours', 7, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/english-education.php', '2026-11-29', 'Admin', 'approved'),
('P023', 'EARLY-CHILDHOOD-EDUC', 'Bachelor of Early Childhood Education (Honours)', 7, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/early-childhood-education.php', '2026-11-29', 'Admin', 'approved'),
('P024', 'PETROCHEMICAL-ENGINE', 'Bachelor of Chemical Engineering (Process) with Honours', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/petrochemical-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P025', 'ENVIRONMENTAL-ENGINE', 'Bachelor of Civil Engineering (Environmental) with Honours', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/environmental-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P026', 'ELECTRONIC-ENGINEERI', 'Bachelor of Electronics Engineering with Honours', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/electronic-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P027', 'INDUSTRIAL-ENGINEERI', 'Bachelor of Engineering (Honours) Industrial Engineering', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/industrial-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P028', 'OSHEH', 'Bachelor of Science (Honours) Occupational Safety and Health with Environmental Health', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/OSHEH.php', '2026-11-29', 'Admin', 'approved'),
('P029', 'CONSTRUCTION-MANAGEM', 'Bachelor of Technology (Honours) Construction Management', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/construction-management.php', '2026-11-29', 'Admin', 'approved'),
('P030', 'ELECTRONIC-SYSTEMS', 'Bachelor of Technology (Honours) in Electronic Systems (WBL)', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/electronic-systems.php', '2026-11-29', 'Admin', 'approved'),
('P031', 'INDUSTRIAL-MANAGEMEN', 'Bachelor of Technology (Honours) in Industrial Management (WBL)', 8, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/industrial-management.php', '2026-11-29', 'Admin', 'approved'),
('P032', 'CS', 'Bachelor of Computer Science (Honours)', 1, 'Bachelor', 'Full-time', '3 years', 'https://study.utar.edu.my/computer-science.php', '2026-11-29', 'Admin', 'approved'),
('P033', 'BUSINESS-INFORMATION', 'Bachelor of Information Systems (Honours) (Business Information Systems)', 1, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/business-information-system.php', '2026-11-29', 'Admin', 'approved'),
('P034', 'DIGITAL-ECONOMY-TECH', 'Bachelor of Information Systems (Honours) (Digital Economy Technology)', 1, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/digital-economy-technology.php', '2026-11-29', 'Admin', 'approved'),
('P035', 'IA', 'Bachelor of Information Systems (Honours) (Information Systems Engineering)', 1, 'Bachelor', 'Full-time', '3 years', 'https://study.utar.edu.my/information-systems-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P036', 'COMMUNICATIONS-NETWO', 'Bachelor of Information Technology (Honours) (Communications and Networking)', 1, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/communications-networking.php', '2026-11-29', 'Admin', 'approved'),
('P037', 'COMPUTER-ENGINEERING', 'Bachelor of Information Technology (Honours) (Computer Engineering)', 1, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/computer-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P038', 'INDUSTRIAL-INTELLIGE', 'Bachelor of Information Technology (Honours) (Industrial Intelligent Systems) (WBL)', 1, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/industrial-intelligent-systems.php', '2026-11-29', 'Admin', 'approved'),
('P039', 'PLANTATION_MANAGEMEN', 'Bachelor of Plantation Technology (Management) with Honours', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/Plantation_Management.php', '2026-11-29', 'Admin', 'approved'),
('P040', 'AGRICULTURAL-SCIENCE', 'Bachelor of Science (Honours) Agricultural Science', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/agricultural-science.php', '2026-11-29', 'Admin', 'approved'),
('P041', 'BIOCHEMISTRY', 'Bachelor of Science (Honours) Biochemistry', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/biochemistry.php', '2026-11-29', 'Admin', 'approved'),
('P042', 'BIOMEDICAL-SCIENCE', 'Bachelor of Science (Honours) Biomedical Science', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/biomedical-science.php', '2026-11-29', 'Admin', 'approved'),
('P043', 'BIOTECHNOLOGY', 'Bachelor of Science (Honours) Biotechnology', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/biotechnology.php', '2026-11-29', 'Admin', 'approved'),
('P044', 'CHEMISTRY', 'Bachelor of Science (Honours) Chemistry', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/chemistry.php', '2026-11-29', 'Admin', 'approved'),
('P045', 'DIETETICS', 'Bachelor of Science (Honours) Dietetics', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/dietetics.php', '2026-11-29', 'Admin', 'approved'),
('P046', 'FOOD-SCIENCE', 'Bachelor of Science (Honours) Food Science', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/food-science.php', '2026-11-29', 'Admin', 'approved'),
('P047', 'LOGISTICS-INTERNATIO', 'Bachelor of Science (Honours) Logistics and International Shipping', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/logistics-international-shipping.php', '2026-11-29', 'Admin', 'approved'),
('P048', 'STATISTICAL-COMPUTIN', 'Bachelor of Science (Honours) Statistical Computing and Decision Analytics', 9, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/statistical-computing-operations-research.php', '2026-11-29', 'Admin', 'approved'),
('P049', 'ACL', 'Bachelor of Arts (Honours) Applied Chinese Language', 6, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/ACL.php', '2026-11-29', 'Admin', 'approved'),
('P050', 'CHINESE-STUDIES', 'Bachelor of Arts (Honours) Chinese Studies', 6, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/chinese-studies.php', '2026-11-29', 'Admin', 'approved'),
('P051', 'BIOMEDICAL-ENGINEERI', 'Bachelor of Biomedical Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/biomedical-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P052', 'CHEMICAL-ENGINEERING', 'Bachelor of Chemical Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/chemical-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P053', 'CIVIL-ENGINEERING', 'Bachelor of Civil Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/civil-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P054', 'ELECTRICAL-ELECTRONI', 'Bachelor of Electrical and Electronic Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/electrical-electronic-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P055', 'MATERIALS-ENGINEERIN', 'Bachelor of Materials Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/materials-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P056', 'MECHANICAL-ENGINEERI', 'Bachelor of Mechanical Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/mechanical-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P057', 'MECHATRONICS-ENGINEE', 'Bachelor of Mechatronics Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/mechatronics-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P058', 'ACTUARIAL-SCIENCE', 'Bachelor of Science (Honours) Actuarial Science', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/actuarial-science.php', '2026-11-29', 'Admin', 'approved'),
('P059', 'APPLIED-MATH-COMPUTI', 'Bachelor of Science (Honours) Applied Mathematics with Computing', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/applied-math-computing.php', '2026-11-29', 'Admin', 'approved'),
('P060', 'ARCHITECTURE', 'Bachelor of Science (Honours) Architecture', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/architecture.php', '2026-11-29', 'Admin', 'approved'),
('P061', 'FINANCIAL-MATH', 'Bachelor of Science (Honours) Financial Mathematics', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/financial-math.php', '2026-11-29', 'Admin', 'approved'),
('P062', 'PHYSICS', 'Bachelor of Science (Honours) Physics', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/physics.php', '2026-11-29', 'Admin', 'approved'),
('P063', 'QUANTITY-SURVEYING', 'Bachelor in Quantity Surveying with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/quantity-surveying.php', '2026-11-29', 'Admin', 'approved'),
('P064', 'SOFTWARE-ENGINEERING', 'Bachelor of Software Engineering (Honours)', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/software-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P065', 'SE_2U2I', 'Bachelor of Software Engineering (Honours) - 2u2i Mode', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/SE_2u2i.php', '2026-11-29', 'Admin', 'approved'),
('P066', 'TELECOMMUNICATIONS-E', 'Bachelor of Telecommunications Engineering with Honours', 10, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/telecommunications-engineering.php', '2026-11-29', 'Admin', 'approved'),
('P067', 'CHINESE-MEDICINE', 'Bachelor of Chinese Medicine (Honours)', 11, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/chinese-medicine.php', '2026-11-29', 'Admin', 'approved'),
('P068', 'MBBS', 'Bachelor of Medicine and Bachelor of Surgery (M.B.B.S.)', 11, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/medicine-surgery.php', '2026-11-29', 'Admin', 'approved'),
('P069', 'NURSING', 'Bachelor of Nursing (Honours)', 11, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/nursing.php', '2026-11-29', 'Admin', 'approved'),
('P070', 'PHYSIOTHERAPY', 'Bachelor of Physiotherapy (Honours)', 11, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/physiotherapy.php', '2026-11-29', 'Admin', 'approved'),
('P071', 'BUSINESS-ADMINISTRAT', 'Bachelor of Business Administration (Honours)', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/business-administration.php', '2026-11-29', 'Admin', 'approved'),
('P072', 'BANKING-FINANCE', 'Bachelor of Business Administration (Honours) Banking and Finance', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/banking-finance.php', '2026-11-29', 'Admin', 'approved'),
('P073', 'ENTREPRENEURSHIP', 'Bachelor of Business Administration (Honours) Entrepreneurship', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/entrepreneurship.php', '2026-11-29', 'Admin', 'approved'),
('P074', 'HEALTHCARE-MANAGEMEN', 'Bachelor of Business Administration (Honours) with Healthcare Management', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/healthcare-management.php', '2026-11-29', 'Admin', 'approved'),
('P075', 'LSC', 'Bachelor in Logistics and Supply Chain Management (Honours)', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/LSC.php', '2026-11-29', 'Admin', 'approved'),
('P076', 'RETAIL-MANAGEMENT', 'Bachelor of Business Administration (Honours) Retail Management', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/retail-management.php', '2026-11-29', 'Admin', 'approved'),
('P077', 'RISK-MANAGEMENT', 'Bachelor of Business Administration (Honours) (Risk Management)', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/risk-management.php', '2026-11-29', 'Admin', 'approved'),
('P078', 'TOURISM-DESTINATION-', 'Bachelor of Business Administration (Honours) (Tourism Destination Marketing)', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/tourism-destination-marketing.php', '2026-11-29', 'Admin', 'approved'),
('P079', 'COMMERCE-ACCOUNTING', 'Bachelor of Commerce (Honours) Accounting', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/commerce-accounting.php', '2026-11-29', 'Admin', 'approved'),
('P080', 'FINANCIAL-ECONOMICS', 'Bachelor in Financial Economics Analytics (Honours)', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/financial-economics.php', '2026-11-29', 'Admin', 'approved'),
('P081', 'FINANCE', 'Bachelor of Finance (Honours)', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/finance.php', '2026-11-29', 'Admin', 'approved'),
('P082', 'MARKETING', 'Bachelor of Marketing (Honours)', 4, 'Bachelor', 'Full-time', NULL, 'https://study.utar.edu.my/marketing.php', '2026-11-29', 'Admin', 'approved'),
('P083', 'PGDIPDMA_PK', 'Postgraduate Diploma in Data Science', 1, 'Diploma', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PGDipDMA_PK.php', '2026-11-29', 'Admin', 'approved'),
('P084', 'MBACM', 'Master of Business Administration (Corporate Management)', 2, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MBACM.php', '2026-11-29', 'Admin', 'approved'),
('P085', 'MDS', 'Master in Data Science', 1, 'Master', 'Full-time / Part-time', '1 - 2 years', 'https://ipsr.utar.edu.my/Postgraduate-Diploma-in-Data-Management-and-Analytics.php', '2026-11-29', 'Admin', 'approved'),
('P086', 'MET', 'Master of Environmental Technology', 8, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/met.php', '2026-11-29', 'Admin', 'approved'),
('P087', 'MSCM', 'Master of Sustainable Construction Management', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MSCM.php', '2026-11-29', 'Admin', 'approved'),
('P088', 'MSCOMM', 'Master of Strategic Communication', 5, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MSComm.php', '2026-11-29', 'Admin', 'approved'),
('P089', 'MENGES_PK', 'Master of Engineering in Electronic Systems', 8, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MEngES_PK.php', '2026-11-29', 'Admin', 'approved'),
('P090', 'MPSYIOP', 'Master in Industrial and Organisational Psychology', 3, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MPsyIoP.php', '2026-11-29', 'Admin', 'approved'),
('P091', 'MARCH', 'Master of Architecture', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MArch.php', '2026-11-29', 'Admin', 'approved'),
('P092', 'MBA', 'Master of Business Administration', 2, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MBA.php', '2026-11-29', 'Admin', 'approved'),
('P093', 'MBACG', 'Master of Business Administration (Corporate Governance)', 2, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MBACG.php', '2026-11-29', 'Admin', 'approved'),
('P094', 'MASTER_OF_ENGINE', 'Master of Civil Engineering', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/Master-of-Engineering--Civil--Programme-Brochure.php', '2026-11-29', 'Admin', 'approved'),
('P095', 'MENGEE', 'Master of Electrical Engineering', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MEngEE.php', '2026-11-29', 'Admin', 'approved'),
('P096', 'MENGME', 'Master of Mechanical Engineering', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MEngME.php', '2026-11-29', 'Admin', 'approved'),
('P097', 'MM', 'Master of Mathematics', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MM.php', '2026-11-29', 'Admin', 'approved'),
('P098', 'MPM', 'Master of Project Management', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MPM.php', '2026-11-29', 'Admin', 'approved'),
('P099', 'MRED', 'Master of Real Estate Development', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MRED.php', '2026-11-29', 'Admin', 'approved'),
('P100', 'MPHYSIOSPORTS', 'Master of Physiotherapy (Sports)', 11, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MPhysioSports.php', '2026-11-29', 'Admin', 'approved'),
('P101', 'MEDUTECH', 'Master in Educational Technology', 7, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MEduTech.php', '2026-11-29', 'Admin', 'approved'),
('P102', 'MCHS', 'Master of Chinese Studies', 6, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MChs.php', '2026-11-29', 'Admin', 'approved'),
('P103', 'MCOMM', 'Master in Communication', 5, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/mcomm.php', '2026-11-29', 'Admin', 'approved'),
('P104', 'MENGSC_PK', 'Master of Engineering Science', 12, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MEngSc_PK.php', '2026-11-29', 'Admin', 'approved'),
('P105', 'MPHIL_PK', 'Master of Philosophy', 12, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MPhil_PK.php', '2026-11-29', 'Admin', 'approved'),
('P106', 'MPHIL_SOCSC_', 'Master of Philosophy (Social Science)', 3, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MPhil-SocSc-.php', '2026-11-29', 'Admin', 'approved'),
('P107', 'MSC_PK', 'Master of Science', 12, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MSc_PK.php', '2026-11-29', 'Admin', 'approved'),
('P108', 'MSCCS', 'Master of Science (Computer Science)', 1, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MScCS.php', '2026-11-29', 'Admin', 'approved'),
('P109', 'MSCMM', 'Master of Science in Mathematics', 10, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MScMM.php', '2026-11-29', 'Admin', 'approved'),
('P110', 'MSCBIOSC', 'Master of Science in Biological Science', 9, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MScBioSc.php', '2026-11-29', 'Admin', 'approved'),
('P111', 'MACHS', 'Master of Arts (Chinese Studies)', 6, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MAChs.php', '2026-11-29', 'Admin', 'approved'),
('P112', 'MCOMM_2', 'Master of Arts in Communication', 5, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/mcomm.php', '2026-11-29', 'Admin', 'approved'),
('P113', 'MMEDSC', 'Master of Medical Science', 11, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MMedSc.php', '2026-11-29', 'Admin', 'approved'),
('P114', 'MMEDSCCM', 'Master of Science in Chinese Medicine', 11, 'Master', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/MMedScCM.php', '2026-11-29', 'Admin', 'approved'),
('P115', 'PHD_PK', 'Doctor of Philosophy', 12, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhD_PK.php', '2026-11-29', 'Admin', 'approved'),
('P116', 'PHDCS', 'Doctor of Philosophy (Computer Science)', 1, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDCS.php', '2026-11-29', 'Admin', 'approved'),
('P117', 'DOCTOR_OF_PHILOS', 'Doctor of Philosophy (Economics)', 2, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/Doctor-of-Philosophy--Economics--programme-brochure.php', '2026-11-29', 'Admin', 'approved'),
('P118', 'PHDENG_PK', 'Doctor of Philosophy (Engineering)', 12, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDEng_PK.php', '2026-11-29', 'Admin', 'approved'),
('P119', 'PHDMM', 'Doctor of Philosophy (Mathematics)', 10, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDMM.php', '2026-11-29', 'Admin', 'approved'),
('P120', 'PHDSC_PK', 'Doctor of Philosophy (Science)', 12, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDSc_PK.php', '2026-11-29', 'Admin', 'approved'),
('P121', 'PHDSOCSC', 'Doctor of Philosophy (Social Science)', 3, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDSocSc.php', '2026-11-29', 'Admin', 'approved'),
('P122', 'PHDBIOSC', 'Doctor of Philosophy in Biological Science', 9, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDBioSc.php', '2026-11-29', 'Admin', 'approved'),
('P123', 'PHDMEDSCMC', 'Doctor of Philosophy (Chinese Medicine)', 11, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDMedScMC.php', '2026-11-29', 'Admin', 'approved'),
('P124', 'PHDCHS', 'Doctor of Philosophy (Chinese Studies)', 6, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDChS.php', '2026-11-29', 'Admin', 'approved'),
('P125', 'PHDCA', 'Doctor of Philosophy (Creative Arts)', 5, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDCA.php', '2026-11-29', 'Admin', 'approved'),
('P126', 'PHDEDUCATION', 'Doctor of Philosophy (Education)', 7, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDEducation.php', '2026-11-29', 'Admin', 'approved'),
('P127', 'PHDMEDSC', 'Doctor of Philosophy (Medical Science)', 11, 'PhD', 'Full-time / Part-time', NULL, 'https://ipsr.utar.edu.my/PhDMedSc.php', '2026-11-29', 'Admin', 'approved');

INSERT INTO subjects (program_id, subject_code, subject_name, study_year) VALUES
  ('P035',  'UCCA2513', 'Mini Project',                                'Year 2'),
  ('P035',  'UCCD2203', 'Database Systems',                            'Year 2'),
  ('P035',  'UCCD2502', 'Introduction to Inventive Problem Solving',   'Year 2'),
  ('P032',  'UCCD1004', 'Programming Concepts and Practices',          'Year 1'),
  ('P032',  'UCCD2044', 'Object-Oriented Programming Practices',       'Year 2'),
  ('P032',  'UCCD3033', 'Artificial Intelligence',                      'Year 3'),
  ('P085', 'MCCD1013', 'Data Mining and Machine Learning',            'Year 1'),
  ('P003', 'UKAI1013', 'Financial Accounting',                         'Year 1');

INSERT INTO career_prospects (program_id, career_title) VALUES
  ('P035',  'Systems Analyst'),
  ('P035',  'Information Systems Engineer'),
  ('P035',  'IT Project Manager'),
  ('P032',  'Software Developer'),
  ('P032',  'AI / Machine Learning Engineer'),
  ('P032',  'Data Scientist'),
  ('P085', 'Senior Data Scientist'),
  ('P003', 'Chartered Accountant');
