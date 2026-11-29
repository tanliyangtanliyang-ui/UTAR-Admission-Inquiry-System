'use strict';

// Targeted correction: preserve the initially imported rows; append correct type
// records and repoint only the verified existing named-zone mappings.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { local, connection, identity, runSql, redact } = require('./local-mysql');
const python = 'C:\\Program Files\\WindowsApps\\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\\dependencies\\python\\python.exe';
const converter = 'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysql_tzinfo_to_sql.exe';
async function repair(execute) {
  const zones = JSON.parse(execFileSync(python, ['-B', path.join(__dirname, 'prepare-timezone-input.py')], { encoding: 'utf8', windowsHide: true }));
  const c = await connection(); const provenance = [];
  try {
    await identity(c);
    for (const zone of zones) {
      const [old] = await c.execute('SELECT Time_zone_id FROM mysql.time_zone_name WHERE Name=?', [zone.name]);
      assert.equal(old.length, 1);
      const sql = execFileSync(converter, [zone.file, zone.name], { encoding: 'utf8', windowsHide: true });
      // Check the actual converter output contains the IANA reference offset.
      assert.ok(sql.includes(`, ${zone.expected2026Offset},`) || sql.includes(`,${zone.expected2026Offset},`), 'Converter still disagrees with trusted IANA reference');
      assert.ok(!/\b(TRUNCATE|DELETE|DROP)\b/i.test(sql));
      const replace = /INSERT INTO time_zone_name[^;]+;/i;
      assert.ok(replace.test(sql), 'Unexpected converter mapping statement');
      const repaired = sql.replace(replace, `UPDATE time_zone_name SET Time_zone_id=@time_zone_id WHERE Name='${zone.name}' AND Time_zone_id=${Number(old[0].Time_zone_id)};`);
      provenance.push({ ...zone, oldTimeZoneId: Number(old[0].Time_zone_id), method: 'official converter, source-derived compatible TZif, preserved old rows', executed: execute });
      if (execute) await runSql('root', 'mysql', repaired);
    }
    fs.writeFileSync(path.join(local, `timezone-repair-${Date.now()}.json`), JSON.stringify(provenance, null, 2));
    console.log(JSON.stringify({ mode: execute ? 'corrected' : 'offline_input_and_converter_verified', zones: zones.map((zone) => ({ name: zone.name, ianaVersion: zone.ianaVersion, referenceOffset: zone.expected2026Offset })) }));
  } finally { await c.end(); }
}
repair(process.argv.includes('--execute')).catch((error) => { console.error(redact(error.message)); process.exitCode = 1; });
