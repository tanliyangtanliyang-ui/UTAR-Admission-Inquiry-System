import {outsideDomain,mixedInquiry} from './nlp-runtime.js';
import {resolveProgrammes,analyseProgrammeRequest,qualificationType,programmeLabel,resolveSchemes,selectFunding,consolidateFunding,programmeName,deduplicateSources,normalizeReference} from './reference-core.js';
import {referenceContext,comparisonRequest,compareReferenceCells,fundingRelevance} from './reference-intelligence.js';

// This bounded retrieval layer complements the frozen classifier. It cannot
// call calculation endpoints, grant consent or alter an official record.
export function createReferenceDialogue({api,getContext,setContext,onProgrammeChange,supportsSimulation=()=>false}){
 let programmes=null,funding=null,selected=null,last=null,shown=[],failed=null,presentation=0,revision=0,request=null,provided={},informationType='fees',comparisonState=null,academicFacts={},activeTopic='fees';const presentations=new Map();
 const inquiryContext=()=>referenceContext(programmes||[],getContext(),request,provided,informationType);
 const text=(value,actions=[])=>({type:'text',text:value,actions});
 const packet=messages=>({messages,clearSynthetic:true});
 const topic=(label,value)=>({label,type:'referenceTopic',value,revision});
 const identify=(label,id)=>({label,type:'referenceScheme',id,revision});
 const choice=r=>({label:programmeLabel(r,unique(programmes||[])),type:'referenceProgramme',id:r.scope.programmeId,revision});
 const unique=rows=>[...new Map(rows.map(r=>[r.academicOffering?.offeringId||r.scope.programmeId,r])).values()];
 function browse(rows,offset=0){rows=unique(rows);if(!rows.length)return packet([text('No compatible offering has been identified. Please give the qualification and programme name.')]);return packet([text('Choose the exact programme, campus and variant ('+(offset+1)+'–'+Math.min(offset+12,rows.length)+' of '+rows.length+'). You can also type a programme name.',[...rows.slice(offset,offset+12).map(choice),...(offset+12<rows.length?[{label:'More programmes',type:'referenceBrowse',offset:offset+12,ids:rows.map(r=>r.scope.programmeId),revision}]:[])])]);}
 const read=(resource,p={},signal)=>api.readInformation('information/'+resource,p,signal);
 async function load(signal){if(!programmes){const d=await read('programmes',{},signal);programmes=d.records||[];}return programmes;}
 async function awards(signal){if(!funding){const [a,b]=await Promise.all([read('scholarships',{},signal),read('financial-assistance',{},signal)]);funding=consolidateFunding([...(a.records||[]),...(b.records||[])]);}return funding;}
 const facultyLabel=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim().replace(/\bL\s+ee Kong Chian\b/i,'Lee Kong Chian').replace(/\s*\([^)]*\)\s*$/,'').trim():null;
 function fundingView(r,profile){const record={...r,fundingRelevance:fundingRelevance(r,profile,academicFacts,programmes||[])},byFaculty=new Map();const add=(faculty,name,basis)=>{faculty=facultyLabel(faculty);if(!faculty)return;let item=byFaculty.get(faculty);if(!item){item={faculty,programmes:new Set(),bases:new Set()};byFaculty.set(faculty,item);}if(name)item.programmes.add(name);item.bases.add(basis);};if(typeof r.data.faculty==='string')add(r.data.faculty,null,'faculty-listed');for(const restriction of record.fundingRelevance.restrictions||[])for(const id of restriction.programmeIdentityIds||[]){const p=(programmes||[]).find(row=>row.academicOffering?.programmeIdentityId===id);if(p?.data.faculty)add(p.data.faculty,p.data.name,restriction.kind==='preferred_programmes'?'preferred':'programme-listed');}return{...record,facultyAssociations:[...byFaculty.values()].map(item=>({faculty:item.faculty,programmes:[...item.programmes],bases:[...item.bases]}))};}
 function remember(data){last=data;shown=data.records.slice(0,data.selection==='named'?data.records.length:4).map(r=>r.id+':'+r.versionId);data.presentationId='reference-'+(++presentation);presentations.set(data.presentationId,data);return data;}
 function recordPresented(data,ids){const response=presentations.get(data.presentationId);if(response){last=response;shown=[...new Set(ids)];}}
 function sourcePacket(all=false){if(!last)return packet([text('Which programme or funding scheme would you like a source for?', [topic('Programme fees','fees'),topic('Scholarships','scholarships')])]);const records=!last.records.length&&last.supportingRecords?last.supportingRecords:all?last.records:last.records.filter(r=>shown.includes(r.id+':'+r.versionId));return packet([{type:'sources',data:{...last,records,sourceRecords:deduplicateSources(records),sourceScope:all?'complete_requested_result':'claims_presented',notice:!last.records.length?'These sources support the programme listing only. They do not establish the withheld fee or resolve the fee conflict.':'These are retained official sources, not a fresh live website retrieval.'}}]);}
 function reset(){activeTopic='fees';academicFacts={};selected=null;last=null;shown=[];failed=null;request=null;comparisonState=null;provided={};informationType='fees';revision++;presentations.clear();}
 function followups(r){return [topic('Benefits','benefits'),topic('Requirements','requirements'),topic('Sources','sources'),...(r.kind==='scholarship_information'?[topic('Other scholarships','scholarships')]:[topic('Other funding options','assistance')])];}
 async function scheme(r,focus=null){
  await load();
  activeTopic=r.kind==='scholarship_information'?'scholarships':'assistance';informationType=activeTopic;
  r=fundingView(r,inquiryContext());
  selected={...r,sources:[...r.sources].sort((a,b)=>{const score=s=>{const url=s.url.toLowerCase();if(/faq|external-scholarships?|external-loans?|types-of-scholarships/.test(url))return -5;const terms=normalizeReference(r.data.title).split(' ').filter(w=>w.length>3&&!['scholarship','students','undergraduate'].includes(w));return terms.filter(t=>normalizeReference(decodeURIComponent(url)).includes(t)).length+(url.endsWith('.php')?1:0);};return score(b)-score(a);})};r=selected;failed=null;const data=remember({schemaVersion:1,status:'available',mode:'academic_reference',classification:'academic_reference_information',selection:'named',focus,records:[r],programmeCategoryEligibilityFilteringApplied:false});
  const messages=[{type:'official',resource:'information/'+(r.kind==='scholarship_information'?'scholarships':'financial-assistance'),data}];
  if(focus==='qualification'&&r.versionId==='258')messages.unshift(text('For STPM, the general tuition-scholarship matrix lists 3 As for 100%, 2 As for 50% and 1 A for 25%. Medicine and health-science programmes use separate criteria. This is source information, not a decision that you qualify.'));
  if(focus==='qualification')messages.unshift(text('The retained criteria below are general information. Your qualification or grades alone do not establish an individual award or a permitted fee reduction.'));
  messages.push(text('What would you like to check about this scheme?',followups(r)));return packet(messages);
 }
 async function discover(kind,past=false,signal,general=false,searchTerm=null){
  await load(signal);
  selected=null;failed=null;activeTopic=kind==='scholarship_information'?'scholarships':'assistance';informationType=activeTopic;const profile=inquiryContext(),contextual=Boolean(profile.fields.qualificationLevel.value||profile.fields.studentCategory.value),all=(await awards(signal)).filter(r=>r.kind===kind);
  let records=selectFunding(all,{onlyPast:past,includePast:past}).map(r=>fundingView(r,profile));
  if(searchTerm==='grant')records=records.filter(r=>/\bgrants?\b/i.test(r.data.title||r.data.name||''));
  if(contextual&&!general&&!past)records=records.filter(r=>['potentially_relevant','additional_information_required'].includes(r.fundingRelevance.status));
  records.sort((a,b)=>(a.fundingRelevance.status==='additional_information_required'?0:1)-(b.fundingRelevance.status==='additional_information_required'?0:1));
  const data=remember({schemaVersion:1,status:'available',mode:'academic_reference',classification:'academic_reference_information',selection:past?'past':general?'general_browse':'discovery',presentationProgrammes:unique((programmes||[]).filter(r=>r.scope.programmeId===getContext().programmeId)),records,emptyMessage:records.length?null:(past?'No retained past scheme matches this selection.':contextual&&!general?'The retained evidence does not establish a relevant funding scheme for this inquiry. This does not establish that no funding exists; current applications and individual eligibility remain unconfirmed.':'No relevant funding reference is established for this selection; current applications remain unconfirmed.'),fundingScope:general?'General browse, not personalized recommendations.':contextual?'References with an explicit connection to the inquiry; remaining requirements are unknown.':'General discovery; no student profile has been established.',programmeCategoryEligibilityFilteringApplied:false});
  const note=past?'These are past schemes, not current application opportunities.':contextual&&!general&&!records.length?'The retained evidence does not establish a relevant funding scheme for this inquiry. This does not establish that no funding exists. Browse all references separately or ask about a named scheme.':'No currently open application has been confirmed in the retained evidence. These are reference options, not eligibility decisions or guaranteed funding.';
  return packet([...(records.length?[text(note)]:[]),{type:'official',resource:'information/'+(kind==='scholarship_information'?'scholarships':'financial-assistance'),data},text('Explore a named scheme or browse separately.',[...records.slice(0,2).map(r=>identify(r.data.title,r.id)),topic('Browse all '+(kind==='scholarship_information'?'scholarships':'funding routes'),kind==='scholarship_information'?'browse all scholarships':'browse all funding'),topic(past?'Current references':'Past schemes',past?'scholarships':'past scholarships')])]);
 }
 async function fees(matches,signal,mode,detail=request?.detail||null){
  activeTopic='fees';informationType='fees';
  if(matches.length)request={kind:'fees',rows:unique(matches),detail};
  if(matches.length>1&&getContext().programmeId){const category=getContext().studentCategory;await onProgrammeChange();setContext(category?{studentCategory:category}:{});}
  const reply=messages=>packet([...(detail?[text('Detailed '+detail+' simulation is unavailable for the selected programme. Only ISE at Kampar supports detailed simulation. The references below are indicative programme totals, not a '+detail+' calculation.')]:[]),...messages]);
  const context=getContext();if(matches.length===1){const p=matches[0],offeringId=p.academicOffering?.offeringId;if(context.programmeId!==p.scope.programmeId||context.offeringId!==offeringId){await onProgrammeChange();revision++;selected=null;setContext({programmeId:p.scope.programmeId,...(offeringId?{offeringId}:{}),...(context.studentCategory?{studentCategory:context.studentCategory}:{})});}}
  if(mode!==undefined&&getContext().studyMode!==mode){await onProgrammeChange();revision++;setContext({...getContext(),studyMode:mode});}
  const c=getContext(),chosen=matches.length?unique(matches):request?.kind==='fees'?request.rows:[(programmes||[]).find(r=>r.scope.programmeId===c.programmeId)].filter(Boolean);
  if(!chosen.length){failed='programme';return reply([text('Which programme would you like fees for?',unique(programmes||[]).slice(0,6).map(choice))]);}
  const subject=chosen.length===1?programmeLabel(chosen[0],unique(programmes||[])):'the requested programmes';
  if(!c.studentCategory){failed='category';return reply([text('For '+subject+': Are you a Malaysian or international student?',[topic('Malaysian','Malaysian'),topic('International','international')])]);}
  if(!c.studyMode&&chosen.some(p=>p.academicOffering?.feeStudyModes.length>1)){failed='study-mode';return reply([text(subject+': Which study mode would you like? A fee for another mode will not be substituted.',[{label:'Full-time',type:'referenceMode',value:'full_time',revision},{label:'Part-time',type:'referenceMode',value:'part_time',revision}])]);}
  const responses=await Promise.all(chosen.map(p=>read('programme-fees',{...(p.academicOffering?{offeringId:p.academicOffering.offeringId}:{programmeId:p.scope.programmeId}),studentCategory:c.studentCategory,...(c.studyMode?{studyMode:c.studyMode}:{}),...(c.intakeId?{intakeId:c.intakeId}:{})},signal)));
  const records=responses.flatMap(r=>r.records||[]),data=remember({...responses[0],records,status:records.length?'available':'unavailable',selection:'fees',presentationProgrammes:chosen,inquiryContext:inquiryContext()});
  if(!records.length){data.information=null;data.supportingRecords=chosen;}
  failed=records.length?null:'fee-scope';
  return reply([{type:'official',resource:'information/programme-fees',data,programme:chosen.length===1?chosen[0]:null},text(records.length?(chosen.length>1?'These are indicative programme totals for the same student category, not personalised quotations.':(supportsSimulation()&&chosen.length===1?'Would you like to explore funding or plan a separate synthetic estimate?':'Would you like scholarship references or financial assistance for this programme?')):'You can explore funding references or the retained programme sources.',[topic('Scholarships','scholarships'),...(supportsSimulation()&&chosen.length===1?[{label:'Estimate study costs',type:'planCosts'}]:[]),topic('Financial assistance','assistance'),topic('Fee source','sources')])]);
 }
 async function compare(targets,signal){
  informationType='comparison';selected=null;
  if(targets.length>4){request=null;return packet([text('Please compare at most four offerings or study-mode selections at a time. No requested target has been silently dropped.')]);}
  const rows=unique(programmes||[]),ambiguous=targets.findIndex(t=>!t.programme&&t.candidates.length>1);
  if(ambiguous>=0){request={kind:'comparison_choice',targets,index:ambiguous,rows:targets[ambiguous].candidates};return packet([text('For comparison target '+(ambiguous+1)+', choose the exact offering ('+request.rows.length+' choices). The other targets are retained.',request.rows.map(r=>({label:programmeLabel(r,rows),type:'referenceComparisonProgramme',id:r.scope.programmeId,index:ambiguous,revision})))]);}
  const missingCategory=targets.some(t=>t.programme&&!t.studentCategory);
  if(missingCategory){request={kind:'comparison',targets,rows:targets.flatMap(t=>t.programme?[t.programme]:[])};return packet([text('For the comparison: Are you a Malaysian or international student?',[topic('Malaysian','Malaysian'),topic('International','international')])]);}
  const missingMode=targets.findIndex(t=>t.programme&&!t.studyMode&&t.programme.academicOffering?.feeStudyModes.length>1);
  if(missingMode>=0){request={kind:'comparison_mode',targets,index:missingMode,rows:[targets[missingMode].programme]};return packet([text(programmeLabel(targets[missingMode].programme,rows)+': Which study mode would you like for this comparison target?',[{label:'Full-time',type:'referenceComparisonMode',value:'full_time',index:missingMode,revision},{label:'Part-time',type:'referenceComparisonMode',value:'part_time',index:missingMode,revision}])]);}
  const cells=await Promise.all(targets.map(async(t,index)=>{
   if(!t.programme)return {key:'unresolved-'+index,programme:null,studentCategory:t.studentCategory,studyMode:t.studyMode,fee:null,status:'unavailable',unavailability:{code:'programme_not_recognized',title:'Programme not recognized',message:'Comparison target '+(index+1)+' could not be resolved. Please give its full qualification and programme name.'}};
   const p=t.programme,o=p.academicOffering,response=await read('programme-fees',{offeringId:o.offeringId,studentCategory:t.studentCategory,...(t.studyMode?{studyMode:t.studyMode}:{})},signal),fee=response.records.find(r=>r.kind==='indicative_fee')||null;
   return {key:o.offeringId+'|'+t.studentCategory+'|'+(t.studyMode||fee?.scope.studyVariant||'unspecified'),programme:p,studentCategory:t.studentCategory,studyMode:t.studyMode||fee?.scope.studyVariant||null,fee,status:fee?'available':'unavailable',unavailability:response.unavailability||null};
  }));
  const records=cells.flatMap(c=>c.fee?[c.fee]:c.programme?[c.programme]:[]),data=remember({schemaVersion:1,status:'available',mode:'academic_reference',classification:'academic_reference_information',selection:'comparison',records,presentationProgrammes:targets.flatMap(t=>t.programme?[t.programme]:[]),comparison:{cells,...compareReferenceCells(cells)},programmeCategoryEligibilityFilteringApplied:true});
  comparisonState={targets};request={kind:'comparison',targets,rows:targets.flatMap(t=>t.programme?[t.programme]:[])};
  return packet([{type:'official',resource:'information/programme-fees',data},text('Compare retained programme references, or explore relevant funding.',[topic('Compare study structures','Compare study structures'),topic('Explore scholarships','scholarships'),topic('Financial assistance','assistance'),topic('View sources','sources')])]);
 }
 async function curriculum(targets,signal,focus='overview'){
  activeTopic='curriculum';informationType='curriculum';selected=null;
  if(targets.length>4)return packet([text('Please explore at most four programme offerings at a time.')]);
  const index=targets.findIndex(t=>!t.programme&&t.candidates?.length>1);
  if(index>=0){request={kind:'curriculum_choice',targets,index,rows:targets[index].candidates,focus};return packet([text('Choose the exact programme, campus and variant for this study structure.',request.rows.map(r=>({label:programmeLabel(r,unique(programmes)),type:'referenceCurriculumProgramme',id:r.scope.programmeId,index,revision})))]);}
  const chosen=targets.flatMap(t=>t.programme?[t.programme]:[]);
  if(!chosen.length){request=null;return packet([text('Please give the qualification and programme name for the curriculum reference. No previous programme has been substituted.')]);}
  const categories=[...new Set(targets.map(t=>t.studentCategory).filter(Boolean))],category=categories.length===1?categories[0]:categories.length>1?null:getContext().studentCategory;if(chosen.some(p=>p.scope.programmeId!==getContext().programmeId))academicFacts={};await onProgrammeChange();setContext(chosen.length===1?{programmeId:chosen[0].scope.programmeId,offeringId:chosen[0].academicOffering.offeringId,...(category?{studentCategory:category}:{}),...(targets[0].studyMode?{studyMode:targets[0].studyMode}:{})}:category?{studentCategory:category}:{});
  const responses=await Promise.all(targets.map(t=>t.programme?read('curriculum-summaries',{offeringId:t.programme.academicOffering.offeringId,...(t.studyMode?{studyMode:t.studyMode}:{})},signal):Promise.resolve({records:[],unavailability:{message:'A requested programme could not be resolved. No curriculum was substituted.'}})));
  const records=responses.flatMap(r=>r.records||[]),data=remember({schemaVersion:1,status:records.length?'available':'unavailable',mode:'academic_reference',classification:'academic_reference_information',selection:'curriculum',focus,records,curriculumUnavailable:responses.filter(r=>!r.records?.length).map(r=>r.unavailability),programmeCategoryEligibilityFilteringApplied:false});
  request={kind:'curriculum',targets,rows:chosen,focus};return packet([{type:'official',resource:'information/curriculum-summaries',data},text('Explore retained references for these programmes.',[topic('Programme fees','fees'),topic('Scholarships','scholarships'),topic('View sources','sources')])]);
 }
 async function programmeTurn(raw,result,signal,detail=null){
  const n=normalizeReference(raw),matches=unique(result.matches),financial=/\b(?:fees?|tuition|cost|price|how much|what about|switch to|change to|compare)\b/.test(n),sourceRequest=/\b(?:sources?|references?|where.*(?:information|figures?|answer).*from|where did you get|evidence)\b/.test(n),sourceAll=/\b(?:all|complete|entire)\b.*\b(?:sources?|references?|catalogue)\b/.test(n);
  const mal=/\b(?:malaysian|local|domestic)\b/.test(n),intl=/\b(?:international|foreign|overseas)\b/.test(n);
  if(mal&&intl){failed='category';return packet([text('Please choose one student category, or ask to compare programme fees within one category.',[topic('Malaysian','Malaysian'),topic('International','international')])]);}
  if(mal||intl){const category=mal?'Malaysian':'international';if(getContext().studentCategory!==category){await onProgrammeChange();setContext({...getContext(),studentCategory:category});}}
  if(/^(?:browse |show |list |choose )?(?:all )?(?:programmes|programs|degrees)$/.test(n)){request=null;return browse(programmes);}
  if(/\bpart time\b/.test(n)&&/\bfull time\b/.test(n)){await onProgrammeChange();failed='study-mode';request=null;const category=getContext().studentCategory;setContext(category?{studentCategory:category}:{});return packet([text('Please name the programme and choose one study mode at a time: full-time or part-time. No fee has been selected.')]);}
  const mode=/\bpart time\b/.test(n)?'part_time':/\bfull time\b/.test(n)?'full_time':undefined;
  if(/\b(?:january|february|march|april|may|june|july|august|september|october|november|december) (?:20\d{2})\b/.test(n)){await onProgrammeChange();request=null;return packet([text('No approved mapping confirms that genuine intake for this programme. Published fee periods are not admission confirmation; no intake-specific fee has been substituted.')]);}
  if(sourceRequest&&!matches.length)return sourcePacket(sourceAll);
  if(/^browse all (?:scholarships|funding)$/.test(n))return discover(n.includes('scholarships')?'scholarship_information':'financial_assistance',false,signal,true);
  if(/\b(?:past|expired|closed|historical)\b/.test(n)&&/scholarship|scheme|award/.test(n))return discover('scholarship_information',true,signal);
  if(/(?:tell me about|named|called)/.test(n)&&/scholarship|grant|loan/.test(n)){failed='scheme';return packet([text('I could not identify that scheme uniquely. Please use its distinctive name, such as Top Achievers, PTPTN or EPF.',[topic('Scholarship references','scholarships'),topic('Funding routes','assistance')])]);}
  if(/\b(?:scholarships?|awards?)\b/.test(n)&&!matches.length){request=null;return discover('scholarship_information',false,signal);}
  if(/\b(?:financial assistance|funding|loans?|assistance)\b/.test(n)&&!matches.length){request=null;return discover('financial_assistance',false,signal);}
  if(matches.length||result.explicitQualification||result.campusMismatch){
   selected=null;failed=null;request=null;
   if(matches.length!==1){const category=getContext().studentCategory;await onProgrammeChange();setContext(category?{studentCategory:category}:{});}
   if(result.campusMismatch){failed='programme';request={kind:'choice',rows:unique(result.compatibleCampusChoices),detail};return packet([text('That campus does not match the retained programme identity. Please confirm the programme and campus.',request.rows.map(choice))]);}
   if(!matches.length){failed='programme';return packet([text('I could not identify a compatible offering for that qualification and programme in the supported catalogue. I have not substituted another qualification or reused the previous programme fee.')]);}
   const compare=/\bcompare\b/.test(n)&&matches.length===2;
   if(matches.length>1&&!compare){failed='programme';request={kind:'choice',rows:matches,detail};return browse(matches);}
   // Multiple explicitly requested references reuse the existing retrieval path;
   // no comparison calculation or new financial engine is introduced.
   const answer=await fees(matches,signal,mode,detail);return sourceRequest&&last?.selection==='fees'&&!failed?sourcePacket():answer;
  }
  if((mal||intl||mode)&&request){if(request.kind==='choice')return browse(request.rows);return fees([],signal,mode,request.detail);}
  if((mal||intl||mode||n==='fees'||financial)&&getContext().programmeId){
   if(financial&&/how much (?:does|is|are) (?!it\b|tuition\b|the fee\b|my\b).+/.test(n)){failed='programme';request=null;return packet([text('I could not resolve that programme in the supported catalogue. I have not reused the previous programme fee.',[topic('Choose programme fees','fees')])]);}
   if(financial&&/\b(?:programme|degree|bachelor|computer|science|engineering)\b/.test(n)&&!/^fees$/.test(n)){failed='programme';request=null;return packet([text('I could not identify that programme uniquely. Please give its qualification and exact name; no previous fee has been substituted.')]);}
   return fees([],signal,mode);
  }
  if(financial){failed='programme';request=null;return packet([text('I could not identify that programme uniquely. Please give its qualification and exact name; no ISE fee has been substituted.')]);}
  return null;
 }
 async function turn(value,{signal}={}){
  const raw=value.trim(),n=normalizeReference(raw),c=getContext();
  provided=Object.fromEntries([['studentCategory',/\b(?:malaysian|international|local|domestic|foreign|overseas)\b/.test(n)],['studyMode',/\b(?:full|part) time\b/.test(n)],['campus',/\b(?:kampar|sungai long)\b/.test(n)],['deliveryVariant',/\b(?:conventional|2u2i|work based learning|wbl)\b/.test(n)],['qualification',/\b(?:undergraduate|foundation|bachelor|master|phd|doctor|msc|mphil|postgraduate)\b/.test(n)]].filter(([,yes])=>yes).map(([k])=>[k,'explicit']));
  const explicitTopic=/\b(?:fees?|tuition|cost|price|estimate|calculate)\b/.test(n)?'fees':/\b(?:curriculum|curricula|study structures?|subjects?|duration|credits)\b/.test(n)?'curriculum':/\b(?:financial assistance|funding|loans?|assistance|ptptn|mara|epf)\b/.test(n)?'assistance':/\b(?:scholarships?|awards?|grants?)\b/.test(n)?'scholarships':null;
  const inheritedTopic=!explicitTopic&&/^(?:how about|what about|and |change (?:back )?to|full time|part time|malaysian|international)/.test(n);
  if(explicitTopic)activeTopic=explicitTopic;
  informationType=activeTopic;
  revision++;
  // Independent domain/combined-goal guards remain authoritative.
  if(outsideDomain(raw)||mixedInquiry(raw))return null;
  if(/^(?:huh|what do you mean|i don t understand|that s not what i asked)[ ?.!]*$/i.test(n)){
   if(failed)return packet([text(failed==='category'?'I need your student category to choose the relevant fee reference.':failed==='programme'?'I need the programme name; I have not chosen a different programme for you.':failed==='scheme'?'I need the distinctive scholarship or funding name so I can choose the right source.':'The available source does not establish that requested scope. I can show the unconfirmed general reference or its source.',[topic('Programme fees','fees'),topic('Malaysian','Malaysian'),topic('International','international')])]);
   if(selected)return packet([text('I showed general information about '+selected.data.title+', not an individual eligibility decision. Would you like its benefit or requirements?',followups(selected))]);
   if(last?.records[0]?.kind==='indicative_fee')return packet([text('That amount is the indicative total for '+(last.presentationProgrammes?.map(r=>programmeName(r.data)).join(' and ')||'the selected programme')+' for '+c.studentCategory+' students. It is not a per-credit charge or an intake-specific quotation.',[topic('Show fees again','fees'),topic('Show source','sources')])]);
   return packet([text('I can explain programme fees, a named scholarship, or a funding route. Which would help?',[topic('Programme fees','fees'),topic('Scholarships','scholarships'),topic('Financial assistance','assistance')])]);
  }
  // Resolve the programme before delegating a calculation. A qualification or
  // unsupported detailed request cannot be stripped into the default ISE path.
  await load(signal);const resolution=analyseProgrammeRequest(raw,programmes);if(resolution.matches.length)provided.programme='explicit';
  if(request?.kind==='curriculum'&&/^(?:how about |what about )?(?:full time|part time)[.!?]*$/.test(n)){const mode=/part time/.test(n)?'part_time':'full_time';return curriculum(request.targets.map(t=>({...t,studyMode:mode})),signal,request.focus);}
  if((inheritedTopic&&activeTopic==='curriculum'&&!/\b(?:sources?|references?|evidence)\b/.test(n)||/\b(?:curriculum|curricula|study structures?|study plan|subjects?|course codes?|how many credits|total credits|industrial training|industry period|how long|duration|coursework|research route)\b/.test(n))&&!/\b(?:scholarships?|funding|assistance|loans?)\b/.test(n)){
   const parsed=comparisonRequest(raw,programmes,getContext(),null),focus=/credits/.test(n)?'credits':/subjects|course codes/.test(n)?'subjects':/industr|placement/.test(n)?'placement':/duration|how long/.test(n)?'duration':/coursework|research route/.test(n)?'route':'overview';
   const contextual=n.replace(/\b(?:compare|what|which|are|is|the|its|it|this|that|these|those|programme|program|study|structure|structures|curriculum|curricula|subjects|subject|course|codes|how|many|long|duration|credits|total|industrial|training|placement|industry|period|route|coursework|research|tell|me|about|does|have|show|my|in)\b/g,'').trim()==='';
   let targets=parsed?.targets;
   if((!targets||targets.every(t=>!t.programme&&!t.candidates?.length))&&/compare/.test(n)&&comparisonState&&contextual)targets=comparisonState.targets;
   if(!targets&&contextual&&request?.kind==='curriculum')targets=request.targets;
   if(!targets){const rows=unique(resolution.matches),mode=/part time/.test(n)?'part_time':/full time/.test(n)?'full_time':undefined;const current=contextual&&!resolution.explicitQualification&&!rows.length?programmes.find(p=>p.scope.programmeId===getContext().programmeId):null;targets=[{programme:rows.length===1?rows[0]:current,candidates:rows,studyMode:mode,studentCategory:/\binternational\b/.test(n)&&!/\bmalaysian\b/.test(n)?'international':/\bmalaysian\b/.test(n)&&!/\binternational\b/.test(n)?'Malaysian':null}];}
   return curriculum(targets,signal,focus);
  }
  if(resolution.matchStrategy==='named'&&resolution.matches.length&&resolution.matches.some(r=>r.scope.programmeId!==getContext().programmeId))academicFacts={};
  if(/\b(?:i have|my (?:qualification|cgpa|grades)|what if i have)\b/.test(n)){const q=/\b(stpm|uec|a level|foundation|diploma|matriculation)\b/.exec(n)?.[1],a=/\b([0-9]|one|two|three|four|five|six|seven|eight|nine) as\b/.exec(n)?.[1],g=/\bcgpa (\d(?: \d{1,4})?)\b/.exec(n)?.[1];if(q&&q!==academicFacts.qualification)academicFacts={qualification:q};if(a)academicFacts.gradeProvided=true;if(g)academicFacts.cgpaProvided=true;}
  const comparison=comparisonRequest(raw,programmes,getContext(),last?.selection==='comparison'?comparisonState?.targets:null);
  if(comparison){await onProgrammeChange();const categories=[...new Set(comparison.targets.map(t=>t.studentCategory).filter(Boolean))];setContext(categories.length===1?{studentCategory:categories[0]}:{});request=null;return compare(comparison.targets,signal);}
  if(request?.kind?.startsWith('comparison')&&/^(?:how about |what about |change (?:back )?to )?(?:malaysian(?: students?)?|international(?: students?)?|full time|part time)[.!?]*$/i.test(n)){
   const targets=request.targets.map(t=>({...t})),category=/\bmalaysian\b/.test(n)?'Malaysian':/\binternational\b/.test(n)?'international':null,mode=/\bfull time\b/.test(n)?'full_time':/\bpart time\b/.test(n)?'part_time':null;
   if(category){for(const t of targets)t.studentCategory=category;await onProgrammeChange();setContext({studentCategory:category});}
   if(mode){if(request.kind==='comparison_mode')targets[request.index].studyMode=mode;else for(const t of targets)t.studyMode=mode;}
   return compare(targets,signal);
  }
  const calculation=/\b(?:estimate|synthetic|simulate|simulation|net cost|after (?:a )?scholarship|per credit|trimester|semester|course fees?|course cost|knowledge management)\b/.test(n)&&!/(?:what.*(?:requirements|conditions)|epf|ptptn|mara)/.test(n);
  if(/\b(?:withdraw|reset|cancel)\b/.test(n))return null;
  if(calculation){const onlyISE=resolution.matches.length===1&&resolution.matches[0].scope.programmeId==='utar-ise-kampar';if(onlyISE){request=null;selected=null;failed=null;return null;}if(resolution.matches.length||resolution.explicitQualification||resolution.campusMismatch)return programmeTurn(raw,resolution,signal,/\b(?:trimester|semester|term)\b/.test(n)?'trimester':'course and programme');return null;}
  if(resolution.matches.length&&/\b(?:fees?|tuition|cost|price|how much|switch|change)\b/.test(n)||resolution.explicitQualification&&/\b(?:fees?|cost|tuition)\b/.test(n))selected=null;
  const sourceRequest=/\b(?:sources?|references?|where.*(?:information|figures?|answer).*from|where did you get|evidence)\b/.test(n);
  const sourceAll=/\b(?:all|complete|entire)\b.*\b(?:sources?|references?|catalogue)\b/.test(n);
  if(/^(?:(?:utar )?(?:student|study|education|university) )?grants?$/.test(n))return discover('scholarship_information',false,signal,true,'grant');
  const fundingFollow=inheritedTopic&&['scholarships','assistance'].includes(activeTopic)&&(!selected||resolution.matches.length||resolution.explicitQualification||/\b(?:malaysian|international|full time|part time)\b/.test(n));
  const schemeIntent=fundingFollow||/\b(?:scholarships?|grants?|rebates?|funding|assistance|loans?|ptptn|mara|tesp|epf|kwsp|achievers|sibling|requirements|conditions|benefits|cover)\b/.test(n);
  const schemeFollow=!['fees','curriculum'].includes(explicitTopic)&&selected&&/\b(?:it|its|they|their|requirements|conditions|benefits|cover|stpm|a level|uec|foundation|four as|4 as|three as|3 as|deadline)\b/.test(n);
  let named=[],unknownFundingScope=false;
  if(schemeIntent||schemeFollow||sourceRequest)named=resolveSchemes(raw,await awards(signal));
  if((schemeIntent||schemeFollow)&&!sourceRequest){
   if(fundingFollow||resolution.matches.some(r=>r.scope.programmeId!==getContext().programmeId)){selected=null;academicFacts={};}
   const rows=resolution.matchStrategy==='named'?unique(resolution.matches):[],old=getContext(),category=/\binternational\b/.test(n)&&!/\bmalaysian\b/.test(n)?'international':/\bmalaysian\b/.test(n)&&!/\binternational\b/.test(n)?'Malaysian':old.studentCategory,mode=/\bpart time\b/.test(n)&&!/\bfull time\b/.test(n)?'part_time':/\bfull time\b/.test(n)&&!/\bpart time\b/.test(n)?'full_time':undefined;
   if(rows.length){const same=rows.length===1&&old.programmeId===rows[0].scope.programmeId;await onProgrammeChange();setContext(rows.length===1?{programmeId:rows[0].scope.programmeId,offeringId:rows[0].academicOffering.offeringId,...(category?{studentCategory:category}:{}),...(mode||same&&old.studyMode?{studyMode:mode||old.studyMode}:{})}:category?{studentCategory:category}:{});request={kind:'funding_context',rows};}
   else if(resolution.explicitQualification&&!named.length&&!schemeFollow){
    await onProgrammeChange();selected=null;academicFacts={};setContext(category?{studentCategory:category}:{});
    const generic=n.replace(/\b(?:what|which|scholarships?|available|for|international|malaysian|phd|doctor|masters?|bachelor|foundation|undergraduate|postgraduate|students?|programmes?|me|are|how|about|any|funding|financial|assistance|loans?)\b/g,'').trim()==='';
    const population=generic?unique(programmes).filter(p=>resolution.qualificationTypes.length?resolution.qualificationTypes.includes(qualificationType(p.data.name)):/\bundergraduate\b/.test(n)?p.academicOffering.qualificationLevel==='undergraduate':p.academicOffering.qualificationLevel==='postgraduate'):[];
    request={kind:'funding_context',rows:population};unknownFundingScope=!generic;
   }
   else if(category!==old.studentCategory||mode&&mode!==old.studyMode){await onProgrammeChange();setContext({...old,...(category?{studentCategory:category}:{}),...(mode?{studyMode:mode}:{})});if(category!==old.studentCategory)academicFacts={};}
  }
  if(unknownFundingScope)return packet([text('No compatible offering has been identified for this funding inquiry. Please give its exact qualification and programme; no previous programme has been reused.')]);
  if(fundingFollow)return discover(activeTopic==='scholarships'?'scholarship_information':'financial_assistance',false,signal);
  if(named.length===1){if(sourceRequest){await scheme(named[0]);return sourcePacket();}return scheme(named[0],/stpm|as\b|cgpa/.test(n)?'qualification':/cover|benefit/.test(n)?'benefits':/requirement|condition/.test(n)?'requirements':null);}
  if(named.length>1){failed='scheme';return packet([text('I found more than one scheme. Which one do you mean?',named.slice(0,5).map(r=>identify(r.data.title,r.id)))]);}
  if(schemeFollow){if(sourceRequest)return sourcePacket(sourceAll);return scheme(selected,/stpm|as\b|cgpa/.test(n)?'qualification':/cover|benefit/.test(n)?'benefits':/requirement|condition/.test(n)?'requirements':null);}
  if(/\b(?:scholarships?|grants?|funding|financial assistance|loans?)\b/.test(n)&&!/(?:named|called|tell me about)/.test(n)&&!/^browse all /.test(n)&&!/(?:past|expired|historical|closed)/.test(n)){
   return discover(/scholarship|grant/.test(n)?'scholarship_information':'financial_assistance',false,signal);
  }
  return programmeTurn(raw,resolution,signal);
 }
 async function act(a,options){if(a.revision!==undefined&&a.revision!==revision)return packet([text('That selection is stale. Please request the current programme or mode choices again.')]);if(a.type==='referenceCurriculumProgramme'){if(request?.kind!=='curriculum_choice'||a.index!==request.index)return null;const r=request.rows.find(r=>r.scope.programmeId===a.id);if(!r)return null;provided={programme:'clarified',offering:'clarified',campus:'clarified',deliveryVariant:'clarified'};const targets=request.targets.map(t=>({...t}));targets[a.index].programme=r;targets[a.index].candidates=[r];return curriculum(targets,options?.signal,request.focus);}if(a.type==='referenceComparisonProgramme'){if(request?.kind!=='comparison_choice'||a.index!==request.index)return null;const r=request.rows.find(r=>r.scope.programmeId===a.id);if(!r)return null;provided={programme:'clarified',offering:'clarified',campus:'clarified',deliveryVariant:'clarified'};const targets=request.targets.map(t=>({...t}));targets[a.index].programme=r;targets[a.index].candidates=[r];return compare(targets,options?.signal);}if(a.type==='referenceComparisonMode'){if(request?.kind!=='comparison_mode'||a.index!==request.index||!['full_time','part_time'].includes(a.value))return null;const targets=request.targets.map(t=>({...t}));targets[a.index].studyMode=a.value;return compare(targets,options?.signal);}if(a.type==='referenceTopic')return turn(a.value,options);if(a.type==='referenceBrowse'){await load(options?.signal);if(!Array.isArray(a.ids)||!Number.isInteger(a.offset)||a.offset<0)return null;return browse(unique(programmes).filter(r=>a.ids.includes(r.scope.programmeId)),a.offset);}if(a.type==='referenceMode'){if(!['full_time','part_time'].includes(a.value))return null;provided={studyMode:'clarified'};return fees([],options?.signal,a.value);}if(a.type==='referenceScheme'){const r=(await awards(options?.signal)).find(r=>r.id===a.id);return r?scheme(r):packet([text('That scheme is no longer in the retained reference selection.')]);}if(a.type==='referenceProgramme'){provided={programme:'clarified',offering:'clarified',campus:'clarified',deliveryVariant:'clarified'};await load(options?.signal);const r=programmes.find(r=>r.scope.programmeId===a.id);return r?fees([r],options?.signal,undefined,request?.detail):null;}return null;}
 async function wouldChange(value){await load();const lookup=analyseProgrammeRequest(value,programmes),rows=lookup.matches,c=getContext(),n=normalizeReference(value);return lookup.explicitQualification&&/\b(?:fees?|tuition|cost|price|programme|program|degree|switch|change|study|phd|master)\b/.test(n)||lookup.campusMismatch||rows.some(r=>r.scope.programmeId!==c.programmeId)||/\b(?:switch|change)\b.*\bprogramme\b/.test(n)||/\b(?:part time|full time|malaysian|international)\b/.test(n);}
 return {turn,act,reset,recordPresented,wouldChange,snapshot:()=>({selectedScheme:selected?.id||null,shownClaimIds:[...shown],failed,profile:inquiryContext()})};
}
