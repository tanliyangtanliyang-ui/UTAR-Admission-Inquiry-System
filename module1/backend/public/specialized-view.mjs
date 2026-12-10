import {filterHousingDirectory,housingComparisonAction,housingRoomTypes} from './specialized-providers.mjs';

function renderAdmissionAnswer(root,card,ui){
 const sources=items=>[...new Set((items||[]).map(item=>item.source).filter(Boolean))];
 const sourceDisclosure=items=>{
  const refs=sources(items);if(!refs.length)return;
  const details=ui.el('details',null,'uc-admission-sources');
  details.append(ui.el('summary','Sources ('+refs.length+')'));
  refs.forEach((url,index)=>details.append(ui.link('Reference '+(index+1),url)));
  root.append(details);
 };
 if(card.type==='eligibility'){
  const items=card.items||[],passed=items.filter(item=>item.ok===true).length,failed=items.filter(item=>item.ok===false).length,unknown=items.filter(item=>item.ok===null).length;
  const tone=/does not meet/i.test(card.status)?'not-met':/conditions?/i.test(card.status)?'conditional':/check with admissions/i.test(card.status)?'unconfirmed':'met';
  const result=ui.el('section',null,'uc-admission-result '+tone);
  result.setAttribute('aria-label','Hypothetical eligibility result');
  result.append(ui.el('strong',card.status,'uc-admission-status'));
  result.append(ui.el('p',items.length?passed+' met · '+failed+' not met · '+unknown+' need confirmation:'+
   ' counts cover the displayed criteria.':'No matching published criteria were found.'));
  root.append(result);
  if(items.length){
   const details=ui.el('details',null,'uc-admission-details');
   details.append(ui.el('summary','Review assessment criteria ('+items.length+')'));
   const list=ui.el('ul',null,'uc-admission-list');
   for(const item of items){
    const state=item.ok===true?'Met':item.ok===false?'Not met':'Needs confirmation';
    const row=ui.el('li',null,item.ok===true?'met':item.ok===false?'not-met':'unconfirmed');
    row.append(ui.el('strong',state+': '+item.label));
    if(item.value)row.append(ui.el('span','Answer: '+item.value));
    if(item.note)row.append(ui.el('span',item.note));
    list.append(row);
   }
   details.append(list);
   root.append(details);
  }
  sourceDisclosure(items);
  return true;
 }
 if(card.type==='steps'){
  const items=card.steps||[];
  root.append(ui.el('h4','Application steps'));
  const list=ui.el('ol',null,'uc-admission-list');
  for(const item of items){const row=ui.el('li',item.text);if(item.verify)row.append(ui.el('span','Confirm this step with admissions.'));list.append(row)}
  root.append(list);sourceDisclosure(items);return true;
 }
 if(card.type==='checklist'){
  const items=card.items||[];
  root.append(ui.el('h4','Documents to prepare'));
  const list=ui.el('ul',null,'uc-admission-list');
  for(const item of items){const row=ui.el('li',item.name);if(item.verify)row.append(ui.el('span','Confirm current requirements.'));list.append(row)}
  root.append(list);sourceDisclosure(items);return true;
 }
 if(card.type==='dates'){
  const items=card.dates||[];
  root.append(ui.el('h4','Important dates'));
  const list=ui.el('ul',null,'uc-admission-list');
  for(const item of items){
   let when;
   if(item.days===null)when='No date is stored.';
   else if(item.kind==='commencement')when=item.days==='Closed'?'Already started on '+item.close_date:'Starts on '+item.close_date+' · '+item.days+' days from today';
   else when=item.days==='Closed'?'Closed'+(item.close_date?' on '+item.close_date:''):(item.close_date?'Closes '+item.close_date:'Closing date unavailable')+(Number.isInteger(item.days)?' · '+item.days+' days remaining':'');
   if(item.opens_in)when='Opens '+item.open_date+' · '+when;
   if(item.note)when+=' '+item.note;
   const row=ui.el('li',null);row.append(ui.el('strong',item.label),ui.el('span',when));if(item.verify)row.append(ui.el('span','Confirm this date with admissions.'));list.append(row);
  }
  root.append(list);sourceDisclosure(items);return true;
 }
 return false;
}

