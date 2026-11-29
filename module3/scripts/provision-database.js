'use strict';

// Explicit one-time provisioning; never drops databases, recreates accounts or
// reruns a migration against nonempty state. CLI handles DELIMITER itself.
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2');
const { project, local, connection, identity, runSql, secrets, redact } = require('./local-mysql');
const targets = ['utar_module3_dev', 'utar_module3_test'];

async function inventory(conn, database) {
  const [counts] = await conn.execute(`SELECT
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE') AS tables,
    (SELECT COUNT(*) FROM information_schema.VIEWS WHERE TABLE_SCHEMA=?) AS views,
    (SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=? AND ROUTINE_TYPE='PROCEDURE') AS procedures,
    (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=?) AS triggers,
    (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=?) AS foreignKeys,
    (SELECT COUNT(*) FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=?) AS namedChecks`, Array(6).fill(database));
  return counts[0];
}

async function provision() {
  const root = await connection();
  try {
    await identity(root);
    const [existing] = await root.execute('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME IN (?,?)', targets);
    if (existing.length) throw new Error('A requested database already exists. Refusing automatic provisioning/recovery.');
    const accounts = secrets().accounts;
    for (const entry of Object.values(accounts).filter((account) => account.user !== 'root')) {
      const [present] = await root.execute('SELECT User FROM mysql.user WHERE User=? AND Host=?', [entry.user, '127.0.0.1']);
      if (present.length) throw new Error('A requested dedicated account already exists; refusing replacement.');
    }
    for (const database of targets) {
      await root.query(`CREATE DATABASE ${mysql.escapeId(database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
    }
    for (const entry of Object.values(accounts).filter((account) => account.user !== 'root')) {
      await root.query(`CREATE USER ${mysql.escape(entry.user)}@'127.0.0.1' IDENTIFIED BY ${mysql.escape(entry.password)}`);
    }
    for (const [prefix, database] of [['dev', targets[0]], ['test', targets[1]]]) {
      const user = mysql.escape(accounts[`${prefix}_owner`].user);
      await root.query(`GRANT ALL PRIVILEGES ON ${mysql.escapeId(database)}.* TO ${user}@'127.0.0.1'`);
      for (const name of ['001_schema.sql', '002_governance.sql']) {
        const sql = fs.readFileSync(path.join(project, 'database', 'migrations', name), 'utf8');
        // Do not continue to the next migration/database after an error.
        try { await runSql(`${prefix}_owner`, database, sql); }
        catch (error) {
          console.error(JSON.stringify({ status: 'migration_failed', database, migration: name,
            inventory: await inventory(root, database), error: redact(error.message), recovery: 'Preserve state; inspect the failed statement and obtain review before any targeted recovery. No reset or rerun performed.' }));
          throw new Error('Migration sequence stopped. Existing partial state was preserved.');
        }
        console.log(JSON.stringify({ status: 'migration_applied', database, migration: name }));
      }
      const [history] = await root.query(`SELECT migration_id FROM ${mysql.escapeId(database)}.schema_migrations ORDER BY migration_id`);
      console.log(JSON.stringify({ database, inventory: await inventory(root, database), history }));
    }
    fs.writeFileSync(path.join(local, 'provisioned.json'), JSON.stringify({ databases: targets, at: new Date().toISOString() }), { flag: 'wx', mode: 0o600 });
  } finally { await root.end(); }
}

if (require.main === module) provision().catch((error) => { console.error(redact(error.message)); process.exitCode = 1; });
module.exports = { inventory };
