import {normalizeReferences,planTurn,acceptsDomain,redirectMessage} from './orchestrator.mjs';
// Module 1-owned provider adapters; domain services preserve their own intelligence.
export function createSpecializedProviders(enabled=[]){
 const mismatch=()=>({outcome:'topic_mismatch',messages:[{type:'text',text:redirectMessage}]});
 const active=id=>enabled.includes(id);const makeMessage=(module,data,actions=[])=>({messages:[{type:'specialized',module,data,actions}]});
 function remote(id,label){let token=null,pending=null,epoch=0,life=new AbortController();
  const api=async(action,data={},signal)=>{const r=await fetch('/api/'+id+'/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',redirect:'error',signal:AbortSignal.any([life.signal,AbortSignal.timeout(7000),...(signal?[signal]:[])])});if(!r.ok)throw Error('Selected assistant unavailable');return r.json()};
  async function session(){if(token)return token;if(!pending){const e=epoch;const p=api('session').then(d=>{if(e!==epoch){api('dispose',{token:d.token}).catch(()=>{});throw Error('Retired session')}return token=d.token}).finally(()=>{if(pending===p)pending=null});pending=p}return pending}
  async function call(action,data={},signal){return api(action,{token:await session(),...data},signal)}
  async function reset(){epoch++;const old=token;life.abort();life=new AbortController();token=null;pending=null;if(old)try{await api('dispose',{token:old})}catch{}}
  return{id,label,available:active(id),call,reset,cancel:reset,dispose:reset,api};
 }
 const admission=remote('module2','Admissions requirements');
 const admissionCorrection=t=>/^(?:actually|correction|sorry|i meant|change my|correct my)\b/i.test(t)&&/malaysian|international|foundation|matriculation|stpm|spm|uec|diploma|a.level/i.test(t);
 const admissionClarification=t=>/^(?:(?:please|could you|can you|would you)\s+)?(?:(?:explain|clarify|repeat)\b.{0,45}\b(?:question|step|choice|asking)\b|what.*mean|i (?:am not sure|don't understand)|which.*choice)/i.test(t);
 let admissionAnswer=null;
 const admissionReply=d=>{admissionAnswer=d;return makeMessage('module2',{...d,contextNotice:[d.contextNotice,'Retained source guidance, not newly verified current information. Confirm present fees, waivers, dates and processing times with UTAR before acting.'].filter(Boolean).join(' ')},(d.answer?.buttons||[]).map(b=>({type:'domainText',text:b.payload,label:b.title})));};
 admission.start=()=>makeMessage('module2',{text:'Explore requirements, procedures and documents using retained source rules. All qualification and eligibility demonstrations are hypothetical. Do not enter personal identifiers.',notice:'Not an official admission decision.'},[{type:'domainText',text:'Can I qualify for entry?',label:'Explore entry requirements'},{type:'domainText',text:'How do I apply?',label:'Application steps'},{type:'domainText',text:'Which documents do I need?',label:'Documents and checklist'}]);
 let admissionContext=false;const admissionReset=admission.reset;admission.reset=async()=>{admissionContext=false;admissionAnswer=null;await admissionReset()};const slotAnswer=t=>!!admissionAnswer?.answer?.slot&&!/fees?|scholarship|loan|budget|accommodation|housing|campus facilit|status|support|show.*programmes|list.*degrees/i.test(t)&&(/^(?:(?:i (?:have|took|completed|am)|my qualification is)\s+)?(?:malaysian|international|foundation|matriculation|stpm|spm|uec|diploma|a.level|bachelor|undergraduate|yes|no|ok(?:ay)?|understood|hmm|computing|computer science|engineering|business|[0-9.]+)(?:[a-z /&-]{0,45})[.!? ]*$/i.test(t)||admissionAnswer.answer.buttons?.some(b=>t.trim().toLowerCase()===b.title.toLowerCase()||t===b.payload));
 admission.expectedResponse=()=>admissionContext?{type:admissionAnswer?.answer?.slot||'admissions',accepts:t=>slotAnswer(t)||admissionCorrection(t)||!!admissionAnswer?.answer?.slot&&admissionClarification(t)}:null;admission.sendText=async(text,{signal,context}={})=>{text=normalizeReferences(text);const correction=admissionCorrection(text),target=/malaysian|international/i.test(text)?'citizenship':/foundation|matriculation|stpm|spm|uec|diploma|a.level/i.test(text)?'qualification':null;if(correction&&target&&admissionAnswer?.answer?.slot&&target!==admissionAnswer.answer.slot){const out=admissionReply({...admissionAnswer,answer:{...admissionAnswer.answer,text:'That changes an earlier '+target+' answer. The retained assessment API cannot safely edit that field at this step. Your answer has not been changed. Start a fresh assessment to apply the correction; your public programme preferences remain available.'}});out.messages[0].actions=[{type:'restartAdmission',label:'Start a fresh assessment'}];return out}if(correction)text=text.replace(/^(?:(?:actually|correction|sorry)[,: ]+|i meant\s+)/i,'');
 const slot=admissionAnswer?.answer;if(slot?.slot&&admissionClarification(text))return admissionReply({...admissionAnswer,answer:{...slot,text:'This step needs '+slot.slot+'. '+slot.text+' You can select a listed choice or reply in words; your earlier answers are retained.'}});const tidy=v=>String(v).toLowerCase().replace(/^(?:i (?:have|took|completed|want|prefer)|my qualification is)\s+(?:a\s+|an\s+)?/,'').replace(/[^a-z0-9]/g,'');
 if(slot?.slot&&slot.buttons?.length&&slotAnswer(text)){const value=tidy(text),choices=slot.buttons.filter(b=>tidy(b.payload)===value||tidy(b.title)===value||value.length>=4&&tidy(b.title).includes(value));if(choices.length===1)text=choices[0].payload;else return admissionReply({...admissionAnswer,answer:{...slot,text:'Please clarify this admission step. '+slot.text}});}
 if(admissionAnswer?.answer?.slot&&/^(?:bachelor|undergraduate|okay|ok|understood|hmm)[.!? ]*$/i.test(text))return admissionReply({...admissionAnswer,answer:{...admissionAnswer.answer,text:'To continue this admission task: '+admissionAnswer.answer.text}});
 if(!slotAnswer(text)&&!acceptsDomain('module2',text,admissionContext))return mismatch();admissionContext=true;const reference=context?.programme;const message=reference&&/\b(?:its|that course|that programme)\b/i.test(text)?text+' About '+reference.name+' at '+reference.campus+'.':text;const data=await admission.call('chat',{message},signal);if(reference&&/requirements?|qualif/i.test(text))data.contextNotice='For '+reference.name+': retained admission-group rules are references; exact programme and intake applicability still require confirmation.';return admissionReply(data)};admission.act=async a=>{if(a.type==='restartAdmission'){await admission.reset();return admission.sendText('Can I qualify for entry?',{})}return admission.sendText(a.text,{})};
 const support=remote('module5','Status and support');
 // Module 5 (status tracking & contact support). Students type their own reference number and registered email; no records are listed or pre-filled in the chat.
 const chips=[{type:'showForm',label:'Check status'},{type:'facultyMenu',label:'Faculty contact'},{type:'talkOfficer',label:'Talk to an officer'},{type:'help',label:'Help'}];
 const supportActions=[...chips];
 let supportApp=null,supportCreds=null;
 const verifiedActions=()=>[...chips,{type:'statusDemo',label:'Refresh status'}];
 const currentActions=()=>supportApp?verifiedActions():supportActions;
 const statusForm=(extra={})=>makeMessage('module5',{statusForm:true,...extra},currentActions());
 const escalateForm=(extra={})=>makeMessage('module5',{escalateForm:true,prefill:supportCreds?{...supportCreds}:null,text:'Talk to an admissions officer: tell us your question and we will connect you.',...extra},currentActions());
 support.start=()=>statusForm({text:'Hi! I can check your application status, find the right faculty contact, or connect you to an admissions officer. Records are synthetic, and officer replies in this demonstration are simulated.'});
 const supportReply=d=>{if(d.application)supportApp=d.application;if(!supportApp&&d.verified===false)return statusForm({formError:d.text,notice:d.notice});if(!supportApp&&['status','live'].includes(d.intent))return statusForm({...d,statusForm:true});return makeMessage('module5',d,currentActions())};
 const formText=(v,max)=>typeof v==='string'&&v.trim()&&v.trim().length<=max&&!/[\u0000-\u001f\u007f]/.test(v)?v.trim():null;
 async function verifyWith(reference,email){await support.reset();const d=await support.call('verify',{reference,email});if(d.verified){supportApp=d.application;supportCreds={reference:d.application.reference_number,email:email.toLowerCase()}}return d}
 let supportContext=false;const supportReset=support.reset;support.reset=async()=>{supportContext=false;supportApp=null;supportCreds=null;await supportReset()};support.sendText=async(text,{signal}={})=>{if(!acceptsDomain('module5',text,supportContext))return mismatch();supportContext=true;const explanation=/under review|additional documents required|submitted|rejected|approved|unsuccessful|status(?:es)?/i.test(text)&&/mean|explain|next|implication|wait|what|why|how/i.test(text);const result=await support.call('chat',{message:explanation?'Explain application statuses':text},signal);if(explanation)result.text+=' These are status definitions, not a lookup of your application. Use the status check form with your reference number and registered email to see your own status, remarks and history.';return supportReply(result)};
 support.act=async a=>{
  if(a.type==='domainText')return support.sendText(a.text);
  if(a.type==='showForm')return statusForm({text:'Enter your reference number and registered email.'});
  if(a.type==='help')return makeMessage('module5',{text:'You can:\n- Check status: enter your reference number (ADM-YYYYMM-XXXX) and registered email.\n- Faculty contact: your own faculty is recommended first; choose any other faculty from the list, or type a programme, e.g. Psychology, MBBS, Accounting.\n- Ask what a status means, e.g. "What does Additional Documents Required mean?"\n- Talk to an officer: verify your application and write your question.\nFor privacy, type reference numbers and emails only into the forms, not the chat box.'},currentActions());
  if(a.type==='verifyForm'){const reference=formText(a.reference,40),email=formText(a.email,100);if(!reference||!email)return statusForm({formError:'Please enter both your reference number and registered email.'});return supportReply(await verifyWith(reference,email))}
  if(a.type==='facultyMenu')return makeMessage('module5',await support.call('faculties'),currentActions());
  if(a.type==='facultyForm'){const query=formText(a.query,120);if(!query)return makeMessage('module5',{...await support.call('faculties'),formError:'Choose a faculty or type a programme name.'},currentActions());return makeMessage('module5',await support.call('faculty',{query}),currentActions())}
  if(a.type==='talkOfficer')return escalateForm();
  if(a.type==='escalateForm'){
   const reference=formText(a.reference,40),email=formText(a.email,100),enquiry=formText(a.enquiry,255),keep={reference:reference||'',email:'',enquiry:enquiry||''};
   if(!reference||!email||!enquiry)return escalateForm({prefill:{...keep,email:email||''},formError:'Please fill in your reference number, registered email and enquiry.'});
   const same=supportApp&&supportCreds&&supportCreds.reference===reference.toUpperCase()&&supportCreds.email===email.toLowerCase();
   if(!same){const v=await verifyWith(reference,email);if(!v.verified)return escalateForm({prefill:keep,formError:v.text})}
   const d=await support.call('escalate',{enquiry});if(d.escalateError)return escalateForm({prefill:{...supportCreds,enquiry},formError:d.escalateError});return makeMessage('module5',d,currentActions())}
  if(!supportApp)throw Error('Verify an application first');
  if(a.type==='statusDemo')return supportReply(await support.call('status'));
  if(a.type==='liveSend'){const text=formText(a.text,500);if(!text)return makeMessage('module5',{...await support.call('support'),liveError:'Type a message first.'},currentActions());return makeMessage('module5',await support.call('message',{text}),currentActions())}
  if(a.type==='leaveChat')return makeMessage('module5',await support.call('leave'),currentActions());
  throw Error('Unknown support action');
 };
 let campus='',last='facilities',filters={},campusPending=false,housingChoices=[],life=new AbortController();
 const campusActions=[{type:'campusTask',task:'facilities',label:'Campus facilities'},{type:'campusTask',task:'accommodation',label:'Find accommodation'},{type:'campusTask',task:'student-life',label:'Student clubs'},{type:'campusSelect',campus:'Kampar',label:'Kampar campus'},{type:'campusSelect',campus:'Sungai Long',label:'Sungai Long campus'}];
 function publicFilter(text){if(/\b(?:my|our|i|income|savings|afford|loan|scholarship|personal|tuition|fees?|cgpa|grades?|account|passport)\b|@/i.test(text))return null;if(last!=='accommodation'&&!/accommodation|housing|rent|rooms?/i.test(text))return null;const price=text.match(/(?:under|below|maximum|up to|rm)\s*(?:rm\s*)?(\d+(?:\.\d{1,2})?)/i),distance=text.match(/(?:within|under|below)?\s*(\d+(?:\.\d+)?)\s*km/i);if(!price&&!distance)return null;if(price&&Number(price[1])>100000||distance&&Number(distance[1])>100)return null;return{...(price?{budget:price[1]}:{}),...(distance?{distance:distance[1]}:{})};}
 const campusProvider={publicFilter,id:'module4',label:'Campus and student life',available:active('module4'),expectedResponse:()=>({accepts:t=>/^(?:compare\s+[0-9]+\s+and\s+[0-9]+|(?:within|under|below)\s+(?:RM)?[0-9.]+(?:\s*km)?|kampar|sungai long)[.!? ]*$/i.test(t)}),setHints:h=>{if(['Kampar','Sungai Long'].includes(h.campus))campus=h.campus},start:()=>makeMessage('module4',{text:'Explore retained campus references, housing and student life. Choose a campus or task. Prices and availability need confirmation.'},campusActions),
 async sendText(text,{signal}={}){
  if(!publicFilter(text)&&!acceptsDomain('module4',text,campusPending||!!campus||Object.keys(filters).length>0))return mismatch();
  const previousTask=last;const explicitTask=/transport|shuttle|buses|bus routes|accommodation|housing|hostel|facilit|librar|\bsports?\b|gym|clubs?|societ|student life|university life/i.test(text);
  if(/sungai long/i.test(text))campus='Sungai Long';else if(/kampar/i.test(text))campus='Kampar';
  if(/compare/i.test(text)){const ids=text.match(/\b\d{1,8}\b/g);if(!ids||ids.length<2)return makeMessage('module4',{text:'Choose an accommodation list first, then use its comparison control. No property is assumed available.'},campusActions);return this.query('accommodation/compare',{ids:ids.join(',')},signal)}
  const transport=/transport|shuttle|buses|bus routes/i.test(text)&&!/accommodation|housing|rooms?|rent|hostel|property/i.test(text);
  if(transport)last='facilities';else if(/accommodation|housing|room|rent|distance|under|budget|studio|twin|single|shared|wi.fi|laundry|security/i.test(text))last='accommodation';
  else if(/student life|university life|club|societ|event|international|contact|faq/i.test(text))last='student-life';
  else if(/facilit|librar|sport|gym|lab/i.test(text))last='facilities';
  if(previousTask!==last||explicitTask&&last!=='accommodation'||/clear filters|show all/i.test(text))filters={};
  if(last==='accommodation'){const budget=text.match(/(?:under|budget|below|maximum|RM)\s*(\d+(?:\.\d{1,2})?)/i);if(budget)filters.budget=budget[1];const distance=text.match(/(\d+(?:\.\d{1,2})?)\s*km/i);if(distance)filters.distance=distance[1];const room=text.match(/\b(single|twin|shared|studio)\b/i);if(room)filters.roomType=room[1][0].toUpperCase()+room[1].slice(1).toLowerCase();}
  if(last==='student-life')filters.type=/event/i.test(text)?'events':/contact/i.test(text)?'contacts':/international/i.test(text)?'international':/faq/i.test(text)?'faqs':'clubs';
  if(transport)filters.q='shuttle';
  if(last==='facilities'&&/librar(?:y|ies)/i.test(text))filters.q='library';else if(last==='facilities'&&/\b(?:sports?|gym)\b/i.test(text))filters.q='sports';
  if(!campus){campusPending=true;return makeMessage('module4',{text:'Which campus do you mean: Kampar or Sungai Long? I will use that campus for this search.'},campusActions.filter(a=>a.type==='campusSelect'));}
  return this.query(last,filters,signal);
 },
 async query(task,query={},signal){
 const clubs=task==='student-life'&&query.type==='clubs';
 if(clubs&&!campus)return makeMessage('module4',{text:'Choose a campus to browse its clubs and societies.'},campusActions.filter(action=>action.type==='campusSelect'));
 const remoteQuery=task==='accommodation'?{}:query;const q=new URLSearchParams({...remoteQuery,...(campus?{campus}:{})});const r=await fetch('/api/module4/'+task+(q.size?'?'+q:''),{cache:'no-store',redirect:'error',signal:AbortSignal.any([life.signal,AbortSignal.timeout(7000),...(signal?[signal]:[])])});if(!r.ok)throw Error('Campus service unavailable');const data=await r.json();
 if(clubs)return makeMessage('module4',{...data,campus,clubDirectory:true},campusActions);
 if(task==='accommodation/compare')return makeMessage('module4',{...data,housingComparison:true},campusActions);
 if(task==='accommodation'){
  housingChoices=data.records||[];
  const filtered=filterHousingDirectory(housingChoices,query);
  const comparison=housingComparisonAction(filtered.records);
  return makeMessage('module4',{...data,...filtered,housingDirectory:{records:housingChoices,filters:query}},
   comparison?[...campusActions,comparison]:campusActions);
 }
 if(task==='facilities'&&query.q&&Array.isArray(data.records)){
  data.records=data.records.filter(r=>(String(r.name)+' '+String(r.category)).toLowerCase().includes(query.q.toLowerCase()));
 }
 if(task==='facilities'&&query.q==='shuttle')data.text='Retained transport references only. Current routes, timetables and availability are unverified; confirm with campus services.';
 return makeMessage('module4',data,campusActions);
 },

 act(a){
 if(a.type==='campusCompare'){if(!Array.isArray(a.ids)||a.ids.length!==2||a.ids[0]===a.ids[1]||a.ids.some(id=>!housingChoices.some(r=>String(r.id)===id)))throw Error('Retired accommodation selection');return this.query('accommodation/compare',{ids:a.ids.join(',')})}if(a.type==='campusSelect'){campus=a.campus;return this.query(last,{...filters,...(last==='student-life'&&!filters.type?{type:'clubs'}:{})})}if(a.type==='campusTask'){last=a.task;filters={};return this.query(last,last==='student-life'?{type:'clubs'}:{})}throw Error('Unknown campus action')},
 reset(){life.abort();life=new AbortController();campus='';last='facilities';filters={};housingChoices=[];campusPending=false},cancel(){this.reset()},dispose(){this.reset()}};
 return[admission,campusProvider,support];
}

// Pure integration-layer interpretation of retained source ranges; no source records changed.
export function assessHousing(records,query={}){
 const finite=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
 const interval=(value,lo,hi,starting=false)=>{const n=finite(value);if(n!==null)return[n,starting?null:n];const a=finite(lo),b=finite(hi);if(a!==null||b!==null)return[a,b];if(typeof value==='string'){const m=value.match(/^\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*$/);if(m)return[Number(m[1]),Number(m[2])]}return[null,null]};
 const classify=(range,ceiling)=>{if(ceiling===undefined)return'definite';const limit=finite(ceiling);if(limit===null)throw Error('Invalid public ceiling');const[lo,hi]=range;if(lo!==null&&lo>limit)return'outside';if(hi!==null&&hi<=limit)return'definite';if(lo!==null)return'possible';return'unknown'};
 const result={definite:[],possible:[],unknown:[],outside:[]};for(const raw of records){const rent=interval(raw.monthly_rent,raw.rent_from,raw.rent_to,raw.is_starting_price===1||raw.is_starting_price===true),distance=interval(raw.distance_km,raw.distance_from_km,raw.distance_to_km),parts=[classify(rent,query.budget),classify(distance,query.distance)];const match=parts.includes('outside')?'outside':parts.includes('unknown')?'unknown':parts.includes('possible')?'possible':'definite';result[match].push({...raw,filterMatch:match})}return result;
}

export function housingRoomTypes(record){
 return record.room_types?.length?record.room_types:record.room_type?[record.room_type]:[];
}

export function filterHousingDirectory(records,{roomType='',amenities=[],budget='',distance=''}={}){
 const candidates=records.filter(record=>
  (!roomType||housingRoomTypes(record).includes(roomType))&&
  amenities.every(amenity=>record.amenities?.includes(amenity)));
 if(budget===''&&distance==='')return{records:candidates};
 const filters={...(budget!==''?{budget}:{}),...(distance!==''?{distance}:{})};
 const {definite,possible,unknown}=assessHousing(candidates,filters);
 return{
  records:definite,
  housingAlternatives:[...possible,...unknown],
  text:definite.length+' definite, '+possible.length+' possible, '+unknown.length+' unknown. Confirm exact rent, distance and availability with the provider.'
 };
}

export function housingComparisonAction(records){
 if(records.length<2)return null;
 const choices=records.map(({id,name,campus,room_type})=>({id:String(id),name,campus,room_type}));
 return{type:'chooseHousingComparison',choices,label:'Compare housing options'};
}
