'use strict';
// Exact, plan-bound metadata compatibility. No database writes or fuzzy matching.
const assert=require('node:assert/strict');
const {hash}=require('./information-candidates');
function stamp(value){
  if(value===null||value===undefined)return null;
  if(typeof value==='string'){const utc=value.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)?$/);if(utc)return utc[1]+' '+utc[2]+'.'+(utc[3]||'').padEnd(6,'0');}
  return new Date(value).toISOString().slice(0,-1).replace('T',' ')+'000';
}
const columns={sources:['source_id','source_url','authority_name','source_status','collected_by','collection_method','recorded_by','provenance_ref','approved_by','approved_at','recorded_at'],snapshots:['snapshot_id','source_id','source_title','content_sha256','collected_at','recorded_at','collected_by','collection_method','recorded_by','provenance_ref','evidence_locator'],checks:['check_id','source_id','checked_at','http_status','accessible','final_url','outcome_note','check_method','recorded_by','provenance_ref']};
const primary={sources:'source_id',snapshots:'snapshot_id',checks:'check_id'};
function catalog(rows,kind){return rows.map(row=>Object.fromEntries(columns[kind].map(k=>[k,row[k]===undefined?null:row[k]!==null&&/_id$|_by$/.test(k)?String(row[k]):/_at$/.test(k)?stamp(row[k]):row[k]]))).sort((a,b)=>BigInt(a[primary[kind]])<BigInt(b[primary[kind]])?-1:1);}
function baselineFor(db){return Object.fromEntries(Object.keys(columns).map(kind=>{const rows=catalog(db[kind],kind);return [kind,{ids:rows.map(r=>r[primary[kind]]),sha256:hash(rows)}];}));}
function verifyBaseline(db,baseline){for(const kind of Object.keys(columns)){const expected=baseline[kind];assert(expected&&new Set(expected.ids).size===expected.ids.length,'Invalid metadata baseline');const ids=new Set(expected.ids),rows=catalog(db[kind],kind).filter(r=>ids.has(r[primary[kind]]));assert.equal(rows.length,ids.size,'Original metadata row missing');assert.equal(hash(rows),expected.sha256,'Original '+kind+' metadata changed since reconciliation');}}
function authorityEquivalent(url,candidate,existing){
  const host=new URL(url).hostname;
  if(candidate==='Universiti Tunku Abdul Rahman'&&['Universiti Tunku Abdul Rahman (UTAR)','UTAR'].includes(existing))return host==='utar.edu.my'||host.endsWith('.utar.edu.my');
  if(candidate==='Malaysian Qualifications Agency'&&existing==='Malaysian Qualifications Agency (MQR)')return host==='mqa.gov.my'||host.endsWith('.mqa.gov.my');
  return false;
}
function compareSources(plan,db){
  const result={authorityMismatches:[],snapshotTitleDifferences:[],captureHashConflicts:[],urlCheckConflicts:[],duplicateKeys:[],duplicateCaptures:[],sourceIdentifierCollisions:[],urlHashConflicts:[],duplicateUrlGroups:[],redirects:[],missingDependencies:[],existingMappings:0,newMappings:0};
  const byURL=new Map(),stableKeys=new Map();for(const s of db.sources){assert(!byURL.has(s.source_url),'Database URL identity is duplicated');byURL.set(s.source_url,s);const stable=s.provenance_ref?.replace(/^sha256:[a-f0-9]{64}:/,'');if(stableKeys.has(stable)&&stableKeys.get(stable)!==s.source_url)result.sourceIdentifierCollisions.push(stable);stableKeys.set(stable,s.source_url);if(stable!=='source:'+hash(s.source_url))result.urlHashConflicts.push(String(s.source_id));}
  const keys=new Set(),urls=new Map(),captures=new Map();
  for(const s of plan.sources){
    if(keys.has(s.key))result.duplicateKeys.push(s.key);keys.add(s.key);const group=urls.get(s.url)||[];group.push(s.key);urls.set(s.url,group);const capture=s.url+'|'+stamp(s.collectedAt);if(captures.has(capture))result.duplicateCaptures.push({key:s.key,other:captures.get(capture)});captures.set(capture,s.key);if(s.url!==s.finalURL)result.redirects.push({sourceKey:s.key,originalURL:s.url,finalURL:s.finalURL});
    const existing=byURL.get(s.url);if(!existing){result.newMappings++;continue;}result.existingMappings++;
    if(existing.authority_name!==s.authority)result.authorityMismatches.push({sourceKey:s.key,sourceURL:s.url,candidateAuthority:s.authority,databaseAuthority:existing.authority_name,sourceId:String(existing.source_id),sourceProvenance:existing.provenance_ref,captureSha256:s.sha256,equivalent:authorityEquivalent(s.url,s.authority,existing.authority_name)});
    const prior=db.snapshots.filter(x=>String(x.source_id)===String(existing.source_id)&&stamp(x.collected_at)===stamp(s.collectedAt));
    if(prior.length>1)result.captureHashConflicts.push({sourceKey:s.key,reason:'ambiguous_capture'});
    for(const p of prior){if(p.content_sha256!==s.sha256)result.captureHashConflicts.push({sourceKey:s.key,reason:'different_content_hash'});else if(p.source_title!==s.title)result.snapshotTitleDifferences.push({sourceKey:s.key,sourceURL:s.url,collectedAt:stamp(s.collectedAt),captureSha256:s.sha256,candidateTitle:s.title,databaseTitle:p.source_title,snapshotId:String(p.snapshot_id),snapshotProvenance:p.provenance_ref});}
    const checks=db.checks.filter(c=>String(c.source_id)===String(existing.source_id)&&stamp(c.checked_at)===stamp(s.checkedAt));if(checks.length>1)result.urlCheckConflicts.push({sourceKey:s.key,reason:'ambiguous_check'});for(const c of checks)if(Number(c.http_status)!==Number(s.httpStatus)||Boolean(c.accessible)!==s.accessible||c.final_url!==s.finalURL)result.urlCheckConflicts.push({sourceKey:s.key,reason:'different_status_accessibility_or_redirect'});
  }
  for(const [url,sourceKeys]of urls)if(sourceKeys.length>1)result.duplicateUrlGroups.push({url,sourceKeys});
  for(const r of [...plan.records,...plan.observations])for(const e of r.evidence)if(!keys.has(e.sourceId))result.missingDependencies.push({candidate:r.candidateId,sourceKey:e.sourceId});
  result.blocking=[...result.authorityMismatches.filter(r=>!r.equivalent).map(r=>({sourceKey:r.sourceKey,reason:'unestablished_authority_equivalence'})),...['captureHashConflicts','urlCheckConflicts','duplicateKeys','duplicateCaptures','sourceIdentifierCollisions','urlHashConflicts','missingDependencies'].flatMap(k=>result[k].map(issue=>({reason:k,issue})))];
  return result;
}
function makeCompatibilityPlan(original,db){
  const audit=compareSources(original,db);assert.equal(audit.blocking.length,0,'Unresolved source compatibility conflict; no revised plan can be executable');
  const sourceCompatibility={version:1,target:{host:'127.0.0.1',port:3307,database:'utar_module3_dev',serverUuid:db.serverUuid},originalPlanSha256:hash(original),baseline:baselineFor(db),
    authorityMappings:audit.authorityMismatches.map(({equivalent,...r})=>({...r,justification:r.candidateAuthority==='Malaysian Qualifications Agency'?'Exact retained MQA-register URL and database provenance identify the same Malaysian Qualifications Agency publisher; MQR is retained as the legacy registry label.':'Exact retained UTAR source URL, publisher domain and database provenance identify the same Universiti Tunku Abdul Rahman publisher; acronym/name formatting only.'})),
    snapshotLabels:audit.snapshotTitleDifferences.map(r=>({...r,justification:'The exact original URL, capture timestamp and SHA-256 identify the same retained capture. Preserve the existing database title and the original candidate label; no content is replaced.'})),
    audit:{plannedMappings:original.sources.length,uniqueURLs:new Set(original.sources.map(s=>s.url)).size,existingMappings:audit.existingMappings,newMappings:audit.newMappings,duplicateUrlGroups:audit.duplicateUrlGroups,redirects:audit.redirects,unresolvedConflicts:[]},classification:'metadata_identity_compatibility_only',factualApproval:false};
  const plan={...structuredClone(original),sourceCompatibility};validateCompatibilityPlan(original,plan);return {plan,sha256:hash(plan),audit};
}
function validateCompatibilityPlan(original,plan){
  const {sourceCompatibility:c,...base}=plan;assert(c&&c.version===1&&c.classification==='metadata_identity_compatibility_only'&&c.factualApproval===false,'Invalid source compatibility contract');assert.equal(hash(base),hash(original),'A revised plan cannot change candidate facts, classifications or permissions');assert.equal(c.originalPlanSha256,hash(original));assert.equal(c.target.host,'127.0.0.1');assert.equal(c.target.port,3307);assert.equal(c.target.database,'utar_module3_dev');assert(/^[a-f0-9-]{36}$/.test(c.target.serverUuid));
  for(const name of ['authorityMappings','snapshotLabels']){assert(Array.isArray(c[name]));const seen=new Set();for(const r of c[name]){assert(!seen.has(r.sourceKey),'Duplicate compatibility rule');seen.add(r.sourceKey);const s=original.sources.find(s=>s.key===r.sourceKey);assert(s&&s.url===r.sourceURL&&s.sha256===r.captureSha256,'Compatibility rule changed source identity or capture');assert(typeof r.justification==='string'&&r.justification.length>10,'Missing compatibility justification');if(name==='authorityMappings'){assert.equal(s.authority,r.candidateAuthority);assert(authorityEquivalent(s.url,r.candidateAuthority,r.databaseAuthority),'Authority equivalence is not established');assert(/^[1-9]\d*$/.test(r.sourceId)&&typeof r.sourceProvenance==='string');}else{assert.equal(s.title,r.candidateTitle);assert.equal(stamp(s.collectedAt),r.collectedAt);assert(/^[1-9]\d*$/.test(r.snapshotId)&&typeof r.snapshotProvenance==='string');}}}
}
function assertExistingSource(candidate,existing,compatibility){
  const rule=compatibility?.authorityMappings.find(r=>r.sourceKey===candidate.key);
  if(!rule){assert.equal(existing.authority_name,candidate.authority,'Source authority differs; review instead of overwriting');return;}
  assert.equal(candidate.url,rule.sourceURL);assert.equal(candidate.sha256,rule.captureSha256);assert.equal(candidate.authority,rule.candidateAuthority);assert.equal(String(existing.source_id),rule.sourceId);assert.equal(existing.source_url,rule.sourceURL);assert.equal(existing.authority_name,rule.databaseAuthority);assert.equal(existing.provenance_ref,rule.sourceProvenance);assert(authorityEquivalent(candidate.url,candidate.authority,existing.authority_name),'Authority rule cannot match another organization');
}
function assertExistingSnapshot(candidate,existing,compatibility){
  assert.equal(existing.content_sha256,candidate.sha256,'Snapshot collision: content differs');const rule=compatibility?.snapshotLabels.find(r=>r.sourceKey===candidate.key);
  if(!rule){assert.equal(existing.source_title,candidate.title,'Snapshot title differs');return;}
  assert.equal(candidate.url,rule.sourceURL);assert.equal(stamp(candidate.collectedAt),rule.collectedAt);assert.equal(candidate.sha256,rule.captureSha256);assert.equal(candidate.title,rule.candidateTitle);assert.equal(String(existing.snapshot_id),rule.snapshotId);assert.equal(existing.source_title,rule.databaseTitle);assert.equal(existing.provenance_ref,rule.snapshotProvenance);
}
async function readCatalogue(conn){
  const fmt=c=>`DATE_FORMAT(${c},'%Y-%m-%d %H:%i:%s.%f')`;
  const [sources]=await conn.query(`SELECT source_id,source_url,authority_name,source_status,collected_by,collection_method,recorded_by,provenance_ref,approved_by,${fmt('approved_at')} AS approved_at,${fmt('recorded_at')} AS recorded_at FROM official_sources ORDER BY source_id`);
  const [snapshots]=await conn.query(`SELECT snapshot_id,source_id,source_title,content_sha256,${fmt('collected_at')} AS collected_at,${fmt('recorded_at')} AS recorded_at,collected_by,collection_method,recorded_by,provenance_ref,evidence_locator FROM source_snapshots ORDER BY snapshot_id`);
  const [checks]=await conn.query(`SELECT check_id,source_id,${fmt('checked_at')} AS checked_at,http_status,\`accessible\`,final_url,outcome_note,check_method,recorded_by,provenance_ref FROM source_url_checks ORDER BY check_id`);
  return {sources,snapshots,checks};
}
async function preflightSources(conn,plan,serverUuid){
  const db=await readCatalogue(conn),c=plan.sourceCompatibility;if(c){assert.equal(c.target.serverUuid,serverUuid,'Reconciliation target UUID differs');verifyBaseline(db,c.baseline);}
  const compared=compareSources(plan,db);assert.equal(compared.blocking.length,0,'Source dependency integrity conflict');
  for(const s of plan.sources){const old=db.sources.find(x=>x.source_url===s.url);if(!old)continue;assertExistingSource(s,old,c);for(const snapshot of db.snapshots.filter(x=>String(x.source_id)===String(old.source_id)&&stamp(x.collected_at)===stamp(s.collectedAt)))assertExistingSnapshot(s,snapshot,c);}
  const [[hashes]]=await conn.query('SELECT COUNT(*) AS conflicts FROM official_observation_evidence e JOIN source_snapshots s ON s.snapshot_id=e.source_snapshot_id WHERE e.evidence_sha256<>s.content_sha256');assert.equal(Number(hashes.conflicts),0,'Existing private evidence hash conflict');
  const [[seals]]=await conn.query('SELECT COUNT(*) AS incomplete FROM (SELECT v.observation_version_id FROM official_observation_versions v LEFT JOIN official_observation_evidence e ON e.observation_version_id=v.observation_version_id GROUP BY v.observation_version_id,v.expected_evidence_count HAVING COUNT(e.observation_evidence_id)<>v.expected_evidence_count OR MIN(e.evidence_position)<>1 OR MAX(e.evidence_position)<>v.expected_evidence_count) bad');assert.equal(Number(seals.incomplete),0,'Existing private evidence seal is incomplete');
  return {plannedMappings:plan.sources.length,authorityRules:c?.authorityMappings.length||0,titleRules:c?.snapshotLabels.length||0,duplicateURLGroups:compared.duplicateUrlGroups.length,preservedRedirects:compared.redirects.length,sourceAndEvidenceHashConflicts:0,incompleteEvidenceSeals:0};
}
module.exports={stamp,catalog,baselineFor,verifyBaseline,authorityEquivalent,compareSources,makeCompatibilityPlan,validateCompatibilityPlan,assertExistingSource,assertExistingSnapshot,readCatalogue,preflightSources};
