'use strict';
const H=require('./http.cjs');
const ids=['quantitative','data','programming','ai','networking','business','accounting','finance','engineering','hardware','language','creative','health','social','ai-data','business-it'];
const familyIds=['medicine','computer-science','data-science','software-engineering','information-systems-engineering','psychology','business-information-systems','applied-mathematics'];
const levels=['Bachelor','Master','PhD','Foundation','Postgraduate diploma','Postgraduate'];
function validateDiscovery(d){
 const v2=d?.version===2;H.keys(d,v2?['version','goal','include','exclude','campus','studyLevel','excludedCampuses','excludedLevels','families','exactFamilies','excludedFamilies','excludedModes','excludedVariants','variant','studyMode','faculty','active','broad','clarify']:['include','exclude','campus','studyLevel','active','broad','clarify'],['include','exclude']);
 for(const k of ['include','exclude'])if(!Array.isArray(d[k])||d[k].length>14||new Set(d[k]).size!==d[k].length||d[k].some(x=>!ids.includes(x)))H.fail(400,'INVALID_DISCOVERY');
 if(d.campus&&!['Kampar','Sungai Long'].includes(d.campus)||d.studyLevel&&!levels.includes(d.studyLevel))H.fail(400,'INVALID_DISCOVERY');
 for(const k of ['active','broad','clarify'])if(d[k]!==undefined&&typeof d[k]!=='boolean')H.fail(400,'INVALID_DISCOVERY');
 if(v2){for(const[k,allowed]of Object.entries({excludedCampuses:['Kampar','Sungai Long'],excludedLevels:levels,families:familyIds,exactFamilies:familyIds,excludedFamilies:familyIds,excludedModes:['full time','part time'],excludedVariants:['conventional','2u2i']})){if(d[k]!==undefined&&(!Array.isArray(d[k])||d[k].length>allowed.length||new Set(d[k]).size!==d[k].length||d[k].some(x=>!allowed.includes(x))))H.fail(400,'INVALID_DISCOVERY');}
 if(d.goal!==undefined&&d.goal!=='explore'||d.variant!==undefined&&!['conventional','2u2i'].includes(d.variant)||d.studyMode!==undefined&&!['full time','part time'].includes(d.studyMode)||d.faculty!==undefined&&!['FICT','FES','FEGT','FCS','FAM','FAS','FCI','FSc','IPSR','FE','FEd','FBF','LKC FES','MK FMHS','CFS'].includes(d.faculty))H.fail(400,'INVALID_DISCOVERY');}
 return d;
}
function validateRequest(r){
 H.keys(r,['version','act','domain','owner','task','preferences','operations','references','shortlistRevision','pending','expectedAnswer','publicFilters','privacy','evidence','responseType'],['version','act','domain','owner','task','preferences','operations','references','shortlistRevision','pending','expectedAnswer','publicFilters','privacy','evidence','responseType']);
 if(r.version!==1||!['retrieve','compare'].includes(r.act)||r.domain!=='module1'||r.owner!=='module1'||r.task!=='discovery'||r.privacy!=='public'||r.evidence!=='retained_references'||!['comparison','programme_list'].includes(r.responseType))H.fail(400,'INVALID_RESOLVED_REQUEST');validateDiscovery(r.preferences);
 if(!Array.isArray(r.operations)||r.operations.length||!Array.isArray(r.references)||r.references.length>6||r.references.some(x=>typeof x!=='string'||!/^utar:offering:[A-Za-z0-9_-]{1,100}$/.test(x))||!Number.isSafeInteger(r.shortlistRevision)||r.shortlistRevision<0||r.expectedAnswer!==null||r.pending!==null&&!['interest','programme','comparison'].includes(r.pending))H.fail(400,'INVALID_RESOLVED_REQUEST');
 H.keys(r.publicFilters,[],[]);return r;
}
module.exports={validateDiscovery,validateRequest};