export function renderHousingComparisonPicker(action,ui,dispatch){
 const picker=ui.el('div');
 const toggle=ui.el('button',action.label,'uc-domain-action');
 toggle.type='button';
 toggle.setAttribute('aria-expanded','false');
 const form=ui.el('form',null,'uc-exact-comparison');
 form.hidden=true;
 const selectors=['First housing option','Second housing option'].map(caption=>{
  const label=ui.el('label',caption);
  const select=ui.el('select');
  const placeholder=ui.el('option','Choose a housing option');
  placeholder.value='';
  select.append(placeholder);
  for(const {id,name,campus,room_type} of action.choices){
   const option=ui.el('option',[name,campus,room_type].filter(Boolean).join(' · '));
   option.value=id;
   select.append(option);
  }
  label.append(select);
  form.append(label);
  return select;
 });
 const submit=ui.el('button','Compare selected options');
 submit.type='submit';
 submit.disabled=true;
 form.append(submit);
 const selectedIds=()=>selectors.map(select=>select.value);
 const canCompare=([first,second])=>Boolean(first&&second&&first!==second);
 form.addEventListener('change',()=>{
  const ids=selectedIds();
  selectors.forEach((select,index)=>{
   for(const option of select.options)option.disabled=Boolean(option.value&&option.value===ids[1-index]);
  });
  submit.disabled=!canCompare(ids);
 });
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const ids=selectedIds();
  if(canCompare(ids))dispatch({type:'campusCompare',ids});
 });
 toggle.addEventListener('click',()=>{
  form.hidden=!form.hidden;
  toggle.setAttribute('aria-expanded',String(!form.hidden));
  if(!form.hidden)selectors[0].focus();
 });
 picker.append(toggle,form);
 return picker;
}

function renderHousingComparison(records,ui){
 const wrap=ui.el('div',null,'table-responsive');
 wrap.setAttribute('role','region');
 wrap.setAttribute('aria-label','Housing comparison table');
 wrap.tabIndex=0;
 const table=ui.el('table',null,'uc-cmp-table');
 const head=ui.el('thead'),header=ui.el('tr');
 for(const title of ['Feature',...records.map(record=>record.name)]){
  const cell=ui.el('th',title);
  cell.setAttribute('scope','col');
  header.append(cell);
 }
 head.append(header);
 table.append(ui.el('caption','Housing comparison'),head);

 const body=ui.el('tbody');
 const rows=[
  ['Campus',record=>record.campus],
  ['Listed monthly rent',record=>{
   if(record.monthly_rent!=null)return (record.is_starting_price?'From ':'')+'RM'+record.monthly_rent;
   if(record.rent_from!=null&&record.rent_to!=null)return 'RM'+record.rent_from+'–'+record.rent_to;
   return record.rent_from!=null?'From RM'+record.rent_from:null;
  }],
  ['Listed distance',record=>record.distance_km!=null?record.distance_km+' km':null],
  ['Room type',record=>housingRoomTypes(record).join(', ')],
  ['Amenities',record=>Array.isArray(record.amenities)?record.amenities.join(', '):record.amenities],
  ['Description',record=>record.description],
  ['Source',record=>record.source_url?ui.link('University reference',record.source_url):null]
 ];
 for(const [label,valueOf] of rows){
  const row=ui.el('tr'),heading=ui.el('th',label);
  heading.setAttribute('scope','row');
  row.append(heading);
  for(const record of records){
   const value=valueOf(record)||'Needs confirmation';
   const cell=ui.el('td');
   if(typeof value==='string')cell.textContent=value;
   else cell.append(value);
   row.append(cell);
  }
  body.append(row);
 }
 table.append(body);
 wrap.append(table);
 return wrap;
}

