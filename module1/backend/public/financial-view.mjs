import * as R from '/module3/assets/renderers.js';
import {createForms} from './financial-forms.mjs';

function compactFunding(target,message,onPresented){
 const data=message.data,records=[...new Map(data.records.map(r=>[r.id+':'+r.versionId,r])).values()];
 target.append(R.element('h3',/scholarships/.test(message.resource)?'Scholarship references':'Financial assistance'));
 target.append(R.element('p','Retained source references, not an eligibility decision. No current application window is confirmed; check conditions with the sponsor.'));
 const list=R.element('div');target.append(list);let shown=0;
 const paint=()=>{list.replaceChildren();for(const r of records.slice(0,shown)){
  const p=r.data||{},card=R.element('article',null,'uc-funding-card');card.append(R.element('h4',p.title||'Funding reference'));
  card.append(R.element('p',(p.benefit||p.description||'Coverage requires confirmation.').length>190?(p.benefit||p.description).slice(0,187)+'…':p.benefit||p.description||'Coverage requires confirmation.'));
  card.append(R.element('p','Availability: '+(p.availability||r.availabilityCategory?.replaceAll('_',' ')||'Not established; check with sponsor')));
  if(['expired','confirmed_closed','historical_reference','conflicting'].includes(r.availabilityCategory))card.append(R.element('strong','Not confirmed currently open.'));
  if(p.conditions?.length){const condition=String(p.conditions[0]);card.append(R.element('p','Key condition: '+(condition.length>180?condition.slice(0,177)+'…':condition)))}
  if(p.stacking)card.append(R.element('p','Combining awards: '+p.stacking));
  if(['loan','savings_withdrawal'].includes(p.routeType))card.append(R.element('p','This provides funding; it does not reduce study costs.'));
  const details=R.element('details');details.append(R.element('summary','Requirements, application and sources'));
  if(p.benefit||p.description)details.append(R.element('p',p.benefit||p.description));
  for(const [key,label]of [['sponsor','Sponsor'],['durationNote','Duration'],['renewal','Renewal'],['deadline','Application timing']])if(p[key])details.append(R.element('p',label+': '+p[key]));
  const conditions=R.element('ul');for(const x of p.conditions||[])conditions.append(R.element('li',x));details.append(conditions);
  for(const x of r.limitations||[])if(!/review|human approv|audit|verification workflow|dataset|version|capture/i.test(x))details.append(R.element('p',x));
  for(const source of r.sources||[]){const href=globalThis.UniChatSecurity.safeUrl(source.url);if(!href)continue;const a=R.element('a','Official source');a.href=href;a.target='_blank';a.rel='noopener noreferrer';details.append(a);if(source.collectedAt)details.append(R.element('p','Source captured: '+source.collectedAt));}
  card.append(details);list.append(card);
 }if(shown<records.length){const b=R.element('button','More reference options');b.type='button';b.addEventListener('click',()=>{shown+=2;paint()});list.append(b)}
 onPresented?.(data,records.slice(0,shown).map(r=>r.id+':'+r.versionId));
 };shown=2;paint();if(message.supportingText?.length){const extra=R.element('details');extra.append(R.element('summary','Applicability and next steps'));for(const t of message.supportingText)extra.append(R.element('p',t));target.append(extra)}
}

export function renderFinancial(target,message,{dispatch,sendText,recordPresented,isBusy}){
 const forms=createForms(dispatch,{isBusy});if(message.text)target.append(R.element('p',message.text));
 const card=R.element('div',null,'m3-result');
 switch(message.type){
 case'budgetReview':R.renderBudgetReview(card,message);break;
 case'budgetResult':R.renderBudgetDashboard(card,message,values=>dispatch({type:'budgetEdit',budgetId:message.budgetId,revision:message.revision,values}));break;
 case'budgetSources':R.renderBudgetSources(card,message.data);break;
 case'official':if(message.data?.status==='available'&&message.data.classification==='academic_reference_information'&&Array.isArray(message.data.records)&&/information\/(?:scholarships|financial-assistance)$/.test(message.resource))compactFunding(card,message,recordPresented);else R.renderOfficial(card,message.data,message.resource,message.programme,4,recordPresented);break;
 case'sources':R.renderMetadata(card,message.data);break;
 case'estimate':R.renderChatEstimate(card,message.data);break;
 case'comparison':R.renderFinancialComparison(card,message.data,id=>dispatch({type:'selectComparison',comparisonId:message.comparisonId,scenarioId:id}));break;
 case'timeline':R.renderFinancialTimeline(card,message.data);break;
 case'matches':R.renderMatches(card,message.data,message.catalogue);break;
 case'financialConfig':forms.financialConfigForm(card,message);break;
 case'facts':forms.factsForm(card,message);break;
 case'awardSelection':forms.awardSelectionForm(card,message);break;
 case'referenceComparison':R.renderAcademicComparison(card,message.data,recordPresented);break;
 case'curriculumReference':R.renderCurriculumReference(card,message.data,recordPresented);break;
 case'catalogue':
  card.append(R.element('strong','Fictional scholarship catalogue'));
  for(const a of message.data.awards){const box=R.detail(a.name,card);R.renderRules(box,a.conditions);for(const b of Object.values(a.benefits))box.append(R.element('p',R.benefitText(b)));const button=R.element('button','Use '+a.name);button.type='button';button.addEventListener('click',()=>sendText('Apply '+a.id));box.append(button)}break;
 case'handoff':{const url=globalThis.UniChatSecurity.safeUrl(message.href);if(url){const a=R.element('a',message.label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';card.append(a)}break}
 default:if(message.data)card.append(R.element('p','The requested structured information could not be displayed. Ask for a source-backed summary.'));
 }target.append(card);
}
