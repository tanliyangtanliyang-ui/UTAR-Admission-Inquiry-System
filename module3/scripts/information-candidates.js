'use strict';
// Offline private preparation only. No database, runtime, credentials or network imports.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {validatePayload}=require('../backend/official/information');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function canonical(value){return JSON.stringify(value&&typeof value==='object'?Array.isArray(value)?value.map(v=>JSON.parse(canonical(v))):Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))])):value);}
const hash=value=>digest(canonical(value));
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const key=file=>path.resolve(file).toLowerCase();
function confined(file,root){const rel=path.relative(root,path.resolve(file));assert(rel&&!rel.startsWith('..')&&!path.isAbsolute(rel),'File outside the private root');assert.equal(key(fs.realpathSync.native(file)),key(file),'Redirected private artifact');return file;}
function loadStage(directory){
  const stage=path.resolve(directory),moduleRoot=path.resolve(stage,'../../../..'),manifest=read(path.join(stage,'manifest.json'));
  assert(manifest.phase==='M3-5A-2'&&manifest.selectedOption==='C','Wrong candidate baseline');assert.equal(key(stage),key(manifest.privateStagingPath),'Unexpected relocated candidate baseline');
  const files=new Map(),knownArtifacts=new Map();
  for(const row of [...manifest.candidateDataFiles,...manifest.retainedArtifacts]){
    const file=confined(path.join(stage,row.file),stage),bytes=fs.readFileSync(file);assert.equal(digest(bytes),row.sha256,'Candidate/artifact hash mismatch: '+row.file);knownArtifacts.set(key(file),row.sha256);if(manifest.candidateDataFiles.includes(row))files.set(row.file,JSON.parse(bytes.toString('utf8')));
  }
  const baseline=files.get('preservation-baseline.json');assert(baseline?.files,'Missing preservation baseline');
  for(const [relative,sha]of Object.entries(baseline.files)){const file=confined(path.join(moduleRoot,relative),moduleRoot);assert.equal(digest(fs.readFileSync(file)),sha,'Frozen baseline mismatch: '+relative);knownArtifacts.set(key(file),sha);}
  const sources=files.get('sources.json').sources.map(s=>{if(s.artifact){assert.equal(knownArtifacts.get(key(s.artifact)),s.sha256,'Unsealed source artifact: '+s.sourceId);}return s;});
  return {stage,moduleRoot,manifestHash:digest(fs.readFileSync(path.join(stage,'manifest.json'))),coverage:files.get('coverage.json'),financial:files.get('financial-candidates.json'),scholarships:files.get('scholarship-candidates.json'),assistance:files.get('assistance-candidates.json'),sources,integrity:{candidateFiles:manifest.candidateDataFiles.length,retainedArtifacts:manifest.retainedArtifacts.length,frozenFiles:Object.keys(baseline.files).length}};
}
const value=field=>field&&['confirmed','historical','not_applicable'].includes(field.status)?field.value:null;
const text=v=>v===null||v===undefined?null:typeof v==='string'?v:JSON.stringify(v);
const limited=v=>{const s=text(v);return s&&s.length<=2000?s:null;};
function evidenceFor(candidate){
  const grouped=new Map();function walk(node,location){if(!node||typeof node!=='object')return;if(typeof node.sourceId==='string'){const list=grouped.get(node.sourceId)||[];list.push({fieldPath:location,locator:node.locator||'Retained source reference'});grouped.set(node.sourceId,list);}for(const [k,v]of Object.entries(node))if(k!=='rawValue')walk(v,location+'.'+k);}
  walk(candidate,'candidate');return [...grouped].map(([sourceId,fields])=>({sourceId,fields,coverageHash:hash(fields)}));
}
function unresolvedFields(candidate){const rows=[];function walk(n,p){if(!n||typeof n!=='object')return;if(typeof n.status==='string'&&Object.hasOwn(n,'value'))rows.push({field:p,status:n.status});for(const [k,v]of Object.entries(n))if(!['rawValue','evidence'].includes(k))walk(v,p+'.'+k);}walk(candidate,'candidate');return rows;}
function programmeKey(p){
  const priorities={'programme:mqafa14998:kampar':'utar-ise-kampar','programme:mqafa15002:sungai-long':'utar-se-sungai-long','programme:mqafa15001:kampar':'utar-cs-kampar'};
  const campus=String(value(p.campus)||'unknown').toLowerCase().replace(/\s+/g,'-');
  return priorities[p.candidateId]||'utar-'+p.programmeSlug.slice(0,45)+'-'+campus+(p.programmeSlug.length>45?'-'+hash(p.candidateId).slice(0,8):'');
}
function buildPlan(bundle){
  const sources=bundle.sources.filter(s=>s.originalURL&&s.sourceTitle&&s.authority&&s.retrievedAt&&s.sha256&&s.artifact).map(s=>({key:s.sourceId,url:s.originalURL,finalURL:s.finalURL||s.originalURL,title:s.sourceTitle,authority:s.authority,collectedAt:s.retrievedAt,checkedAt:s.accessibilityCheckedAt,httpStatus:s.httpStatus,accessible:s.accessible===true,sha256:s.sha256,artifactOrigin:s.artifactOrigin,sourceLimitations:s.limitations||[]}));
  const sourceMap=new Map(sources.map(s=>[s.key,s]));assert.equal(sourceMap.size,sources.length,'Duplicate source identity');
  for(const s of sources){const u=new URL(s.url);assert(u.protocol==='https:'&&!u.username&&!u.password,'Unsafe source URL');assert(/^[a-f0-9]{64}$/.test(s.sha256),'Invalid artifact hash');assert(Number.isFinite(Date.parse(s.collectedAt)),'Invalid source timestamp');}
  const programmes=bundle.coverage.programmes.map(p=>({candidateId:p.candidateId,key:programmeKey(p),name:value(p.currentProgrammeName)||value(p.nameAsPrinted),campus:value(p.campus),campusCode:String(value(p.campus)).toLowerCase().replace(/\s+/g,'-'),offeringMode:'unconfirmed',activeOnInsert:false}));
  assert.equal(new Set(programmes.map(p=>p.key)).size,programmes.length,'Colliding programme keys');const byCandidate=new Map(programmes.map(p=>[p.candidateId,p]));
  const records=[],observations=[],held=[];
  function record(candidate,kind,payload,scopes){
    const evidence=evidenceFor(candidate),missingEvidence=evidence.filter(e=>!sourceMap.has(e.sourceId)).map(e=>e.sourceId);
    const limitations=[...new Set(['Private candidate draft; no independent factual review or publication.','Admission availability and genuine intake applicability are unconfirmed; no personalized calculation is authorized.','Historical observations and unresolved source/version discrepancies require review; unknown values are not zero.',...(candidate.limitations||[]),...(candidate.blockingConditions||[]),...(candidate.missingConditions||[]),...((candidate.intakeApplicability||{}).limitations||[])])];
    const reviewContext={candidateId:candidate.candidateId,candidateHash:hash(candidate),statuses:unresolvedFields(candidate),missingFields:candidate.missingFields||[],missingSourceIds:missingEvidence,scopeNeedsReview:!scopes.length,conflicts:bundle.financial.conflicts||[]};
    if(!validatePayload(kind,payload)||!evidence.length||missingEvidence.length){held.push({candidateId:candidate.candidateId,kind,reason:!validatePayload(kind,payload)?'payload_unrepresentable':!evidence.length?'missing_evidence':'unresolved_source_references',reviewContext});return;}
    records.push({key:'m35b:'+kind+':'+hash(candidate.candidateId).slice(0,24),candidateId:candidate.candidateId,kind,version:1,state:'draft',visibilityFrom:bundle.coverage.asOfDate,visibilityTo:null,payload,limitations,evidence,scopes,reviewContext});
  }
  for(const p of bundle.coverage.programmes){const mapped=byCandidate.get(p.candidateId),name=mapped.name;
    const aliases=[...new Set([value(p.nameAsPrinted),value(p.currentProgrammeName),p.programmeSlug].filter(x=>typeof x==='string'&&x!==name))];
    const variants=[...new Set(bundle.financial.programmeIndicativeObservations.filter(f=>f.programmeCandidateId===p.candidateId).map(f=>f.studyVariant).filter(v=>['full_time','work_based_learning','non_work_based_learning'].includes(v)))].map(id=>({id,label:id.replaceAll('_',' ')}));
    record(p,'programme',{title:name,name,aliases,campus:mapped.campus,faculty:limited(value(p.faculty)),duration:limited(value(p.duration)),credits:typeof value(p.credits)==='number'?value(p.credits):null,mqaReference:limited(value(p.mqaReferenceCurrent)||value(p.mqaReferenceAsPrinted)),studyVariants:variants,intakes:[]},['Malaysian','international'].map(studentCategory=>({programmeKey:mapped.key,studentCategory,studyVariant:'unspecified',intakeStatus:'unknown',intakeId:null})));
  }
  for(const f of bundle.financial.programmeIndicativeObservations){const p=byCandidate.get(f.programmeCandidateId);assert(p,'Unknown fee programme');record(f,'indicative_fee',{title:p.name+' · '+f.studentCategory+' indicative fees',amount:value(f.amount),currency:f.currency,variationPercent:value(f.variationPercent),taxNote:limited(value(f.taxTreatment))},[{programmeKey:p.key,studentCategory:f.studentCategory,studyVariant:f.studyVariant||'unspecified',intakeStatus:'unknown',intakeId:null}]);}
  for(const g of bundle.financial.publishedInternationalGroups){const members=g.programmeCandidateIds.map(id=>{assert(byCandidate.has(id),'Unknown grouped programme');return byCandidate.get(id).key;});record(g,'fee_group',{title:g.cluster+' · grouped international fees',currency:g.currency,programmeIds:members,tuition:value(g.tuition),otherFees:value(g.otherFees),totalFees:value(g.totalFees),taxNote:limited(g.taxAsPrinted)},members.map(programmeKey=>({programmeKey,studentCategory:'international',studyVariant:'unspecified',intakeStatus:'unknown',intakeId:null})));}
  for(const a of bundle.scholarships.awards){const f=a.fields;const conditions=(Array.isArray(value(f.eligibilityConditions))?value(f.eligibilityConditions):[value(f.eligibilityConditions)]).filter(Boolean).map(text).filter(s=>s.length<=2000);const tiers=limited(value(f.qualificationAndThresholds));if(tiers)conditions.push('Qualification/tier observations; not an eligibility decision: '+tiers);record(a,'scholarship_information',{title:value(f.officialName),sponsor:limited(value(f.sponsor)),description:limited(value(f.administrator)),conditions,benefit:limited(value(f.benefits)),durationNote:limited(value(f.duration)),renewal:limited(value(f.renewalRequirements)),deadline:limited(value(f.applicationDeadline)),availability:limited(value(a.availability))||limited(value(f.historicalAvailability))||'Unconfirmed; independent review required',stacking:limited(value(f.stackingRestrictions))},[]);}
  for(const a of bundle.assistance.routes)record(a,'financial_assistance',{title:a.officialName,routeType:a.routeType,description:a.proposedStudentFacingClaim,conditions:a.conditions||[]},[]);
  for(const component of bundle.financial.feeRuleCandidates){const evidence=evidenceFor(component);if(!evidence.length||evidence.some(e=>!sourceMap.has(e.sourceId))){held.push({candidateId:component.candidateId,kind:'financial_policy',reason:'unresolved_source_references'});continue;}observations.push({key:'m35b:component:'+hash(component.candidateId).slice(0,24),kind:'financial_policy',candidateId:component.candidateId,payload:component,evidence,observedAt:bundle.coverage.asOfDate+'T00:00:00Z'});}
  const plan={format:1,phase:'M3-5B',classification:'private_unapproved_candidates',baselineManifestHash:bundle.manifestHash,programmes,sources,records,observations,held,integrity:bundle.integrity,publicationAuthorized:false,officialCalculationsEnabled:false};
  return {plan,sha256:hash(plan),summary:{programmes:programmes.length,sources:sources.length,informationDrafts:records.length,byKind:Object.fromEntries(['programme','indicative_fee','fee_group','scholarship_information','financial_assistance'].map(k=>[k,records.filter(r=>r.kind===k).length])),privateComponents:observations.length,held:held.length,unscopedDrafts:records.filter(r=>!r.scopes.length).length,publications:0}};
}
module.exports={loadStage,buildPlan,hash,digest,canonical,evidenceFor,programmeKey};
