'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const mysql = require('mysql2');
const { statements } = require('./check-schema');
const { project, local, connection, identity, runSql, secrets, redact } = require('./local-mysql');
const { inventory } = require('./provision-database');
const dev = 'utar_module3_dev', test = 'utar_module3_test';
const migration = (name) => fs.readFileSync(path.join(project, 'database', 'migrations', name), 'utf8');

function splitTop(text, separator = ',') {
  let depth = 0, quote = false, start = 0, between = false;
  const result = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "'") {
      if (quote && text[i + 1] === "'") { i += 1; continue; }
      quote = !quote;
    }
    if (quote) { if (text[i] === '\\') i += 1; continue; }
    if (text[i] === '(') depth += 1;
    if (text[i] === ')') depth -= 1;
    if (separator === ' AND ' && depth === 0 && text.slice(i, i + 9).toUpperCase() === ' BETWEEN ') between = true;
    if (depth === 0 && text.slice(i, i + separator.length).toUpperCase() === separator.toUpperCase()) {
      if (separator === ' AND ' && between) { between = false; i += separator.length - 1; continue; }
      result.push(text.slice(start, i).trim()); start = i + separator.length; i += separator.length - 1;
    }
  }
  result.push(text.slice(start).trim());
  return result;
}

function normalizeExpression(text) {
  let result = text.replace(/`([^`]+)`/g, '$1').replace(/_utf8mb4(?=')/gi, '').trim();
  while (result[0] === '(' && result.at(-1) === ')') {
    // Check that the first opening parenthesis encloses the entire expression.
    let depth = 0, encloses = true;
    for (let i = 0; i < result.length; i += 1) {
      if (result[i] === '(') depth += 1;
      if (result[i] === ')') depth -= 1;
      if (depth === 0 && i !== result.length - 1) { encloses = false; break; }
    }
    if (!encloses) break;
    result = result.slice(1, -1).trim();
  }
  for (const op of [' OR ', ' AND ']) {
    const pieces = splitTop(result, op);
    if (pieces.length > 1) return [op.trim(), ...pieces.map(normalizeExpression)];
  }
  for (const suffix of [' IS NOT NULL', ' IS NULL']) {
    if (result.toUpperCase().endsWith(suffix)) return [suffix.trim(), normalizeExpression(result.slice(0, -suffix.length))];
  }
  for (const op of [' BETWEEN ', ' IN ', ' >= ', ' <= ', ' <> ', ' = ', ' > ', ' < ', '+']) {
    const pieces = splitTop(result, op);
    if (pieces.length > 1) {
      const values = pieces.map(normalizeExpression);
      // MySQL SHOW CREATE groups the four integer IS-NOT-NULL additions leftward.
      // Addition of these bounded 0/1 terms is associative; preserve every operand.
      return [op.trim(), ...values.flatMap((value) => op === '+' && Array.isArray(value) && value[0] === '+' ? value.slice(1) : [value])];
    }
  }
  return result.replace(/\bTRUE\b/gi, '1').replace(/\bFALSE\b/gi, '0').replace(/\s+/g, '').toLowerCase();
}

function tableModel(statement) {
  const match = statement.match(/^CREATE TABLE `?(\w+)`?\s*\(([\s\S]*)\)\s*ENGINE=/i);
  assert.ok(match, 'Unsupported CREATE TABLE structure');
  const columns = [], indexes = [], references = [], checks = [];
  let primary = [];
  const names = (value) => value.replaceAll('`', '').split(',').map((part) => part.trim());
  for (const part of splitTop(match[2])) {
    const fk = part.match(/(?:CONSTRAINT `?\w+`?\s+)?FOREIGN KEY\s*\(([^)]+)\) REFERENCES `?(\w+)`?\s*\(([^)]+)\)/i);
    const pk = part.match(/^PRIMARY KEY\s*\(([^)]+)\)/i);
    const index = part.match(/^(UNIQUE(?: KEY)?|KEY|INDEX)(?:\s+`?\w+`?)?\s*\(([^)]+)\)/i);
    const check = part.match(/^CONSTRAINT `?(\w+)`? CHECK\s*\(([\s\S]+)\)$/i);
    if (fk) { references.push({ columns: names(fk[1]), table: fk[2], target: names(fk[3]) }); continue; }
    if (pk) { primary = names(pk[1]); continue; }
    if (index) { indexes.push({ unique: index[1].startsWith('UNIQUE'), columns: names(index[2]) }); continue; }
    if (check) { checks.push({ name: check[1], expression: normalizeExpression(check[2]) }); continue; }
    const col = part.match(/^`?(\w+)`?\s+(enum\([^)]*\)|decimal\(\d+,\d+\)|varchar\(\d+\)|char\(\d+\)|datetime\(\d+\)|bigint(?: unsigned)?|smallint(?: unsigned)?|tinyint(?:\(1\))?(?: unsigned)?|int(?: unsigned)?|boolean|date|text|json)(?=\s|$)([\s\S]*)$/i);
    assert.ok(col, `Unrecognized column definition in ${match[1]}: ${part}`);
    let type = col[2].toLowerCase().replace(/\s+/g, ' ');
    if (type === 'boolean') type = 'tinyint(1)';
    const rest = col[3];
    const defaultMatch = rest.match(/\bDEFAULT\s+('(?:''|[^'])*'|CURRENT_TIMESTAMP\(\d+\)|true|false|NULL|\d+)/i);
    let value = defaultMatch ? defaultMatch[1].replace(/^'|'$/g, '') : null;
    if (value?.toLowerCase() === 'null') value = null;
    if (value?.toLowerCase() === 'true') value = '1';
    if (value?.toLowerCase() === 'false') value = '0';
    if (/^current_timestamp/i.test(value || '')) value = value.toLowerCase();
    const comment = rest.match(/\bCOMMENT\s+'((?:''|[^'])*)'/i)?.[1].replaceAll("''", "'") || '';
    const explicitCollation = rest.match(/\bCOLLATE\s+(\w+)/i)?.[1];
    const collated = /^(enum|varchar|char|text)/.test(type);
    columns.push({ name: col[1], type, nullable: !/\bNOT NULL\b|\bPRIMARY KEY\b/i.test(rest),
      default: value, auto: /AUTO_INCREMENT/i.test(rest), comment,
      collation: collated ? explicitCollation || 'utf8mb4_0900_ai_ci' : null });
    if (/\bPRIMARY KEY\b/i.test(rest)) primary = [col[1]];
    if (/\bUNIQUE\b/i.test(rest)) indexes.push({ unique: true, columns: [col[1]] });
  }
  for (const column of columns) if (primary.includes(column.name)) column.nullable = false;
  for (const fk of references) {
    if (![primary, ...indexes.map((index) => index.columns)].some((key) => fk.columns.every((column, i) => key[i] === column))) {
      indexes.push({ unique: false, columns: fk.columns });
    }
  }
  const sort = (array) => array.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { name: match[1], columns, primary, indexes: sort(indexes), references: sort(references), checks: checks.sort((a, b) => a.name.localeCompare(b.name)),
    collation: statement.match(/ENGINE=InnoDB[\s\S]*\bCOLLATE=(\w+)/i)?.[1] || 'utf8mb4_0900_ai_ci' };
}

