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
 if(d.applicant){const a=d.applicant;root.append(ui.el('h4',a.name+' — FICTIONAL'),ui.el('p',a.reference),ui.el('p','Demonstration status: '+a.status))}
 if(d.support){root.append(ui.el('h4',d.support.state));for(const line of d.support.messages||[])root.append(ui.el('p',line))}
 if(d.contactUrl)root.append(ui.link('Retained contact reference',d.contactUrl));
 if(d.answer?.card?.type==='eligibility'&&!structured)root.append(ui.el('strong','Hypothetical rule result only — not an admission decision.'));
}
