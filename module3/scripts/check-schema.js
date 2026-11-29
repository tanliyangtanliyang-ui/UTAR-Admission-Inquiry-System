'use strict';

// Offline structural linter, NOT a MySQL parser or database execution test.
// Reads migration files only. No credentials, network, database or service access.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const directory = path.join(__dirname, '..', 'database', 'migrations');
const files = fs.readdirSync(directory).filter((name) => /^\d+_.*\.sql$/.test(name)).sort();

function stripComments(sql) {
  let output = '';
  let quote = null;
  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    if (quote) {
      output += char;
      if (char === '\\') output += sql[++i] || '';
      else if (char === quote) {
        if (sql[i + 1] === quote) output += sql[++i];
        else quote = null;
      }
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char;
      output += char;
    } else if ((char === '-' && sql[i + 1] === '-' && /\s/.test(sql[i + 2] || '')) || char === '#') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      output += '\n';
    } else if (char === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      assert.ok(i < sql.length, 'Unterminated SQL comment');
      i += 1;
      output += ' ';
    } else output += char;
  }
  assert.equal(quote, null, 'Unterminated SQL string');
  return output;
}

function statements(sql) {
  const output = [];
  let delimiter = ';';
  let pending = '';
  let quote = null;
  let depth = 0;
  for (const line of stripComments(sql).split(/\r?\n/)) {
    const directive = line.trim().match(/^DELIMITER\s+(\S+)$/i);
    if (directive && quote === null) {
      assert.equal(pending.trim(), '', 'DELIMITER changed inside an unfinished statement');
      delimiter = directive[1];
      continue;
    }
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (quote) {
        pending += char;
        if (char === '\\') pending += line[++i] || '';
        else if (char === quote) {
          if (line[i + 1] === quote) pending += line[++i];
          else quote = null;
        }
      } else if (char === "'" || char === '"' || char === '`') {
        quote = char;
        pending += char;
      } else if (line.startsWith(delimiter, i)) {
        assert.equal(depth, 0, 'Unbalanced SQL parentheses');
        if (pending.trim()) output.push(pending.trim());
        pending = '';
        i += delimiter.length - 1;
      } else {
        if (char === '(') depth += 1;
        if (char === ')') depth -= 1;
        assert.ok(depth >= 0, 'Unexpected closing SQL parenthesis');
        pending += char;
      }
    }
    pending += '\n';
  }
  assert.equal(quote, null, 'Unterminated statement string');
  assert.equal(depth, 0, 'Unbalanced SQL parentheses');
  assert.equal(pending.trim(), '', 'Unterminated SQL statement');
  assert.equal(delimiter, ';', 'Migration must restore the client delimiter');
  return output;
}

function list(value) {
  return value.split(',').map((part) => part.trim().replaceAll('`', '').toLowerCase());
}

