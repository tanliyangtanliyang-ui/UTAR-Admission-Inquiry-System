'use strict';
// Parameterized draft import only. The caller owns authorization and connection.
const assert=require('node:assert/strict');
const {hash,canonical}=require('../../scripts/information-candidates');
const {validatePayload}=require('./information');
const {assertExistingSource,assertExistingSnapshot}=require('../../scripts/source-compatibility');
const {reference,coverage,componentEvidence,validatePlan}=require('./import-contract');
const sqlTime=value=>new Date(value).toISOString().slice(0,-1).replace('T',' ')+'000';
const sqlDate=value=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
async function rows(conn,sql,args=[]){const [result]=await conn.execute(sql,args);return result;}
async function inserted(conn,sql,args){const r=await rows(conn,sql,args);return String(r.insertId);}
async function importCandidates(conn,plan,{actorId,approvedHash,subject,beforeCommit}={}){
  assert.equal(hash(plan),approvedHash,'Import plan differs from approved bytes');
  assert(plan.phase==='M3-5B'&&plan.classification==='private_unapproved_candidates'&&plan.publicationAuthorized===false&&plan.officialCalculationsEnabled===false,'Not a private candidate plan');
  assert(plan.records.every(r=>r.state==='draft'&&validatePayload(r.kind,r.payload)&&r.scopes.every(s=>s.intakeStatus==='unknown'&&s.intakeId===null)),'Import requires validated private drafts with unconfirmed intake scope');
  assert(/^[1-9]\d*$/.test(actorId)&&/^windows:S-1-[\d-]+$/.test(subject),'A verified existing curator is required');
  validatePlan(plan,approvedHash);
  const stats={sources:0,snapshots:0,checks:0,campuses:0,categories:0,programmes:0,offerings:0,drafts:0,components:0,reused:0};
  await conn.beginTransaction();
  try{
    const actors=await rows(conn,"SELECT a.admin_id FROM admin_users a JOIN admin_user_roles r ON r.admin_id=a.admin_id WHERE a.admin_id=? AND a.auth_subject=? AND a.active=TRUE AND r.role_code='CURATOR'",[actorId,subject]);assert.equal(actors.length,1,'Verified Windows subject does not match an active existing curator');
    await rows(conn,"SELECT GET_LOCK('m3-information-import',5) AS acquired").then(r=>assert.equal(Number(r[0].acquired),1,'Another information import is active'));
    const snapshots=new Map();
    for(const s of plan.sources){
      const existing=await rows(conn,'SELECT source_id,source_url,authority_name,provenance_ref FROM official_sources WHERE source_url=? FOR UPDATE',[s.url]);let sourceId;
      if(existing.length){assert.equal(existing.length,1);assertExistingSource(s,existing[0],plan.sourceCompatibility);sourceId=String(existing[0].source_id);}
      else{sourceId=await inserted(conn,"INSERT INTO official_sources (source_url,authority_name,source_status,collected_by,collection_method,recorded_by,provenance_ref) VALUES (?,?,'pending_review',NULL,'automated_http',?,?)",[s.url,s.authority,actorId,reference(approvedHash,'source',s)]);stats.sources++;}
      const prior=await rows(conn,'SELECT snapshot_id,content_sha256,source_title,provenance_ref FROM source_snapshots WHERE source_id=? AND collected_at=?',[sourceId,sqlTime(s.collectedAt)]);let snapshotId;
      if(prior.length){assert.equal(prior.length,1);assertExistingSnapshot(s,prior[0],plan.sourceCompatibility);snapshotId=String(prior[0].snapshot_id);}
      else{snapshotId=await inserted(conn,"INSERT INTO source_snapshots (source_id,source_title,content_sha256,collected_at,collected_by,evidence_locator,collection_method,recorded_by,provenance_ref) VALUES (?,?,?,?,NULL,?,'automated_http',?,?)",[sourceId,s.title,s.sha256,sqlTime(s.collectedAt),'private-candidate-artifact:sha256:'+s.sha256,actorId,reference(approvedHash,'snapshot',s)]);stats.snapshots++;}
      snapshots.set(s.key,snapshotId);
      if(s.checkedAt){const priorChecks=await rows(conn,'SELECT http_status,`accessible`,final_url FROM source_url_checks WHERE source_id=? AND checked_at=?',[sourceId,sqlTime(s.checkedAt)]);
        if(priorChecks.length){assert.equal(priorChecks.length,1);assert.equal(Number(priorChecks[0].http_status),Number(s.httpStatus));assert.equal(Boolean(priorChecks[0].accessible),s.accessible);assert.equal(priorChecks[0].final_url,s.finalURL);}
        else{await inserted(conn,"INSERT INTO source_url_checks (source_id,checked_at,http_status,`accessible`,final_url,outcome_note,check_method,recorded_by,provenance_ref) VALUES (?,?,?,?,?,?,'automated_http',?,?)",[sourceId,sqlTime(s.checkedAt),s.httpStatus,s.accessible,s.finalURL,'Historical captured URL check; not a fresh check or factual review.',actorId,reference(approvedHash,'check',s)]);stats.checks++;}}
    }
    const offerings=new Map();
    for(const p of plan.programmes){
      const campus=await rows(conn,'SELECT campus_id FROM campuses WHERE campus_code=?',[p.campusCode]);assert(campus.length<=1,'Ambiguous campus identity');
      if(!campus.length){assert(['kampar','sungai-long'].includes(p.campusCode),'Unknown campus requires explicit mapping');const campusId=await inserted(conn,'INSERT INTO campuses (campus_code,campus_name,active) VALUES (?,?,FALSE)',[p.campusCode,p.campus]);campus.push({campus_id:campusId});stats.campuses++;}
      const existing=await rows(conn,'SELECT programme_id,programme_name FROM programmes WHERE programme_key=? FOR UPDATE',[p.key]);let programmeId;
      if(existing.length){assert.equal(existing.length,1);programmeId=String(existing[0].programme_id);/* Existing identity/active flags remain untouched; reviewed version carries candidate names. */}
      else{programmeId=await inserted(conn,"INSERT INTO programmes (programme_key,programme_name,study_level,active) VALUES (?,?,'undergraduate_degree',FALSE)",[p.key,p.name]);stats.programmes++;}
      const existingOfferings=await rows(conn,'SELECT offering_id,study_mode FROM programme_offerings WHERE programme_id=? AND campus_id=?',[programmeId,String(campus[0].campus_id)]);
      // Reuse an explicit unconfirmed placeholder only, never choose a real mode
      // on behalf of a reviewer. This makes reruns stable without changing live offerings.
      const previous=existingOfferings.find(x=>x.study_mode==='unconfirmed');let offeringId;
      if(previous)offeringId=String(previous.offering_id);
      else{offeringId=await inserted(conn,"INSERT INTO programme_offerings (programme_id,campus_id,study_mode,active) VALUES (?,?,'unconfirmed',FALSE)",[programmeId,String(campus[0].campus_id)]);stats.offerings++;}
      offerings.set(p.key,offeringId);
    }
    const categories=await rows(conn,'SELECT category_id,category_code FROM student_categories WHERE category_code IN (?,?)',['Malaysian','international']);const categoryIds=new Map(categories.map(x=>[x.category_code,String(x.category_id)]));
    for(const category of ['Malaysian','international'])if(!categoryIds.has(category)){categoryIds.set(category,await inserted(conn,'INSERT INTO student_categories (category_code,category_name,active) VALUES (?,?,FALSE)',[category,category]));stats.categories++;}
    for(const item of plan.records){
      const existing=await rows(conn,'SELECT record_id,resource_kind FROM information_records WHERE record_key=? FOR UPDATE',[item.key]);let recordId;
      if(existing.length){assert.equal(existing[0].resource_kind,item.kind);recordId=String(existing[0].record_id);}
      else recordId=await inserted(conn,'INSERT INTO information_records (record_key,resource_kind) VALUES (?,?)',[item.key,item.kind]);
      const versions=await rows(conn,'SELECT version_id,payload,limitations,publication_from,publication_to,created_by FROM information_versions WHERE record_id=? AND version_number=1',[recordId]);let versionId;
      if(versions.length){const v=versions[0],json=x=>typeof x==='string'?JSON.parse(x):x;assert.equal(canonical(json(v.payload)),canonical(item.payload),'Existing draft payload differs; never overwrite');assert.equal(canonical(json(v.limitations)),canonical(item.limitations),'Existing draft limitations differ');assert.equal(String(v.created_by),actorId,'Existing authorship differs');assert.equal(sqlDate(v.publication_from),item.visibilityFrom);assert.equal(v.publication_to,null);versionId=String(v.version_id);stats.reused++;}
      else{versionId=await inserted(conn,"INSERT INTO information_versions (record_id,version_number,state,publication_from,publication_to,payload,limitations,created_by) VALUES (?,1,'draft',?,NULL,?,?,?)",[recordId,item.visibilityFrom,canonical(item.payload),canonical(item.limitations),actorId]);stats.drafts++;
        for(const scope of item.scopes){assert.equal(scope.intakeStatus,'unknown');assert.equal(scope.intakeId,null);assert(offerings.has(scope.programmeKey)&&categoryIds.has(scope.studentCategory));await inserted(conn,"INSERT INTO information_scopes (version_id,offering_id,category_id,study_variant,intake_scope,intake_id) VALUES (?,?,?,?,'unknown',NULL)",[versionId,offerings.get(scope.programmeKey),categoryIds.get(scope.studentCategory),scope.studyVariant]);}
        for(const e of item.evidence){assert(snapshots.has(e.sourceId),'Missing evidence dependency');await inserted(conn,'INSERT INTO information_evidence (version_id,snapshot_id,field_coverage) VALUES (?,?,?)',[versionId,snapshots.get(e.sourceId),coverage(approvedHash,item,e)]);}
      }
      // Verify sealed children even on rerun; never silently accept a partial import.
      const children=await rows(conn,'SELECT snapshot_id,field_coverage FROM information_evidence WHERE version_id=?',[versionId]);assert.deepEqual(children.map(x=>[String(x.snapshot_id),x.field_coverage]).sort(),item.evidence.map(e=>[snapshots.get(e.sourceId),coverage(approvedHash,item,e)]).sort(),'Draft evidence set differs');
      const scopes=await rows(conn,'SELECT offering_id,category_id,study_variant,intake_scope,intake_id FROM information_scopes WHERE version_id=?',[versionId]);assert.deepEqual(scopes.map(s=>[String(s.offering_id),String(s.category_id),s.study_variant,s.intake_scope,s.intake_id]).sort(),item.scopes.map(s=>[offerings.get(s.programmeKey),categoryIds.get(s.studentCategory),s.studyVariant,'unknown',null]).sort(),'Draft scope set differs');
    }
    for(const item of plan.observations){
      const payloadHash=hash(item.payload),evidence=componentEvidence(item,snapshots,plan.sources);
      const evidenceHash=hash(evidence),existing=await rows(conn,'SELECT observation_version_id,payload_json,evidence_set_sha256,expected_evidence_count FROM official_observation_versions WHERE observation_key=? AND payload_sha256=?',[item.key,payloadHash]);let versionId;
      if(existing.length){const row=existing[0];assert.equal(canonical(typeof row.payload_json==='string'?JSON.parse(row.payload_json):row.payload_json),canonical(item.payload));assert.equal(row.evidence_set_sha256,evidenceHash);assert.equal(Number(row.expected_evidence_count),evidence.length);versionId=String(row.observation_version_id);stats.reused++;}
      else{versionId=await inserted(conn,'INSERT INTO official_observation_versions (observation_key,observation_kind,payload_sha256,payload_json,evidence_set_sha256,expected_evidence_count,observed_at,recording_actor_id) VALUES (?,?,?,?,?,?,?,?)',[item.key,item.kind,payloadHash,canonical(item.payload),evidenceHash,evidence.length,sqlTime(item.observedAt),actorId]);stats.components++;
        for(const [i,e]of evidence.entries())await inserted(conn,'INSERT INTO official_observation_evidence (observation_version_id,evidence_position,evidence_key,source_snapshot_id,evidence_sha256,field_paths,source_locator) VALUES (?,?,?,?,?,?,?)',[versionId,i+1,hash(e),e.snapshotId,e.sha256,canonical(e.fieldPaths),e.locator]);}
      const children=await rows(conn,'SELECT evidence_position,evidence_key,source_snapshot_id,evidence_sha256,field_paths,source_locator FROM official_observation_evidence WHERE observation_version_id=? ORDER BY evidence_position',[versionId]);assert.deepEqual(children.map(e=>[Number(e.evidence_position),e.evidence_key,String(e.source_snapshot_id),e.evidence_sha256,canonical(typeof e.field_paths==='string'?JSON.parse(e.field_paths):e.field_paths),e.source_locator]),evidence.map((e,i)=>[i+1,hash(e),e.snapshotId,e.sha256,canonical(e.fieldPaths),e.locator]),'Sealed component evidence differs');
    }
    if(beforeCommit)await beforeCommit(conn,stats);
    await conn.commit();return {classification:'private_unapproved_candidates',inserted:stats,publicationOperations:0};
  }catch(error){await conn.rollback();throw error;}
  finally{await rows(conn,"SELECT RELEASE_LOCK('m3-information-import') AS released").catch(()=>{});}
}
module.exports={importCandidates,sqlTime};
