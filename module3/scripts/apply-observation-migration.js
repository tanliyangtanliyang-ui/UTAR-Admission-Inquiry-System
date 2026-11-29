'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { connection, identity, project, redact, runSql, secrets } = require('./local-mysql');
const { inventory } = require('./provision-database');

const legacy = ['001_schema', '002_governance', '003_runtime_access'];
const observationMigration = '004_private_observation_store';
const provenanceMigration = '005_collection_provenance';
const baseline = { tables: 46, views: 23, procedures: 6, triggers: 76, foreignKeys: 61, namedChecks: 32 };
const observationInventory = { ...baseline, tables: 48, triggers: 82, foreignKeys: 67, namedChecks: 43 };
const provenanceInventory = { ...observationInventory, triggers: 87, foreignKeys: 70, namedChecks: 46 };

async function inspect(conn, database) {
  const [history] = await conn.query('SELECT migration_id FROM schema_migrations ORDER BY migration_id');
  const raw = await inventory(conn, database);
  return { history: history.map(row => row.migration_id), inventory: Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Number(value)])) };
}

async function main(args) {
  const provenance = args.at(-1) === '--provenance';
  if (provenance) args = args.slice(0, -1);
  const migrationId = provenance ? provenanceMigration : observationMigration;
  const previous = provenance ? [...legacy, observationMigration] : legacy;
  const built = [...previous, migrationId];
  const requiredInventory = provenance ? observationInventory : baseline;
  const expected = provenance ? provenanceInventory : observationInventory;
  const sql = fs.readFileSync(path.join(project, 'database/migrations', `${migrationId}.sql`));
  const sha256 = crypto.createHash('sha256').update(sql).digest('hex');
  if (args.length === 1 && args[0] === '--hash') return console.log(sha256);
  const [flag, scope, option, approvedHash] = args;
  assert(args.length === 4 && flag === '--execute' && ['--test', '--development'].includes(scope) && option === '--sha256',
    'Use --hash, or --execute --test|--development --sha256 <authorized migration hash>.');
  assert.equal(sha256, approvedHash, 'Migration SHA-256 does not match authorized bytes');
  const prefix = scope === '--test' ? 'test' : 'dev';
  const database = `utar_module3_${prefix}`;
  const account = `${prefix}_owner`;
  const conn = await connection(account, database);
  try {
    await identity(conn);
    const [[who]] = await conn.query('SELECT DATABASE() AS target, CURRENT_USER() AS principal');
    assert.equal(who.target, database);
    assert.equal(who.principal, `${secrets().accounts[account].user}@127.0.0.1`);
    const before = await inspect(conn, database);
    if (before.history.includes(migrationId)) {
      assert.deepEqual(before.history, built);
      assert.deepEqual(before.inventory, expected);
      console.log(JSON.stringify({ status: 'already_applied', database, sha256, ...before }));
      return;
    }
    assert.deepEqual(before.history, previous, 'Unexpected migration history; inspect before executing DDL');
    assert.deepEqual(before.inventory, requiredInventory, 'Unexpected schema inventory; no DDL attempted');
    if (provenance) {
      for (const [table, time] of [['source_snapshots', 'collected_at'], ['source_url_checks', 'checked_at']]) {
        const [duplicates] = await conn.query(`SELECT 1 FROM ${table} GROUP BY source_id,${time} HAVING COUNT(*)>1 LIMIT 1`);
        assert.equal(duplicates.length, 0, 'Historical capture timestamps conflict; no DDL attempted');
      }
    }
    try {
      await runSql(account, database, sql.toString('utf8'));
      const after = await inspect(conn, database);
      assert.deepEqual(after.history, built);
      assert.deepEqual(after.inventory, expected);
      console.log(JSON.stringify({ status: 'applied', database, sha256, expected, ...after }));
    } catch (error) {
      console.error(JSON.stringify({ status: 'migration_stopped', database, error: redact(error.message), state: await inspect(conn, database) }));
      process.exitCode = 1;
    }
  } finally {
    await conn.end();
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(redact(error.message)); process.exitCode = 1; });
