// Socket.io: real-time chat between applicant and admissions officer.
// Every message is saved to MySQL BEFORE it is broadcast, so a dropped connection
// never loses history; clients re-sync from /api/support/:sessionId on reconnect.
const { pool } = require('./db');
const { verifySig, cleanText } = require('./util');
const support = require('./services/support');

module.exports = function attachSocket(io) {
  const connectedOfficers = new Map(); // officer_id -> number of open dashboard sockets

  io.on('connection', (socket) => {
    const reply = (ack) => (typeof ack === 'function' ? ack : () => {});

    socket.on('applicant:join', (payload = {}, ack) => {
      const { session_id: sessionId, token } = payload;
      if (!verifySig(`session:${sessionId}`, token)) return reply(ack)({ error: 'This chat session is not valid.' });
      socket.data.role = 'applicant';
      socket.data.sessionId = sessionId;
      socket.join(`session:${sessionId}`);
      socket.to(`session:${sessionId}`).emit('presence', { who: 'applicant', online: true });
      reply(ack)({ ok: true });
    });

    socket.on('officer:join', (payload = {}, ack) => {
      const { officer_id: officerId, token } = payload;
      if (!verifySig(`officer:${officerId}`, token)) return reply(ack)({ error: 'Please sign in again.' });
      if (socket.data.officerId !== officerId) {
        socket.data.role = 'officer';
        socket.data.officerId = officerId;
        connectedOfficers.set(officerId, (connectedOfficers.get(officerId) || 0) + 1);
      }
      socket.join('officers');
      socket.join(`officer:${officerId}`);
      io.to('officers').emit('queue:changed');
      reply(ack)({ ok: true });
    });

    // Officer opens a conversation in the dashboard.
    socket.on('officer:watch', (payload = {}, ack) => {
      if (socket.data.role !== 'officer') return reply(ack)({ error: 'Not signed in.' });
      if (socket.data.watching) socket.leave(`session:${socket.data.watching}`);
      socket.data.watching = String(payload.session_id || '');
      socket.join(`session:${socket.data.watching}`);
      reply(ack)({ ok: true });
    });

    socket.on('chat:message', async (payload = {}, ack) => {
      const done = reply(ack);
      try {
        const sessionId = String(payload.session_id || '');
        const text = cleanText(payload.text, 2000);
        if (!text) return done({ error: 'Message is empty.' });

        const [rows] = await pool.execute(
          `SELECT s.request_id, s.session_id, s.request_status, s.officer_id,
                  p.full_name AS applicant_name, o.full_name AS officer_name
             FROM support_requests s
             JOIN applicants p ON p.applicant_id = s.applicant_id
             LEFT JOIN admissions_officers o ON o.officer_id = s.officer_id
            WHERE s.session_id = ?`,
          [sessionId]
        );
        const r = rows[0];
        if (!r) return done({ error: 'Chat session not found.' });
        if (r.request_status === 'Resolved') return done({ error: 'This conversation has been resolved.' });

        let senderType;
        let senderName;
        if (socket.data.role === 'applicant' && socket.data.sessionId === sessionId) {
          senderType = 'Applicant';
          senderName = r.applicant_name;
        } else if (socket.data.role === 'officer') {
          if (r.officer_id !== socket.data.officerId) return done({ error: 'Accept this request before replying.' });
          senderType = 'Officer';
          senderName = r.officer_name;
          if (r.request_status === 'Assigned') {
            await pool.execute(
              `UPDATE support_requests SET request_status = 'In Progress'
                WHERE request_id = ? AND request_status = 'Assigned'`,
              [r.request_id]
            );
            io.to(`session:${sessionId}`).emit('session:state', await support.getSessionState(sessionId));
            io.to('officers').emit('queue:changed');
          }
        } else {
          return done({ error: 'Join the chat first.' });
        }

        const msg = await support.addMessage(pool, r.request_id, senderType, senderName, text);
        io.to(`session:${sessionId}`).emit('chat:message', msg);
        io.to('officers').emit('queue:activity', { session_id: sessionId, sender_type: senderType });
        done({ ok: true, message: msg });
      } catch (e) {
        console.error('[socket] chat:message failed', e);
        done({ error: 'Message could not be saved. Please try again.' });
      }
    });

    socket.on('disconnect', () => {
      if (socket.data.role === 'officer' && socket.data.officerId) {
        const left = (connectedOfficers.get(socket.data.officerId) || 1) - 1;
        if (left <= 0) connectedOfficers.delete(socket.data.officerId);
        else connectedOfficers.set(socket.data.officerId, left);
        io.to('officers').emit('queue:changed');
      }
      if (socket.data.role === 'applicant') {
        socket.to(`session:${socket.data.sessionId}`).emit('presence', { who: 'applicant', online: false });
      }
    });
  });

  return { connectedOfficerIds: () => [...connectedOfficers.keys()] };
};
