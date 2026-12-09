'use strict';
// In-memory read model of the Module 5 database. The data comes straight from
// database/utar_admission_chatbot_m5.sql (the same file that can be imported into XAMPP),
// so no MySQL server is needed. Edit the .sql file and restart UniChat to change the data.
// The original SQL queries are reproduced here as lookups; the student chatbot only reads.
const fs = require('node:fs');
const path = require('node:path');
const { readSqlTables } = require('./sqlFile.cjs');

const SQL_FILE = path.join(__dirname, '..', 'database', 'utar_admission_chatbot_m5.sql');
const tables = readSqlTables(fs.readFileSync(SQL_FILE, 'utf8'));
for (const name of ['applicants', 'faculties', 'admissions_officers', 'applications', 'application_status_history']) {
  if (!tables[name]?.length) throw new Error(`utar_admission_chatbot_m5.sql has no rows for ${name}`);
}

const deepFreeze = (x) => { if (x && typeof x === 'object') { Object.values(x).forEach(deepFreeze); Object.freeze(x); } return x; };
const seed = deepFreeze({
  applicants: tables.applicants,
  faculties: tables.faculties.map((f) => ({ ...f, is_general_fallback: Boolean(f.is_general_fallback) })),
  officers: tables.admissions_officers,
  applications: tables.applications,
  history: tables.application_status_history,
});

const byId = (rows, key) => new Map(rows.map((r) => [r[key], r]));
const applicants = byId(seed.applicants, 'applicant_id');
const faculties = byId(seed.faculties, 'faculty_id');
const officers = byId(seed.officers, 'officer_id');
const applicationsByRef = byId(seed.applications, 'reference_number');

// verify.js: SELECT ... FROM applications a JOIN applicants p JOIN faculties f WHERE a.reference_number = ? AND p.email = ?
function findApplication(reference, email) {
  const a = applicationsByRef.get(reference);
  if (!a) return null;
  const p = applicants.get(a.applicant_id);
  if (!p || p.email !== email) return null;
  return joined(a);
}

function joined(a) {
  const p = applicants.get(a.applicant_id), f = faculties.get(a.faculty_id);
  return {
    application_id: a.application_id, reference_number: a.reference_number, programme_name: a.programme_name,
    intake_session: a.intake_session, application_status: a.application_status, remarks: a.remarks, last_updated: a.last_updated,
    applicant_id: p.applicant_id, full_name: p.full_name, email: p.email,
    faculty_id: f.faculty_id, faculty_code: f.faculty_code, faculty_name: f.faculty_name, campus: f.campus,
  };
}

// applicant.js /status/check: SELECT ... FROM application_status_history WHERE application_id = ? ORDER BY updated_at ASC
function historyFor(applicationId) {
  return seed.history
    .filter((h) => h.application_id === applicationId)
    .sort((x, y) => x.updated_at.localeCompare(y.updated_at))
    .map((h) => ({ old_status: h.old_status, new_status: h.new_status, remarks: h.remarks, updated_at: h.updated_at }));
}

function officerName(id) { return id ? officers.get(id)?.full_name || null : null; }

function listFaculties() {
  return [...faculties.values()].sort((x, y) => Number(x.is_general_fallback) - Number(y.is_general_fallback) || x.faculty_name.localeCompare(y.faculty_name));
}

function programmes() {
  const seen = new Set();
  return seed.applications.filter((a) => { const k = a.programme_name + '|' + a.faculty_id; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((a) => ({ programme_name: a.programme_name, faculty_id: a.faculty_id }));
}

module.exports = { counts: () => ({ applicants: seed.applicants.length, applications: seed.applications.length, history: seed.history.length, faculties: seed.faculties.length, officers: seed.officers.length }), findApplication, historyFor, listFaculties, programmes, faculty: (id) => faculties.get(id), officers: () => [...officers.values()], officerName };
