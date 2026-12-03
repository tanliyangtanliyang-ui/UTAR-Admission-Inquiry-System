// Innovation 3: automated email notifications (Nodemailer).
const nodemailer = require('nodemailer');
const { pool } = require('../db');
const { HttpError, klDateTime } = require('../util');

const MAIL_FROM = process.env.MAIL_FROM || '"UTAR Admissions (Prototype)" <no-reply@example.test>';
const TIMEOUTS = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 };

let transportPromise = null;
const previewUrls = new Map(); // notification_id -> Ethereal preview link (this server run only)
const inFlight = new Set(); // stops the same notification being sent twice at once

async function createTransport() {
  if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT) || 587;
    return {
      mode: 'smtp',
      transporter: nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
        ...TIMEOUTS,
      }),
    };
  }
  // No SMTP configured: create a free Ethereal test inbox (no real delivery).
  const account = await nodemailer.createTestAccount();
  console.log(`[mail] Using Ethereal test inbox ${account.user} (login at https://ethereal.email, password ${account.pass})`);
  return {
    mode: 'ethereal',
    transporter: nodemailer.createTransport({
      host: account.smtp.host,
      port: account.smtp.port,
      secure: account.smtp.secure,
      auth: { user: account.user, pass: account.pass },
      ...TIMEOUTS,
    }),
  };
}

function getTransport() {
  if (!transportPromise) {
    transportPromise = createTransport().catch((e) => {
      transportPromise = null; // try again next time (e.g. no internet right now)
      throw e;
    });
  }
  return transportPromise;
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STATUS_COLOURS = {
  Submitted: '#6c757d',
  'Under Review': '#0d6efd',
  'Additional Documents Required': '#b35c00',
  Approved: '#198754',
  Rejected: '#dc3545',
};

function buildEmail({ fullName, referenceNumber, programmeName, oldStatus, newStatus, remarks }) {
  const subject = `[UTAR Admission Update] ${referenceNumber} - Status Changed to ${newStatus}`;
  const text =
    `Dear ${fullName},\n\n` +
    `Your UTAR admission application (${referenceNumber}) for ${programmeName} has been updated from '${oldStatus}' to '${newStatus}'.\n` +
    `Remarks: ${remarks || '-'}\n\n` +
    'Regards,\nUTAR Division of Admissions and Credit Evaluation (DACE)';
  return { subject, text };
}

function renderHtml(n, newStatus) {
  const colour = STATUS_COLOURS[newStatus] || '#0b2a5b';
  const paragraphs = n.message_body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<!doctype html><html><body style="margin:0;background:#f3f5f9;font-family:Segoe UI,Arial,sans-serif;color:#1d2433">
  <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #e1e5ee">
    <div style="background:#0b2a5b;color:#fff;padding:18px 24px;font-size:17px;font-weight:600">Admission Status Update</div>
    <div style="padding:22px 24px;font-size:14px;line-height:1.55">
      <div style="display:inline-block;margin-bottom:16px;padding:5px 12px;border-radius:999px;background:${colour};color:#fff;font-weight:600;font-size:13px">${esc(newStatus)}</div>
      ${paragraphs}
      <p style="margin:18px 0 0;font-size:12px;color:#6b7385">Reference: ${esc(n.reference_number)} &middot; This is an automated message from the Admission Status Tracking &amp; Contact Support system (prototype).</p>
    </div>
  </div></body></html>`;
}

/**
 * Sends one queued/failed notification and records the outcome.
 * Called only AFTER the status change is committed, so an email is never sent for
 * a change that was rolled back, and a failed email never undoes a status change.
 */
async function dispatchNotification(notificationId) {
  const [rows] = await pool.execute(
    `SELECT n.*, a.reference_number, a.application_status
       FROM email_notifications n
       JOIN applications a ON a.application_id = n.application_id
      WHERE n.notification_id = ?`,
    [notificationId]
  );
  const n = rows[0];
  if (!n) throw new HttpError(404, 'Notification not found.');
  if (n.delivery_status === 'Sent' || n.delivery_status === 'Delivered') {
    return { notification_id: n.notification_id, delivery_status: n.delivery_status, already: true,
      preview_url: previewUrls.get(n.notification_id) || null };
  }
  if (inFlight.has(notificationId)) throw new HttpError(409, 'This email is already being sent.');
  inFlight.add(notificationId);

  try {
    const { transporter, mode } = await getTransport();
    const redirect = process.env.MAIL_REDIRECT_TO;
    const newStatus = (n.subject.match(/Status Changed to (.+)$/) || [])[1] || n.application_status;
    const info = await transporter.sendMail({
      from: MAIL_FROM,
      to: redirect || n.recipient_email,
      subject: n.subject,
      text: n.message_body + (redirect ? `\n\n[Prototype: originally addressed to ${n.recipient_email}]` : ''),
      html: renderHtml(n, newStatus),
    });
    const sentAt = klDateTime();
    await pool.execute(
      `UPDATE email_notifications SET delivery_status = 'Sent', error_message = NULL, sent_at = ?
        WHERE notification_id = ?`,
      [sentAt, notificationId]
    );
    const preview = nodemailer.getTestMessageUrl(info) || null;
    if (preview) previewUrls.set(notificationId, preview);
    if (preview) console.log(`[mail] ${notificationId} sent. Preview: ${preview}`);
    return { notification_id: notificationId, delivery_status: 'Sent', sent_at: sentAt, transport: mode,
      to: redirect || n.recipient_email, preview_url: preview };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    const message = `${e.code ? `${e.code}: ` : ''}${e.message}`.slice(0, 255);
    await pool.execute(
      `UPDATE email_notifications SET delivery_status = 'Failed', error_message = ? WHERE notification_id = ?`,
      [message, notificationId]
    );
    console.warn(`[mail] ${notificationId} failed: ${message}`);
    return { notification_id: notificationId, delivery_status: 'Failed', error_message: message };
  } finally {
    inFlight.delete(notificationId);
  }
}

module.exports = { buildEmail, dispatchNotification, previewUrls };
