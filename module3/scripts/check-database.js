'use strict';

const { createDatabasePool } = require('../backend/database');
const config = require('../backend/config');
async function check() {
  const pool = createDatabasePool(config.database);
  try {
    const [rows] = await pool.query("SELECT DATABASE() AS databaseName, @@port AS port, @@session.time_zone AS timezone, DATE_FORMAT(CONVERT_TZ('2026-01-01 00:00:00','UTC','Asia/Kuala_Lumpur'),'%Y-%m-%d %H:%i:%s') AS malaysiaTime");
    if (rows[0].databaseName !== 'utar_module3_dev' || Number(rows[0].port) !== 3307 || rows[0].timezone !== '+00:00' || rows[0].malaysiaTime !== '2026-01-01 08:00:00') throw new Error('Dedicated database readiness checks failed.');
    console.log(JSON.stringify({ readiness: 'ready', ...rows[0] }));
  } finally { await pool.end(); }
}
check().catch((error) => { console.error(error.code || error.message); process.exitCode = 1; });
