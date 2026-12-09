'use strict';
const {object,fail}=require('./http.cjs');
const KNOWN=['greet','goodbye','out_of_scope','search_program','view_program_details','compare_programs','ask_admission_requirements','ask_fees_scholarships','ask_campus_facilities','ask_application_status_support','nlu_fallback'];
function validateNlu(data,message){
 if(!object(data)||!object(data.intent)||typeof data.intent.name!=='string'||!/^[a-z_]{1,80}$/.test(data.intent.name)||typeof data.intent.confidence!=='number'||!Number.isFinite(data.intent.confidence)||data.intent.confidence<0||data.intent.confidence>1||!Array.isArray(data.entities)||data.entities.length>40)fail(502,'INVALID_NLU');
 const entities=data.entities.map(e=>{if(!object(e)||!['faculty','program_name','study_level'].includes(e.entity)||typeof e.value!=='string'||!e.value.trim()||e.value.length>200||/[\u0000-\u001f]/.test(e.value)||!Number.isSafeInteger(e.start)||!Number.isSafeInteger(e.end)||e.start<0||e.end<=e.start||e.end>message.length)fail(502,'INVALID_NLU');return{entity:e.entity,value:e.value,start:e.start,end:e.end,extractor:e.extractor==='RegexEntityExtractor'?'RegexEntityExtractor':'validated'};});
 return{intent:{name:data.intent.name,confidence:data.intent.confidence},entities};
}
module.exports={validateNlu,KNOWN};
