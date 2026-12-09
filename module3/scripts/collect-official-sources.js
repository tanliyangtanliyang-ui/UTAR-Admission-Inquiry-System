'use strict';

// Public, unauthenticated evidence collection only. No database or credentials.
// Preserve actual bytes plus retrieval provenance; never infer factual approval.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const directory = path.join(root, 'database', 'evidence', '2026-11-28');
const manifest = path.join(root, 'database', 'staging', 'sources.json');
const sources = [
  ['utar-programme', 'https://study.utar.edu.my/information-systems-engineering.php'],
  ['utar-programme-structure', 'https://study.utar.edu.my/programme-structure-information-systems-engineering.php'],
  ['utar-faculty-programme', 'https://fict.utar.edu.my/Information_Systems_Engineering.php'],
  ['utar-calendar-2026', 'https://admission.utar.edu.my/documents/Academic-Calendar-2026.htm'],
  ['utar-international-fees', 'https://study.utar.edu.my/documents/251120_UG_-_Oct_2025_Intake_Onwards_latest.pdf'],
  ['utar-scholarship-catalogue', 'https://dsfa.utar.edu.my/Scholarship-Opportunity-%40-UTAR.php'],
  ['utar-top-achievers-current', 'https://dsfa.utar.edu.my/UTAR_Scholarship_for_Top_Achievers_-Undergraduate-.php'],
  ['utar-credit-transfer', 'https://admission.utar.edu.my/Credit-Transfer.php'],
  ['utar-credit-policy-r20', 'https://admission.utar.edu.my/documents/POL-DACE-001_R20.pdf'],
  ['mqr-fa14998', 'https://www2.mqa.gov.my/mqr/english/epapar_print.cfm?NoRujA=MQA%2FFA14998&idakrkp=11225'],
];
function authoritative(url) {
  const host = new URL(url).hostname.toLowerCase();
  return host === 'utar.edu.my' || host.endsWith('.utar.edu.my') || host === 'mqa.gov.my' || host.endsWith('.mqa.gov.my');
}
async function collect([id, url]) {
  if (!authoritative(url)) throw new Error('Unapproved collection authority');
  const entry = { source_id: id, requested_url: url, collected_at: new Date().toISOString(), url_check: null,
    factual_review: 'not_independently_reviewed', independent_approval: null,
    published_on: null, effective_period: null, evidence_file: null, sha256: null };
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'UCCA2513-Module3-academic-evidence-collection/1.0' } });
    entry.url_check = { checked_at: new Date().toISOString(), http_status: response.status,
      final_url: response.url, redirected: response.redirected, accessible: response.ok,
      content_type: response.headers.get('content-type') };
    if (!response.ok || !authoritative(response.url)) return entry;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 20 * 1024 * 1024) throw new Error('Source exceeds the 20 MB evidence limit');
    const mime = response.headers.get('content-type') || '';
    const extension = bytes.subarray(0, 5).toString() === '%PDF-' ? '.pdf'
      : mime.includes('image/png') ? '.png' : mime.includes('image/jpeg') ? '.jpg' : '.html';
    const file = path.join(directory, id + extension);
    if (fs.existsSync(file)) throw new Error('Evidence already exists; refusing silent overwrite');
    fs.writeFileSync(file, bytes, { flag: 'wx' });
    entry.evidence_file = path.relative(root, file).replaceAll('\\', '/');
    entry.sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    entry.byte_length = bytes.length;
    return entry;
  } catch (error) {
    entry.retrieval_error = error.name === 'TimeoutError' ? 'GET timed out after 12 seconds' : error.message;
    return entry;
  }
}
async function main() {
  fs.mkdirSync(directory, { recursive: true });
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  if (fs.existsSync(manifest)) throw new Error('Collection manifest already exists; review existing collection instead of repeating retrieval');
  const entries = [];
  for (let offset = 0; offset < sources.length; offset += 4) {
    entries.push(...await Promise.all(sources.slice(offset, offset + 4).map(collect)));
  }
  fs.writeFileSync(manifest, JSON.stringify({ collection_phase: '2C', independent_approval: null, sources: entries }, null, 2));
  console.log(JSON.stringify(entries.map((entry) => ({ source: entry.source_id, status: entry.url_check?.http_status ?? null, retained: Boolean(entry.evidence_file), error: entry.retrieval_error ?? null }))));
}
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
module.exports = { collect, authoritative, manifest, directory };