function renderRecords(root,message,ui){
 const d=message.data;
  if(!d.records.length)root.append(ui.el('p','No retained records match these filters. Availability and missing fields are not assumed.'));
  const cards=message.module==='module4'&&d.records.length>1?ui.el('div',null,'uc-campus-card-grid'):root;
  for(const r of d.clubDirectory?d.records:d.records.slice(0,6)){
   const card=ui.el('article',null,'uc-prog-card'),description=r.description||r.answer||'';
   card.append(ui.el('h4',r.name||r.question||'Reference'));
   const identity=[r.campus,r.category].filter(Boolean).join(' · ');if(identity)card.append(ui.el('p',identity));
   if(description)card.append(ui.el('p',description.length>170?description.slice(0,167)+'…':description));
   if(r.monthly_rent!=null)card.append(ui.el('p','Listed monthly rent: RM'+r.monthly_rent));
   else if(r.rent_from!=null&&r.rent_to!=null)card.append(ui.el('p','Listed rent range: RM'+r.rent_from+'–'+r.rent_to));
   else if(Object.hasOwn(r,'monthly_rent'))card.append(ui.el('p','Rent needs confirmation.'));
   if(r.distance_km!=null)card.append(ui.el('p','Listed distance: '+r.distance_km+' km'));
   const details=ui.el('details');details.append(ui.el('summary','Details and source'));
   if(description.length>170)details.append(ui.el('p',description));if(housingRoomTypes(r).length)details.append(ui.el('p','Room types: '+housingRoomTypes(r).join(', ')));
   if(r.source_url)details.append(ui.link('University reference',r.source_url));
   if(d.clubDirectory){
    if(r.details_url){
     const clubPage=ui.el('p');
     clubPage.append(ui.link('Club page',r.details_url));
     details.append(clubPage);
    }
   }else details.append(ui.el('p','Confirm current details and availability with the provider.'));
   card.append(details);cards.append(card);
  }
  if(cards!==root)root.append(cards);
  if(!d.clubDirectory&&d.records.length>6){const more=ui.el('details');more.append(ui.el('summary','More matching references'));renderSpecialized(more,{...message,data:{records:d.records.slice(6)}},ui);root.append(more)}
}

const clubSelections=new WeakMap();

function renderClubDirectory(root,message,ui){
 const data=message.data,records=data.records||[];
 const categories=[...new Set(records.map(record=>record.category))].filter(Boolean);
 const otherCategories=categories.filter(category=>category!=='Course-based');
 const filters=[
  ...categories.filter(category=>category==='Course-based'),
  ...(otherCategories.length?['Non-course-based',...otherCategories]:[])
 ];
 const label=ui.el('label',null,'uc-exact-comparison');
 label.append(ui.el('span','Club category for '+data.campus));
 const select=ui.el('select');
 select.setAttribute('data-local-filter','');
 const status=ui.el('p');
 status.setAttribute('role','status');
 const results=ui.el('div');
 for(const category of ['',...filters]){
  const option=ui.el('option',category||'Choose a category');
  option.value=category;
  select.append(option);
 }
 select.value=clubSelections.get(data)||'';
 function updateResults(){
  const category=select.value;
  clubSelections.set(data,category);
  results.replaceChildren();
  status.textContent='';
  status.hidden=!category;
  if(!category)return;
  const matches=records.filter(record=>category==='Non-course-based'?record.category!=='Course-based':record.category===category);
  status.textContent=matches.length+' '+(matches.length===1?'club':'clubs');
  renderRecords(results,{...message,data:{...data,records:matches}},ui);
 }
 select.addEventListener('change',updateResults);
 label.append(select);
 root.append(label,status,results);
 updateResults();
}

function renderHousingAlternatives(root,d,ui){
 if(d.housingAlternatives?.length){const extra=ui.el('details');extra.append(ui.el('summary','Possible matches and unknown values (not definite matches)'));for(const record of d.housingAlternatives){const item=ui.el('p',record.name+' — '+(record.filterMatch==='possible'?'Possible match: part of the retained range may fit; confirm the exact room and price.':'Unknown: a required retained value is missing; confirm before relying on it.'));extra.append(item);if(record.rent_from!=null&&record.rent_to!=null)extra.append(ui.el('p','Retained rent range: RM'+record.rent_from+'–'+record.rent_to));else if(record.monthly_rent!=null)extra.append(ui.el('p',(record.is_starting_price?'Retained starting rent: RM':'Retained monthly rent: RM')+record.monthly_rent));else extra.append(ui.el('p','Exact rent needs confirmation.'));if(record.distance_km!=null)extra.append(ui.el('p','Retained distance: '+record.distance_km+' km'));if(record.source_url)extra.append(ui.link('Retained housing source',record.source_url))}root.append(extra)}
}

const housingSelections=new WeakMap();

