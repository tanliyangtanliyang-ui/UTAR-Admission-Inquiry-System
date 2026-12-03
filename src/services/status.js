// Officer status update -> history log -> queued email (one transaction), then send.
const { pool } = require('../db');
const { HttpError, insertWithId, klDateTime, cleanText } = require('../util');
const { buildEmail } = require('./mailer');
const { addMessage } = require('./support');

const STATUSES = ['Submitted', 'Under Review', 'Additional Documents Required', 'Approved', 'Rejected'];

// Allowed transitions. Approved/Rejected can only be re-opened for review (e.g. an appeal).
const TRANSITIONS = {
  Submitted: ['Under Review', 'Additional Documents Required', 'Approved', 'Rejected'],
  'Under Review': ['Additional Documents Required', 'Approved', 'Rejected'],
  'Additional Documents Required': ['Under Review', 'Approved', 'Rejected'],
  Approved: ['Under Review'],
  Rejected: ['Under Review'],
};

async function updateApplicationStatus({ officerId, applicationId, newStatus, remarks }) {
  if (!STATUSES.includes(newStatus)) throw new HttpError(400, 'Unknown application status.');
  const cleanRemarks = cleanText(remarks, 255) || null;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Lock the row so two officers cannot update the same application at once.
    const [rows] = await conn.execute(
      `SELECT a.application_id, a.reference_number, a.programme_name, a.application_status,
              p.full_name, p.email
         FROM applications a
         JOIN applicants p ON p.applicant_id = a.applicant_id
        WHERE a.application_id = ?
        FOR UPDATE`,
      [applicationId]
    );
    const app = rows[0];
    if (!app) throw new HttpError(404, 'Application not found.');

    const oldStatus = app.application_status;
    if (oldStatus === newStatus) throw new HttpError(409, `The application is already "${newStatus}".`);
    if (!TRANSITIONS[oldStatus].includes(newStatus)) {
      throw new HttpError(409, `A status cannot change from "${oldStatus}" to "${newStatus}".`);
    }

    const now = klDateTime();
    await conn.execute(
      `UPDATE applications SET application_status = ?, remarks = ?, last_updated = ? WHERE application_id = ?`,
      [newStatus, cleanRemarks, now, applicationId]
    );

    const historyId = await insertWithId('H', (id) =>
      conn.execute(
        `INSERT INTO application_status_history
           (history_id, application_id, old_status, new_status, updated_by_officer_id, remarks, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, applicationId, oldStatus, newStatus, officerId, cleanRemarks, now]
      )
    );

    const email = buildEmail({
      fullName: app.full_name,
      referenceNumber: app.reference_number,
      programmeName: app.programme_name,
      oldStatus,
      newStatus,
      remarks: cleanRemarks,
    });
    const notificationId = await insertWithId('E', (id) =>
      conn.execute(
        `INSERT INTO email_notifications
           (notification_id, application_id, recipient_email, subject, message_body, delivery_status, created_at)
         VALUES (?, ?, ?, ?, ?, 'Queued', ?)`,
        [id, applicationId, app.email, email.subject, email.text, now]
      )
    );

    // Tell any open live chat for this application about the change.
    const [open] = await conn.execute(
      `SELECT request_id, session_id FROM support_requests
        WHERE application_id = ? AND request_status <> 'Resolved'`,
      [applicationId]
    );
    const chatNotices = [];
    for (const o of open) {
      const msg = await addMessage(conn, o.request_id, 'System', 'System',
        `Application ${app.reference_number} status updated: ${oldStatus} -> ${newStatus}.` +
          (cleanRemarks ? ` Remarks: ${cleanRemarks}` : '') + ' An email notification has been sent.');
      chatNotices.push({ session_id: o.session_id, message: msg });
    }

    await conn.commit();
    return {
      application_id: applicationId,
      reference_number: app.reference_number,
      old_status: oldStatus,
      new_status: newStatus,
      remarks: cleanRemarks,
      last_updated: now,
      history_id: historyId,
      notification_id: notificationId,
      chatNotices,
    };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = { STATUSES, TRANSITIONS, updateApplicationStatus };
