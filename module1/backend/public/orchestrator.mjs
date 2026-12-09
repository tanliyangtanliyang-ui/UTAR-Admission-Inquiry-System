import * as Conversation from './conversation-state.mjs';
export {createGeneralProvider} from './general-conversation.mjs';
export function normalizeReferences(value){const ord=['first','second','third','fourth','fifth','sixth'];return String(value).replace(/\b(?:number|option|programme|program|course)\s+(one|two|three|four|five|six|[1-6])\b/gi,(_,n)=>ord[/^[1-6]$/.test(n)?Number(n)-1:['one','two','three','four','five','six'].indexOf(n.toLowerCase())]+' one').replace(/\bpaperwork\b/gi,'documents').replace(/\bstudent organi[sz]ations\b/gi,'student clubs').replace(/\b(what|how much)\b([^.!?]{0,60})\bpay\b(?! in tuition fees)/gi,'$1$2pay in tuition fees')}

/** Controlled exploration vocabulary. Tags are search hints, never curriculum or career claims. */
export const interestAreas=Conversation.categories.map(c=>({...c,terms:new RegExp(c.expressions.map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'i'),families:new RegExp(c.titlePattern,'i')}));
// Backward-compatible stateless V1 helpers; active conversations use the V2 canonical contract.
export function discoverySignals(value,previous={}){const old=Conversation.fromFrame(previous),d=Conversation.interpret(value,old),state=Conversation.applyOperations(old,d.operations),f=Conversation.frameOf(state);return{include:[...new Set(f.include.map(x=>x==='ai'||x==='data'?'ai-data':x==='business'?'business-it':x))],exclude:[...new Set(f.exclude.map(x=>x==='ai'||x==='data'?'ai-data':x==='business'?'business-it':x))],...(f.campus?{campus:f.campus}:{}),...(f.studyLevel?{studyLevel:f.studyLevel}:{}),active:f.active,broad:f.broad,clarify:(d.act==='explore'||f.broad)&&!state.include.length,recognized:d.recognized};}
export function rankExploration(rows,preferences){return Conversation.rankProgrammes(rows,Conversation.fromFrame(preferences));}
export function publicOffering(row){
 if(!row||!row.program_id||!row.program_name)return null;
 return{id:row.program_id,name:row.program_name,campus:row.campus,qualificationLevel:row.qualification_level,studyLevel:row.study_level,variant:row.variant,offeringId:row.offeringId,duration:row.duration};
}

