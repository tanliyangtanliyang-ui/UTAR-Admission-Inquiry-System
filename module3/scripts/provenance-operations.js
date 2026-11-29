'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { project, local, connection, identity, secrets, redact, assertPaths } = require('./local-mysql');
const { inventory } = require('./provision-database');

const tables = ['official_observation_versions', 'official_observation_evidence'];
const expectedHistory = ['001_schema', '002_governance', '003_runtime_access', '004_private_observation_store', '005_collection_provenance'];

async function history(conn, database) {
  const [rows] = await conn.query(`SELECT migration_id FROM ${database}.schema_migrations ORDER BY migration_id`);
  return rows.map(row => row.migration_id);
}

function verifiedWindowsIdentity() {
  const query = `$ErrorActionPreference='Stop'; $me=[System.Security.Principal.WindowsIdentity]::GetCurrent(); ` +
    `$interactive=(Get-CimInstance Win32_ComputerSystem -Property UserName).UserName; ` +
    `if (-not $interactive -or $interactive -ine $me.Name) { throw 'Current and interactive Windows account differ' }; ` +
    `@{account=$me.Name;subject=('windows:'+$me.User.Value)} | ConvertTo-Json -Compress`;
  const data = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], { encoding: 'utf8', windowsHide: true }).trim());
  assert(/^windows:S-1-[\d-]+$/.test(data.subject), 'Windows subject could not be verified');
  return data;
}

async function grants(scope) {
  assert(['test', 'dev'].includes(scope));
  const database = `utar_module3_${scope}`;
  const curator = `m3_${scope}_curator`;
  assert.equal(secrets().accounts[`${scope}_curator`].user, curator);
  const root = await connection();
  try {
    await identity(root);
    const migrations = await history(root, database);
    assert.deepEqual(migrations, expectedHistory, 'Expected validated database migrations before granting access');
    const [account] = await root.execute("SELECT User FROM mysql.user WHERE User=? AND Host='127.0.0.1'", [curator]);
    assert.equal(account.length, 1, 'The restricted curator account is missing');
    for (const table of tables) await root.query(`GRANT INSERT ON ${database}.${table} TO '${curator}'@'127.0.0.1'`);
    const [permissions] = await root.execute(`SELECT TABLE_NAME AS name, PRIVILEGE_TYPE AS privilege FROM information_schema.TABLE_PRIVILEGES
      WHERE TABLE_SCHEMA=? AND GRANTEE=? AND TABLE_NAME IN (?,?) ORDER BY TABLE_NAME,PRIVILEGE_TYPE`, [database, `'${curator}'@'127.0.0.1'`, ...tables]);
    assert.deepEqual(permissions.map(row => [row.name, row.privilege]), [...tables].sort().map(table => [table, 'INSERT']));
    console.log(JSON.stringify({ database, role: 'curator', tablePrivileges: permissions }));
  } finally { await root.end(); }
}

async function recoveryReference() {
  assertPaths();
  const database = 'utar_module3_dev';
  const conn = await connection('dev_owner', database);
  try {
    const server = await identity(conn);
    const migrations = await history(conn, database);
    assert.deepEqual(migrations, expectedHistory.slice(0, 3));
    await conn.query('START TRANSACTION READ ONLY');
    const [[counts]] = await conn.query(`SELECT (SELECT COUNT(*) FROM admin_users) AS actors,
      (SELECT COUNT(*) FROM official_sources) AS sources,(SELECT COUNT(*) FROM source_url_checks) AS checks,
      (SELECT COUNT(*) FROM source_snapshots) AS snapshots,(SELECT COUNT(*) FROM content_records) AS content,
      (SELECT COUNT(*) FROM record_publications) AS publications`);
    assert(Object.values(counts).every(value => Number(value) === 0), 'Development contains data; prepare a targeted backup before DDL');
    const definitions = {};
    // Capture the affected objects and their original governance definitions before DDL.
    for (const [type, name] of [
      ...['official_sources', 'source_snapshots', 'source_url_checks'].map(name => ['TABLE', name]),
      ...['trg_source_insert', 'trg_source_update', 'trg_source_url_checks_update', 'trg_source_snapshots_update', 'trg_factual_review_insert'].map(name => ['TRIGGER', name]),
      ['PROCEDURE', 'sp_set_source_status'], ['VIEW', 'v_verified_evidence']
    ]) {
      const [[row]] = await conn.query(`SHOW CREATE ${type} ${name}`);
      definitions[name] = row;
    }
    const timestamp = new Date().toISOString();
    const hashes = {};
    for (const name of [...migrations, ...expectedHistory.slice(3)]) {
      const file = path.join(project, 'database/migrations', `${name}.sql`);
      hashes[name] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    }
    const file = `recovery-before-005-${timestamp.replace(/[:.]/g, '-')}.json`;
    fs.writeFileSync(path.join(local, file), JSON.stringify({ database, serverUuid: server.uuid, timestamp, migrations,
      inventory: await inventory(conn, database), counts, hashes, definitions }, null, 2), { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ database, recoveryReference: file, counts, migration004: hashes[expectedHistory[3]], migration005: hashes[expectedHistory[4]] }));
  } finally { await conn.end(); }
}

