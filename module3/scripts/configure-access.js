'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const mysql = require('mysql2');
const { project, connection, identity, runSql, secrets, redact } = require('./local-mysql');
const { inventory } = require('./provision-database');

async function configure() {
  const root = await connection();
  try {
    await identity(root);
    for (const prefix of ['dev', 'test']) {
      const db = `utar_module3_${prefix}`;
      const [history] = await root.query(`SELECT migration_id FROM ${db}.schema_migrations ORDER BY migration_id`);
      assert.deepEqual(history.map((row) => row.migration_id), ['001_schema', '002_governance']);
      await runSql(`${prefix}_owner`, db, fs.readFileSync(path.join(project, 'database/migrations/003_runtime_access.sql'), 'utf8'));
      const principal = (role) => `${mysql.escape(secrets().accounts[`${prefix}_${role}`].user)}@'127.0.0.1'`;
      const [views] = await root.execute("SELECT TABLE_NAME FROM information_schema.VIEWS WHERE TABLE_SCHEMA=? AND TABLE_NAME LIKE 'v\\_student\\_%'", [db]);
      for (const view of views) await root.query(`GRANT SELECT ON ${db}.${mysql.escapeId(view.TABLE_NAME)} TO ${principal('reader')}`);
      await root.query(`GRANT SELECT ON ${db}.* TO ${principal('curator')}`);
      await root.query(`GRANT SELECT ON ${db}.* TO ${principal('governor')}`);
      for (const table of ['content_records', 'content_versions', 'fee_scopes', 'version_contributors', 'official_sources', 'source_snapshots', 'source_url_checks']) {
        await root.query(`GRANT INSERT ON ${db}.${table} TO ${principal('curator')}`);
      }
      await root.query(`GRANT UPDATE (effective_from,effective_to,applicability_timezone,assumptions) ON ${db}.content_versions TO ${principal('curator')}`);
      for (const table of ['fee_schedule_versions', 'schedule_courses', 'fee_rules', 'version_evidence', 'scholarship_versions', 'scholarship_offerings', 'scholarship_categories', 'scholarship_intakes', 'eligibility_groups', 'eligibility_conditions', 'eligibility_values', 'scholarship_benefits', 'scholarship_stack_sets', 'scholarship_stack_members', 'fee_rule_courses', 'fee_rule_bases', 'fee_exemption_rules']) {
        await root.query(`GRANT INSERT, UPDATE, DELETE ON ${db}.${table} TO ${principal('curator')}`);
      }
      await root.query(`GRANT EXECUTE ON PROCEDURE ${db}.sp_submit_content TO ${principal('curator')}`);
      for (const procedure of ['sp_transition_content', 'sp_set_source_status', 'sp_set_governance_policy']) {
        await root.query(`GRANT EXECUTE ON PROCEDURE ${db}.${procedure} TO ${principal('governor')}`);
      }
      await root.query(`GRANT INSERT ON ${db}.factual_reviews TO ${principal('governor')}`);
      const inv = await inventory(root, db);
      assert.equal(Number(inv.views), 23); assert.equal(Number(inv.procedures), 6);
      console.log(JSON.stringify({ database: db, inventory: inv, accounts: 'reader/curator/governor grants configured; owner separation retained' }));
    }
  } finally { await root.end(); }
}
if (require.main === module) configure().catch((error) => { console.error(redact(error.message)); process.exitCode = 1; });