function check(sources) {
  const sql = sources.flatMap(statements);
  const tables = new Map();
  const names = new Set();
  const constraints = new Set();
  const triggers = new Map();
  let foreignKeyCount = 0;
  let viewCount = 0;
  let procedureCount = 0;

  for (const statement of sql) {
    for (const message of statement.matchAll(/SET MESSAGE_TEXT = '([^']*)'/g)) {
      assert.ok(message[1].length <= 128, 'MySQL SIGNAL message exceeds 128 characters');
    }
    assert.ok(!/^(CREATE\s+(DATABASE|USER|EVENT)|USE\s|GRANT\s|DROP\s|TRUNCATE\s)/i.test(statement), 'Unexpected provisioning/destructive statement');
    const insert = statement.match(/^INSERT\s+INTO\s+(\w+)/i);
    if (insert) assert.ok(['schema_migrations', 'admin_roles', 'governance_policy'].includes(insert[1]), 'Financial/reference data must not be seeded in Phase 2A');
    const object = statement.match(/^CREATE\s+(TABLE|VIEW|PROCEDURE|TRIGGER)\s+(\w+)/i);
    if (object) {
      const key = `${object[1].toLowerCase()}:${object[2].toLowerCase()}`;
      assert.ok(!names.has(key), `Duplicate object ${key}`);
      names.add(key);
      if (object[1] === 'VIEW') viewCount += 1;
      if (object[1] === 'PROCEDURE') procedureCount += 1;
    }
    const trigger = statement.match(/^CREATE TRIGGER (\w+) BEFORE (INSERT|UPDATE|DELETE) ON (\w+)/i);
    if (trigger) triggers.set(`${trigger[3]}:${trigger[2]}`, statement);
    const table = statement.match(/^CREATE TABLE (\w+)\s*\(([\s\S]+)\)\s*ENGINE=InnoDB/i);
    if (!table) continue;
    assert.ok(/DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci$/i.test(statement), `${table[1]} must use the project collation`);
    const body = table[2];
    const columns = new Map();
    for (const line of body.split('\n')) {
      const column = line.trim().replaceAll('`', '').match(/^(\w+)\s+((?:BIGINT|SMALLINT|TINYINT|INT)(?:\s+UNSIGNED)?|DECIMAL\(\d+,\d+\)|DATETIME\(\d+\)|VARCHAR\(\d+\)|CHAR\(\d+\)|ENUM\([^)]*\)|BOOLEAN|DATE|TEXT|JSON)(?=\s|,|$)/i);
      if (!column) continue;
      assert.ok(!columns.has(column[1]), `Duplicate column ${table[1]}.${column[1]}`);
      columns.set(column[1], column[2].replace(/\s+/g, ' ').toUpperCase());
    }
    const keys = [...body.matchAll(/(?:PRIMARY KEY|UNIQUE)\s*\(([^)]+)\)/g)].map((match) => list(match[1]));
    for (const line of body.split('\n')) {
      const inline = line.trim().match(/^(\w+)\s+.*\bPRIMARY KEY\b/);
      const unique = line.trim().match(/^(\w+)\s+.*\bUNIQUE\b/);
      if (inline && columns.has(inline[1])) keys.push([inline[1]]);
      if (unique && columns.has(unique[1])) keys.push([unique[1]]);
    }
    assert.ok(/\bPRIMARY KEY\b/.test(body), `${table[1]} lacks a primary key`);
    assert.ok(!/\b(FLOAT|DOUBLE|REAL)\b/.test(body), `${table[1]} uses inexact numeric storage`);
    for (const constraint of body.matchAll(/CONSTRAINT\s+(\w+)/g)) {
      assert.ok(!constraints.has(constraint[1]), `Duplicate named constraint ${constraint[1]}`);
      constraints.add(constraint[1]);
    }
    const references = [...body.matchAll(/FOREIGN KEY\s*\(([^)]+)\)\s+REFERENCES\s+(\w+)\s*\(([^)]+)\)/g)]
      .map((match) => ({ local: list(match[1]), target: match[2], remote: list(match[3]) }));
    tables.set(table[1], { columns, keys, references });
  }

  for (const [name, table] of tables) {
    for (const key of table.keys) for (const column of key) assert.ok(table.columns.has(column), `Unknown key column ${name}.${column}`);
    for (const reference of table.references) {
      foreignKeyCount += 1;
      const target = tables.get(reference.target);
      assert.ok(target, `Missing foreign-key target ${reference.target}`);
      assert.equal(reference.local.length, reference.remote.length, 'Foreign-key arity mismatch');
      assert.ok(target.keys.some((key) => JSON.stringify(key) === JSON.stringify(reference.remote)), `Foreign key must reference an explicit unique key: ${name} -> ${reference.target}`);
      reference.local.forEach((column, i) => {
        assert.ok(table.columns.has(column), `Unknown local FK column ${name}.${column}`);
        assert.ok(target.columns.has(reference.remote[i]), `Unknown referenced FK column ${reference.target}.${reference.remote[i]}`);
        assert.equal(table.columns.get(column), target.columns.get(reference.remote[i]), `FK column-type mismatch: ${name}.${column}`);
      });
    }
  }

  const children = ['fee_schedule_versions', 'schedule_courses', 'fee_rules', 'version_evidence', 'scholarship_versions', 'scholarship_offerings', 'scholarship_categories', 'scholarship_intakes', 'eligibility_groups', 'scholarship_benefits', 'scholarship_stack_sets', 'fee_rule_courses', 'fee_rule_bases', 'fee_exemption_rules', 'eligibility_conditions', 'eligibility_values', 'scholarship_stack_members'];
  for (const table of children) {
    for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
      assert.ok(triggers.get(`${table}:${event}`)?.includes('CALL sp_assert_draft'), `${table} lacks a ${event} draft guard`);
    }
  }
  const histories = ['content_records', 'fee_scopes', 'content_versions', 'source_url_checks', 'source_snapshots', 'factual_reviews', 'review_decisions', 'lifecycle_events', 'version_contributors', 'administrative_events'];
  for (const table of histories) {
    for (const event of table === 'content_versions' ? ['DELETE'] : ['UPDATE', 'DELETE']) {
      assert.ok(triggers.get(`${table}:${event}`)?.includes("SIGNAL SQLSTATE '45000'"), `${table} lacks a ${event} history guard`);
    }
  }
  assert.ok(tables.get('fee_scopes').keys.some((key) => JSON.stringify(key) === JSON.stringify(['offering_id', 'intake_id', 'category_id', 'currency_code'])), 'Fee-scope uniqueness is missing');
  assert.ok(tables.get('record_publications').keys.some((key) => JSON.stringify(key) === '["record_id"]'), 'Publication pointer must be unique per record');
  const transition = sql.find((statement) => /^CREATE PROCEDURE sp_transition_content\(/.test(statement));
  assert.ok(transition?.includes('FROM content_records WHERE record_id = v_record FOR UPDATE'), 'Publication must lock the stable record identity');
  assert.ok(transition.includes('ROLLBACK; RESIGNAL;') && transition.includes('COMMIT;'), 'Publication transaction/rollback boundary is missing');
  const evidence = sql.find((statement) => statement.startsWith('CREATE VIEW v_verified_evidence '));
  for (const gate of ["source_status = 'approved'", 'gp.enabled = TRUE', 'uc.accessible = TRUE', "fr.review_outcome = 'verified'", 'fr.valid_until >= UTC_TIMESTAMP(6)']) {
    assert.ok(evidence?.includes(gate), `Missing evidence gate: ${gate}`);
  }
  return { tables: tables.size, foreignKeys: foreignKeyCount, views: viewCount, procedures: procedureCount, triggers: triggers.size, namedChecks: constraints.size };
}

