'use strict';
// One preparation/deployment entry. Planning never imports database credentials.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{spawn,execFileSync}=require('node:child_process');
const {loadStage,buildPlan,hash,digest,canonical}=require('./information-candidates');
const {importCandidates}=require('../backend/official/import');
const {makeCompatibilityPlan,validateCompatibilityPlan,preflightSources}=require('./source-compatibility');
const {preflightImport}=require('./import-preflight');
const {fingerprints,assertPreserved,protectedFile,validateBackup}=require('./import-integrity');
const migrationId='006_official_information',previous=['001_schema','002_governance','003_runtime_access','004_private_observation_store','005_collection_provenance'];
const moduleRoot=path.resolve(__dirname,'..'),migrationFile=path.join(moduleRoot,'database/migrations',migrationId+'.sql');
const inventories={before:{tables:48,views:23,procedures:6,triggers:87,foreignKeys:70,namedChecks:46},after:{tables:56,views:26,procedures:10,triggers:106,foreignKeys:86,namedChecks:50}};
function argumentsFor(args){
  const out={};for(let i=0;i<args.length;i++){const flag=args[i];assert(['--plan','--prepare','--preflight','--execute','--stage','--private-root','--target','--plan-sha256','--migration-sha256','--actor','--reconcile','--plan-file'].includes(flag),'Unsupported argument');assert(!Object.hasOwn(out,flag),'Duplicate argument');out[flag]=['--plan','--prepare','--preflight','--execute'].includes(flag)?true:args[++i];assert(out[flag]!==undefined,'Missing argument value');}
  assert(['--plan','--prepare','--preflight','--execute'].filter(k=>out[k]).length===1,'Select exactly one operation');assert(typeof out['--stage']==='string','An explicit private candidate stage is required');
  if(out['--reconcile'])assert(out['--prepare']&&!out['--plan-file'],'Reconciliation only prepares a separate versioned plan');
  if(out['--preflight']||out['--execute']){assert.equal(out['--target'],'utar_module3_dev','Only the identified development target is supported');assert(out['--private-root'],'Explicit protected workspace required');assert(/^[1-9]\d*$/.test(out['--actor']||''),'Explicit existing curator ID required');assert(/^[a-f0-9]{64}$/.test(out['--plan-sha256']||''),'Approved plan hash required');assert(/^[a-f0-9]{64}$/.test(out['--migration-sha256']||''),'Approved migration hash required');}
  return out;
}
async function safetyCounts(conn,hasInformation){const [[row]]=await conn.query(`SELECT (SELECT COUNT(*) FROM record_publications) AS publications,(SELECT COUNT(*) FROM review_decisions) AS reviews,(SELECT COUNT(*) FROM factual_reviews) AS factualReviews,(SELECT COUNT(*) FROM content_records) AS executableRecords,(SELECT COUNT(*) FROM fee_schedule_versions) AS executableSchedules,(SELECT COUNT(*) FROM scholarship_versions) AS executableAwards,(SELECT enabled FROM governance_policy WHERE policy_id=1) AS freshness${hasInformation?',(SELECT COUNT(*) FROM information_publications) AS informationPublications,(SELECT COUNT(*) FROM information_reviews) AS informationReviews':''}`);return Object.fromEntries(Object.entries(row).map(([k,v])=>[k,Number(v)]));}
async function inspect(owner,local,actorId,subject){
  await local.identity(owner);await owner.query("SET SESSION time_zone = '+00:00'");
  const [[who]]=await owner.query('SELECT DATABASE() AS target,CURRENT_USER() AS principal');assert.equal(who.target,'utar_module3_dev');assert.equal(who.principal,'m3_dev_owner@127.0.0.1');
  const [historyRows]=await owner.query('SELECT migration_id FROM schema_migrations ORDER BY migration_id');const history=historyRows.map(x=>x.migration_id),applied=history.includes(migrationId);assert.deepEqual(history,applied?[...previous,migrationId]:previous,'Partial/unexpected migration history; no DDL or import permitted');
  const {inventory}=require('./provision-database'),raw=await inventory(owner,'utar_module3_dev');assert.deepEqual(Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,Number(v)])),inventories[applied?'after':'before'],'Unexpected schema inventory; partial DDL must be recovered separately');
  const [actors]=await owner.execute("SELECT a.admin_id FROM admin_users a JOIN admin_user_roles r ON a.admin_id=r.admin_id WHERE a.admin_id=? AND a.auth_subject=? AND a.active=TRUE AND r.role_code='CURATOR'",[actorId,subject]);assert.equal(actors.length,1,'No matching verified existing curator; no identities are created');
  const counts=await safetyCounts(owner,applied);assert.equal(counts.publications,0,'Existing live publication requires an impact review before newer snapshots are imported');if(applied)assert.equal(counts.informationPublications,0,'Existing information publication requires an impact review');return {applied,history,counts};
}
function restrictedReaderGrant(statement){return /^GRANT USAGE ON \*\.\* TO `m3_dev_reader`@`127\.0\.0\.1`$/.test(statement)||/^GRANT SELECT ON `utar_module3_dev`\.`v_student_[a-z0-9_]+` TO `m3_dev_reader`@`127\.0\.0\.1`$/.test(statement);}
async function checkReader(root,local,grant=false){
  await local.identity(root);const reader=local.secrets().accounts.dev_reader.user;assert.equal(reader,'m3_dev_reader');const grantee="'m3_dev_reader'@'127.0.0.1'";
  const [accounts]=await root.execute("SELECT User FROM mysql.user WHERE User=? AND Host='127.0.0.1'",[reader]);assert.equal(accounts.length,1,'Existing restricted reader is required');
  const [allGrants]=await root.query("SHOW GRANTS FOR 'm3_dev_reader'@'127.0.0.1'");assert(allGrants.every(row=>Object.values(row).every(restrictedReaderGrant)),'Reader has an unexpected routine, column, role, delegation or other grant');
  for(const table of ['USER_PRIVILEGES','SCHEMA_PRIVILEGES']){const [rows]=await root.execute(`SELECT PRIVILEGE_TYPE FROM information_schema.${table} WHERE GRANTEE=? AND PRIVILEGE_TYPE<>'USAGE'`,[grantee]);assert.equal(rows.length,0,'Reader has broader global/schema privileges');}
  const [roles]=await root.execute("SELECT 1 FROM mysql.role_edges WHERE TO_USER=? AND TO_HOST='127.0.0.1'",[reader]);assert.equal(roles.length,0,'Reader role inheritance requires separate review');
  const [permissions]=await root.execute('SELECT TABLE_NAME,PRIVILEGE_TYPE FROM information_schema.TABLE_PRIVILEGES WHERE GRANTEE=? AND TABLE_SCHEMA=?',[grantee,'utar_module3_dev']);assert(permissions.every(x=>x.TABLE_NAME.startsWith('v_student_')&&x.PRIVILEGE_TYPE==='SELECT'),'Reader has private-table or write access');
  if(grant)for(const view of ['v_student_information','v_student_information_sources'])await root.query(`GRANT SELECT ON utar_module3_dev.${view} TO 'm3_dev_reader'@'127.0.0.1'`);
}
async function backup(local){
  local.assertPaths();const directory=path.join(local.local,'backups');fs.mkdirSync(directory,{recursive:true});assert.equal(fs.realpathSync.native(directory).toLowerCase(),path.resolve(directory).toLowerCase(),'Redirected backup folder');execFileSync('git',['check-ignore','--quiet',directory],{cwd:local.project,windowsHide:true});
  const account=local.secrets().accounts.dev_owner;assert.equal(account.user,'m3_dev_owner');const suffix=crypto.randomUUID(),optionFile=path.join(local.local,'backup-'+suffix+'.cnf'),output=path.join(directory,'before-information-'+suffix+'.sql');
  fs.writeFileSync(optionFile,`[client]\nprotocol=TCP\nhost=127.0.0.1\nport=3307\nuser=${account.user}\npassword=${account.password}\ndefault-character-set=utf8mb4\n`,{flag:'wx',mode:0o600});
  const fd=fs.openSync(output,'wx',0o600);
  try{await new Promise((resolve,reject)=>{const child=spawn('C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysqldump.exe',[`--defaults-file=${optionFile}`,'--no-login-paths','--single-transaction','--no-tablespaces','--routines','--triggers','--events','--hex-blob','--set-gtid-purged=OFF','utar_module3_dev'],{windowsHide:true,stdio:['ignore',fd,'pipe']});child.stderr.on('data',()=>{});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error('Database backup failed; no migration/import attempted')));});}
  finally{fs.closeSync(fd);fs.unlinkSync(optionFile);}
  assert(fs.statSync(output).size>100,'Backup is incomplete');return {file:output,sha256:digest(fs.readFileSync(output))};
}
async function deploy(options,prepared,bundle){
  assert.equal(prepared.sha256,options['--plan-sha256'],'Plan hash mismatch before any connection');const sql=fs.readFileSync(migrationFile,'utf8');assert.equal(digest(Buffer.from(sql)),options['--migration-sha256'],'Migration hash mismatch before any connection');assert.equal(path.resolve(options['--private-root']).toLowerCase(),bundle.moduleRoot.toLowerCase(),'Wrong private workspace');assert.notEqual(bundle.moduleRoot.toLowerCase(),moduleRoot.toLowerCase(),'Private workspace cannot be the shared checkout');
  // Lazy imports: no database helper/secret is loaded on plan/prepare paths.
  const local=require(path.join(bundle.moduleRoot,'scripts/local-mysql.js')),identity=require(path.join(bundle.moduleRoot,'scripts/provenance-operations.js')).verifiedWindowsIdentity();local.assertPaths();
  const owner=await local.connection('dev_owner','utar_module3_dev');let root;
  try{
    const before=await inspect(owner,local,options['--actor'],identity.subject);root=await local.connection('root','mysql');await checkReader(root,local);
    const server=await local.identity(owner);const sourcePreflight=await preflightSources(owner,prepared.plan,server.uuid);
    assert(before.applied,'Migration 006 must already be fully applied; this recovery never executes DDL');
    const context={actorId:options['--actor'],approvedHash:prepared.sha256,subject:identity.subject};
    const importPreflight=await preflightImport(owner,prepared.plan,context);
    const historical=await fingerprints(owner),oldCheckpointFile=path.join(local.local,'m35b-validated-backup.json');let originalRowsPreserved=null;
    if(fs.existsSync(oldCheckpointFile)){protectedFile(oldCheckpointFile);const old=JSON.parse(fs.readFileSync(oldCheckpointFile,'utf8'));assert.equal(old.serverUuid,server.uuid);assert.equal(digest(fs.readFileSync(old.recovery.file)),old.recovery.sha256,'Original backup changed');protectedFile(old.recovery.file);originalRowsPreserved=assertPreserved(old.historical,historical);}
    if(options['--preflight'])return {status:'read_only_preflight_passed',target:'127.0.0.1:3307/utar_module3_dev',schema:'006',pendingDrafts:prepared.summary.informationDrafts,planSha256:prepared.sha256,migrationSha256:options['--migration-sha256'],sourcePreflight,importPreflight,originalRowsPreserved,governance:before.counts};
    const recovery=await backup(local);
    const backupValidation=await validateBackup(owner,recovery,historical);assertPreserved(historical,await fingerprints(owner));
    const imported=await importCandidates(owner,prepared.plan,{...context,beforeCommit:async conn=>{
      assertPreserved(historical,await fingerprints(conn));const replay=await preflightImport(conn,prepared.plan,context);assert(Object.entries(replay.proposed).filter(([k])=>k!=='reused').every(([,v])=>v===0),'Import replay would insert new dependencies');
      const pending=await safetyCounts(conn,true);assert.deepEqual(pending,before.counts,'Import changed governance');await preflightSources(conn,prepared.plan,server.uuid);
    }});
    const after=await safetyCounts(owner,true);for(const [name,count]of Object.entries(before.counts))assert.equal(after[name],count,'Unexpected review/publication/executable-rule/policy change: '+name);assert.equal(after.informationPublications,0);assert.equal(after.informationReviews,before.counts.informationReviews||0);
    await checkReader(root,local,true);await checkReader(root,local);
    const reader=await local.connection('dev_reader','utar_module3_dev');try{await local.identity(reader);for(const view of ['v_student_information','v_student_information_sources']){const [[row]]=await reader.query('SELECT COUNT(*) AS count FROM '+view);assert.equal(Number(row.count),0);}for(const table of ['official_observation_versions','information_versions']){let denied=false;try{await reader.query('SELECT 1 FROM '+table+' LIMIT 0');}catch(e){denied=e.code==='ER_TABLEACCESS_DENIED_ERROR';}assert(denied,'Reader can reach private candidate rows');}}finally{await reader.end();}
    const receipt={status:'private_drafts_imported',database:'utar_module3_dev',planSha256:prepared.sha256,migrationSha256:options['--migration-sha256'],backup:recovery,backupValidation,originalRowsPreserved,historicalRowsPreserved:assertPreserved(historical,await fingerprints(owner)),imported,counts:after,publications:0};const file=path.join(local.local,'receipt-information-'+crypto.randomUUID()+'.json');fs.writeFileSync(file,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});return {...receipt,backup:{sha256:recovery.sha256},receipt:path.basename(file)};
  }finally{await Promise.allSettled([owner.end(),root?.end()]);}
}
function privateInput(file,bundle){const resolved=path.resolve(file),parent=path.join(bundle.moduleRoot,'database/staging/m3-5b'),relative=path.relative(parent,resolved);assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative),'Reconciliation input must remain in private M3-5B staging');assert.equal(fs.realpathSync.native(resolved).toLowerCase(),resolved.toLowerCase(),'Redirected reconciliation input');execFileSync('git',['check-ignore','--quiet',resolved],{cwd:bundle.moduleRoot,windowsHide:true});return JSON.parse(fs.readFileSync(resolved,'utf8'));}
async function main(args){const options=argumentsFor(args),bundle=loadStage(options['--stage']);let prepared=buildPlan(bundle);const migrationSha256=digest(fs.readFileSync(migrationFile));
  if(options['--reconcile']){const revised=makeCompatibilityPlan(prepared.plan,privateInput(options['--reconcile'],bundle));prepared={...prepared,...revised};}
  if(options['--plan-file']){const saved=privateInput(options['--plan-file'],bundle);validateCompatibilityPlan(prepared.plan,saved.plan);assert.equal(hash(saved.plan),saved.sha256,'Versioned private plan hash mismatch');prepared={...prepared,plan:saved.plan,sha256:saved.sha256};}
  if(options['--plan']||options['--prepare']){
    let file;if(options['--prepare']){file=path.join(bundle.moduleRoot,'database/staging/m3-5b',options['--reconcile']?'import-plan-v2.json':'import-plan.json');const directory=path.dirname(file);fs.mkdirSync(directory,{recursive:true});assert.equal(fs.realpathSync.native(directory).toLowerCase(),directory.toLowerCase(),'Redirected preparation directory');execFileSync('git',['check-ignore','--quiet',file],{cwd:bundle.moduleRoot,windowsHide:true});const bytes=canonical({sha256:prepared.sha256,plan:prepared.plan})+'\n';if(fs.existsSync(file))assert.equal(fs.readFileSync(file,'utf8'),bytes,'Existing plan differs; preserve it and choose a new preparation version');else fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});}
    const c=prepared.plan.sourceCompatibility;
    console.log(JSON.stringify({status:options['--prepare']?'private_plan_prepared':'offline_plan_validated',...prepared.summary,planSha256:prepared.sha256,migrationSha256,integrity:bundle.integrity,...(c?{originalPlanSha256:c.originalPlanSha256,authorityMappings:c.authorityMappings.length,snapshotLabelMappings:c.snapshotLabels.length,financialSemanticChanges:0,duplicateURLGroups:c.audit.duplicateUrlGroups.length,preservedRedirects:c.audit.redirects.length}:{}),...(file?{privatePlan:file}:{})},null,2));return;
  }
  console.log(JSON.stringify(await deploy(options,prepared,bundle),null,2));
}
if(require.main===module)main(process.argv.slice(2)).catch(error=>{console.error('Information operation stopped: '+String(error.message).split('\n')[0].replace(/windows:S-1-[\d-]+/g,'[private Windows identity]').slice(0,280)+'. No automatic recovery, publication or server start.');process.exitCode=1;});
module.exports={argumentsFor,inspect,checkReader,restrictedReaderGrant,deploy,backup,main,migrationId,inventories};
