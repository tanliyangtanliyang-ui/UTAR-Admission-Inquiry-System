'use strict';
const catalogue=require('../module3/data/reference/academic-catalogue.json');
const {keys,fail}=require('./lib/http.cjs');
const fixture=require('./fixtures/programmes.json');
function resolveIdentity(input){
 keys(input,['sourceModule','sourceCommit','nativeId','programmeIdentityId','offeringId','qualificationLevel','campus','deliveryVariant','studyMode','studentCategory'],[]);
 for(const [k,v]of Object.entries(input))if(typeof v!=='string'||!v||v.length>160)fail(400,'INVALID_IDENTITY');
 if(input.studentCategory&&!['Malaysian','international'].includes(input.studentCategory))fail(400,'INVALID_IDENTITY');
 if(input.studyMode&&!['full_time','part_time'].includes(input.studyMode))fail(400,'INVALID_IDENTITY');
 if(input.qualificationLevel&&!['foundation','undergraduate','postgraduate'].includes(input.qualificationLevel))fail(400,'INVALID_IDENTITY');
 let ids=null,relation='contextual_hint';
 if(input.nativeId){
  if(input.sourceModule!=='module1-fixture'||input.sourceCommit!==fixture.sourceCommit)return{status:'unavailable',reason:'unapproved_source_mapping',relation};
  const row=fixture.programmes.find(r=>r.program_id===input.nativeId&&r.approval_status==='approved');
  if(!row)return{status:'unavailable',reason:'unknown_native_identity',relation};
  ids=row.catalogueCandidates;relation='fixture_candidate';
 }
 const selectors=['programmeIdentityId','offeringId','qualificationLevel','campus','deliveryVariant'];
 const specified=selectors.some(k=>input[k])||ids;
 if(!specified)return{status:'clarification',reason:'offering_selection_required',relation,choices:[]};
 let rows=catalogue.offerings.filter(o=>(!ids||ids.includes(o.offeringId))&&selectors.every(k=>!input[k]||o[k]===input[k]));
 if(input.studyMode)rows=rows.filter(o=>o.studyModesObserved.includes(input.studyMode));
 if(!rows.length)return{status:'unavailable',reason:'scope_not_supported',relation};
 const choices=rows.map(o=>({offeringId:o.offeringId,programmeIdentityId:o.programmeIdentityId,label:o.displayLabel,qualificationLevel:o.qualificationLevel,campus:o.campus,deliveryVariant:o.deliveryVariant,studyModes:o.studyModesObserved}));
 if(rows.length!==1)return{status:'clarification',reason:'ambiguous_offering',relation,choices};
 return{status:'resolved',relation,validationStatus:ids?'engineering_fixture_candidate':'catalogue_identity_only',identity:choices[0],studentCategory:input.studentCategory??null,studyMode:input.studyMode??null,feeApplicabilityConfirmed:false,scholarshipEligibilityDetermined:false,detailedSimulationAuthorized:false,userConfirmationRequired:true};
}
module.exports={resolveIdentity};
