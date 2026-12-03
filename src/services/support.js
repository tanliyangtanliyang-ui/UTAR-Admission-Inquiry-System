// Innovation 2: real-time live escalation to admissions officers.
const { pool } = require('../db');
const { HttpError, randomId, insertWithId, klParts, klDateTime, cleanText, sign } = require('../util');

const BOT_NAME = 'UTAR Admission Bot';

function sessionToken(sessionId) {
  return sign(`session:${sessionId}`);
}

// Saves one chat line. `db` can be the pool or a transaction connection.
async function addMessage(db, requestId, senderType, senderName, text, sentAt = klDateTime()) {
  const msg = {
    request_id: requestId,
    sender_type: senderType,
    sender_name: senderName,
    message_text: text,
    sent_at: sentAt,
  };
  msg.message_id = await insertWithId('M', (id) =>
    db.execute(
      `INSERT INTO conversation_messages (message_id, request_id, sender_type, sender_name, message_text, sent_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, requestId, senderType, senderName, text, sentAt]
    )
  );
  return msg;
}

async function getSessionState(sessionId) {
  const [rows] = await pool.execute(
    `SELECT s.request_id, s.session_id, s.request_status, s.officer_id, s.created_at, s.resolved_at,
            s.enquiry_details, o.full_name AS officer_name
       FROM support_requests s
       LEFT JOIN admissions_officers o ON o.officer_id = s.officer_id
      WHERE s.session_id = ?`,
    [sessionId]
  );
  return rows[0] || null;
}

async function getMessages(requestId) {
  const [rows] = await pool.execute(
    `SELECT message_id, request_id, sender_type, sender_name, message_text, sent_at
       FROM conversation_messages
      WHERE request_id = ?
      ORDER BY sent_at ASC, message_id ASC`,
    [requestId]
  );
  return rows;
}

// Picks an officer who is marked Online AND actually has the dashboard open,
// preferring the applicant's faculty, then the officer with the fewest open chats.
async function pickOfficer(conn, facultyId, connectedOfficerIds) {
  if (!connectedOfficerIds.length) return null;
  const [rows] = await conn.query(
    `SELECT o.officer_id, o.full_name
       FROM admissions_officers o
      WHERE o.availability_status = 'Online'
        AND o.officer_id IN (?)
      ORDER BY (o.faculty_id = ?) DESC,
               (SELECT COUNT(*) FROM support_requests s
                 WHERE s.officer_id = o.officer_id
                   AND s.request_status IN ('Assigned', 'In Progress')) ASC,
               o.officer_id
      LIMIT 1`,
    [connectedOfficerIds, facultyId]
  );
  return rows[0] || null;
}

/**
 * Creates a support ticket, transfers the chatbot conversation into it and tries
 * to assign an available officer. Returns the session the applicant should join.
 */
async function createSupportRequest(app, enquiry, history, connectedOfficerIds) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // One open ticket per application: re-use it instead of creating duplicates.
    const [open] = await conn.execute(
      `SELECT request_id, session_id FROM support_requests
        WHERE application_id = ? AND request_status <> 'Resolved'
        ORDER BY created_at DESC LIMIT 1`,
      [app.application_id]
    );
    if (open.length) {
      const msg = await addMessage(conn, open[0].request_id, 'Applicant', app.full_name, `Follow-up enquiry: ${enquiry}`);
      await conn.commit();
      return { ...open[0], reused: true, newMessages: [msg] };
    }

    // Session id format C-yymm-hhmm (unique). If this minute is taken, use the next free minute.
    const now = Date.now();
    let requestId = null;
    let sessionId = null;
    let minuteOffset = 0;
    for (let attempt = 0; attempt < 200 && !requestId; attempt++) {
      const p = klParts(new Date(now + minuteOffset * 60000));
      const sid = `C-${p.yy}${p.mm}-${p.hh}${p.mi}`;
      const rid = randomId('S');
      try {
        await conn.execute(
          `INSERT INTO support_requests
             (request_id, session_id, applicant_id, application_id, faculty_id, officer_id,
              enquiry_details, request_status, created_at, resolved_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, 'Pending', ?, NULL)`,
          [rid, sid, app.applicant_id, app.application_id, app.faculty_id, enquiry, klDateTime()]
        );
        requestId = rid;
        sessionId = sid;
      } catch (e) {
        if (e.code !== 'ER_DUP_ENTRY') throw e;
        if (/session/i.test(e.message)) minuteOffset++; // session id taken; request id collision just retries
      }
    }
    if (!requestId) throw new Error('Could not allocate a support session id');

    // Transfer the chatbot conversation so the applicant does not repeat themselves.
    const lines = history
      .map((h) => ({
        type: h && h.sender === 'Applicant' ? 'Applicant' : 'Chatbot',
        text: cleanText(h && h.text, 2000),
      }))
      .filter((h) => h.text)
      .slice(-40);
    const base = Date.now() - (lines.length + 3) * 1000; // keep original order with 1s spacing
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      await addMessage(conn, requestId, l.type, l.type === 'Applicant' ? app.full_name : BOT_NAME, l.text,
        klDateTime(new Date(base + i * 1000)));
    }
    await addMessage(conn, requestId, 'Applicant', app.full_name, `Hi, I need assistance regarding: ${enquiry}`,
      klDateTime(new Date(base + lines.length * 1000)));
    await addMessage(conn, requestId, 'Chatbot', BOT_NAME,
      'Thank you for your enquiry. I am escalating this to an Admissions Officer and transferring our chat history so you will not need to repeat yourself.',
      klDateTime(new Date(base + (lines.length + 1) * 1000)));
    await addMessage(conn, requestId, 'System', 'System',
      `Support request ${sessionId} created (Status: Pending). Waiting for an available Admissions Officer.`,
      klDateTime(new Date(base + (lines.length + 2) * 1000)));

    const officer = await pickOfficer(conn, app.faculty_id, connectedOfficerIds);
    if (officer) {
      await conn.execute(
        `UPDATE support_requests SET officer_id = ?, request_status = 'Assigned' WHERE request_id = ?`,
        [officer.officer_id, requestId]
      );
      await addMessage(conn, requestId, 'System', 'System',
        `Ticket ${sessionId} assigned to ${officer.full_name} (${officer.officer_id}).`);
    }

    await conn.commit();
    return { request_id: requestId, session_id: sessionId, reused: false, officer, newMessages: [] };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// Officer accepts a ticket. Atomic: two officers cannot take the same request.
async function acceptRequest(requestId, officer) {
  const [r] = await pool.execute(
    `UPDATE support_requests
        SET officer_id = ?, request_status = 'In Progress'
      WHERE request_id = ?
        AND request_status IN ('Pending', 'Assigned')
        AND (officer_id IS NULL OR officer_id = ?)`,
    [officer.officer_id, requestId, officer.officer_id]
  );
  if (!r.affectedRows) {
    throw new HttpError(409, 'This request was already taken by another officer or is no longer open.');
  }
  const [[req]] = await pool.execute('SELECT session_id FROM support_requests WHERE request_id = ?', [requestId]);
  const msg = await addMessage(pool, requestId, 'System', 'System',
    `${officer.full_name} has joined the chat.`);
  return { session_id: req.session_id, message: msg };
}

async function resolveRequest(requestId, officer) {
  const [r] = await pool.execute(
    `UPDATE support_requests
        SET request_status = 'Resolved', resolved_at = ?
      WHERE request_id = ? AND officer_id = ? AND request_status <> 'Resolved'`,
    [klDateTime(), requestId, officer.officer_id]
  );
  if (!r.affectedRows) throw new HttpError(409, 'Only the officer handling this open request can resolve it.');
  const [[req]] = await pool.execute('SELECT session_id FROM support_requests WHERE request_id = ?', [requestId]);
  const msg = await addMessage(pool, requestId, 'System', 'System',
    `Request ${req.session_id} marked as Resolved by ${officer.full_name}.`);
  return { session_id: req.session_id, message: msg };
}

module.exports = {
  BOT_NAME,
  sessionToken,
  addMessage,
  getSessionState,
  getMessages,
  createSupportRequest,
  acceptRequest,
  resolveRequest,
};
