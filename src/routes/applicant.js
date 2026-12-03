// Public (applicant-facing) API used by the chatbot widget.
const express = require('express');
const { pool } = require('../db');
const { HttpError, wrap, cleanText, verifySig } = require('../util');
const { classify } = require('../services/intent');
const { verifyApplicant } = require('../services/verify');
const { findContacts, listFaculties } = require('../services/facultyMatch');
const support = require('../services/support');

const router = express.Router();

const publicContact = (f) => ({
  faculty_id: f.faculty_id,
  faculty_code: f.faculty_code,
  faculty_name: f.faculty_name,
  campus: f.campus,
  contact_email: f.contact_email,
  phone_number: f.phone_number,
  office_hours: f.office_hours,
  is_general_fallback: !!f.is_general_fallback,
});

// ---------- Chat: intent routing ----------
router.post('/chat', wrap(async (req, res) => {
  const message = cleanText(req.body.message, 500);
  const result = classify(message);

  if (result.intent === 'contact') {
    const found = await findContacts({ query: message });
    result.matched = found.matched;
    if (found.matched) result.contacts = found.contacts.map(publicContact);
  }
  res.json(result);
}));

// ---------- Innovation 1: application status tracking ----------
router.post('/status/check', wrap(async (req, res) => {
  const app = await verifyApplicant(req.body.reference_number, req.body.email, req.ip);
  const [history] = await pool.execute(
    `SELECT old_status, new_status, remarks, updated_at
       FROM application_status_history
      WHERE application_id = ?
      ORDER BY updated_at ASC`,
    [app.application_id]
  );
  res.json({
    application: {
      reference_number: app.reference_number,
      applicant_name: app.full_name,
      programme_name: app.programme_name,
      intake_session: app.intake_session,
      application_status: app.application_status,
      remarks: app.remarks,
      last_updated: app.last_updated,
      faculty: {
        faculty_id: app.faculty_id,
        faculty_code: app.faculty_code,
        faculty_name: app.faculty_name,
        campus: app.campus,
      },
    },
    history,
  });
}));

// ---------- Innovation 4: faculty contact recommendation ----------
router.get('/faculties', wrap(async (req, res) => {
  const rows = await listFaculties();
  res.json({ faculties: rows.map(publicContact) });
}));

router.get('/faculties/contact', wrap(async (req, res) => {
  const facultyId = cleanText(req.query.faculty_id, 10);
  const query = cleanText(req.query.q, 120);
  if (!facultyId && !query) throw new HttpError(400, 'Please choose a faculty or type a programme name.');
  const found = await findContacts({ facultyId, query });
  res.json({ matched: found.matched, contacts: found.contacts.map(publicContact) });
}));

// ---------- Innovation 2: escalate to a live admissions officer ----------
router.post('/support/escalate', wrap(async (req, res) => {
  const enquiry = cleanText(req.body.enquiry, 255);
  if (enquiry.length < 5) throw new HttpError(400, 'Please describe your enquiry in a few words.');

  // Only verified applicants can open a ticket (ticket is linked to their application).
  const app = await verifyApplicant(req.body.reference_number, req.body.email, req.ip);
  const history = Array.isArray(req.body.history) ? req.body.history : [];

  const presence = req.app.get('presence');
  const result = await support.createSupportRequest(app, enquiry, history, presence.connectedOfficerIds());

  const io = req.app.get('io');
  for (const m of result.newMessages) io.to(`session:${result.session_id}`).emit('chat:message', m);
  io.to('officers').emit('queue:changed');
  if (result.officer) {
    io.to(`officer:${result.officer.officer_id}`).emit('request:assigned', { session_id: result.session_id });
  }

  const state = await support.getSessionState(result.session_id);
  res.status(result.reused ? 200 : 201).json({
    session_id: result.session_id,
    token: support.sessionToken(result.session_id),
    reused: result.reused,
    request: state,
  });
}));

// Resume / re-sync a live chat (after refresh or a dropped connection).
router.get('/support/:sessionId', wrap(async (req, res) => {
  const sessionId = cleanText(req.params.sessionId, 20);
  if (!verifySig(`session:${sessionId}`, req.query.token)) throw new HttpError(403, 'This chat link is not valid.');
  const state = await support.getSessionState(sessionId);
  if (!state) throw new HttpError(404, 'Chat session not found.');
  const messages = await support.getMessages(state.request_id);
  res.json({ request: state, messages });
}));

module.exports = router;