// Distinguish speech acts before a financial noun can become a workflow command.
// Public definitions follow budget-planner.js; this function never reads private state.
export function financialSpeechAct(value,{hasContext=false}={}){
 const t=String(value).normalize('NFKC').replace(/[’‘]/g,"'");
 const concepts=/\b(?:budgets?|fees?|tuition|costs?|expenses?|loans?|scholarships?|funding|afford|charges?)\b/i.test(t);
 const referential=hasContext&&/\b(?:this|that|the|your|previous) (?:amount|figure|total|question|request|review)|\b(?:before i confirm|what you (?:mean|meant)|do you mean|are you asking)\b/i.test(t);
 const explanation=/\b(?:what (?:is|are|does|do) .{0,65}(?:mean|represent|include)|what (?:is|are) (?:a |an |the |my |your )?(?:study |personal |programme |university |tuition |living )?(?:budgets?|fees?|expenses?|loans?|scholarships?)(?=[?.!]*$|\s+(?:in general|exactly)\b)|what do you mean|explain|define|definition|difference|distinguish|are you asking|do you mean|understand|included in|counts? as|how .{0,35}(?:differs?|works?))\b/i.test(t);
 const refusal=/\b(?:not|don't|do not|without|only)\b.{0,55}\b(?:calculat|plan|chang|adjust|confirm)/i.test(t)&&/\b(?:asking|explain|understand|means?|costs?)\b/i.test(t);
 const action=/\b(?:start|create|build|calculate|recalculate|plan|change|adjust|increase|decrease|set|reduce|raise|confirm|cancel|reset|switch)\b/i.test(t);
 // A mixed explain-and-act request is clarified without mutating either task.
 const combined=explanation&&action&&/\band\s+(?:(?:then|also)\s+)?(?:please\s+)?(?:change|set|start|calculate|increase|reduce|confirm)\b/i.test(t);
 const inclusion=/^(?:(?:please|so)\s+)?(?:does|do|is|are|would|will)\b.{0,100}\b(?:include|included|cover|contain|part of|separate from)\b/i.test(t);
 const advice=/\b(?:recommend|suggest|advice)\b/i.test(t)&&/\b(?:budgets?|costs?|expenses?)\b/i.test(t)&&!action;
 if(advice)return{kind:'information',text:'For planning, separate indicative programme fees, living expenses and additional expenses from available funding. A useful personal plan needs your chosen programme and your own assumptions; I cannot recommend a reliable amount without those details. Nothing has changed or been calculated.'};
 const question=(concepts||referential)&&(explanation||refusal||inclusion);
 if(!question)return{kind:action?'action':'request'};
 if(combined)return{kind:'clarification',text:'I can explain the costs first. Please request any planning change separately; nothing has changed.'};
 let text;
 if(/scholarship/i.test(t)&&!/budget|expenses?|tuition|fees?/i.test(t))text='Scholarship information describes funding schemes and their published conditions. A hypothetical scholarship reduction in a study plan is your assumption, not verified eligibility or an award.';
 else if(/loan/i.test(t)&&!/budget|expenses?|tuition|fees?/i.test(t))text='A loan adds available funding in a study plan; it does not reduce study costs. A hypothetical loan amount does not establish approval or repayment terms.';
 else if(/living|expenses?/i.test(t)&&!/budget/i.test(t))text='Programme fees are the retained indicative programme charge. Living expenses are separate personal costs: monthly living expenses multiplied by your planning months. Additional expenses are separate user inputs.';
 else text='Programme fees are the university charge. A study budget adds your living and additional expenses; your available personal budget is funding.';
 if(referential&&!concepts)text='This review lists your planning assumptions; it has not calculated a result yet. Which amount or field would you like explained?';
 return{kind:'information',text:text+' This explanation changes no assumptions and does not calculate or confirm a plan. Published fees remain indicative, not an official quotation.'};
}

/** Module 1's local, privacy-safe turn planner. No general NLU or persistence. */
export function planTurn(value){
 const text=normalizeReferences(value).normalize('NFKC').replace(/[’‘]/g,"'"),n=text.toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
 if(/\b(?:who are you|what (?:is|s) your name|what are you|what can you (?:do|help)|tell me about yourself)\b/i.test(n))return{kind:'identity'};
 const sharedSocial=Conversation.socialAct(text);if(sharedSocial)return{kind:sharedSocial};
 const social=n.replace(/^(?:anyway|well|alright|okay|ok)[ ,]*/,'').replace(/^(?:that(?: s| is)? helpful|this helps|you ve helped me)[ ,]*/,'');
 if(/^(?:(?:thank you|thanks)(?: so| very)?(?: much)?(?: for (?:all )?(?:your|the) help)?|cheers)[ .!]*$/.test(social))return{kind:'thanks'};
 if(/^(?:good ?night|goodbye|bye(?: bye)?|see you(?: tomorrow| later| soon| next time| next week| next month| next semester)?|take care|that s all(?: for today)?)[ .!]*$/.test(social))return{kind:'closing'};
 if(/^(?:hi|hey|hello|good morning|good afternoon|good evening)[ .!]*$/.test(n))return{kind:'greeting'};
 if(/^(?:help|help me|what can you do|what can i ask|how can you help)[ .!?]*$/.test(n))return{kind:'help'};
 if(/^(?:sorry|my apologies|apologies)[.!? ]*$/.test(n))return{kind:'apology'};
 if(Conversation.interpret(text).act==='acknowledge')return{kind:'continuation',acknowledgement:true};
 if(/\b(?:sources?|references?)\b/i.test(text)&&/\b(?:compared|comparison|programmes?|offerings?)\b/i.test(text)&&!/fees?|tuition|scholarship|funding/i.test(text))return{kind:'domain',domain:'module1',domains:['module1']};
 const finance=/\b(?:fees?|tuition|scholarships?|grants?|loans?|funding|afford|affordability|financial (?:assistance|aid)|bursar(?:y|ies)|ptptn|epf|kwsp|budgets?|study budget|living expenses?|study expenses?|overall study expenses?|how much|costs?|personal (?:study )?plan(?:ning)?(?: draft)?|personal budget|my budget|my income|savings|simulate|simulation)\b/i.test(text);
 const campus=/\b(?:accommodation|housing|rent(?:al)?|rooms?|hostel|campus facilit|facilities|transport|buses|bus routes|library|libraries|sports?|gym|student life|university life|clubs?|societies|shuttle|cafeteria|parking)\b/i.test(text);
 const admission= /\b(?:can|would|do|am)\b.*\b(?:qualify|eligible)\b/i.test(text)||/\b(?:entry|admission) requirements?\b|\b(?:admission|applications?|applying|apply|entry|enrol(?:l?ment)?)\b.*\b(?:documents?|checklist|procedures?|process(?:es)?|steps|stages|rules|conditions|qualif|requirements?|eligible)\b|\b(?:documents?|qualifications?|steps|procedures?|process(?:es)?|checklist)\b.*\b(?:admission|application|applying|apply|entry|enter|enrol|university|need)\b|\bhow (?:do|can|to) (?:i )?apply\b|\b(?:eligible|eligibility|entry qualifications)\b/i.test(text);
 const support= /\b(?:under review|additional documents required|submitted|rejected|approved|unsuccessful)\b/i.test(text)&&/mean|explain|next|impli|wait|what|why|how/i.test(text)&&!/scholarship|loan|award/i.test(text)||/\b(?:application|admission) support\b|\b(?:contacts?|fictional)\b.*\bapplications?\b|\bfictional\b.*\bapproved\b.*\bapplications?\b|\b(?:applications?|admission)\b.*\b(?:status(?:es)?|progress|track)\b|\b(?:status(?:es)?|progress|track)\b.*\b(?:applications?|admission)\b|\b(?:contact admissions|admissions office|live support|talk to.*officer|fictional (?:applicant|status)|explain.*status(?:es)?)\b/i.test(text);
 const programme=/\b(?:programmes?|programs?|degrees?|majors?|bachelor|master|phd|doctorate|foundation|undergraduate|postgraduate|cfs|centre for foundation studies|technology|computing|engineering|computer science|software|ise|curriculum|compare|deciding between)\b/i.test(text);
 const housingOnly=campus&&/accommodation|housing|rent|rooms?|hostel/i.test(text)&&!/fees?|tuition|scholarship|loan|afford|my income|savings|study budget|personal budget/i.test(text);
 const domains=[];if(finance&&!housingOnly)domains.push('module3');if(campus)domains.push('module4');if(admission)domains.push('module2');if(support&&(!admission||/status|progress|track|contacts?|verify|demonstrat/i.test(text)))domains.push('module5');
 // A named degree is context, not a competing domain in fee/admission inquiries.
 if(!domains.length&&programme)domains.push('module1');
 if(/\b(?:scholarship|loan|funding)\b/i.test(text)&&/\b(?:documents?|application|apply|requirements?)\b/i.test(text))return{kind:'domain',domain:'module3',domains:['module3']};
 if(domains.length>1)return{kind:'ambiguous',domains};
 if(domains.length)return{kind:'domain',domain:domains[0],domains};
 return{kind:'continuation'};
}
export function acceptsDomain(id,text,hasContext=false){
 if(hasContext&&id==='module4'&&/^compare\s+[0-9]+\s+and\s+[0-9]+[.!? ]*$/i.test(text))return true;if(hasContext&&id==='module2'&&/^(?:foundation|stpm|spm|uec|diploma|a.level)[.!? ]*$/i.test(text))return true;
 const p=planTurn(text);if(p.acknowledgement&&hasContext)return true;if(p.kind==='domain')return p.domain===id;if(p.kind!=='continuation')return false;
 if(id==='module3'&&hasContext&&['information','clarification'].includes(financialSpeechAct(text,{hasContext:true}).kind))return true;
 const n=String(text).toLowerCase();
 if(/^(?:yes(?:,? please)?|no|i agree|okay(?: sure)?|ok|sure|hmm|malaysian|international|local|full time|part time|foundation|stpm|spm|uec|a.level|diploma|bachelor|master|kampar|sungai long)[.!? ]*$/i.test(n))return hasContext;
 if(id==='module1')return hasContext&&/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|option\s+\d+|those|these|one|differences?|conventional|pathway|programming|only|anything available|details|more|suit|prefer)\b/i.test(n);
 if(id==='module2')return hasContext&&/\b(?:cgpa|grades?|credits?|qualifications?|english|mathematics|results?|documents?|checklist|steps|procedures?|process(?:es)?|admission|foundation|stpm|uec|diploma|yes|no)\b/i.test(n);
 if(id==='module3')return hasContext&&(/^(?:rm|myr)?\s*[\d.,]+\s*(?:months?|years?|per month|a month)?[.!? ]*$/i.test(n)||/\b(?:increase|decrease|adjust|change|make it|set it|reduce|raise|benefits?|requirements?|conditions?|sources?|deadlines?|cover|malaysian|international|cgpa|stpm|uec|foundation|semester|trimester|term|course|costs?|achievers|sibling|mara|tesp|rebate|total|per credit|first|second|programme|program|conventional|part.time|full.time)\b/i.test(n)||/^\s*[\d.,]+\s*[km]?\s*$/i.test(n));
 if(id==='module4')return hasContext&&/\b(?:kampar|sungai long|under|below|within|km|single|twin|shared|studio|wi.fi|laundry|distance|compare|clear filters|show all)\b/i.test(n);
 if(id==='module5')return hasContext&&/\b(?:status|pending|offer|reject|appeal|verify|fictional|demo|officer|contact|escalat|support)\b/i.test(n);
 return false;
}
export const redirectMessage="I can help with UTAR programmes, admissions, study costs, campus life and application support. Which would you like to explore?";
// Module1 owns this common, in-memory orchestration contract.
export function createUniChat({providers,security,onChange=()=>{},now=()=>new Date().toISOString()}){
 const registry=new Map();for(const p of providers){if(!/^module[1-5]$/.test(p.id)||registry.has(p.id)||typeof p.sendText!=='function')throw Error('Invalid provider');registry.set(p.id,p);}
 if(!registry.has('module1'))throw Error('Module1 core required');
 let publicChoice=[],owner='module1',generation=0,operation=0,rows=[],actions=new Map(),next=0,controller=null,busy=false,disposed=false,pendingMixed=null,selectionMode='automatic',shared={},diagnostic={code:'none'};
 const view=()=>({owner,generation,busy,selectionMode,...(registry.get('module1')?.conversation?{conversation:registry.get('module1').conversation()}:{}),diagnostic:{...diagnostic},shared:{...shared},rows:rows.map(r=>({...r})),providers:[...registry.values()].map(p=>({id:p.id,label:p.label,available:p.available!==false}))});
 const emit=()=>{if(!disposed)onChange(view())};
 const token=()=>({owner,generation});
 const current=t=>!disposed&&t.owner===owner&&t.generation===generation;
 function add(role,message,id=owner){const publicUser=role==='user'&&!security.privacyGate(message.text)&&/\b(?:fees?|tuition)\b/i.test(message.text||'')&&!/\b(?:my|i|me|our|we|parents?|family)\b/i.test(message.text||'');const publicRecord=role!=='user'&&['official','sources','referenceComparison','curriculumReference'].includes(message.type)&&message.data?.classification==='academic_reference_information'&&Array.isArray(message.data.records)&&message.data.records.every(r=>r.classification==='academic_reference_information');const sensitive=['module2','module5'].includes(id)||id==='module3'&&!(publicUser||publicRecord);rows.push({id:++next,createdAt:now(),owner:id,role,message,turn:operation,generation,sensitive});}
 const note=text=>({type:'text',text});
 function invalidate(){generation++;operation++;controller?.abort();controller=null;actions.clear();busy=false;pendingMixed=null;publicChoice=[];}
 function purgeFinancial(){rows=rows.filter(r=>!r.sensitive);}
 async function clearProvider(id){try{await registry.get(id)?.reset?.()}catch{}}
 async function select(id,{welcome=true,automatic=false}={}){
  if(disposed||!registry.has(id))return{stale:true};const previous=owner;
  const hints=registry.get(previous)?.publicHints?.();if(hints)updateHints(hints);invalidate();purgeFinancial();owner=id;selectionMode=automatic?'automatic':'explicit';registry.get('module1')?.setOwner?.(id);const t=token();emit();
  // All providers are invalidated; no stale confirmations survive cross-domain switches.
  if(previous==='module1'&&id!=='module1')registry.get('module1')?.retireRequests?.();
  if(previous!=='module1'&&previous!=='module3')await clearProvider(previous);
  if(['module2','module4','module5'].includes(id)&&id!==previous)await clearProvider(id);
  if(previous==='module3'||id==='module3')await clearProvider('module3');
  if(!current(t))return{stale:true};
  const p=registry.get(id);p.setHints?.({...shared});
  if(p.available===false){add('assistant',note(p.label+' is not yet verified or is temporarily unavailable. You can ask about another admission topic.'));emit();return view()}
  if(welcome){const result=await p.start?.();if(current(t))apply(result||{messages:[note('How can I help?')]});}
  return view();
 }
 function apply(packet){
  if(!packet||packet.stale)return;
  for(const m of packet.messages||[])add('assistant',m);
  emit();
 }
 function registerAction(action,t=token()){
  if(!current(t))return null;
  const id=String(++next);actions.set(id,{action,token:{...t}});return id;
 }
 function registerForm(t=token()){return registerAction({type:'__form__'},t)}
 async function run(fn){
  if(disposed)return{stale:true};
  controller?.abort();controller=new AbortController();const t=token(),serial=++operation;actions.clear();busy=true;emit();
  try{const result=await fn(controller.signal);
   if(!current(t)||serial!==operation)return{stale:true};
   diagnostic={code:'none'};
   if(result?.handoff){if(typeof result.forwardText!=='string'||!result.forwardText.trim()||result.forwardText.length>600)throw Error('Invalid handoff');const dest=registry.get(result.handoff);if(!dest||dest.available===false){const r={messages:[note((dest?.label||"That assistant")+" is unavailable.")]};apply(r);return r;}rows=rows.filter(r=>!(r.role==='user'&&r.turn===serial));await select(dest.id,{welcome:false,automatic:true});return run(signal=>{add("user",note(result.forwardText));return dest.sendText(result.forwardText,{signal})});}
   apply(result);return result;
  }catch(e){if(!current(t)||serial!==operation)return{stale:true};diagnostic={code:['RATE_LIMITED','UPSTREAM_TIMEOUT','INVALID_NLU','INVALID_UPSTREAM','SERVICE_UNAVAILABLE','REQUEST_CANCELLED'].includes(e.code)?e.code:e.name==='TimeoutError'?'UPSTREAM_TIMEOUT':'SERVICE_UNAVAILABLE'};const result={messages:[note(diagnostic.code==='RATE_LIMITED'?'Too many requests were received. Please wait a minute and try again. Your request was not sent to another assistant.':diagnostic.code==='UPSTREAM_TIMEOUT'?'That request took too long. Please retry once; your request was not sent to another assistant.':'This request could not be completed. Please retry once or choose another task; your request was not sent to another assistant.')]};apply(result);return result;
  }finally{if(current(t)&&serial===operation){busy=false;emit()}}
 }

 function updateHints(h){
  if(h.canonical===true){delete shared.campus;delete shared.qualificationLevel;delete shared.programme;delete shared.displayed;}
  const clean=p=>p&&(typeof p.id==='string'&&/^[A-Za-z0-9_-]{1,20}$/.test(p.id)||typeof p.offeringId==='string'&&/^utar:offering:[A-Za-z0-9_-]{1,100}$/.test(p.offeringId))&&typeof p.name==='string'&&p.name.length<200?Object.fromEntries(Object.entries(p).filter(([k,v])=>['id','name','campus','qualificationLevel','studyLevel','variant','offeringId','duration','studyMode'].includes(k)&&typeof v==='string'&&v.length<=220)):null;
  if(['Kampar','Sungai Long'].includes(h.campus))shared.campus=h.campus;
  if(['foundation','undergraduate','postgraduate'].includes(h.qualificationLevel))shared.qualificationLevel=h.qualificationLevel;
  const programme=clean(h.programme);if(programme){shared.programme=programme;if(h.canonical!==true)registry.get('module1')?.acceptPublicOffering?.(programme);}
  if(Array.isArray(h.displayed))shared.displayed=h.displayed.slice(0,6).map(clean).filter(Boolean);
 }
 const generalPattern=/\b(?:admission requirements|entry requirements|campus facilities|application status|list programmes|available programmes|programme discovery)\b/i;
 function explicit(value){
  const m=value.match(/^(?:switch|go|return|back)(?: me)?(?: back)? to (?:the )?(general|financial|finance|admissions|campus|support|module ?[1-5])(?: assistant)?[.!]?$/i);
  if(!m)return null;const k=m[1].toLowerCase();return /^module/.test(k)?k.replace(' ',''):{general:'module1',financial:'module3',finance:'module3',admissions:'module2',campus:'module4',support:'module5'}[k];
 }

 async function sendText(value){
  if(disposed||typeof value!=='string'||!value.trim()||value.length>600)return{stale:true};
  const displayText=value.trim(),text=normalizeReferences(displayText.replace(/\r?\n/g,' ')),switchId=explicit(text);
  if(switchId)return select(switchId);
  if(/^(?:reset|reset conversation|start over)$/i.test(text))return reset();
  if(/^(?:cancel|cancel request|nevermind)$/i.test(text))return cancel();
  if(/^(?:withdraw|withdraw consent|withdraw simulation)$/i.test(text))return withdraw();
  let localGate=security.privacyGate(text);const plan=planTurn(text),publicFilter=registry.get('module4')?.publicFilter?.(text);
  if(publicFilter&&(owner==='module4'||plan.domain==='module4')&&(!localGate||['financial_private_context','context_required'].includes(localGate.reason))){localGate=null;plan.kind='domain';plan.domain='module4';plan.domains=['module4'];}
  if(!localGate&&(plan.kind==='continuation'||plan.domain==='module1')&&registry.get('module1')?.isContextual?.(text)){plan.kind='domain';plan.domain='module1';plan.domains=['module1']}const expected=registry.get(owner)?.expectedResponse?.();if(expected&&expected.accepts?.(text)&&(plan.kind==='continuation'||plan.domain===owner||['module2','module3'].includes(owner)&&plan.domain==='module1'&&text.length<80&&!/\b(?:show|find|list|compare|switch|explore)\b/i.test(text))&&!localGate?.reason?.includes('identifier')){plan.kind='domain';plan.domain=owner;plan.domains=[owner];}
  const localReply=(message,type='text',extra={})=>{operation++;controller?.abort();actions.clear();busy=false;if(!localGate&&!/\b(?:my (?:grades?|results?|cgpa|qualification)|i (?:scored|obtained))\b/i.test(text))add('user',note(displayText),'module1');add('assistant',{type,text:message,...extra},'module1');if(plan.kind==='thanks'&&owner==='module3'){const pending=registry.get(owner)?.resumePending?.();if(pending)for(const m of pending.messages||[])add('assistant',m)}emit();return view()};
  if(publicChoice.length&&!localGate&&(!plan.domain||plan.domain==='module1')){
   const recover=/not sure|don't understand|explain|what.*mean|which.*(?:question|choice)|repeat/i.test(text),ordinal=text.match(/\b(first|second|third)\b/i),chosen=ordinal?publicChoice[['first','second','third'].indexOf(ordinal[1].toLowerCase())]:publicChoice.find(id=>({module2:/admission|requirements|entry/i,module3:/finance|fees|funding|cost/i,module4:/campus|housing|accommodation|university life/i,module5:/support|status/i})[id]?.test(text));
   if(chosen&&!recover)return select(chosen,{automatic:true});
   return localReply('That question asks which topic to handle first. Choose '+publicChoice.map(id=>({module2:'admission requirements',module3:'fees and funding',module4:'campus and university life',module5:'application support'})[id]).join(' or ')+'. Your existing preferences are unchanged.','text',{centralControl:true,actions:publicChoice.map(module=>({type:'__switch__',module,label:({module2:'Admission requirements',module3:'Fees and funding',module4:'Campus and university life',module5:'Application support'})[module]}))});
  }
  if(/\b(?:old|previous|expired|stale)\b.{0,30}\b(?:confirmation|button|controls?)\b/i.test(text)&&!localGate)return localReply('Previous confirmation controls cannot authorize a new action. Use the current review controls, or ask to review the current task.');
  if(plan.kind==='identity'&&!localGate)return localReply("I'm UniChat, UTAR's admission advisory prototype. I can help you explore programmes, requirements, study costs, campus life and application support. Retained references and demonstrations have stated limitations.");
  if(localGate?.reason==='private_identifier')return localReply('Please use fictional applicant controls instead of entering personal identifiers. This input was not sent to general intelligence.');
  if(owner==='module3'&&/\b(?:private|personal|financial) (?:draft|result|assumptions)\b/i.test(text)&&plan.domains?.some(id=>id!=='module3'))return localReply('Please separate the financial draft from the other task. Private assumptions and results have not been sent to another capability.');
  if(!localGate&&['module2','module3'].includes(plan.domain)&&/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last) (?:one|course|degree|option|programme)|\b(?:option|number|programme|course|degree)\s+\d+|previous recommendation|other option/i.test(text)){const ref=registry.get('module1')?.resolvePublicReference?.(text);if(ref?.missing||ref?.ambiguous)return localReply('Which exact programme do you mean? Please name it or refer to a position in the current visible shortlist.');}
  const housingAmount=plan.domain==='module4'&&!/\b(?:income|savings|afford|loan|scholarship|my budget|personal budget)\b/i.test(text);
  const academicPrivate=owner==='module2'&&expected?.accepts?.(text)&&/^\s*\d+(?:\.\d+)?\s*$/.test(text)||/\b(?:my (?:grades?|results?|qualification)|cgpa|gpa|i (?:have|got|scored))\b/i.test(text)&&/\d|stpm|uec|foundation|spm/i.test(text);
  const isPrivate=!!localGate&&!housingAmount||academicPrivate;
  if(isPrivate){
   if(academicPrivate&&localGate?.module==='module3')return localReply('Please separate academic qualifications from personal financial amounts. These private details have not been forwarded.');
   if(/\b(?:list|show|compare|find)\b.*\b(?:programmes?|programs?|degrees?|requirements)\b.*\band\b/i.test(text)){operation++;controller?.abort();actions.clear();pendingMixed=text;add('assistant',{type:'mixed',text:'This mixes personal financial details with a general task. Choose which to handle first.'},'module3');emit();return view();}
   if(plan.domains?.some(id=>!['module3',academicPrivate?'module2':'module3'].includes(id))||owner==='module5'&&!plan.domain){
    return localReply('This mixes private details with another topic. Ask one topic at a time without personal amounts or identifiers; private details will not be forwarded.');
   }
   const target=academicPrivate?(owner==='module3'&&registry.get(owner)?.expectedResponse?.()?.accepts?.(text)?'module3':'module2'):localGate?.module==='module3'?'module3':owner==='module3'?'module3':null;
   if(!target)return localReply('Which task does this relate to? Please choose a financial or applicant task without repeating private details.');
   if(!registry.has(target)||registry.get(target).available===false)return localReply('That specialist is currently unavailable. Your private input was not sent elsewhere.');
   if(owner!==target)await select(target,{welcome:false,automatic:true});
  }else{
   if(plan.acknowledgement&&owner!=='module3'&&!expected?.accepts?.(text))return localReply('Understood. Your current context is unchanged. What would you like to explore next?');
   if(['greeting','thanks','closing','help','apology'].includes(plan.kind)){
    if(plan.kind==='closing'){await select('module1',{welcome:false,automatic:true});return localReply(/night/i.test(text)?'Good night! All the best with your study plans.':'Take care! Come back whenever you need help with your study plans.')}
    return localReply(plan.kind==='thanks'?"You're welcome! What else would you like to explore?":plan.kind==='greeting'?'Hi! How can I help with your UTAR study plans?':plan.kind==='apology'?'No problem. What would you like to know about studying at UTAR?':redirectMessage);
   }
   if(plan.kind==='ambiguous'){
    // No raw text is forwarded through cross-domain clarification.
    operation++;controller?.abort();actions.clear();busy=false;pendingMixed=null;publicChoice=[...plan.domains];
    add('assistant',{type:'text',centralControl:true,text:'Which topic would you like to handle first?',actions:plan.domains.map(module=>({type:'__switch__',module,label:({module1:'Programme information',module2:'Admission requirements',module3:'Fees and funding',module4:'Campus and university life',module5:'Application support'})[module]}))},'module1');emit();return view();
   }
   if(plan.domain&&plan.domain!==owner){
    if(!registry.has(plan.domain)||registry.get(plan.domain).available===false)return localReply('That specialist is currently unavailable. You can still explore other admission topics.');
    await select(plan.domain,{welcome:false,automatic:true});
   }else if(plan.kind==='continuation'){
    const hasContext=owner!=='module1'||!!registry.get(owner).snapshot?.().last?.length||!!registry.get(owner).snapshot?.().pending||!!registry.get(owner).snapshot?.().selected?.length;
    if(!acceptsDomain(owner,text,hasContext)){
     if(/^(?:yes|no|ok(?:ay)?(?: sure)?|sure|hmm)[.!? ]*$/i.test(text))return localReply('What would you like to do next? A short acknowledgement does not confirm a simulation or financial plan.');
     return localReply(redirectMessage);
    }
   }
  }
  const referenceText=normalizeReferences(text);const reference=registry.get('module1')?.resolvePublicReference?.(referenceText);if(['module2','module3'].includes(owner)&&/\b(?:first|second|third|fourth|fifth|sixth) (?:one|course|degree|option|programme)|\b(?:its|that course|that programme|both|cheaper one)\b/i.test(referenceText)){if(reference?.row)updateHints({programme:publicOffering(reference.row),campus:reference.row.campus,qualificationLevel:reference.row.qualification_level});else if(reference?.collective&&owner!=='module3')return localReply('Which programme would you like admission requirements for? Please name it or say first or second.');else if(!reference?.collective&&(reference?.missing||reference?.ambiguous))return localReply('Which programme do you mean? Name it or use its position in the last displayed list.');if(/cheaper one/i.test(text))return localReply('Do you mean the lowest published tuition or the lowest overall study budget? The comparison also needs a student category.');}
  if(!localGate&&!isPrivate&&owner!=='module1'){registry.get('module1')?.observePublic?.(text);const h=registry.get('module1')?.publicHints?.();if(h)updateHints(h);}
  const p=registry.get(owner);p.setHints?.({...shared});
  const publicState=registry.get('module1')?.conversation?.()||Conversation.emptyConversation(),academicAct=owner==='module1'&&!isPrivate?Conversation.interpret(text,publicState):null;
  const resolvedRequest=Conversation.requestOf(academicAct?.act||(plan.acknowledgement?'acknowledge':'domain_request'),publicState,{owner,domain:owner,operations:academicAct?.operations||[],expectedAnswer:expected?.type||null,publicFilters:publicFilter||{}});
  resolvedRequest.task=owner==='module1'?'discovery':owner==='module2'?'admissions':owner==='module3'?'financial':owner==='module4'?'campus':'support';
  resolvedRequest.privacy=isPrivate?'specialist_private':publicFilter?'public_filter':'public';
  resolvedRequest.responseType=owner==='module1'?'programme_reference':'specialist_response';
  if(p.available===false)return localReply(p.label+' is unavailable. Your request was not sent to another assistant.');
  return run(async signal=>{add('user',note(displayText));emit();const packet=await p.sendText(text,{signal,context:{...shared},request:resolvedRequest});
   if(packet?.handoff)return{...packet,forwardText:text};
   const hints=p.publicHints?.();if(hints)updateHints(hints);
   
   return packet;
  });
 }
 async function chooseMixed(id){
  const text=pendingMixed;if(!text)return{stale:true};pendingMixed=null;
  await select(id,{welcome:id!=='module3'});
  return id==='module3'?run(signal=>{add('user',note(text));return registry.get('module3').sendText(text,{signal})}):view();
 }
 async function act(id,payload){
  const entry=actions.get(id);
  if(!entry||!current(entry.token))return{stale:true};
  actions.delete(id);
  if(entry.action.type==='__switch__')return select(entry.action.module,{automatic:true});
  if(entry.action.type==='__mixed__')return chooseMixed(entry.action.module);
  let action=entry.action;
  if(action.type==='__form__'){if(!payload||typeof payload.type!=='string'||payload.type.startsWith('__'))return{stale:true};action=payload;}
  return run(()=>registry.get(owner).act(action));
 }
 async function clearFinancial(){
  invalidate();purgeFinancial();emit();const t=token();await clearProvider('module3');
  if(current(t)&&owner==='module3')apply(await registry.get('module3').start?.());
  return view();
 }
 async function cancel(){if(owner!=='module1')return select(owner);invalidate();emit();await registry.get(owner)?.cancel?.();return view()}
 async function withdraw(){return clearFinancial()}
 async function reset(){invalidate();rows=[];shared={};diagnostic={code:'none'};owner='module1';emit();const t=token();await Promise.all([...registry.keys()].map(clearProvider));if(current(t))apply(await registry.get('module1').start?.());return view()}
 async function dispose(){invalidate();rows=[];disposed=true;await Promise.all([...registry.values()].map(p=>p.dispose?.()||p.reset?.()));}
 return{select,sendText,act,cancel,withdraw,reset,dispose,registerAction,registerForm,chooseMixed,snapshot:view,token,isCurrent:current,start:()=>select('module1')};
}
export function unavailableProvider(id,label){return{id,label,available:false,start:()=>({messages:[]}),sendText:async()=>({messages:[{type:'text',text:label+' is not activated.'}]}),reset(){},dispose(){}}}



