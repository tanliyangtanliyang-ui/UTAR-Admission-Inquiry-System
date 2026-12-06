'use strict';

const mysql = require('mysql2/promise');

// Calling this function is explicit; importing it does not connect to MySQL.
// Database creation and schema migrations belong to later approved phases.
function createDatabasePool(settings, limits = {}) {
  if (!settings.user || !settings.password) {
    throw new Error('Set DB_USER and DB_PASSWORD before enabling database access.');
  }
  const { connectTimeoutMs = 5000, acquireTimeoutMs = 5000, queryTimeoutMs = 5000 } = limits;
  for (const value of [connectTimeoutMs, acquireTimeoutMs, queryTimeoutMs]) {
    if (!Number.isInteger(value) || value < 1 || value > 30000) throw new Error('Database timeouts must be integers from 1 to 30000 ms.');
  }
  const pool = mysql.createPool({
    ...settings,
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 20,
    multipleStatements: false,
    charset: 'utf8mb4',
    timezone: 'Z',
    decimalNumbers: false,
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
    connectTimeout: connectTimeoutMs,
  });
  async function acquire() {
    return new Promise((resolve, reject) => {
      let expired = false;
      const timer = setTimeout(() => {
        expired = true;
        const error = new Error('Database connection acquisition timed out.');
        error.code = 'DB_ACQUIRE_TIMEOUT';
        reject(error);
      }, acquireTimeoutMs);
      pool.getConnection().then((conn) => {
        clearTimeout(timer);
        if (expired) conn.release(); else resolve(conn);
      }, (error) => { clearTimeout(timer); if (!expired) reject(error); });
    });
  }
  async function run(method, sql, values) {
    let conn;
    let destroyed = false;
    try {
      conn = await acquire();
      await conn.query({ sql: "SET SESSION time_zone = '+00:00'", timeout: queryTimeoutMs });
      return await conn[method]({ sql, timeout: queryTimeoutMs }, values);
    } catch (cause) {
      if (conn && ['PROTOCOL_SEQUENCE_TIMEOUT', 'PROTOCOL_CONNECTION_LOST'].includes(cause.code)) {
        conn.destroy(); destroyed = true;
      }
      const error = new Error('Database operation could not be completed.');
      error.code = cause.code || 'DB_OPERATION_FAILED';
      throw error;
    } finally { if (conn && !destroyed) conn.release(); }
  }
  return {
    query: (sql, values) => run('query', sql, values),
    execute: (sql, values) => run('execute', sql, values),
    end: () => pool.end(),
  };
}

module.exports = { createDatabasePool };
