// Innovation 1: secure two-factor lookup (reference number + registered email).
const { pool } = require('../db');
const { HttpError, REF_RE, EMAIL_RE, cleanRef, cleanEmail, verifyLimiter } = require('../util');

// Same message for "wrong email" and "no such reference": never reveal whether
// someone else's application exists (Assignment 2, section 2.2.1 step 8).
const GENERIC_FAIL =
  'We could not find an application matching those details. Please check your reference number and registered email address.';

async function verifyApplicant(rawRef, rawEmail, clientKey) {
  const ref = cleanRef(rawRef);
  const email = cleanEmail(rawEmail);

  if (!REF_RE.test(ref)) {
    throw new HttpError(400, 'The reference number should look like ADM-YYYYMM-XXXX (for example ADM-202606-7348).');
  }
  if (!EMAIL_RE.test(email)) {
    throw new HttpError(400, 'Please enter a valid email address.');
  }
  if (verifyLimiter.blocked(clientKey)) {
    throw new HttpError(429, 'Too many unsuccessful attempts. Please wait 15 minutes, or contact the admissions office.');
  }

  // Parameterised query: user input never becomes part of the SQL text.
  const [rows] = await pool.execute(
    `SELECT a.application_id, a.reference_number, a.programme_name, a.intake_session,
            a.application_status, a.remarks, a.last_updated,
            p.applicant_id, p.full_name, p.email,
            f.faculty_id, f.faculty_code, f.faculty_name, f.campus
       FROM applications a
       JOIN applicants p ON a.applicant_id = p.applicant_id
       JOIN faculties  f ON a.faculty_id   = f.faculty_id
      WHERE a.reference_number = ?
        AND p.email = ?`,
    [ref, email]
  );

  if (!rows.length) {
    verifyLimiter.fail(clientKey);
    throw new HttpError(404, GENERIC_FAIL);
  }
  verifyLimiter.clear(clientKey);
  return rows[0];
}

module.exports = { verifyApplicant, GENERIC_FAIL };
