// Admissions officer dashboard API.
const express = require('express');
const { pool } = require('../db');
const { HttpError, wrap, sign, verifySig, safeEqual, cleanText, cleanEmail } = require('../util');
const support = require('../services/support');
const { STATUSES, TRANSITIONS, updateApplicationStatus } = require('../services/status');
const { dispatchNotification, previewUrls } = require('../services/mailer');

const router = express.Router();
const PASSCODE = process.env.OFFICER_PASSCODE || 'officer123';

async function loadOfficer(officerId) {
  const [rows] = await pool.execute(
    `SELECT o.officer_id, o.full_name, o.email, o.availability_status, o.faculty_id,
            f.faculty_code, f.faculty_name
       FROM admissions_officers o
       LEFT JOIN faculties f ON f.faculty_id = o.faculty_id
      WHERE o.officer_id = ?`,
    [officerId]
  );
  return rows[0] || null;
}

// ---------- Login (prototype: officer email + shared passcode) ----------
router.post('/login', wrap(async (req, res) => {
  const email = cleanEmail(req.body.email);
  const passcode = String(req.body.passcode || '');
  const [rows] = await pool.execute('SELECT officer_id FROM admissions_officers WHERE email = ?', [email]);
  if (!rows.length || !safeEqual(passcode, PASSCODE)) throw new HttpError(401, 'Incorrect email or passcode.');
  const officerId = rows[0].officer_id;
  await pool.execute(`UPDATE admissions_officers SET availability_status = 'Online' WHERE officer_id = ?`, [officerId]);
  res.json({ officer: await loadOfficer(officerId), token: sign(`officer:${officerId}`) });
}));

// Everything below needs a signed-in officer.
router.use(wrap(async (req, res, next) => {
  const id = req.get('x-officer-id');
  if (!id || !verifySig(`officer:${id}`, req.get('x-officer-token'))) {
    throw new HttpError(401, 'Please sign in again.');
  }
  const officer = await loadOfficer(id);
  if (!officer) throw new HttpError(401, 'Officer account not found.');
  req.officer = officer;
  next();
}));

router.get('/me', (req, res) => res.json({ officer: req.officer }));

router.post('/availability', wrap(async (req, res) => {
  const status = req.body.status;
  if (!['Online', 'Busy', 'Offline'].includes(status)) throw new HttpError(400, 'Invalid availability.');
  await pool.execute('UPDATE admissions_officers SET availability_status = ? WHERE officer_id = ?',
    [status, req.officer.officer_id]);
  req.app.get('io').to('officers').emit('queue:changed');
  res.json({ availability_status: status });
}));

// ---------- Live chat queue ----------
router.get('/queue', wrap(async (req, res) => {
  const showAll = req.query.scope === 'all';
  const [rows] = await pool.query(
    `SELECT s.request_id, s.session_id, s.request_status, s.enquiry_details, s.created_at, s.resolved_at,
            s.officer_id, o.full_name AS officer_name,
            p.full_name AS applicant_name, a.application_id, a.reference_number, a.application_status,
            a.programme_name, f.faculty_code,
            (SELECT COUNT(*) FROM conversation_messages m WHERE m.request_id = s.request_id) AS message_count
       FROM support_requests s
       JOIN applicants p   ON p.applicant_id   = s.applicant_id
       JOIN applications a ON a.application_id = s.application_id
       JOIN faculties f    ON f.faculty_id     = s.faculty_id
       LEFT JOIN admissions_officers o ON o.officer_id = s.officer_id
      ${showAll ? '' : "WHERE s.request_status <> 'Resolved'"}
      ORDER BY FIELD(s.request_status, 'Pending', 'Assigned', 'In Progress', 'Resolved'), s.created_at ASC`
  );
  const presence = req.app.get('presence').connectedOfficerIds();
  res.json({ requests: rows, officers_online: presence.length });
}));

router.get('/requests/:id/messages', wrap(async (req, res) => {
  const messages = await support.getMessages(cleanText(req.params.id, 10));
  res.json({ messages });
}));

