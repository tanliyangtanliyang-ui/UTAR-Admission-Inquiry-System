'use strict';
const {readReference}=require('../academic-reference');

// Classify only the retained offering's route. A total never establishes a
// recurring charge or a payment schedule, even when candidature is published.
function postgraduateStructure(programme){
 const o=programme.academicOffering,route=o.postgraduateRoute;
 if(o.qualificationLevel!=='postgraduate')return null;
 const type=/^(?:By )?Coursework$/i.test(route)?'coursework':/^Mixed Mode$/i.test(route)?'mixed_mode':/^By Research$/i.test(route)?(/\b(?:doctor|phd)\b/i.test(programme.data.name)?'doctoral':'research_masters'):null;
 if(!type)return null;
 return {type,route,planningPath:['doctoral','research_masters'].includes(type)?'research_total_budget':'programme_total_budget',durationStatement:programme.data.duration??null,sourceIds:programme.sources.map(s=>s.sourceId),candidatureConfirmed:false,paymentSchedule:null,annualCharges:null,semesterCharges:null,milestoneCharges:null,extensionFees:null,thesisExaminationFees:null,internationalAdditionalCharges:null,deposit:null,taxAmount:null};
}
function planningCapabilities(offeringId){
 const rows=[...new Map(readReference('programme',offeringId?{offeringId}:{}).records.map(p=>[p.academicOffering.offeringId,p])).values()];
 return {schemaVersion:1,mode:'academic_reference',status:'available',classification:'academic_planning_capabilities',officialCalculationsEnabled:false,offerings:rows.map(p=>{
  const o=p.academicOffering,structure=postgraduateStructure(p),modes=o.feeStudyModes.length?o.feeStudyModes:[null];
  return {offeringId:o.offeringId,label:o.displayLabel,qualificationLevel:o.qualificationLevel,structure,detailedSimulationAvailable:require('./programme-registry').programmeCapabilities().some(c=>c.programmeId===o.referenceProgrammeId&&c.variantId===o.deliveryVariant&&c.simulationAvailable),scopes:['Malaysian','international'].flatMap(studentCategory=>modes.map(studyMode=>{
   const r=readReference('indicative_fee',{offeringId:o.offeringId,studentCategory,...(studyMode?{studyMode}:{})}),supported=r.status==='available'&&r.records.length===1&&r.records[0].feeApplicability?.amountKind==='indicative_total_programme_fee'&&(o.qualificationLevel!=='postgraduate'||!!structure);
   return {studentCategory,studyMode,totalBudgetAvailable:supported,reason:supported?null:r.unavailability?.code||r.reason||'postgraduate_route_unestablished',recordIds:supported?r.records.map(f=>f.id):[]};
  }))};
 })};
}
module.exports={postgraduateStructure,planningCapabilities};
