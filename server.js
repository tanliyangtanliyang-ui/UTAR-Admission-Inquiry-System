// Admission Status Tracking & Contact Support
// Node.js (Express) + MySQL + Socket.io + Nodemailer
require('dotenv').config();

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { ping } = require('./src/db');
const attachSocket = require('./src/socket');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.set('io', io);
app.set('presence', attachSocket(io));

app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/officer', require('./src/routes/officer'));
app.use('/api', require('./src/routes/applicant'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(err);
  const dbDown = ['ECONNREFUSED', 'ER_BAD_DB_ERROR', 'ER_ACCESS_DENIED_ERROR', 'ER_NO_SUCH_TABLE'].includes(err.code);
  res.status(dbDown ? 503 : 500).json({
    error: dbDown ? 'The admission database is not available right now. Please try again later.' : 'Something went wrong. Please try again.',
  });
});

const PORT = Number(process.env.PORT) || 3000;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use: the server is probably already running in another terminal.`);
    console.error(`Open http://localhost:${PORT}, or stop the other one (Ctrl + C in its terminal) and run npm start again.`);
    process.exit(1);
  }
  throw err;
});
server.listen(PORT, () => {
  console.log(`Applicant chatbot : http://localhost:${PORT}`);
  console.log(`Officer dashboard : http://localhost:${PORT}/officer.html`);
  ping()
    .then((n) => console.log(`MySQL connected (${n} applications)`))
    .catch((e) =>
      console.error(`MySQL connection failed: ${e.message}\n-> Start MySQL in XAMPP and import utar_admission_chatbot_m5.sql`)
    );
});
