'use strict';

// Use the installed MySQL TZif converter and existing bundled IANA data.
// No offset fallback, timezone download, table reset or OS setting change.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { local, connection, identity, runSql, redact } = require('./local-mysql');
const converter = 'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysql_tzinfo_to_sql.exe';
const python = 'C:\\Program Files\\WindowsApps\\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\\dependencies\\python\\python.exe';

async function provision() {
  const zones = JSON.parse(execFileSync(python, ['-B', path.join(__dirname, 'prepare-timezone-input.py')], { encoding: 'utf8', windowsHide: true }));
  const conn = await connection();
  const evidence = { ianaVersion: zones[0].ianaVersion, converter, zones: [] };
  try {
    await identity(conn);
    for (const zone of zones) {
      const name = zone.name;
      const [existing] = await conn.execute('SELECT Name FROM mysql.time_zone_name WHERE Name=?', [name]);
      if (existing.length) throw new Error(`Timezone ${name} already exists; refusing duplicate or replacement import`);
      const file = zone.file;
      const sql = execFileSync(converter, [file, name], { encoding: 'utf8', windowsHide: true });
      if (!(sql.includes(`, ${zone.expected2026Offset},`) || sql.includes(`,${zone.expected2026Offset},`))) throw new Error('Converted timezone data does not match the trusted IANA reference');
      if (/\b(TRUNCATE|DELETE|DROP|UPDATE)\b/i.test(sql)) throw new Error('Single-zone conversion unexpectedly contains destructive SQL');
      for (const statement of sql.matchAll(/INSERT INTO\s+(\w+)/gi)) {
        if (!['time_zone', 'time_zone_name', 'time_zone_transition', 'time_zone_transition_type', 'time_zone_leap_second'].includes(statement[1])) throw new Error('Unexpected timezone import target');
      }
      await runSql('root', 'mysql', sql);
      evidence.zones.push({ name, sourceSha256: zone.sourceSha256, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
    }
    fs.writeFileSync(path.join(local, 'timezone-provisioning.json'), JSON.stringify(evidence, null, 2), { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ imported: evidence.zones.map((zone) => zone.name), ianaVersion: evidence.ianaVersion, method: 'installed mysql_tzinfo_to_sql.exe; single-zone TZif conversion' }));
  } finally { await conn.end(); }
}
if (require.main === module) provision().catch((error) => { console.error(redact(error.message)); process.exitCode = 1; });