function renderHousingDirectory(root,message,ui,dispatch){
 const directory=message.data.housingDirectory;
 const saved=housingSelections.get(directory)||directory.filters;
 const form=ui.el('form',null,'uc-exact-comparison uc-housing-filters');
 const results=ui.el('div'),status=ui.el('p');
 status.setAttribute('role','status');
 function field(caption,input){
  const label=ui.el('label',caption);
  label.append(input);
  form.append(label);
  return input;
 }
 function ceiling(caption,max,value){
  const input=ui.el('input');
  input.type='number';
  input.min='0';
  input.max=String(max);
  input.step='0.01';
  input.value=value??'';
  return field(caption,input);
 }
 const budget=ceiling('Maximum monthly rent (RM)',100000,saved.budget);
 const distance=ceiling('Maximum distance (km)',100,saved.distance);
 const room=ui.el('select');
 const roomTypes=new Set(directory.records.flatMap(housingRoomTypes));
 if(saved.roomType)roomTypes.add(saved.roomType);
 for(const value of ['',...roomTypes]){
  const option=ui.el('option',value||'Any listed room type');
  option.value=value;
  room.append(option);
 }
 room.value=saved.roomType||'';
 field('Room type',room);
 const amenities=ui.el('fieldset');
 amenities.append(ui.el('legend','Required amenities'));
 const checks=[...new Set(directory.records.flatMap(record=>record.amenities||[]))].sort().map(value=>{
  const input=ui.el('input');
  input.type='checkbox';
  input.value=value;
  input.checked=saved.amenities?.includes(value)||false;
  const label=ui.el('label');
  label.append(input,ui.el('span',value));
  amenities.append(label);
  return input;
 });
 form.append(amenities);
 if(!checks.length)amenities.hidden=true;
 const apply=ui.el('button','Apply filters'),clear=ui.el('button','Clear filters');
 apply.type='submit';
 clear.type='button';
 form.append(apply,clear);
 function update(){
  const filters={budget:budget.value,distance:distance.value,roomType:room.value,amenities:checks.filter(input=>input.checked).map(input=>input.value)};
  housingSelections.set(directory,filters);
  const data=filterHousingDirectory(directory.records,filters);
  status.textContent=data.text||data.records.length+' housing options';
  results.replaceChildren();
  renderRecords(results,{...message,data},ui);
  renderHousingAlternatives(results,data,ui);
  const comparison=housingComparisonAction(data.records);
  if(comparison)results.append(renderHousingComparisonPicker(comparison,ui,dispatch));
 }
 form.addEventListener('submit',event=>{event.preventDefault();if(form.checkValidity())update()});
 clear.addEventListener('click',()=>{
  budget.value='';
  distance.value='';
  room.value='';
  for(const input of checks)input.checked=false;
  update();
 });
 root.append(form,status,results);
 update();
}

export function renderSpecialized(root,message,ui,dispatch){
 const d=message.data||{},heading={module2:'Admission requirements',module4:'Campus and university life',module5:'Application status demonstration'}[message.module];
 root.classList.add('uc-specialist');root.append(ui.el('h3',heading));root.append(ui.el('p',message.module==='module5'?'Fictional applicant and simulated support only.':message.module==='module2'?'Retained admission rules; not an official eligibility decision.':'Retained campus references; confirm current availability.'));if(d.notice){const notice=ui.el('details');notice.append(ui.el('summary','Source and limitations'),ui.el('p',d.notice));root.append(notice)}
 if(d.contextNotice){const context=ui.el('details',null,'uc-admission-context');context.append(ui.el('summary','Programme applicability'),ui.el('p',d.contextNotice));root.append(context)}
 const structured=message.module==='module2'&&d.answer?.card&&renderAdmissionAnswer(root,d.answer.card,ui);
 const text=structured||d.housingDirectory?'':d.answer?.text||d.text;if(text){const p=ui.el('p',text);p.style.whiteSpace='pre-wrap';root.append(p)}

 if(message.module==='module4'&&d.clubDirectory){
  renderClubDirectory(root,message,ui);
 }else if(message.module==='module4'&&d.housingDirectory){
  renderHousingDirectory(root,message,ui,dispatch);
 }else if(message.module==='module4'&&d.housingComparison&&d.records?.length>1){
  root.append(renderHousingComparison(d.records,ui));
 }else if(Array.isArray(d.records)){
  renderRecords(root,message,ui);
 }
 if(!d.housingDirectory)renderHousingAlternatives(root,d,ui);
 if(message.module==='module5')renderSupportStatus(root,d,ui,dispatch);
 else{
 if(d.applicant){const a=d.applicant;root.append(ui.el('h4',a.name+' — FICTIONAL'),ui.el('p',a.reference),ui.el('p','Demonstration status: '+a.status))}
 if(d.support){root.append(ui.el('h4',d.support.state));for(const line of d.support.messages||[])root.append(ui.el('p',line))}
 }
 if(d.contactUrl)root.append(ui.link('Retained contact reference',d.contactUrl));
 if(d.answer?.card?.type==='eligibility'&&!structured)root.append(ui.el('strong','Hypothetical rule result only — not an admission decision.'));
}