async function verifyTable(conn, database, expected) {
  const [rows] = await conn.query(`SHOW CREATE TABLE ${mysql.escapeId(database)}.${mysql.escapeId(expected.name)}`);
  const actual = tableModel(rows[0]['Create Table']);
  assert.deepEqual(actual, expected, `Material definition mismatch: ${database}.${expected.name}`);
}

async function recover(execute) {
  const after001 = process.argv.includes('--continue-after-001');
  const root = await connection();
  const provenance = { at: new Date().toISOString(), mode: execute ? 'execute' : 'inspect', executed: [] };
  try {
    const info = await identity(root); provenance.serverUuid = info.uuid;
    const sql1 = migration('001_schema.sql');
    const commands = statements(sql1);
    const models = commands.filter((command) => /^CREATE TABLE /.test(command)).map(tableModel);
    const [existing] = await root.execute("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME", [dev]);
    const expectedPrefix = after001 ? models : models.slice(0, 16);
    assert.deepEqual(existing.map((row) => row.TABLE_NAME), expectedPrefix.map((model) => model.name).sort(), 'Unexpected partial table set');
    const inv = await inventory(root, dev);
    assert.equal(Number(inv.views) + Number(inv.procedures) + Number(inv.triggers), 0, 'Unexpected partial non-table objects');
    for (const model of expectedPrefix) {
      await verifyTable(root, dev, model);
      const [count] = await root.query(`SELECT COUNT(*) AS count FROM ${mysql.escapeId(dev)}.${mysql.escapeId(model.name)}`);
      assert.equal(Number(count[0].count), after001 && model.name === 'schema_migrations' ? 1 : 0, `Unexpected existing records in ${model.name}`);
    }
    const testInventory = await inventory(root, test);
    assert.ok(Object.values(testInventory).every((count) => Number(count) === 0), 'Test database is not empty');
    const grants = {};
    for (const entry of Object.values(secrets().accounts)) {
      if (entry.user === 'root') continue;
      const [rows] = await root.query(`SHOW GRANTS FOR ${mysql.escape(entry.user)}@'127.0.0.1'`);
      grants[entry.user] = rows.map((row) => Object.values(row)[0]);
    }
    provenance.verifiedPrefix = expectedPrefix.map((model) => model.name);
    provenance.sourceSha256 = crypto.createHash('sha256').update(sql1).digest('hex');
    const first = commands.findIndex((command) => command.startsWith('CREATE TABLE source_url_checks '));
    assert.equal(first, 16, 'Unexpected migration boundary');
    const reserved = [];
    for (const model of models) for (const column of model.columns) {
      const [words] = await root.execute('SELECT WORD FROM information_schema.KEYWORDS WHERE WORD=? AND RESERVED=1', [column.name.toUpperCase()]);
      if (words.length) reserved.push({ table: model.name, column: column.name });
    }
    if (after001) {
      const [previousHistory] = await root.query(`SELECT migration_id FROM ${dev}.schema_migrations`);
      assert.deepEqual(previousHistory.map((row) => row.migration_id), ['001_schema']);
    }
    console.log(JSON.stringify({ verified: `${expectedPrefix.length} full table definitions and all existing rows; empty test schema`, inventory: inv, reservedIdentifiers: reserved, grants: execute ? 'inspected; preserved' : grants }, null, 2));
    if (!execute) return;
    await identity(root);
    const remaining = commands.slice(first);
    if (!after001) {
      provenance.executed.push({ database: dev, migration: '001_schema', statementRange: [first + 1, commands.length], firstStatement: 'CREATE TABLE source_url_checks', objects: models.slice(first).map((model) => model.name) });
      await runSql('dev_owner', dev, remaining.join(';\n') + ';');
    }
    for (const model of models) await verifyTable(root, dev, model);
    const [history] = await root.query(`SELECT migration_id FROM ${dev}.schema_migrations`);
    assert.deepEqual(history.map((row) => row.migration_id), ['001_schema']);
    provenance.executed.push({ database: dev, migration: '002_governance.sql' });
    await runSql('dev_owner', dev, migration('002_governance.sql'));
    const emptyAgain = await inventory(root, test);
    assert.ok(Object.values(emptyAgain).every((count) => Number(count) === 0));
    const owner = secrets().accounts.test_owner.user;
    await root.query(`GRANT ALL PRIVILEGES ON ${test}.* TO ${mysql.escape(owner)}@'127.0.0.1'`);
    for (const file of ['001_schema.sql', '002_governance.sql']) {
      provenance.executed.push({ database: test, migration: file });
      await runSql('test_owner', test, migration(file));
    }
    for (const model of models) await verifyTable(root, test, model);
    for (const database of [dev, test]) {
      const result = await inventory(root, database);
      assert.deepEqual(Object.fromEntries(Object.entries(result).map(([key, value]) => [key, Number(value)])), { tables: 46, views: 19, procedures: 5, triggers: 76, foreignKeys: 61, namedChecks: 32 });
      const [historyRows] = await root.query(`SELECT migration_id FROM ${database}.schema_migrations ORDER BY migration_id`);
      assert.deepEqual(historyRows.map((row) => row.migration_id), ['001_schema', '002_governance']);
      const [definers] = await root.execute(`SELECT DISTINCT DEFINER FROM information_schema.VIEWS WHERE TABLE_SCHEMA=? UNION SELECT DISTINCT DEFINER FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=? UNION SELECT DISTINCT DEFINER FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=?`, [database, database, database]);
      assert.deepEqual(definers.map((row) => row.DEFINER), [`m3_${database === dev ? 'dev' : 'test'}_owner@127.0.0.1`]);
      console.log(JSON.stringify({ database, inventory: result, history: historyRows, definers }));
    }
    provenance.status = 'complete';
  } catch (error) {
    provenance.status = 'stopped'; provenance.error = redact(error.message);
    console.error('Targeted recovery stopped; all database state preserved.');
    throw error;
  } finally {
    if (execute) fs.writeFileSync(path.join(local, `recovery-${Date.now()}.json`), JSON.stringify(provenance, null, 2));
    await root.end();
  }
}

if (require.main === module) recover(process.argv.includes('--execute')).catch((error) => { console.error(redact(error.stack)); process.exitCode = 1; });
module.exports = { tableModel, verifyTable };