function broadcastSession(req, sessionId, message) {
  const io = req.app.get('io');
  if (message) io.to(`session:${sessionId}`).emit('chat:message', message);
  support
    .getSessionState(sessionId)
    .then((state) => {
      io.to(`session:${sessionId}`).emit('session:state', state);
      io.to('officers').emit('queue:changed');
    })
    .catch((e) => console.error('[socket] state broadcast failed', e.message));
}

router.post('/requests/:id/accept', wrap(async (req, res) => {
  const result = await support.acceptRequest(cleanText(req.params.id, 10), req.officer);
  broadcastSession(req, result.session_id, result.message);
  res.json({ ok: true, session_id: result.session_id });
}));

router.post('/requests/:id/resolve', wrap(async (req, res) => {
  const result = await support.resolveRequest(cleanText(req.params.id, 10), req.officer);
  broadcastSession(req, result.session_id, result.message);
  res.json({ ok: true, session_id: result.session_id });
}));

// ---------- Applications & status updates ----------
router.get('/applications', wrap(async (req, res) => {
  const q = cleanText(req.query.q, 100);
  const status = STATUSES.includes(req.query.status) ? req.query.status : '';
  const like = `%${q}%`;
  const [rows] = await pool.execute(
    `SELECT a.application_id, a.reference_number, p.full_name, p.email, a.programme_name, a.intake_session,
            a.application_status, a.remarks, a.last_updated, f.faculty_code
       FROM applications a
       JOIN applicants p ON p.applicant_id = a.applicant_id
       JOIN faculties f  ON f.faculty_id  = a.faculty_id
      WHERE (? = '' OR a.reference_number LIKE ? OR p.full_name LIKE ? OR p.email LIKE ? OR a.programme_name LIKE ?)
        AND (? = '' OR a.application_status = ?)
      ORDER BY a.last_updated DESC
      LIMIT 100`,
    [q, like, like, like, like, status, status]
  );
  res.json({ applications: rows, statuses: STATUSES, transitions: TRANSITIONS });
}));

router.get('/applications/:id/history', wrap(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT h.history_id, h.old_status, h.new_status, h.remarks, h.updated_at, o.full_name AS officer_name
       FROM application_status_history h
       LEFT JOIN admissions_officers o ON o.officer_id = h.updated_by_officer_id
      WHERE h.application_id = ?
      ORDER BY h.updated_at ASC`,
    [cleanText(req.params.id, 10)]
  );
  res.json({ history: rows });
}));

router.post('/applications/:id/status', wrap(async (req, res) => {
  const result = await updateApplicationStatus({
    officerId: req.officer.officer_id,
    applicationId: cleanText(req.params.id, 10),
    newStatus: req.body.new_status,
    remarks: req.body.remarks,
  });
  for (const n of result.chatNotices) broadcastSession(req, n.session_id, n.message);

  // The change is already committed; now send the email and report the real outcome.
  const email = await dispatchNotification(result.notification_id);
  delete result.chatNotices;
  res.json({ ...result, email });
}));

// ---------- Email notification log ----------
router.get('/notifications', wrap(async (req, res) => {
  const status = ['Queued', 'Sent', 'Delivered', 'Failed'].includes(req.query.status) ? req.query.status : '';
  const [rows] = await pool.execute(
    `SELECT n.notification_id, n.application_id, a.reference_number, n.recipient_email, n.subject,
            n.delivery_status, n.error_message, n.sent_at, n.created_at
       FROM email_notifications n
       JOIN applications a ON a.application_id = n.application_id
      WHERE (? = '' OR n.delivery_status = ?)
      ORDER BY n.created_at DESC
      LIMIT 150`,
    [status, status]
  );
  res.json({ notifications: rows.map((r) => ({ ...r, preview_url: previewUrls.get(r.notification_id) || null })) });
}));

router.post('/notifications/:id/retry', wrap(async (req, res) => {
  res.json(await dispatchNotification(cleanText(req.params.id, 10)));
}));

module.exports = router;