// Module 5 (application status tracking & contact support). Reuses existing card, list and form styles; no shared CSS changes.
const SUPPORT_TONE={'Submitted':'unconfirmed','Under Review':'unconfirmed','Additional Documents Required':'conditional','Approved':'met','Rejected':'not-met'};
const supportWhen=v=>String(v||'').slice(0,16);
function supportError(ui,text){const p=ui.el('p',text||'');p.setAttribute('role','alert');if(p.style){p.style.color='#a52835';p.style.fontWeight='600'}return p}
function supportField(form,ui,caption,input){const label=ui.el('label',caption);label.append(input);form.append(label);return input}
function supportInput(ui,type,max,placeholder,value){const input=ui.el(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;input.maxLength=max;input.placeholder=placeholder;input.autocomplete='off';if(value)input.value=value;
 // The shared form style sizes inputs only; give the enquiry box the same full width, below its label.
 if(type==='textarea'&&input.style)Object.assign(input.style,{display:'block',width:'100%',marginTop:'.3rem',minHeight:'7rem',boxSizing:'border-box',resize:'vertical'});
 return input}
function supportSubmit(form,ui,label,error,collect,dispatch){
 const submit=ui.el('button',label,'uc-domain-action');submit.type='submit';form.append(submit,error);
 form.addEventListener('submit',event=>{event.preventDefault();const action=collect();if(!action)return;submit.disabled=true;Promise.resolve(dispatch&&dispatch(action)).then(r=>{if(r?.stale){submit.disabled=false;error.textContent='This form is no longer active. Use the latest message.'}})});
 return submit;
}
function renderStatusForm(root,d,ui,dispatch){
 const form=ui.el('form',null,'uc-admission-result uc-financial');form.setAttribute('aria-label','Application status check');
 form.append(ui.el('strong','Application status check','uc-admission-status'));
 if(d.formNote)form.append(ui.el('p',d.formNote));
 const ref=supportField(form,ui,'Reference number',supportInput(ui,'text',40,'ADM-202606-7348')),email=supportField(form,ui,'Registered email',supportInput(ui,'email',100,'name@utar.my'));
 const error=supportError(ui,d.formError);
 supportSubmit(form,ui,'Check status',error,()=>{const reference=ref.value.trim().toUpperCase(),address=email.value.trim();if(!reference||!address){error.textContent='Please enter both your reference number and registered email.';return null}return{type:'verifyForm',reference,email:address}},dispatch);
 root.append(form);
}
function renderFacultyForm(root,d,ui,dispatch){
 const form=ui.el('form',null,'uc-admission-result uc-financial');form.setAttribute('aria-label','Find an admissions contact');
 form.append(ui.el('strong','Find an admissions contact','uc-admission-status'));
 const select=ui.el('select');
 if(!d.selected){const first=ui.el('option','Choose a faculty…');first.value='';select.append(first)}
 for(const f of d.faculties){const o=ui.el('option',(f.faculty_name===d.recommended?'★ Recommended: ':'')+f.faculty_code+' — '+f.faculty_name+' ('+f.campus+')');o.value=f.faculty_name;select.append(o)}
 select.value=d.selected||'';
 supportField(form,ui,'Faculty',select);
 const text=supportField(form,ui,'or type a programme / faculty',supportInput(ui,'text',120,'e.g. Psychology, MBBS, Accounting'));
 const error=supportError(ui,d.formError);
 const submit=supportSubmit(form,ui,'Show contact details',error,()=>{const query=text.value.trim()||select.value;if(!query){error.textContent='Choose a faculty or type a programme name.';return null}return{type:'facultyForm',query}},dispatch);
 // Choosing another faculty from the list shows its contact straight away.
 select.addEventListener('change',()=>{if(!select.value||select.value===d.selected)return;text.value='';submit.disabled=true;Promise.resolve(dispatch&&dispatch({type:'facultyForm',query:select.value})).then(r=>{if(r?.stale)submit.disabled=false})});
 root.append(form);
}
function renderEscalateForm(root,d,ui,dispatch){
 const p=d.prefill||{},form=ui.el('form',null,'uc-admission-result uc-financial');form.setAttribute('aria-label','Talk to an admissions officer');
 form.append(ui.el('strong','Talk to an admissions officer','uc-admission-status'),ui.el('p','We verify your application so the officer can see your record. Your enquiry is shared with them.'));
 const ref=supportField(form,ui,'Reference number',supportInput(ui,'text',40,'ADM-202606-7348',p.reference)),email=supportField(form,ui,'Registered email',supportInput(ui,'email',100,'name@utar.my',p.email));
 const enquiry=supportField(form,ui,'Your enquiry',supportInput(ui,'textarea',255,'e.g. Can I defer my intake?',p.enquiry));enquiry.rows=3;
 const error=supportError(ui,d.formError);
 supportSubmit(form,ui,'Connect to an officer',error,()=>{const reference=ref.value.trim().toUpperCase(),address=email.value.trim(),question=enquiry.value.trim();if(!reference||!address||!question){error.textContent='Please fill in your reference number, registered email and enquiry.';return null}if(question.length<5){error.textContent='Please describe your enquiry in a few words.';return null}return{type:'escalateForm',reference,email:address,enquiry:question}},dispatch);
 root.append(form);
}
function renderLiveChat(root,s,d,ui,dispatch){
 const head=ui.el('section',null,'uc-admission-result '+(s.live?(s.officer?'met':'unconfirmed'):'conditional'));
 head.setAttribute('aria-label','Live chat with an admissions officer');
 head.append(ui.el('strong',s.live?(s.officer?'● Connected with '+s.officer.name:'● Waiting for an available officer'):'Chat ended','uc-admission-status'));
 head.append(ui.el('p','Live chat '+s.session_id+(s.officer?' · '+s.officer.faculty_code+' admissions office':'')+' · simulated officer replies, no real person is connected'));
 if(s.live){const leave=ui.el('button','Leave chat','uc-domain-action');leave.type='button';leave.addEventListener('click',()=>{leave.disabled=true;Promise.resolve(dispatch&&dispatch({type:'leaveChat'})).then(r=>{if(r?.stale)leave.disabled=false})});head.append(leave)}
 root.append(head);
 // Conversation as chat bubbles, reusing UniChat's own bubble styles: the student on the right, the officer and bot on the left, system notes centred.
 const css=(node,style)=>{if(node.style)Object.assign(node.style,style);return node};
 const log=css(ui.el('div'),{display:'flex',flexDirection:'column',gap:'.6rem',margin:'.8rem 0',padding:'.9rem',background:'var(--uc-wash)',border:'1px solid var(--uc-line)',borderRadius:'var(--uc-radius)'});
 log.setAttribute('role','log');log.setAttribute('aria-label','Conversation with the admissions officer');
 for(const m of s.messages||[]){
  const time=m.at?String(m.at).slice(11,16):'';
  if(m.role==='system'){log.append(css(ui.el('p',m.text+(time?' · '+time:''),'uc-msg-time'),{textAlign:'center',margin:'0 auto',maxWidth:'90%'}));continue}
  const mine=m.role==='applicant',officer=m.role==='officer';
  const entry=css(ui.el('div'),{display:'flex',flexDirection:'column',alignItems:mine?'flex-end':'flex-start'});
  const meta=ui.el('span',(mine?'You':m.sender)+(m.simulated?' · simulated reply':'')+(time?' · '+time:''),'uc-msg-time');
  const bubble=css(ui.el('div',m.text,'uc-msg-bubble '+(mine?'user':'bot')),{maxWidth:'85%',...(officer?{background:'#eef7f1',borderColor:'#9fceb0'}:{})});
  entry.append(meta,bubble);log.append(entry);
 }
 root.append(log);
 if(s.live){
  const form=ui.el('form',null,'uc-financial');form.setAttribute('aria-label','Message the admissions officer');
  const input=supportField(form,ui,'Your message',supportInput(ui,'text',500,'Message the admissions officer…'));
  const error=supportError(ui,d.liveError);
  supportSubmit(form,ui,'Send',error,()=>{const text=input.value.trim();if(!text){error.textContent='Type a message first.';return null}return{type:'liveSend',text}},dispatch);
  root.append(form);
 }else if(d.liveError)root.append(supportError(ui,d.liveError));
}
function renderSupportStatus(root,d,ui,dispatch){
 if(d.statusForm)renderStatusForm(root,d,ui,dispatch);
 if(d.escalateForm)renderEscalateForm(root,d,ui,dispatch);
 if(d.facultyForm&&Array.isArray(d.faculties))renderFacultyForm(root,d,ui,dispatch);
 if(d.escalateError&&!d.escalateForm)root.append(supportError(ui,d.escalateError));
 const a=d.application;
 if(a){
  const card=ui.el('section',null,'uc-admission-result '+(SUPPORT_TONE[a.application_status]||'unconfirmed'));
  card.setAttribute('aria-label','Application status');
  card.append(ui.el('strong',a.application_status,'uc-admission-status'),ui.el('p',a.reference_number+' · '+a.applicant_name+' (synthetic demo record)'));
  root.append(card);
  const status=a.application_status,current=status==='Submitted'?0:['Approved','Rejected'].includes(status)?2:1;
  const labels=['Submitted',status==='Additional Documents Required'?'Documents needed':'Under review',current===2?status:'Decision'];
  const steps=ui.el('ol',null,'uc-admission-list');steps.setAttribute('aria-label','Application progress');
  labels.forEach((label,i)=>{const tone=i<current?'met':i>current?'':status==='Rejected'?'not-met':status==='Approved'?'met':status==='Additional Documents Required'?'unconfirmed':'';const li=ui.el('li',null,tone);li.append(ui.el('strong',(i<current?'✓ ':i===current?'● ':'○ ')+label),ui.el('span',i<current?'Done':i===current?'Current stage':'Not yet'));steps.append(li)});
  root.append(steps);
  for(const[label,value]of [['Programme',a.programme_name],['Faculty',a.faculty&&a.faculty.faculty_code+' — '+a.faculty.faculty_name+' ('+a.faculty.campus+')'],['Intake',a.intake_session],['Last updated',supportWhen(a.last_updated)],['Remarks',a.remarks]])if(value)root.append(ui.el('p',label+': '+value));
  if(Array.isArray(d.history)&&d.history.length){
   const details=ui.el('details',null,'uc-admission-details');details.append(ui.el('summary','Progress history ('+d.history.length+')'));
   const list=ui.el('ol',null,'uc-admission-list');
   for(const h of d.history){const li=ui.el('li');li.append(ui.el('strong',h.new_status+(h.old_status?' (from '+h.old_status+')':'')),ui.el('span',[h.remarks,supportWhen(h.updated_at)].filter(Boolean).join(' · ')));list.append(li)}
   details.append(list);root.append(details);
  }
 }else if(d.applicant)root.append(ui.el('h4',d.applicant.name),ui.el('p',d.applicant.reference),ui.el('p','Status: '+d.applicant.status));
 if(d.support)renderLiveChat(root,d.support,d,ui,dispatch);
 for(const c of Array.isArray(d.contacts)?d.contacts:[]){
  const box=ui.el('section',null,'uc-admission-result'+(c.faculty_name===d.recommended?' met':''));
  box.append(ui.el('strong',c.faculty_name+' ('+c.faculty_code+')'+(c.faculty_name===d.recommended?' · Recommended for you':''),'uc-admission-status'),ui.el('p',c.campus+(c.is_general_fallback?' · general admissions office':'')),ui.el('p','Email: '+c.contact_email),ui.el('p','Phone: '+c.phone_number),ui.el('p','Office hours: '+c.office_hours));
  root.append(box);
 }
}