if (require.main === module) {
const sources = files.filter(name => name !== '005_collection_provenance.sql').map((name) => fs.readFileSync(path.join(directory, name), 'utf8'));
const result = check(sources);
if (files.includes('005_collection_provenance.sql')) {
  const patch = statements(fs.readFileSync(path.join(directory, '005_collection_provenance.sql'), 'utf8'));
  const tables = patch.filter(sql => /^ALTER TABLE /i.test(sql));
  assert.deepEqual(tables.map(sql => sql.match(/^ALTER TABLE (\w+)/)[1]), ['official_sources', 'source_snapshots', 'source_url_checks']);
  const replacements = patch.filter(sql => /^DROP /i.test(sql));
  assert.deepEqual(replacements, ['DROP TRIGGER trg_factual_review_insert']);
  assert(patch.every(sql => /^(ALTER TABLE (official_sources|source_snapshots|source_url_checks)\b|CREATE TRIGGER \w+ BEFORE (INSERT|UPDATE) ON \w+\b|DROP TRIGGER trg_factual_review_insert$|CREATE OR REPLACE VIEW v_verified_evidence\b|INSERT INTO schema_migrations \(migration_id\) VALUES \('005_collection_provenance'\)$)/.test(sql)),
    'Unexpected statement in provenance extension');
  const view = patch.find(sql => sql.startsWith('CREATE OR REPLACE VIEW v_verified_evidence'));
  for (const term of ["source_status = 'approved'", 'gp.enabled = TRUE', 'uc.accessible = TRUE', "fr.review_outcome = 'verified'",
    'fr.valid_until >= UTC_TIMESTAMP(6)', 'NOT (fr.reviewer_id <=> ss.recorded_by)', 'NOT (fr.reviewer_id <=> os.recorded_by)', 'version_contributors']) {
    assert(view?.includes(term), `Replacement evidence view lacks ${term}`);
  }
  assert(patch.some(sql => sql.startsWith('CREATE TRIGGER trg_factual_review_insert ')), 'Factual review trigger replacement missing');
  result.triggers += patch.filter(sql => /^CREATE TRIGGER /.test(sql)).length - 1;
  result.foreignKeys += tables.reduce((total, sql) => total + [...sql.matchAll(/ADD FOREIGN KEY/g)].length, 0);
  result.namedChecks += tables.reduce((total, sql) => total + [...sql.matchAll(/ADD CONSTRAINT \w+ CHECK/g)].length - [...sql.matchAll(/DROP CHECK /g)].length, 0);
}
if (process.argv.includes('--self-test')) {
  const damaged = sources.map((source) => source.replace('UNIQUE (offering_id, intake_id, category_id, currency_code)', 'INDEX ix_broken_scope (offering_id, intake_id, category_id, currency_code)'));
  assert.throws(() => check(damaged), /Fee-scope uniqueness is missing/);
  const missingTarget = sources.map((source) => source.replace('REFERENCES campuses(campus_id)', 'REFERENCES nonexistent(campus_id)'));
  assert.throws(() => check(missingTarget), /Missing foreign-key target/);
  const missingGuard = sources.map((source) => source.replace('CREATE TRIGGER trg_fee_rules_delete', 'CREATE TRIGGER ignored_guard').replace('BEFORE DELETE ON fee_rules', 'BEFORE DELETE ON courses'));
  assert.throws(() => check(missingGuard), /fee_rules lacks a DELETE draft guard/);
  console.log('Corruption checks passed: duplicate-schedule protection, FK target and immutable-child guard failures detected.');
}
console.log(`Static schema checks passed: ${files.length} migrations; ${JSON.stringify(result)}.`);
console.log('Not validated: MySQL parsing/execution, actual grants, locking behaviour or query plans.');
}
module.exports = { statements, stripComments };
