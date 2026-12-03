const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'utar_admission_chatbot_m5',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true, // return DATETIME as 'YYYY-MM-DD HH:MM:SS' (already Asia/Kuala_Lumpur)
  charset: 'utf8mb4',
});

// Every connection works in Malaysia time, matching the SQL seed file.
pool.on('connection', (conn) => {
  conn.query("SET time_zone = '+08:00'");
});

async function ping() {
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM applications');
  return rows[0].n;
}

module.exports = { pool, ping };