async function onboard(account, displayName) {
  const localIdentity = verifiedWindowsIdentity();
  assert(localIdentity.account.toLowerCase() === account.toLowerCase(), 'Confirmed account differs from the locally verified Windows account');
  assert(typeof displayName === 'string' && displayName.trim() === displayName && displayName.length >= 2 && displayName.length <= 160 && !/[\u0000-\u001f]/.test(displayName),
    'A confirmed display name is required');
  const database = 'utar_module3_dev';
  const conn = await connection('dev_owner', database);
  try {
    await identity(conn);
    const [[who]] = await conn.query('SELECT DATABASE() AS target, CURRENT_USER() AS principal');
    assert.equal(who.target, database);
    assert.equal(who.principal, `${secrets().accounts.dev_owner.user}@127.0.0.1`);
    assert.deepEqual(await history(conn, database), expectedHistory);
    await conn.beginTransaction();
    try {
      const [existing] = await conn.execute('SELECT admin_id,display_name,active FROM admin_users WHERE auth_subject=? FOR UPDATE', [localIdentity.subject]);
      let actorId;
      if (existing.length) {
        assert(existing[0].active && existing[0].display_name === displayName, 'Existing identity differs from confirmed identity');
        actorId = String(existing[0].admin_id);
        const [roles] = await conn.execute('SELECT role_code FROM admin_user_roles WHERE admin_id=?', [actorId]);
        assert.deepEqual(roles.map(row => row.role_code), ['CURATOR']);
      } else {
        const [actor] = await conn.execute('INSERT INTO admin_users (auth_subject,display_name) VALUES (?,?)', [localIdentity.subject, displayName]);
        actorId = String(actor.insertId);
        await conn.execute("INSERT INTO admin_user_roles (admin_id,role_code) VALUES (?,'CURATOR')", [actorId]);
      }
      await conn.commit();
      console.log(JSON.stringify({ database, actorId, role: 'CURATOR', outcome: existing.length ? 'already_onboarded' : 'onboarded' }));
    } catch (error) { await conn.rollback(); throw error; }
  } finally { await conn.end(); }
}

async function compareSchemas() {
  const connections = [];
  const schema = async scope => {
    const db = `utar_module3_${scope}`;
    const conn = await connection(`${scope}_owner`, db);
    connections.push(conn);
    await identity(conn);
    assert.deepEqual(await history(conn, db), expectedHistory);
    const records = [];
    for (const [sql, keys] of [
      ['SELECT TABLE_NAME,TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME', ['TABLE_NAME']],
      ['SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() ORDER BY TRIGGER_NAME', ['TRIGGER_NAME']],
      ['SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE() ORDER BY ROUTINE_NAME', ['ROUTINE_NAME']]
    ]) {
      const [names] = await conn.query(sql);
      const kind = keys[0].split('_')[0];
      for (const row of names) {
        const name = row[keys[0]];
        assert(/^\w+$/.test(name));
        const objectType = row.TABLE_TYPE === 'VIEW' ? 'VIEW' : kind === 'ROUTINE' ? 'PROCEDURE' : kind;
        const [[definition]] = await conn.query(`SHOW CREATE ${objectType} ${name}`);
        const value = Object.entries(definition).find(([key]) => key.startsWith('Create ') || key === 'SQL Original Statement')?.[1];
        assert(typeof value === 'string');
        records.push([name, value.replace(/m3_(?:test|dev)_owner/g, 'm3_OWNER').replace(/utar_module3_(?:test|dev)/g, 'utar_module3_SCHEMA').replace(/ AUTO_INCREMENT=\d+/g, '')]);
      }
    }
    return { inventory: await inventory(conn, db), records };
  };
  try {
    const test = await schema('test');
    const dev = await schema('dev');
    assert.deepEqual(dev, test, 'Development and test schema definitions differ');
    console.log(JSON.stringify({ result: 'compatible', comparedDefinitions: dev.records.length, inventory: dev.inventory, history: expectedHistory }));
  } finally { await Promise.allSettled(connections.map(conn => conn.end())); }
}

async function main(args) {
  if (args.length === 2 && args[0] === '--grant-authorized-insert') return grants(args[1]);
  if (args.length === 1 && args[0] === '--recovery-reference') return recoveryReference();
  if (args.length === 1 && args[0] === '--compare-schemas') return compareSchemas();
  if (args.length === 5 && args[0] === '--onboard-confirmed-curator' && args[1] === '--account' && args[3] === '--display-name') return onboard(args[2], args[4]);
  throw new Error('Use a scoped provenance operation: grants, recovery reference, schema comparison or confirmed curator onboarding');
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(redact(error.message).replace(/windows:S-1-[\d-]+/g, '[private Windows identity]'));
  process.exitCode = 1;
});
module.exports = { expectedHistory, verifiedWindowsIdentity };
