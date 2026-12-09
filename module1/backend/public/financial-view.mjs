import * as R from '/module3/assets/renderers.js';
import {createForms} from './financial-forms.mjs';

function compactFunding(target,message,onPresented){
 const data=message.data,records=[...new Map(data.records.map(r=>[r.id+':'+r.versionId,r])).values()];
 target.append(R.element('h3',/scholarships/.test(message.resource)?'Scholarship references':'Financial assistance'));
 target.append(R.element('p','Reference information only. Current application windows and individual eligibility are unconfirmed.','uc-funding-disclosure'));
 const list=R.element('div');target.append(list);let shown=0;
 const availability={confirmed_open:'Open in source window · verify dates',recurring_or_continuous:'Recurring · confirm current window',future_window:'Upcoming · verify dates',unconfirmed:'Availability unconfirmed',conflicting:'Conflicting dates · confirm with sponsor',confirmed_closed:'Closed',expired:'Past scheme',historical_reference:'Historical reference'};
 const boilerplate=/retained official.source information|catalogue listing|general scheme information only|catalogue recurrence|current application|individual eligibility|does not establish|does not confirm admission|official calculation authority/i;
 const fundingGroups=rows=>{
  const faculties=new Map(),general=[];
  for(const r of rows){
   const associations=[...new Map((r.facultyAssociations||[]).filter(x=>typeof x.faculty==='string'&&x.faculty).map(x=>[x.faculty,x])).values()];
   if(!associations.length)general.push(r);
   for(const association of associations){if(!faculties.has(association.faculty))faculties.set(association.faculty,[]);faculties.get(association.faculty).push({record:r,association});}
  }
  return[
   ...[...faculties].map(([title,items])=>({title,items,note:'Retained criteria explicitly name programme(s) in this faculty; this does not establish eligibility for every programme.'})),
   ...(general.length?[{title:'General / faculty not specified',items:general.map(record=>({record,association:null})),note:'The retained record does not establish a faculty-specific connection. Check its conditions; this does not mean every faculty is eligible.'}]:[])
  ];
 };
 const fundingCard=(r,association)=>{
  const p=r.data||{},card=R.element('article',null,'uc-funding-card'),summary=R.element('div',null,'uc-funding-summary');
  summary.append(R.element('h5',p.title||'Funding reference'));
  summary.append(R.element('span',availability[r.availabilityCategory]||'Availability needs confirmation','uc-funding-status'));
   const rawCoverage=p.benefit||p.description;
   const coverage=R.fundingPreviewText(rawCoverage,155)||(['loan','savings_withdrawal'].includes(p.routeType)?'Helps finance education; provider requirements apply.':'Coverage requires confirmation.');
   summary.append(R.element('p',coverage,'uc-funding-benefit'));
   card.append(summary);
   const linked=association?.programmes||[],bases=association?.bases||[];
   if(linked.length)card.append(R.element('p',(bases.includes('preferred')?'Source mentions preferred programme(s): ':'Source names programme(s): ')+[...new Set(linked)].join(', ')+'. This is not an eligibility decision.','uc-funding-faculty-note'));
   else if(bases.includes('faculty-listed'))card.append(R.element('p','Faculty listed in the retained record; individual eligibility is unconfirmed.','uc-funding-faculty-note'));
   if(['loan','savings_withdrawal'].includes(p.routeType))card.append(R.element('p','Funding route; it does not reduce study costs.','uc-funding-note'));
   const details=R.element('details');
   details.append(R.element('summary','Eligibility, application and sources'));
   const cleanedBenefit=R.cleanFundingText(p.benefit);
   if(cleanedBenefit&&(cleanedBenefit!==coverage||coverage.endsWith('…'))){
    details.append(R.element('strong','Benefits & coverage','uc-funding-section-title'));
    R.renderFundingConditions(details,p.benefit);
   }
   for(const[key,label]of[['sponsor','Sponsor'],['durationNote','Duration'],['renewal','Renewal'],['deadline','Application timing'],['stacking','Combining awards']]){
    const val=R.cleanFundingText(p[key]);
    if(!val)continue;
    const row=R.element('p',null,'uc-funding-meta');
    row.append(R.element('strong',label+':'),R.element('span',' '+val));
    details.append(row);
   }
   if(p.conditions?.length){
    details.append(R.element('strong','Eligibility & conditions','uc-funding-section-title'));
    R.renderFundingConditions(details,p.conditions);
   }else details.append(R.element('p','Detailed eligibility conditions require confirmation from the provider.'));
  for(const x of r.limitations||[])if(!/review|human approv|audit|verification workflow|dataset|version|capture/i.test(x)&&!boilerplate.test(x))details.append(R.element('p',x));
  for(const source of r.sources||[]){
   const href=globalThis.UniChatSecurity.safeUrl(source.url);
   if(!href)continue;
   const a=R.element('a','Official source');a.href=href;a.target='_blank';a.rel='noopener noreferrer';details.append(a);
   if(source.collectedAt)details.append(R.element('p','Source captured: '+source.collectedAt.slice(0,10)));
  }
  card.append(details);
  return card;
 };
 const paint=()=>{
  list.replaceChildren();
  const groups=fundingGroups(records.slice(0,shown)),hasGeneral=groups.some(group=>group.title==='General / faculty not specified');
  for(const group of groups){
   const section=R.element('details',null,'uc-funding-group');
   section.open=group.title==='General / faculty not specified'||groups.length===1||(!hasGeneral&&group===groups[0]);
   section.append(R.element('summary',group.title),R.element('p',group.note,'uc-funding-group-note'));
   for(const item of group.items)section.append(fundingCard(item.record,item.association));
   list.append(section);
  }
  if(shown<records.length){const b=R.element('button','More reference options');b.type='button';b.addEventListener('click',()=>{shown+=2;paint()});list.append(b)}
  onPresented?.(data,records.slice(0,shown).map(r=>r.id+':'+r.versionId));
 };
 shown=2;paint();if(message.supportingText?.length){const extra=R.element('details');extra.append(R.element('summary','Applicability and next steps'));for(const t of message.supportingText)extra.append(R.element('p',t));target.append(extra)}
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
