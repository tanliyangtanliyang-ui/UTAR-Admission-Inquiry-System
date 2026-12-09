
const {validateNlu}=require('../../../integration/lib/nlu.cjs'),R=require('./advisory-resolution.cjs'),S=require('./advisory-semantics.cjs');
const ROUTER_CONFIDENCE_THRESHOLD=0.6;
const targets={ask_admission_requirements:['module2',/admission|entry|qualifications?|apply|application|eligible|documents?|checklist|stpm|spm|uec/i],ask_fees_scholarships:['module3',/fees?|tuition|scholarship|funding|financial|loan|budget/i],ask_campus_facilities:['module4',/campus|facilit|accommodation|student life|club|sport|librar/i],ask_application_status_support:['module5',/status|progress|support|officer|contact|admissions office/i]};
const disclosure='Reference information; confirm the current intake and requirements with UTAR.';
class ModuleRouter{
 constructor(service){this.service=service}
 async route(input,raw,{discovery}={}){
  const nlu=validateNlu(input,raw),name=nlu.intent.name,confidence=nlu.intent.confidence,kind=S.social(raw);
  if(kind)return{type:'text',social:kind,reply:kind==='goodbye'?'Good night, and thanks for chatting with UniChat. Come back whenever you need help with your study plans.':kind==='thanks'?"You're welcome! Let me know if you need anything else.":'Hi! What would you like to explore about studying at UTAR?'};
  const CS=await import('../public/conversation-state.mjs');
  const canonical=discovery?.version===2?CS.fromFrame(discovery):null;
  const financialComparison=/\b(?:fees?|tuition|scholarships?|awards?|funding|loans?|financial assistance)\b/i.test(raw);
  const comparisonCue=/\b(?:compare|comparison|contrast|differences?|side by side|versus|vs\.?|torn between|deciding between|choosing between|choose between|decide between)\b/i.test(raw);
  const namedPrograms=[...new Set(nlu.entities.filter(e=>e.entity==='program_name').map(e=>e.value.trim()))];
  const mentionsProgram=/\b(?:programmes?|programs?|degrees?|offerings?|courses?)\b/i.test(raw);
  const comparisonRequested=comparisonCue&&(mentionsProgram||namedPrograms.length>0)||name==='compare_programs'&&namedPrograms.length===2;
  let legs=financialComparison?null:namedPrograms.length===2&&comparisonRequested?namedPrograms:S.comparisonLegs(raw);
  if(!financialComparison&&!legs&&comparisonRequested){
   if(namedPrograms.length===2)legs=namedPrograms;
   else return{type:'clarification',reason:'comparison_needs_two_programmes',reply:'Please name two UTAR programmes or exact offerings to compare. I will not choose programmes on your behalf.',programs:[]};
  }
  if(legs){
   const comparisonPreferences=canonical?{...canonical,faculty:null,include:[],families:[],exactFamilies:[],broad:false}:null;
   const groups=(await this.service.comparisonGroups(legs,'')).map(g=>({...g,choices:comparisonPreferences?CS.rankProgrammes(g.choices,comparisonPreferences):g.choices}));
   if(groups.some(g=>!g.choices.length))return{type:'clarification',reason:'unknown_comparison_programme',reply:'I could not identify '+groups.filter(g=>!g.choices.length).map(g=>g.label).join(' and ')+'. Could you give the programme name or campus?',programs:[]};
   const knownLevels=[...new Set(groups.flatMap(g=>{const levels=[...new Set(g.choices.map(p=>p.study_level).filter(Boolean))];return levels.length===1?levels:[]}))];
   let alignedLevel=null,levelInferred=false;
   if(knownLevels.length===1){
    alignedLevel=knownLevels[0];
    for(const group of groups){const matching=group.choices.filter(p=>p.study_level===alignedLevel);if(matching.length&&matching.length<group.choices.length){group.choices=matching;levelInferred=true;}}
   }
   if(groups.some(g=>g.choices.length>1))return{type:'clarification',reason:'comparison_selection',reply:'I found more than one offering. Choose the level or pathway you mean.',comparisonGroups:groups,programs:[]};
   const rows=groups.map(g=>g.choices[0]);if(rows[0].program_id===rows[1].program_id)return{type:'clarification',reply:'Those identify the same offering. Which other programme would you like to compare?',programs:[]};
   return{type:'comparison',programs:rows,reply:levelInferred?'Here are the listed differences between the '+alignedLevel+' offerings, matched using the unambiguous comparison target.':'Here are the listed differences.',disclosure};
  }
  if(targets[name]&&confidence>=ROUTER_CONFIDENCE_THRESHOLD&&targets[name][1].test(raw))return{type:'module_handoff',handoff:{moduleId:targets[name][0]},reply:'Continue with the specialized assistant.'};
  const all=await this.service.allProgrammes(),named=await this.service.choices(raw);
  if(canonical){const extracted=CS.interpret(raw,canonical);const state=CS.applyOperations(canonical,extracted.operations);if(extracted.act==='summary')return{type:'text',reply:CS.preferenceSummary(state),programs:[]};const active=state.goal||state.include.length||state.exclude.length||state.families.length||state.campus||state.level||state.faculty||state.variant||state.mode;if(active&&(extracted.recognized||named.length||R.isDiscovery(raw)&&S.retrieve(all,raw).matched)){const rows=CS.rankProgrammes(named.length?named:all,state);return{type:rows.length?'program_list':'not_found',presentation:R.details(raw)&&named.length===1?'details':'search',programs:rows,queryScope:{campus:state.campus,studyLevel:state.level,faculty:state.faculty},reply:rows.length?'These retained offering titles match your current preferences.':'No retained offering matches all your constraints. '+CS.preferenceSummary(state),disclosure};}}
  if(named.length)return{type:'program_list',presentation:R.details(raw)&&named.length===1?'details':'search',programs:named,reply:named.length===1?'Here is what I can tell you about this programme.':'I found '+named.length+' offerings. Their level, campus or pathway differs.',disclosure};
  const C=await import('../public/orchestrator.mjs'),preferences=canonical?{active:false}:discovery||C.discoverySignals(raw);
  if(preferences.active&&(preferences.include.length||preferences.broad)){const rows=C.rankExploration(all,preferences);return{type:rows.length?'program_list':'not_found',programs:rows,discoveryState:preferences,queryScope:{campus:preferences.campus,studyLevel:preferences.studyLevel},reply:rows.length?'These programme titles match the selected exploration categories. Verify the curriculum before deciding.':'No retained programme matches all those preferences. Would you like to relax the campus, level or interest constraint?',disclosure};}
  if(S.studyQuestion(raw)||R.isDiscovery(raw)){
   const result=S.retrieve(all,raw);
   if(!result.matched||!result.rows.length){
    if(S.careerQuestion(raw))return{type:'text',reason:'career_evidence_gap',reply:"You're asking about study options for a career goal. I can't confirm a matching UTAR pathway from these records. Are you looking for a university programme or practical training? I can help you explore UTAR subject areas, without promising a particular career outcome.",programs:[]};
    return{type:'text',reason:'unmatched_subject',reply:'I could not match that subject or requirement to the programme catalogue. Try a subject, faculty or qualification level; I can help with UTAR admission-related questions.',programs:[]};
   }
   return{type:'program_list',presentation:'search',programs:result.rows,queryScope:result.scope,reply:result.rows.length===1?'This programme name matches your search.':'I found '+result.rows.length+' offering references to explore.'+(/after foundation/i.test(raw)?' Entry eligibility still depends on your qualification and results.':''),disclosure};
  }
  if(/programme|degree|faculty|admission|curriculum|first one|second programme|which one/i.test(raw))return{type:'clarification',reply:'What subject or study level are you interested in? You can also name two programmes to compare.',programs:[]};
  return{type:'text',reason:['out_of_scope','nlu_fallback'].includes(name)?name:'unsupported_semantics',reply:R.OUT_OF_SCOPE};
 }
}
module.exports={createModuleRouter:s=>new ModuleRouter(s),ROUTER_CONFIDENCE_THRESHOLD};
