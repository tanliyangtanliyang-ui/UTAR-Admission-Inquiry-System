export function renderSpecialized(root,message,ui){
 const d=message.data||{},heading={module2:'Admission requirements',module4:'Campus and university life',module5:'Application status demonstration'}[message.module];
 root.classList.add('uc-specialist');root.append(ui.el('h3',heading));root.append(ui.el('p',message.module==='module5'?'Fictional applicant and simulated support only.':message.module==='module2'?'Retained admission rules; not an official eligibility decision.':'Retained campus references; confirm current availability.'));if(d.notice){const notice=ui.el('details');notice.append(ui.el('summary','Source and limitations'),ui.el('p',d.notice));root.append(notice)}
 if(d.contextNotice)root.append(ui.el('p',d.contextNotice));
 const text=d.answer?.text||d.text;if(text){const p=ui.el('p',text);p.style.whiteSpace='pre-wrap';root.append(p)}

 if(Array.isArray(d.records)){
  if(!d.records.length)root.append(ui.el('p','No retained records match these filters. Availability and missing fields are not assumed.'));
  for(const r of d.records.slice(0,6)){
   const card=ui.el('article',null,'uc-prog-card'),description=r.description||r.answer||'';
   card.append(ui.el('h4',r.name||r.question||'Reference'));
   const identity=[r.campus,r.category].filter(Boolean).join(' · ');if(identity)card.append(ui.el('p',identity));
   if(description)card.append(ui.el('p',description.length>170?description.slice(0,167)+'…':description));
   if(r.monthly_rent!=null)card.append(ui.el('p','Listed monthly rent: RM'+r.monthly_rent));
   else if(r.rent_from!=null&&r.rent_to!=null)card.append(ui.el('p','Listed rent range: RM'+r.rent_from+'–'+r.rent_to));
   else if(Object.hasOwn(r,'monthly_rent'))card.append(ui.el('p','Rent needs confirmation.'));
   if(r.distance_km!=null)card.append(ui.el('p','Listed distance: '+r.distance_km+' km'));
   const details=ui.el('details');details.append(ui.el('summary','Details and source'));
   if(description.length>170)details.append(ui.el('p',description));if(r.room_type)details.append(ui.el('p','Room type: '+r.room_type));
   if(r.source_url)details.append(ui.link('University reference',r.source_url));
   details.append(ui.el('p','Confirm current details and availability with the provider.'));card.append(details);root.append(card);
  }
  if(d.records.length>6){const more=ui.el('details');more.append(ui.el('summary','More matching references'));renderSpecialized(more,{...message,data:{records:d.records.slice(6)}},ui);root.append(more)}
 }
 if(d.housingAlternatives?.length){const extra=ui.el('details');extra.append(ui.el('summary','Possible matches and unknown values (not definite matches)'));for(const record of d.housingAlternatives){const item=ui.el('p',record.name+' — '+(record.filterMatch==='possible'?'Possible match: part of the retained range may fit; confirm the exact room and price.':'Unknown: a required retained value is missing; confirm before relying on it.'));extra.append(item);if(record.rent_from!=null&&record.rent_to!=null)extra.append(ui.el('p','Retained rent range: RM'+record.rent_from+'–'+record.rent_to));else if(record.monthly_rent!=null)extra.append(ui.el('p',(record.is_starting_price?'Retained starting rent: RM':'Retained monthly rent: RM')+record.monthly_rent));else extra.append(ui.el('p','Exact rent needs confirmation.'));if(record.distance_km!=null)extra.append(ui.el('p','Retained distance: '+record.distance_km+' km'));if(record.source_url)extra.append(ui.link('Retained housing source',record.source_url))}root.append(extra)}
 if(d.applicant){const a=d.applicant;root.append(ui.el('h4',a.name+' — FICTIONAL'),ui.el('p',a.reference),ui.el('p','Demonstration status: '+a.status))}
 if(d.support){root.append(ui.el('h4',d.support.state));for(const line of d.support.messages||[])root.append(ui.el('p',line))}
 if(d.contactUrl)root.append(ui.link('Retained contact reference',d.contactUrl));
 if(d.answer?.card?.type==='eligibility')root.append(ui.el('strong','Hypothetical rule result only — not an admission decision.'));
}
