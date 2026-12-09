import { money, safeSourceUrl } from './financial-core.js';
import { selectFunding, programmeName, programmeLabel, referenceDuration, referenceFeePeriod, availabilityLabel, deduplicateSources } from './reference-core.js';

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

export function cleanFundingText(value) {
  let text=String(value??'').normalize('NFKC').replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').trim();
  if(!text)return '';
  text=text
    .replace(/(\d)\.\s+(\d)/g,'$1.$2')
    .replace(/(\d\.\d)\s+(0{1,2})\b/g,'$1$2')
    .replace(/(\d)\s*[-–—]\s*(?=\d)/g,'$1–')
    .replace(/\bm\s+onthly\b/g,'monthly')
    .replace(/\ba\s+nnual\b/g,'annual')
    .replace(/\bp\s+lacement\b/g,'placement')
    .replace(/\bMala\s+y\s+sian\b/g,'Malaysian')
    .replace(/\bsupervisio\s+n\b/g,'supervision')
    .replace(/\bfinancial\s+ly\b/g,'financially')
    .replace(/\bm\s+ust\b/g,'must')
    .replace(/\bb\s+y\b/g,'by')
    .replace(/\bd\s+o\s+not\b/g,'do not')
    .replace(/\bi\s+n\s+(?=extra-curricular)/g,'in ')
    .replace(/\bTzu-\s+Chi\b/g,'Tzu-Chi')
    .replace(/\bSelected Programmed\s*:/gi,'Selected Programmes:')
    .replace(/\/=\s*p\.?a\.?/gi,' p.a.')
    .replace(/\/\s*=\s*p\.?a\.?/gi,' p.a.')
    .replace(/\(\s+/g,'(')
    .replace(/\s+\)/g,')')
    .replace(/[ \t]+([,.;:?!])/g,'$1')
    .replace(/[ \t]{2,}/g,' ')
    .trim();
  return /^[-–—•●▪\s]+$/.test(text)?'':text;
}

function fundingTracks(values) {
  const raw=(Array.isArray(values)?values:[values]).map(cleanFundingText).filter(Boolean);
  if(!raw.length)return [];
  if(raw.some(x=>x.includes('|'))){
    const expanded=raw.flatMap(x=>x.split(/\s*\|\s*/)).map(cleanFundingText).filter(Boolean);
    const seen=new Set(),unique=[];
    for(const part of expanded){
      const key=part.toLowerCase().replace(/\s+/g,' ').trim();
      if(!seen.has(key)){seen.add(key);unique.push(part);}
    }
    return unique.map(u=>[u]);
  }
  return [raw];
}

function fundingConditionParts(value) {
  let text=cleanFundingText(value);
  if(!text)return[];
  // Protect "Qualification - requirement" key-value dashes before splitting dash-bullets.
  text=text.replace(/\b(STPM\/A-Level|STPM|A-Level|Foundation|Matriculation\/Diploma|Diploma\/Matriculation)\s+-\s+(?=(?:minimum|CGPA|cumulative)\b)/gi,'$1: ')
    .replace(/(^|\n)\s*(?:[-–—•●▪]\s*)+/g,'$1')
    .replace(/\s+(?:[-–—]|[•●▪])\s+(?=[A-Z0-9("']|\([a-z0-9]+\)|[a-z]{1,3}[.)]\s)/g,'\n')
    .replace(/([.?!])\s+(?=(?:Selected Programmes|Eligible Programmes|Preferred programme of study|Scholarship Eligibility)\s*:)/gi,'$1\n');
  const topStarters=[
    'Open to full-time students','Open to students who are in Year','Minimum CGPA of',
    'Applicants actively involve','Priority may be given','Applicants must not be holding',
    'Applicable to applicants','The final list of sponsored','Selected sponsored students may',
    'Community service with Taiwan','Annual disbursement capped','Covers programme fees',
    'Internship compulsory and career','First/Second year undergraduates must'
  ];
  const topRe=new RegExp('(\\S+)\\s+(?=(?:'+topStarters.join('|')+'))','g');
  text=text.replace(topRe,(m,prev)=>/^(?:or|and|of|in|for|with|as|by|to|the|a|an|(?:\(?[a-z]{1,3}|\d{1,2})[.)]\)?)$/i.test(prev)?m:prev+'\n');
  return text.split(/\n+/).map(part=>part.replace(/^\s*(?:[-–—•●▪]\s*)+/,'').trim()).filter(Boolean);
}

function splitFundingSubClauses(body) {
  let s=body.replace(/\s+(?=Foundation in (?:Science|Arts) leading to:)/gi,'\n');
  s=s.replace(/(\S+)\s+(?=Bachelor\s+(?:of|in)\s+)/g,(m,prev)=>
    /^(?:pursuing|into|for|in|the|or|and|to|a|an|any|following|selected|below|full-time|part-time|this|each|their|related|first|undergraduate|:)$/i.test(prev)?m:prev+'\n');
  const subStarters=[
    'The student shall','Enrolled into','Active participation in',
    'Applicants actively involved','Unified Examination of Chinese Schools',
    'Foundation:','Australian TER:','STPM:\\s*minimum','Matriculation/Diploma:',
    'A-Level:\\s*minimum','Recognized foundation/Diploma','International Baccalaureate:',
    'Economics/Actuarial','Marketing/Business','Engineering \\(',
    'Engineering and Technology \\(','Information Technology and Computing \\(',
    'Information Technology/Computer Science','Information Technology, Information Systems',
    'Business and Management \\(','Environment and Safety \\(',
    'Biology/Food Science','Built Environment and Construction Management',
    'Quantity Surveying\\b','Property and Real Estate Management',
    'Technology and Digital\\b','Business and Finance\\b',
    'Sustainability and Environmental Science','Psychology and Human Resource Management',
    'Electrical Engineering\\b','Civil Engineering/Mechanical Engineering',
    'ICT \\(','Accounting/Finance/Commerce','Data Science, Computer Science',
    'Business, Finance, and related fields','Multimedia\\b','Human Resource\\b',
    'IT Related programmes','BBA \\(Honours\\)'
  ];
  const subRe=new RegExp('(\\S+)\\s+(?=(?:'+subStarters.join('|')+'))','g');
  s=s.replace(subRe,(m,prev)=>
    /^(?:or|and|of|in|for|with|as|by|to|the|a|an|following|below|studies|programmes|qualification|qualifications|:)$/i.test(prev)?m:prev+'\n');
  if(/(?:,\s*OR\s+){2,}/.test(s))s=s.replace(/,\s*OR\s+/g,'\n');
  let lines=s.split(/\n+/).map(x=>x.trim()).filter(Boolean);
  if(lines.length===1&&lines[0].length>220){
    const sent=lines[0].replace(/([a-z0-9)])\.\s+(?=[A-Z][a-z])/g,(m,prev)=>
      /^(?:Sdn|Bhd|Dr|Mr|Ms|Mrs|Prof|Ir|No|St|vs|etc|e\.g|i\.e|p\.a|B\.B\.S|M\.B\.B\.S)$/i.test(prev)?m:prev+'.\n');
    const parts=sent.split(/\n+/).map(x=>x.trim()).filter(Boolean);
    if(parts.length>1)lines=parts;
  }
  return lines;
}

function enumeratedFundingItems(value) {
  const matches=[...value.matchAll(/(^|\s)\(?([a-z]{1,3}|\d{1,2})[.)]\)?\s+/gi)];
  if(matches.length<2)return null;
  const markers=matches.map(match=>match[2].toLowerCase());
  const roman=['i','ii','iii','iv','v','vi','vii','viii','ix','x','xi','xii','xiii','xiv','xv','xvi','xvii','xviii','xix','xx'];
  const alpha=markers[0]==='a'&&markers.every((marker,index)=>{
    if(marker.length!==1)return false;
    const code=marker.charCodeAt(0);
    if(code<97||code>122)return false;
    if(index===0)return true;
    const prev=markers[index-1].charCodeAt(0);
    return code>=prev&&code-prev<=2;
  });
  const romanList=!alpha&&markers[0]==='i'&&markers.every((marker,index)=>{
    const pos=roman.indexOf(marker);
    if(pos<0)return false;
    if(index===0)return true;
    const prev=roman.indexOf(markers[index-1]);
    return pos>=prev&&pos-prev<=2;
  });
  const numeric=markers[0]==='1'&&markers.every((marker,index)=>{
    const num=Number(marker);
    if(!Number.isInteger(num)||num<1)return false;
    if(index===0)return true;
    const prev=Number(markers[index-1]);
    return num>=prev&&num-prev<=2;
  });
  if(!alpha&&!romanList&&!numeric)return null;
  const prefix=value.slice(0,matches[0].index).trim();
  if(/^(?:No\.|CGPA|Year|Band|Semester|Trimester)$/i.test(prefix.split(/\s+/).pop()||''))return null;
  return{
    prefix,
    items:matches.map((match,index)=>{
      let item=value.slice(match.index+match[0].length,matches[index+1]?.index??value.length).trim();
      if(numeric)item=item.replace(/;\s*and\s*$/i,'').trim();
      return item;
    }).filter(Boolean)
  };
}

function appendFundingText(target,value) {
  const label=/^([^:]{2,80}):\s*(.*)$/.exec(value);
  if(!label){target.append(element('span',value));return;}
  target.append(element('strong',label[1]+':'));
  if(label[2])target.append(element('span',' '+label[2]));
}

function appendFundingListItem(list,value) {
  const item=element('li'),group=/^([^:()]{2,60})\s*\(([^()]+)\)$/.exec(value);
  if(group&&group[2].includes(',')&&!/^\s*(?:Priority|including|e\.g\.|i\.e\.|for|except|subject|up to|at least)/i.test(group[2])){
    item.append(element('strong',group[1].trim()));
    const sublist=element('ul');
    for(const entry of group[2].split(',').map(part=>part.trim()).filter(Boolean))sublist.append(element('li',entry));
    item.append(sublist);
    list.append(item);
    return;
  }
  const label=/^([^:]{2,80}):\s*(.+)$/.exec(value);
  if(label){
    const enumeration=enumeratedFundingItems(label[2]);
    if(enumeration){
      item.append(element('strong',label[1]+':'));
      if(enumeration.prefix)item.append(element('span',' '+enumeration.prefix));
      const sublist=element('ul');
      for(const entry of enumeration.items)appendFundingListItem(sublist,entry);
      item.append(sublist);
      list.append(item);
      return;
    }
    const subs=splitFundingSubClauses(label[2]);
    if(subs.length>1){
      item.append(element('strong',label[1]+':'));
      const sublist=element('ul');
      for(const sub of subs)appendFundingListItem(sublist,sub);
      item.append(sublist);
      list.append(item);
      return;
    }
  }
  appendFundingText(item,value);
  list.append(item);
}

function renderFundingTrackList(target,values) {
  const list=element('ul',null,'m3-funding-conditions');
  for(const value of values){
    for(const part of fundingConditionParts(value)){
      const enumeration=enumeratedFundingItems(part);
      if(enumeration){
        const item=element('li');
        if(enumeration.prefix)appendFundingText(item,enumeration.prefix);
        const sublist=element('ul');
        for(const entry of enumeration.items)appendFundingListItem(sublist,entry);
        item.append(sublist);list.append(item);
        continue;
      }
      const label=/^([^:]{2,80}):\s*(.+)$/.exec(part);
      if(label){
        appendFundingListItem(list,part);
        continue;
      }
      const subs=splitFundingSubClauses(part);
      if(subs.length>1){
        for(const sub of subs)appendFundingListItem(list,sub);
      }else appendFundingListItem(list,part);
    }
  }
  if(list.children.length)target.append(list);
  return list;
}

export function renderFundingConditions(target,values) {
  const tracks=fundingTracks(values);
  if(!tracks.length)return null;
  if(tracks.length===1)return renderFundingTrackList(target,tracks[0]);
  const container=element('div',null,'m3-funding-tracks');
  for(const [index,track]of tracks.entries()){
    const block=element('section',null,'m3-funding-track');
    block.append(element('strong','Option '+(index+1)));
    renderFundingTrackList(block,track);
    container.append(block);
  }
  target.append(container);
  return container;
}

export function fundingPreviewText(value,maxLength=220) {
  const tracks=fundingTracks(value);
  if(!tracks.length)return '';
  const flattened=tracks.map((track,idx)=>{
    const parts=track.flatMap(fundingConditionParts).flatMap(part=>{
      const enumeration=enumeratedFundingItems(part);
      if(enumeration)return [enumeration.prefix,enumeration.items.join('; ')].filter(Boolean);
      return splitFundingSubClauses(part);
    });
    const joined=parts.join(' · ');
    return tracks.length>1?'Option '+(idx+1)+': '+joined:joined;
  }).filter(Boolean).join(' | ');
  if(!flattened||flattened.length<=maxLength)return flattened;
  const trimmed=flattened.slice(0,Math.max(20,maxLength-1)).replace(/\s+\S*$/,'').trim();
  return (trimmed||flattened.slice(0,maxLength-1).trim())+'…';
}

function hasStructuredFundingDetail(value,maxLength=220) {
  const tracks=fundingTracks(value);
  if(!tracks.length)return false;
  if(tracks.length>1)return true;
  const parts=tracks[0].flatMap(fundingConditionParts);
  if(parts.length>1)return true;
  if(parts[0]&&splitFundingSubClauses(parts[0]).length>1)return true;
  return cleanFundingText(value).length>maxLength;
}

export function renderBudgetReview(target,message){
 target.replaceChildren(element('h3','Confirm your study budget'),element('p',programmeName(message.programme.data)+' · '+message.programme.data.campus+' · '+message.studentCategory+(message.studyMode?' · '+message.studyMode.replaceAll('_',' '):'')));
 if(message.changeNotice)target.append(element('p',message.changeNotice));
 const list=element('dl',null,'m3-money-list');for(const f of message.fields)list.append(element('dt',f.label),element('dd',f.key==='planningMonths'?f.value+' months':money(f.value)));target.append(list,element('p','These are your planning assumptions. Scholarship and loan amounts are hypothetical; eligibility and payable university charges are not confirmed. No calculation runs until you confirm.'));
 if(message.programme.academicOffering.qualificationLevel==='postgraduate')target.append(element('p','Postgraduate total-budget planning only. Annual, milestone, extension and thesis/examination charges are not established. Your duration assumption does not confirm candidature or a university payment schedule.'));
}
export function renderBudgetSources(target,data){
 const details=detail('Sources and planning limitations',target);details.open=true;renderSources(details,data.reference.sources);for(const note of [...data.limitations,...data.reference.limitations])details.append(element('p',note));
}
export function renderBudgetDashboard(target,message,onEdit){
 const d=message.data,t=d.totals,box=element('section',null,'m3-budget-dashboard');
 box.append(element('h3','My study budget'),element('p',programmeName({name:d.programme.label.split(' · ')[0]})+' · '+d.programme.campus+' · '+d.programme.studentCategory+(d.programme.feeStudyVariant&&d.programme.feeStudyVariant!=='unspecified'?' · '+d.programme.feeStudyVariant.replaceAll('_',' '):''),'m3-budget-identity'));
 if(d.financialStructure)box.append(element('p',d.financialStructure.planningPath==='research_total_budget'?'Research-degree total-budget planning':'Postgraduate programme total-budget planning'));
 const overview=element('div',null,'m3-budget-overview'),hero=element('div',null,'m3-budget-hero');
 hero.append(element('p','Estimated net study cost'),element('strong',money(t.netPlanningCost),'m3-budget-amount'),element('p','Available funding: '+money(t.availableFunding)));
 const bar=element('progress');bar.max=100;bar.value=d.coverage.barPercent;bar.setAttribute('aria-label','Available funding coverage, visual bar capped at 100 percent');bar.setAttribute('aria-valuetext',d.coverage.percentage===null?'Not applicable: no net study cost':d.coverage.percentage+' percent funded');hero.append(bar,element('p',d.coverage.status==='zero_cost'?'No net study cost; percentage coverage is not applicable.':d.coverage.percentage+'% funded'));
 const balance=t.fundingShortfall!=='0.00'?['Funding shortfall',t.fundingShortfall]:t.fundingSurplus!=='0.00'?['Funding surplus',t.fundingSurplus]:['Exactly funded','0.00'],status=element('div',null,'m3-budget-status');status.append(element('p',d.assumptions.planningMonths+' months · your planning duration'),element('h4',balance[0]),element('strong',money(balance[1]),t.fundingShortfall!=='0.00'?'m3-budget-shortfall':'m3-budget-balance'));overview.append(hero,status);box.append(overview);
 const basics=element('dl',null,'m3-money-list');for(const [label,key]of [['Indicative programme fees','indicativeProgrammeFee'],['Living expenses','livingExpenses']])basics.append(element('dt',label),element('dd',money(t[key])));box.append(basics);
 box.append(element('p','Academic planning, not an official UTAR quotation. Expenses and funding are assumptions; unverified charges, taxes and deposits are not calculated.','m3-budget-notice'));
 if(d.reference.taxNote)box.append(element('p',d.reference.taxNote));if(d.reference.variationPercent!==null)box.append(element('p','Published fee variation: '+d.reference.variationPercent+'%. Confirm your intake and payable charges.'));
 if(d.financialStructure)box.append(element('p','Annual, milestone, extension and thesis/examination charges are unknown. This is not a payment schedule; planning months affect living expenses only.'));
 const full=detail('Full cost and funding breakdown',box),breakdown=element('dl',null,'m3-money-list');for(const [label,key]of [['Gross study cost','grossPlanningCost'],['User-defined additional expenses','additionalExpenses'],['Hypothetical scholarship reduction','hypotheticalScholarship'],['Estimated net study cost','netPlanningCost'],['Personal budget','personalBudget'],['Hypothetical loan funding','hypotheticalLoan'],['Available funding','availableFunding']])breakdown.append(element('dt',label),element('dd',money(t[key])));full.append(breakdown,element('p','A hypothetical scholarship reduces cost. A hypothetical loan adds funding and does not reduce cost. Neither is an approved award or loan.'));
 const adjust=detail('Adjust my plan',box),form=element('form'),inputs={},error=element('p',null,'m3-config-error');error.setAttribute('role','alert');
 const extras=element('details',null,'m3-details');extras.append(element('summary','Additional funding and expenses'));
 for(const key of ['personalBudget','monthlyLivingExpenses','planningMonths','additionalExpenses','hypotheticalScholarship','hypotheticalLoan']){const f=message.fields.find(f=>f.key===key),field=element('div',null,'m3-budget-field'),label=element('label',f.label),input=element('input');input.id='m3-budget-'+message.budgetId+'-'+message.revision+'-'+f.key;label.htmlFor=input.id;input.name=f.key;input.type=f.key==='planningMonths'?'number':'text';input.inputMode=f.key==='planningMonths'?'numeric':'decimal';input.value=String(f.value);input.required=true;input.maxLength=24;if(f.key==='planningMonths'){input.min='1';input.max='240';input.step='1';}input.addEventListener('invalid',()=>{input.setAttribute('aria-invalid','true');error.textContent='Check '+f.label.toLowerCase()+'. Enter a valid value before reviewing.';});input.addEventListener('input',()=>{input.removeAttribute('aria-invalid');error.textContent='';});inputs[f.key]=input;field.append(label,input);(['additionalExpenses','hypotheticalScholarship','hypotheticalLoan'].includes(f.key)?extras:form).append(field);}
 form.append(extras,error);const submit=element('button','Review changes','m3-button');submit.type='submit';form.append(submit);form.addEventListener('submit',e=>{e.preventDefault();if(form.reportValidity())onEdit(Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value])));});adjust.append(form,element('p','Review and confirm changes before recalculation. Your personal plan is cleared on reload.'));
 const assumptions=detail('Planning assumptions',box),list=element('dl',null,'m3-money-list');for(const f of message.fields)list.append(element('dt',f.label),element('dd',f.key==='planningMonths'?f.value+' months':money(f.value)));assumptions.append(list);
 if(d.financialStructure)assumptions.append(element('p',d.financialStructure.route),element('p',d.financialStructure.durationStatement||'Candidature duration unavailable.'),element('p','Your planning duration does not confirm candidature or extension fees.'));
 const source=detail('Sources and limitations',box);renderSources(source,d.reference.sources);for(const note of new Set([...d.limitations,...d.reference.limitations]))source.append(element('p',note));target.replaceChildren(box);
}
export function message(target, title, text, state = 'available') {
  target.hidden = false;
  target.dataset.state = state;
  target.replaceChildren(element('strong', title), element('p', text));
}
export function detail(title, parent) {
  const box = element('details', null, 'm3-details');
  box.append(element('summary', title));
  parent.append(box);
  return box;
}
export function renderSources(target, sources = []) {
  const unique = deduplicateSources([{ data: { title: '' }, sources }]);
  for (const source of unique) {
    const row = element('div', null, 'm3-source-row');
    const url = safeSourceUrl(source.url);
    if (url) {
      const link = element('a', source.title || source.sourceId || 'Supporting source');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.append(link);
    } else row.append(element('span', 'Source URL unavailable'));

    if (source.collectedAt && Number.isFinite(Date.parse(source.collectedAt))) row.append(element('p', 'Captured: ' + new Date(source.collectedAt).toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })));
    const claims=(source.supportedClaims||[]).filter(c=>c&&c!=='Supporting information');if (claims.length) row.append(element('p', 'Supports: ' + claims.join('; ')));
    const dates = detail('Capture dates and verification details', row);
    for (const [label, value] of [['Last checked', source.checkedAt], ['Collected', source.collectedAt], ['Independent factual review', source.reviewedAt]]) {
      const parsed = value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' }) : 'Unavailable';
      dates.append(element('p', label + ': ' + parsed));
    }
    row.append(element('p', 'Applicable scope: ' + (typeof source.effectivePeriod === 'string' ? source.effectivePeriod : 'Unconfirmed')));
    target.append(row);
  }
  if (!sources.length) target.append(element('p', 'Supporting source and verification date unavailable.'));
}
export function renderMetadata(target, response) {
  if (response.status === 'unavailable') { target.append(element('p', 'No approved applicable information or verified public source is available for this answer.')); return; }
  if (response.records) {
    target.append(element('p', response.classification === 'academic_reference_information' ? 'Retained official sources supporting the displayed claims.' : response.classification === 'engineering_test_fixture' ? 'Fictional engineering fixtures · no actual publication' : 'Published official informational records'));
    renderSources(target, response.sourceRecords || deduplicateSources(response.records));
    if (response.notice) target.append(element('p', response.notice)); return;
  }
  target.append(element('p', 'Classification: ' + response.classification + (response.modelVersion ? ' · Model: ' + response.modelVersion : '') + ' · Official publication: unconfirmed'));
  for (const text of response.limitations ?? []) target.append(element('p', text));
  renderSources(target, response.referenceSources ?? response.information?.evidence ?? []);
}
export function renderOfficial(target, result, resource = 'programme-information', programme = null, displayLimit = 4, onPresented = null) {
  const labels = {
    'programme-information': 'Programme fee information', scholarships: 'Scholarship information', 'financial-assistance': 'Financial assistance',
    'information/programmes': 'Programme information', 'information/programme-fees': 'Indicative programme fees', 'information/fee-groups': 'Grouped international fee information', 'information/scholarships': 'Scholarship information', 'information/financial-assistance': 'Financial assistance', 'information/curriculum-summaries':'Curriculum reference'
  };
  const label = labels[resource];
  if (!label) throw new Error('Unsupported official information resource.');
  if (result.classification === 'academic_reference_information' && result.status === 'available') return renderAcademicReference(target, result, resource, programme, displayLimit, onPresented);
  if (result.status === 'unavailable') {
    if (result.mode === 'academic_reference') { message(target, result.unavailability?.title || label + ' is unavailable for this scope', result.unavailability?.message || 'Retained source evidence does not establish this requested programme/intake information. No approved quotation or synthetic substitute is supplied.', 'unavailable'); target.append(element('p','Academic reference · no fee or synthetic substitute supplied.')); return; }
    message(target, label + ' is currently unavailable', 'Approved applicable information has not been supplied. Confirm the relevant conditions with UTAR. No synthetic information has been substituted.', 'unavailable');
    return;
  }
  if (resource.startsWith('information/')) {
    if (!['published_official_information', 'engineering_test_fixture', 'academic_reference_information'].includes(result.classification) || result.schemaVersion !== 1 || !Array.isArray(result.records)) throw new Error('Published information cannot be displayed.');
    message(target, label, result.classification === 'academic_reference_information' ? 'Academic reference based on retained official source information. Not independently human approved or an official UTAR quotation. Exact intake fees and availability require confirmation.' : result.classification === 'engineering_test_fixture' ? 'ENGINEERING FIXTURE DEMONSTRATION · Fictional records, not UTAR financial information.' : 'Published reference information. Confirm the applicable intake and conditions with UTAR.');
    if (result.classification === 'academic_reference_information' && ['information/scholarships', 'information/financial-assistance'].includes(resource)) target.append(element('p', 'General scheme information only. Your programme/category has not been matched for eligibility. Closed, expired and conflicting entries are not confirmed open opportunities.'));
    if (!result.records.length) target.append(element('p', 'No published records match this search.'));
    const seen = new Set();
    const paginate = result.classification === 'academic_reference_information' && ['information/scholarships', 'information/financial-assistance'].includes(resource);
    for (const record of (paginate ? result.records.slice(0, displayLimit) : result.records)) {
      const identity = record.id + ':' + record.versionId;
      if (seen.has(identity)) continue; seen.add(identity);
      const p = record.data, card = element('section', null, 'm3-information-card'); target.append(card);
      if (record.availabilityCategory) card.append(element('p', 'Application status: ' + record.availabilityCategory.replaceAll('_', ' ')));
      if (result.classification === 'academic_reference_information' && record.availabilityCategory && ['expired', 'confirmed_closed', 'historical_reference', 'conflicting'].includes(record.availabilityCategory)) card.append(element('strong', 'Not confirmed currently open. Do not treat this entry as an available application.'));
      card.append(element('strong', p.title));
      if (record.kind === 'indicative_fee' && programme?.kind === 'programme' && programme.classification === result.classification && programme.scope.programmeId === record.scope.programmeId && programme.scope.studentCategory === record.scope.studentCategory) {
        card.append(element('p', programme.data.name + ' · ' + programme.data.campus));
        if (programme.data.duration && programme.data.studyVariants?.some(v => v.id === record.scope.studyVariant)) card.append(element('p', 'Programme duration: ' + programme.data.duration));
      }
      const scopes = result.records.filter(r => r.id === record.id && r.versionId === record.versionId).map(r => r.scope);
      card.append(element('p', 'Student category: ' + [...new Set(scopes.map(s => s.studentCategory || 'Not established'))].join(' / ')));
      if (['full_time', 'part_time'].includes(record.scope.studyVariant)) card.append(element('p', 'Study mode: ' + record.scope.studyVariant.replaceAll('_', ' ')));
      card.append(element('p', 'Intake applicability: ' + (record.scope.intakeStatus === 'confirmed' ? record.scope.intakeId : record.scope.intakeStatus === 'unknown' ? 'Unconfirmed — do not use as a cohort quotation' : 'Not applicable to this informational record')));
      if (record.kind === 'programme') {
        for (const [label, key] of [['Programme', 'name'], ['Campus', 'campus'], ['Faculty', 'faculty'], ['Duration', 'duration'], ['Credits', 'credits'], ['MQA reference', 'mqaReference']]) card.append(element('p', label + ': ' + (p[key] ?? 'Unconfirmed')));
        if (p.aliases?.length) card.append(element('p', 'Historical names / aliases: ' + p.aliases.join('; ')));
      } else if (record.kind === 'indicative_fee') {
        card.append(element('strong', money(p.amount), 'm3-official-amount'), element('p', 'Indicative programme total, not a guaranteed quotation. Variation: ' + (p.variationPercent === null ? 'Unconfirmed' : p.variationPercent + '%')), element('p', 'Tax: ' + (p.taxNote ?? 'Unconfirmed')));
      } else if (record.kind === 'fee_group') {
        for (const [label, key] of [['Tuition range', 'tuition'], ['Other fees', 'otherFees'], ['Published total range', 'totalFees']]) card.append(element('p', label + ': ' + money(p[key].minimum) + ' – ' + money(p[key].maximum)));
        card.append(element('p', 'Shared group only. Endpoints and midpoints are not individual programme prices. Components are not automatically summed.'), element('p', 'Tax: ' + (p.taxNote ?? 'Unconfirmed')));
      } else if (record.kind === 'scholarship_information') {
        const benefitPreview=fundingPreviewText(p.benefit,220);
        card.append(element('p', 'Benefit / coverage: ' + (benefitPreview || 'Unconfirmed — not zero')), element('p', 'Availability: ' + (cleanFundingText(p.availability) || 'Confirm with the sponsor')));
        const conditions = detail('Criteria, deadlines and restrictions', card);
        if (hasStructuredFundingDetail(p.benefit, 220)) {
          conditions.append(element('strong', 'Benefit and coverage', 'm3-funding-section-title'));
          renderFundingConditions(conditions, p.benefit);
        }
        for (const [label, key] of [['Sponsor', 'sponsor'], ['Duration', 'durationNote'], ['Renewal', 'renewal'], ['Application / deadline', 'deadline'], ['Stacking restrictions', 'stacking']]) conditions.append(element('p', label + ': ' + (cleanFundingText(p[key]) || 'Unconfirmed — not zero')));
        if (p.conditions?.length) {
          conditions.append(element('strong', 'Eligibility and conditions', 'm3-funding-section-title'));
          renderFundingConditions(conditions, p.conditions);
        }
        conditions.append(element('p', 'Informational conditions only. No eligibility decision or monetary reduction has been calculated.'));
      } else if (record.kind === 'financial_assistance') {
        card.append(element('p', p.routeType.replaceAll('_', ' ')), element('p', fundingPreviewText(p.description, 220) || 'Provider-specific conditions require confirmation.'));
        if (p.conditions?.length) renderFundingConditions(card, p.conditions);
        card.append(element('p', ['loan', 'savings_withdrawal'].includes(p.routeType) ? 'Financing does not reduce educational liability.' : 'Any award or amount requires the provider’s decision.'));
      }
      if (record.sources[0]) {
        const url = safeSourceUrl(record.sources[0].url); if (url) { const link = element('a', 'View supporting source'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; card.append(link); }
      }
      const transparency = detail('Applicability, limitations and verification', card);
      for (const scope of scopes) transparency.append(element('p', 'Programme: ' + scope.programmeId + ' · Category: ' + scope.studentCategory + ' · Study variant: ' + scope.studyVariant + ' · Intake: ' + scope.intakeStatus + (scope.intakeId ? ' · ' + scope.intakeId : '')));
      for (const limitation of record.limitations) transparency.append(element('p', limitation));
      transparency.append(element('p', (record.classification === 'engineering_test_fixture' ? 'Fixture publication state' : 'Publication state') + ': ' + record.publication.status + ' · Version ' + record.versionId));
      renderSources(transparency, record.sources);
    }
    if (paginate && result.records.length > displayLimit) { const more = element('button', 'Show more schemes (' + (result.records.length - displayLimit) + ' remaining)', 'm3-outline-button'); more.type = 'button'; more.addEventListener('click', () => renderOfficial(target, result, resource, programme, displayLimit + 8)); target.append(more); }
    return;
  }
  if (result.classification !== 'published_official_observation' || !result.information) throw new Error('Published information cannot be displayed.');
  // Only the current programme observation contract defines a published payload.
  // Do not infer scholarship or funding schemas from a programme amount.
  if (resource !== 'programme-information' || result.information.kind !== 'indicative_programme_fee') {
    message(target, label, 'The current frontend does not support this published resource schema. Confirm the details with UTAR.', 'unavailable');
    return;
  }
  message(target, 'Published programme information', 'Published indicative information. Check applicability and limitations before using it.');
  target.append(element('p', money(result.information.amount)));
  for (const limitation of result.information.limitations ?? []) target.append(element('p', limitation));
  renderSources(target, result.information.evidence);
}

export function renderEstimate(target, data) {
  const totals = data.totals;
  const award = data.scholarships;
  message(target, award ? 'Your integrated academic estimate' : 'Your academic fee estimate', 'Synthetic simulation · Planning estimate, subject to model assumptions.');
  target.append(element('p', 'Scenario options — period charges: ' + (data.scenarioOptions.includePeriodCharges ? 'included' : 'excluded') + '; deposit: ' + (data.scenarioOptions.includeDeposit ? 'included' : 'excluded') + '; synthetic tax: ' + (data.scenarioOptions.includeTax ? 'included' : 'excluded')));
  const rows = [
    ['Tuition', totals.tuition], ['Other mandatory charges', totals.mandatoryOther],
    ['Transfer processing', totals.processing], ['Synthetic tax', totals.tax],
    ['Gross educational liability', totals.educationalLiability]
  ];
  if (award) rows.push(['Permitted scholarship reduction', award.discount], ['Remaining educational liability', award.educationalLiability]);
  rows.push(['Refundable deposit', totals.refundableDeposit], ['Total cash required', award ? award.cashRequired : totals.cashRequired]);
  const list = element('dl', null, 'm3-money-list');
  for (const [label, value] of rows) list.append(element('dt', label), element('dd', money(value)));
  target.append(list);
  if (award && award.status !== 'estimated') target.append(element('p', 'The benefit is unresolved (' + (award.reason || award.status).replaceAll('_', ' ') + '). A missing benefit is not a zero-value award.'));
  target.append(element('p', 'Refundable deposits are separate from educational liability. Cash required already includes the deposit.'));
  const lines = detail('Itemized fees and adjustments', target);
  const wrap = element('div', null, 'm3-table-wrap');
  const table = element('table');
  const caption = element('caption', 'Backend-calculated charges in MYR');
  const head = element('tr');
  for (const title of ['Trimester', 'Course / charge', 'Basis / credits', 'Amount']) {
    const cell = element('th', title); cell.scope = 'col'; head.append(cell);
  }
  const thead = element('thead'); thead.append(head);
  const tbody = element('tbody');
  for (const line of data.lines) {
    const row = element('tr');
    for (const text of [line.term ?? 'Unspecified', [line.courseCode, line.courseName || line.feeCode.replaceAll('_', ' ')].filter(Boolean).join(' · '),
    line.chargeableCredits === undefined ? line.frequency || line.category : line.chargeableCredits + ' credits · ' + line.basis, money(line.amount)]) row.append(element('td', text));
    tbody.append(row);
  }
  table.append(caption, thead, tbody); wrap.append(table); lines.append(wrap);
  for (const adjustment of data.adjustments ?? []) lines.append(element('p', adjustment.type === 'transfer'
    ? adjustment.courseCode + ': ' + adjustment.credits + ' hypothetical transfer credits; tuition reduction ' + money(adjustment.tuitionReduction)
    : adjustment.exemptCourseCode + ' replaced by ' + adjustment.replacementCourseCode + '; exemption discount ' + money(adjustment.exemptionDiscount)));
  if (award) {
    const awards = detail('Applied awards, comparisons and coverage', target);
    for (const item of award.awards ?? []) awards.append(element('p', item.awardId + ' · ' + item.coverage + ' · ' + item.durationTerms + ' modelled term(s) · ' + money(item.discount)));
    for (const item of award.comparisons ?? []) awards.append(element('p', item.awardId + ': ' + item.status.replaceAll('_', ' ') + ' · ' + money(item.discount)));
  }
  const assumptions = detail('Assumptions, model and supporting references', target);
  assumptions.append(element('p', 'Modelled unassigned credits: ' + data.credits.unassigned + '. Official cohort plan is unverified.'));
  for (const text of Object.values(data.assumptions ?? {})) assumptions.append(element('p', text));
  renderMetadata(assumptions, data);
}

// Chat-only presentation; all totals and reductions come directly from the API.
// The full shared renderer remains available inside the calculation disclosure.

export function financialIdentityLabel(data) {
  const i=data.financialIdentity;
  if(!i)return 'Legacy academic simulation · '+data.studentCategory+' · '+data.scope+' · '+data.modelVersion;
  return i.programmeName+' · '+i.campus+(i.variantId?' · '+i.variantId:'')+' · '+i.studentCategory+' · '+({programme:'Full programme',trimester:'Trimester '+i.term,courses:'Selected courses'}[i.scope]||i.scope)+' · '+i.modelVersion;
}
export function renderFinancialComparison(target,data,onSelect=null) {
  const box=element('section',null,'m3-financial-planning');
  box.append(element('h3','Compare your scholarship options'),element('p',financialIdentityLabel(data)),element('p','Academic simulation · Fictional awards, not genuine offers.'),element('strong','Educational liability before scholarship: '+money(data.totals.educationalLiability)));
  let unmet;
  for(const row of data.scholarships?.comparisonScenarios||[]){
    if(row.eligibilityStatus==='not_satisfied'&&!unmet)unmet=detail('Awards with unmet synthetic criteria',box);
    const parent=row.eligibilityStatus==='not_satisfied'?unmet:box,card=element('section',null,'m3-decision-card');
    const eligibility=row.selectionType==='baseline'?'No award applied':row.eligibilityStatus==='satisfied'?'Eligible under synthetic criteria':row.eligibilityStatus==='not_satisfied'?'Not eligible under synthetic criteria':'Insufficient information';
    card.append(element('h4',row.name),element('p',eligibility),element('p',row.selectionType==='authorized_combination'?'Explicitly authorized fictional combination':row.selectionType==='single'?'Individual award scenario':'Gross baseline'));
    const list=element('dl',null,'m3-money-list');
    for(const [label,value] of [['Scholarship reduction',row.discount],['Net educational liability',row.educationalLiability],['Refundable deposit',row.refundableDeposit],['Total cash required',row.cashRequired]])list.append(element('dt',label),element('dd',money(value)));
    card.append(list);
    if(row.status!=='estimated')card.append(element('p',row.reason==='benefit_not_calculable'?'Benefit not yet calculable; net costs remain unknown.':'Eligibility is not established; this is not an available deduction.'));
    const rules=detail('Criteria, coverage, duration and caps',card);
    for(const award of row.conditions){rules.append(element('strong',award.name));renderRules(rules,award.groups);for(const tier of award.tiers){rules.append(element('p','Conditional tier: '+tier.id));renderRules(rules,tier.groups);}for(const b of award.benefits)rules.append(element('p',benefitText(b)));rules.append(element('p','Stacking: '+award.stacking.replaceAll('_',' ')));}
    if(onSelect){const use=element('button','Calculate with '+row.name,'m3-outline-button');use.type='button';use.addEventListener('click',()=>onSelect(row.scenarioId));card.append(use);}
    parent.append(card);
  }
  box.append(element('p','Automatic selection chooses the best calculable single award. It is not a claim of globally optimal award stacking.'));target.append(box);
}

export function renderChatEstimate(target, data) {
  const totals = data.totals;
  const award = data.scholarships;

  const hasAwardResult = Boolean(award);
  const awardResolved = award?.status === 'estimated';
  const awardUnresolved = hasAwardResult && !awardResolved;

  const liability = awardResolved
    ? award.educationalLiability
    : totals.educationalLiability;

  const cashRequired = awardResolved
    ? award.cashRequired
    : totals.cashRequired;

  const summary = element(
    'div',
    null,
    'm3-chat-financial-summary'
  );
  const i=data.financialIdentity;summary.append(element('p',i?programmeName({name:i.programmeName})+' · '+i.campus+' · '+i.studentCategory+(i.variantId&&i.variantId!=='conventional'?' · '+i.variantId:'')+' · '+({programme:'Full programme',trimester:'Trimester '+i.term,courses:'Selected courses'}[i.scope]||i.scope):financialIdentityLabel(data),'m3-chat-disclaimer'));

  // Financial classification
  summary.append(
    element(
      'p',
      'Academic simulation · Not an official UTAR quotation',
      'm3-chat-disclaimer'
    )
  );

  // Main financial amount
  const amountLabel = awardResolved
    ? 'Estimated remaining educational liability'
    : awardUnresolved
      ? 'Estimated liability before scholarship'
      : 'Estimated educational liability';

  summary.append(
    element('p', amountLabel, 'm3-chat-amount-label'),
    element('strong', money(liability), 'm3-chat-amount')
  );

  // Financial breakdown
  const rows = element('dl', null, 'm3-money-list');

  function addRow(label, amount, className) {
    rows.append(
      element('dt', label),
      element('dd', money(amount), className)
    );
  }

  addRow('Tuition fees', totals.tuition);
  addRow('Other mandatory charges', totals.mandatoryOther);

  if (totals.processing !== '0.00') {
    addRow('Transfer processing', totals.processing);
  }

  if (data.scenarioOptions?.includeTax) {
    addRow('Synthetic tax', totals.tax);
  }

  if (awardResolved) {
    addRow(
      'Before scholarship',
      totals.educationalLiability
    );

    addRow(
      'Scholarship reduction',
      award.discount,
      'm3-chat-savings'
    );

    addRow(
      'Remaining educational liability',
      award.educationalLiability
    );
  }

  addRow('Refundable deposit', totals.refundableDeposit);

  summary.append(rows);
  if(data.studentCategory==='international')summary.append(element('p','Synthetic tax is '+(data.scenarioOptions?.includeTax?'included':'excluded')+' in this scenario.','m3-chat-disclaimer'));

  // Prominent cash requirement
  const cashBox = element(
    'div',
    null,
    'm3-chat-cash-box'
  );

  cashBox.append(
    element(
      'p',
      awardUnresolved
        ? 'Cash required before scholarship'
        : 'Total cash required'
    ),
    element('strong', money(cashRequired))
  );

  summary.append(cashBox);

  // Explain unresolved scholarship benefits
  if (awardUnresolved) {
    const notice = element(
      'div',
      null,
      'm3-chat-financial-notice'
    );

    const reasons = {
      stacking_not_authorized:
        'The selected scholarship combination is not permitted.',

      no_calculable_benefit:
        'A scholarship reduction could not be calculated for the current facts, award selection and study period.'
    };

    notice.append(
      element(
        'strong',
        'Scholarship reduction not yet determined'
      ),
      element(
        'p',
        reasons[award.reason] ||
        'The available information does not establish a calculable scholarship reduction.'
      ),
      element(
        'p',
        'Your gross estimate is still available. Your final cost after scholarship remains unknown.'
      )
    );

    summary.append(notice);
  }

  summary.append(
    element(
      'p',
      'Refundable deposits are separate from educational liability and are included in the displayed cash requirement.',
      'm3-chat-disclaimer'
    )
  );

  target.append(summary);

  // Preserve the existing detailed calculation
  const complete = detail(
    'Itemized calculation, awards and references',
    target
  );

  const content = element('div');
  complete.append(content);
  complete.append(element('p',financialIdentityLabel(data)));

  renderEstimate(content, data);
}


const fieldNames = { studentCategory: 'Student category', programmeId: 'Programme', intakeId: 'Synthetic cohort', admitted: 'Hypothetical admission', applicationDate: 'Application date', qualification: 'Qualification', gradeACount: 'Grade A count', cgpa: 'CGPA' };
export function renderRules(target, groups) {
  for (const [i, group] of (groups ?? []).entries()) {
    const list = element('ul');
    target.append(element('p', 'Alternative ' + (i + 1) + ' — all listed conditions'));
    for (const rule of group.conditions ?? group) {
      let value = rule.value;
      if (value === 'utar-ise-kampar') value = 'Information Systems Engineering, Kampar';
      if (value === 'simulation-cohort') value = 'Synthetic cohort';
      list.append(element('li', (fieldNames[rule.field] || rule.field) + ' ' + ({ eq: 'equals', gte: 'on or above', lte: 'on or below', gt: 'above', lt: 'below', in: 'among' }[rule.op] || rule.op) + ' ' + value + (rule.status ? ' — ' + rule.status.replaceAll('_', ' ') : '')));
    }
    target.append(list);
  }
}
export function renderMatches(target, response, catalogue) {
  message(target, 'Preliminary fictional award matches', 'UTAR or the sponsor makes the final decision on genuine awards. These results use fictional academic fixtures.');
  const labels = { satisfied: 'Preliminary criteria satisfied', insufficient_information: 'More information required', not_satisfied: 'Criteria not satisfied' };
  const order = { satisfied: 0, insufficient_information: 1, not_satisfied: 2 };
  const sorted = [...response.matches].sort((a, b) => order[a.status] - order[b.status]);
  if (sorted.length && sorted.every(m => m.status === 'not_satisfied')) target.append(element('p', 'No fictional award meets the supplied criteria. Review the specific unmet conditions below or update your scenario details. This is not a decision about genuine scholarships.'));
  let other = null;
  for (const match of sorted) {
    if (match.status === 'not_satisfied' && !other) other = detail('Other awards and unmet conditions', target);
    const box = detail(match.name + ' — ' + (labels[match.status] || 'Eligibility undetermined'), match.status === 'not_satisfied' ? other : target);
    box.open = match.status !== 'not_satisfied';
    const relevant = [...match.general.groups, ...match.tiers.flatMap(t => t.groups)].filter(g => g.conditions.every(c => c.status !== 'not_satisfied'));
    const missing = [...new Set(relevant.flatMap(g => g.conditions.filter(c => c.status === 'insufficient_information').map(c => fieldNames[c.field] || c.field)))];
    if (match.status === 'insufficient_information') box.append(element('p', missing.length ? 'Still needed: ' + missing.join(', ') + '.' : 'Eligibility cannot yet be determined from the available details.'));
    if (match.status === 'not_satisfied') {
      const failedGroups = match.general.status === 'not_satisfied' ? match.general.groups : match.tiers.flatMap(t => t.groups);
      const failed = [...new Set(failedGroups.flatMap(g => g.conditions.filter(c => c.status === 'not_satisfied').map(c => fieldNames[c.field] || c.field)))];
      box.append(element('p', 'A specific condition is unmet: ' + failed.join(', ') + '. Unknown facts are not failed conditions.'));
    }
    const rules = detail('Evaluated conditions and coverage', box);
    rules.append(element('p', 'Selected tier: ' + (match.tierId || 'Unresolved')));
    renderRules(rules, match.general.groups);
    for (const tier of match.tiers) {
      const tierBox = detail('Tier ' + tier.tierId + ' — ' + tier.status.replaceAll('_', ' '), rules);
      renderRules(tierBox, tier.groups);
      const config = catalogue.find(item => item.id === match.awardId);
      const benefit = config?.benefits[tier.benefitId];
      if (benefit) tierBox.append(element('p', benefitText(benefit)));
    }
  }
  renderMetadata(detail('Sources and limitations', target), response);
}
export function benefitText(benefit) {
  if (benefit.valueStatus !== 'defined_simulation') return 'Advertised maximum only. A financial reduction cannot be determined.';
  return (benefit.kind === 'fixed' ? money(benefit.amount) : benefit.percent + '%') + ' · Coverage: ' + benefit.coverage +
    (benefit.feeCode ? ' (' + benefit.feeCode.replaceAll('_', ' ') + ')' : '') + ' · From term ' + benefit.startsInTerm +
    ' for ' + benefit.durationTerms + ' term(s)' + (benefit.cap ? ' · Per-term cap ' + money(benefit.cap) : '');
}

// Appended to renderers.js; uses its existing safe text/link helpers.
function renderAcademicReference(target, result, resource, programme, displayLimit = 4, onPresented) {
  if(result.selection==='comparison')return renderAcademicComparison(target,result,onPresented);
  if(resource==='information/curriculum-summaries')return renderCurriculumReference(target,result,onPresented);
  const funding = ['information/scholarships', 'information/financial-assistance'].includes(resource);
  const all = funding && result.selection !== 'named' ? selectFunding(result.records, { includePast: result.selection === 'past', onlyPast: result.selection === 'past' }) : result.records;
  const rows = all.slice(0, displayLimit); target.hidden = false; target.dataset.state = 'available'; target.replaceChildren();
  target.append(element('p', 'Academic reference · retained official sources', 'm3-simulation-label'));
  if (!rows.length) target.append(element('p', result.emptyMessage || (funding ? 'No currently open opportunity has been confirmed in this selection. You can ask about a named or past scheme.' : 'The available source does not establish a fee for this selection.')));
  if(rows.length&&result.fundingScope)target.append(element('p',result.fundingScope));
  for (const record of rows) {
    const p = record.data, card = element('section', null, 'm3-information-card'); target.append(card);
    if (record.kind === 'indicative_fee') {
      const identity = programme || result.presentationProgrammes?.find(r => r.scope.programmeId === record.scope.programmeId);
      const title=identity?programmeName(identity.data):p.title.replace(/ · .*$/, '');
      card.append(element('strong',title),element('p',[record.academicOffering?.campus||identity?.data.campus,record.scope.studentCategory,record.academicOffering?.deliveryVariant==='2u2i'?'2u2i':record.academicOffering?.deliveryVariant==='work_based_learning'?'work-based learning':null,['full_time','part_time'].includes(record.scope.studyVariant)?record.scope.studyVariant.replaceAll('_',' '):null].filter(Boolean).join(' · ')));
      card.append(element('strong',money(p.amount),'m3-official-amount'),element('p','Indicative programme fees · not an official quotation.'));
      card.append(element('p','Normal duration: '+referenceDuration(identity?.data.duration,record.scope.studyVariant)));
      card.append(element('p','Published fee period: '+referenceFeePeriod(record.feeApplicability?.feeEffectivePeriod)));
      if(record.scope.studyVariant==='unspecified')card.append(element('p','The fee source does not specify a full-time or part-time rate.'));
      card.append(element('p','Confirm your intake and exact payable fees with UTAR.'+(p.variationPercent!==null?' Published variation: '+Number(p.variationPercent)+'%.':'')));
      const qualification=detail('Full qualification details',card);qualification.append(element('p',identity?.data.name||record.academicOffering?.displayLabel||p.title),element('p','Published duration statement: '+(identity?.data.duration||'Unknown')),element('p','Qualification level: '+(record.academicOffering?.qualificationLevel||'Unknown')),element('p','Fee inclusions, deposit and tax decomposition: unconfirmed where not expressly stated.'));
      if (p.taxNote) card.append(element('p', p.taxNote));
    } else if (record.kind === 'programme') {
      card.append(element('strong', programmeName(p)), element('p', p.campus + ' campus'), element('p', p.duration || 'Duration is not specified in the available source.'));
    } else {
      card.append(element('strong', p.title), element('p', availabilityLabel(record.availabilityCategory)));
      if(record.fundingRelevance)card.append(element('p',fundingSummary(record.fundingRelevance)),element('p','Benefit type: '+record.fundingRelevance.financialBenefitType.replaceAll('_',' ')));
      if (record.referenceRelevanceNote) card.append(element('p', record.referenceRelevanceNote));
      if (p.routeType && !record.fundingRelevance) card.append(element('p', p.routeType === 'savings_withdrawal' ? 'Education savings withdrawal' : p.routeType === 'loan' ? 'Study loan' : p.routeType.replaceAll('_', ' ')));
      const benefitPreview=fundingPreviewText(p.benefit,220);
      const summaryBenefit=benefitPreview||((p.routeType==='loan'||p.routeType==='savings_withdrawal')?'Helps finance education; provider requirements apply.':'The available source does not specify the benefit.');
      card.append(element('p', summaryBenefit + (hasStructuredFundingDetail(p.benefit, 220) && benefitPreview.endsWith('…') ? ' Full benefit below.' : '')));
      if(!record.fundingRelevance&&p.conditions?.length)card.append(element('p','Programme, academic and provider requirements apply; expand requirements below.'));
      if (p.routeType === 'loan' || p.routeType === 'savings_withdrawal') card.append(element('p', 'Financing does not reduce your tuition liability.'));
      else if(!record.fundingRelevance)card.append(element('p', 'General criteria only; individual eligibility and an award are not determined.'));
      const conditions = detail(result.focus === 'benefits' ? 'Full benefit and conditions' : 'Requirements, benefit and application dates', card);
      if(record.fundingRelevance&&fundingSummary(record.fundingRelevance)!==record.fundingRelevance.note)conditions.append(element('p',record.fundingRelevance.note));
      if (hasStructuredFundingDetail(p.benefit, 220)) {
        conditions.append(element('strong', 'Benefits and coverage', 'm3-funding-section-title'));
        renderFundingConditions(conditions, p.benefit);
      }
      if (p.conditions?.length) {
        conditions.append(element('strong', 'Eligibility and conditions', 'm3-funding-section-title'));
        renderFundingConditions(conditions,p.conditions);
      } else conditions.append(element('p', 'Detailed eligibility conditions need confirmation from the provider.'));
      for (const [label, key] of [['Application dates', 'deadline'], ['Continuing requirements', 'renewal'], ['Combining awards', 'stacking'], ['Availability', 'availability']]) {
        const cleaned=cleanFundingText(p[key]);
        if (cleaned) {
          const row=element('p',null,'m3-funding-meta');
          row.append(element('strong',label+':'),element('span',' '+cleaned));
          conditions.append(row);
        }
      }
      if (['benefits','requirements','qualification'].includes(result.focus)) conditions.open = true;
    }
    const facts = detail('Source dates and important qualifications', card);
    renderSources(facts, deduplicateSources([record]));
    for (const limitation of record.limitations || []) facts.append(element('p', limitation));
    facts.append(element('p', 'Application publication and independent human approval are not asserted.'));
  }
  onPresented?.(result, rows.map(r => r.id + ':' + r.versionId));
  if (all.length > displayLimit) { const more = element('button', 'Show more (' + (all.length - displayLimit) + ' remaining)', 'm3-outline-button'); more.type = 'button'; more.addEventListener('click', () => renderAcademicReference(target, result, resource, programme, displayLimit + 4, onPresented)); target.append(more); }
}

export function renderAcademicComparison(target,result,onPresented){
 target.hidden=false;target.dataset.state='available';target.replaceChildren();
 target.append(element('h3','Programme fee comparison'),element('p','Academic reference · indicative programme totals, not personalized quotations.','m3-simulation-label'));
 const comparison=result.comparison,cells=comparison.cells,wrap=element('div',null,'m3-table-wrap m3-reference-comparison'),table=element('table');
 wrap.tabIndex=0;wrap.setAttribute('aria-label','Programme fee comparison; scroll for all columns');
 table.append(element('caption','Retained programme references and their applicability'));
 const head=element('thead'),headers=element('tr');for(const label of ['Programme and scope','Indicative fees','Duration and evidence']){const th=element('th',label);th.scope='col';headers.append(th);}head.append(headers);table.append(head);
 const body=element('tbody');
 for(const [index,c]of cells.entries()){
  const row=element('tr'),identity=element('td'),amount=element('td'),evidence=element('td');
  identity.append(element('strong',c.programme?programmeName(c.programme.data):'Unrecognized target '+(index+1)));
  if(c.programme){const o=c.programme.academicOffering;identity.append(element('p',[o.campus,o.deliveryVariant.replaceAll('_',' '),c.studentCategory,c.studyMode&&c.studyMode.replaceAll('_',' ')].filter(Boolean).join(' · ')));}
  amount.append(element('strong',c.fee?money(c.fee.data.amount):'Unavailable','m3-official-amount'));
  if(c.fee?.scope.studyVariant==='unspecified')amount.append(element('p','Fee study mode unconfirmed.'));
  if(c.programme?.data.duration)evidence.append(element('p',referenceDuration(c.programme.data.duration,c.studyMode)));
  if(c.fee){evidence.append(element('p','Fee period: '+referenceFeePeriod(c.fee.feeApplicability?.feeEffectivePeriod)));if(c.fee.data.taxNote)evidence.append(element('p',c.fee.data.taxNote));}
  else evidence.append(element('p',c.unavailability?.message||'No qualified reference is available for this target.'));
  if(c.programme){const full=detail('Full qualification and fee conditions',evidence);full.append(element('p',c.programme.data.name),element('p',c.programme.data.duration||'Duration unknown'));for(const note of c.fee?.limitations||[])full.append(element('p',note));}
  row.append(identity,amount,evidence);body.append(row);
 }
 table.append(body);wrap.append(table);target.append(wrap);
 const label=key=>{const c=cells.find(c=>c.key===key);return c?.programme?programmeName(c.programme.data)+' · '+c.programme.data.campus+' · '+c.programme.academicOffering.deliveryVariant.replaceAll('_',' '):'the selected reference';};
 if(comparison.lowest){const low=comparison.lowest;if(low.keys.length===1){target.append(element('p',label(low.keys[0])+' has the lowest retained indicative total in this comparison: '+money(low.amount)+'.'));
  const first=cells[0],diff=comparison.differences.find(d=>(d.first===first.key||d.second===first.key)&&d.lower===low.keys[0]);if(diff&&low.keys[0]!==first.key)target.append(element('p','Its retained total is '+money(diff.amount)+' lower than '+label(first.key)+'.'));
 }else target.append(element('p','The lowest retained indicative totals are equal for the marked scopes.'));}
 else if(cells.length===2&&comparison.differences.length===1)target.append(element('p','Difference between the available retained totals: '+money(comparison.differences[0].amount)+'.'));
 for(const note of comparison.limitations)target.append(element('p',note));
 const sources=detail('Sources and important conditions',target);renderSources(sources,deduplicateSources(result.records));
 onPresented?.(result,result.records.map(r=>r.id+':'+r.versionId));
}


export function renderCurriculumReference(target,result,onPresented){
 target.hidden=false;target.dataset.state='available';target.replaceChildren(element('h3',result.records.length>1?'Programme structure comparison':'Curriculum reference'),element('p','Academic reference · incomplete evidence, not an approved cohort-specific study plan.','m3-simulation-label'));
 for(const note of result.curriculumUnavailable||[])target.append(element('p',note?.message||'A requested curriculum is unavailable.'));
 for(const record of result.records){const p=record.data,card=element('section',null,'m3-information-card');card.append(element('strong',programmeName(p)),element('p',[p.campus,p.qualificationLevel,p.deliveryVariant?.replaceAll('_',' '),p.studyMode?.replaceAll('_',' ')].filter(Boolean).join(' · ')));
  card.append(element('p','Duration: '+referenceDuration(p.duration,p.studyMode)),element('p','Retained credit total: '+(p.credits===null?'Unknown':p.credits+' · mode/cohort applicability unconfirmed')),element('p','Programme route: '+(p.route||'Not established in this reference.')),element('p','Evidence status: '+curriculumEvidenceLabel(p.evidenceClassification)));
  if(p.industrialPlacementStatement)card.append(element('p','An industry period is described in the retained duration statement; detailed placement requirements remain unconfirmed.'));
  card.append(element('p','Course codes: unavailable · Trimester plan: unavailable · Prerequisites: unconfirmed.'));
  const availability=detail('Available evidence and missing curriculum details',card);availability.append(element('p',p.detailAvailability));
  const details=detail('Sources and curriculum limitations',card);details.append(element('p','Published duration statement: '+(p.duration||'Unknown')));renderSources(details,record.sources);for(const note of record.limitations)details.append(element('p',note));if(p.partialVersionCount)details.append(element('p',p.partialVersionCount+' partial version candidates are recorded in the evidence summary; their course rows are not loaded.'));for(const gap of p.missingEvidence)details.append(element('p',curriculumGapLabel(gap)));target.append(card);
 }
 onPresented?.(result,result.records.map(r=>r.id+':'+r.versionId));
}

export function curriculumEvidenceLabel(value){
 if(/conflict/i.test(value||''))return 'Conflicting evidence — no verified programme structure.';
 if(/substantial|incomplete|partial/i.test(value||''))return 'Partial evidence — incomplete programme structure.';
 if(/indicative|subject list/i.test(value||''))return 'Partial evidence — subject-list summary only; detailed course rows unavailable.';
 if(/not located|unavailable/i.test(value||''))return 'Unavailable — detailed curriculum not established.';
 return 'Unconfirmed — no verified intake-specific curriculum.';
}
function fundingSummary(relevance){
 if(relevance.status==='explicitly_incompatible'||relevance.status==='historical_closed'||relevance.status==='applicability_unconfirmed')return relevance.note;
 if(relevance.restrictions?.some(r=>r.kind==='preferred_programmes'))return 'Preferred programmes are not mandatory exclusions. The preference list does not confirm a match for this programme; individual eligibility and an award remain unconfirmed.';
 return 'Potential reference relevance; full programme and applicant requirements still need confirmation. Individual eligibility and an award are not determined.';
}
function curriculumGapLabel(value){return ({completeCourseCodes:'Complete course-code list: unavailable.',allIndividualCreditsVerified:'Individual course credits: unconfirmed.',exactTrimesterPlanVerified:'Exact trimester plan: unavailable.',coursePrerequisitesVerified:'Course prerequisites: unconfirmed.',corequisitesVerified:'Course co-requisites: unconfirmed.',curriculumIntakeApplicabilityVerified:'Curriculum applicability to the selected intake: unconfirmed.'})[value]||value;}
export function referenceHistoryHeading(result,resource){
 const label=resource==='information/curriculum-summaries'?'Curriculum':result.selection==='comparison'?'Fee comparison':resource==='information/scholarships'?'Scholarships':resource==='information/financial-assistance'?'Financial assistance':'Indicative fees';
 const records=result.selection==='comparison'?result.comparison.cells.flatMap(c=>c.programme?[c.programme]:[]):result.presentationProgrammes?.length?result.presentationProgrammes:result.records;
 const names=[...new Set(records.map(r=>{const p=r.data,o=r.academicOffering;return programmeName(p)+(o?' · '+o.campus+(o.deliveryVariant!=='conventional'?' · '+o.deliveryVariant.replaceAll('_',' '):''):'');}))];
 return (label+': '+(names.length?names.slice(0,4).join(' / '):'No established reference')).slice(0,390);
}

export function renderFinancialTimeline(target,data){
 const t=data.timeline,box=element('section',null,'m3-financial-planning');
 box.append(element('h3','Modelled costs by trimester'),element('p',financialIdentityLabel(data)),element('p','Academic simulation · Not an official university payment schedule. Invoice dates and instalment rules are unavailable.'));
 if(t?.status!=='available'){box.append(element('p','A full-programme estimate is required.'));target.append(box);return;}
 const overall=element('dl',null,'m3-money-list');
 for(const [label,value] of [['Gross educational liability',t.totals.grossEducationalLiability],['Scholarship reduction',t.totals.scholarshipReduction],['Net educational liability',t.totals.netEducationalLiability],['Refundable deposit',t.totals.refundableDeposit],['Total cash required',t.totals.cashRequired]])overall.append(element('dt',label),element('dd',money(value)));
 box.append(overall);
 if(t.resultStatus!=='resolved')box.append(element('p','Scholarship benefits remain unresolved. Known gross costs are shown; reductions, net costs and final cash requirements remain unknown.'));
 for(const year of [...new Set(t.periods.map(p=>p.year))]){
  box.append(element('h4','Year '+year));const grid=element('div',null,'m3-timeline-grid');
  for(const period of t.periods.filter(p=>p.year===year)){
   const card=element('section',null,'m3-decision-card');card.append(element('h5','Trimester '+period.term+' · Year '+year+', period '+period.trimesterInYear));
   const list=element('dl',null,'m3-money-list');for(const [label,value] of [['Gross educational liability',period.grossEducationalLiability],['Award reduction',period.scholarshipReduction],['Net educational liability',period.netEducationalLiability],['Refundable deposit',period.refundableDeposit],['Cash required',period.cashRequired]])list.append(element('dt',label),element('dd',money(value)));card.append(list);
   if(period.cashRequired===null)card.append(element('p','Known cash before scholarship: '+money(period.grossCashRequired)));
   const expanded=detail('Itemized costs and cumulative totals',card),items=element('dl',null,'m3-money-list');
   for(const [label,value] of [['Tuition fees',period.tuition],['Other mandatory charges',period.mandatoryOther],['Transfer processing',period.processing],['Synthetic tax',period.tax],['Cumulative gross liability',period.cumulativeGrossLiability],['Cumulative net liability',period.cumulativeNetLiability],['Cumulative cash required',period.cumulativeCashRequired]])items.append(element('dt',label),element('dd',money(value)));expanded.append(items);grid.append(card);
  }
  box.append(grid);
 }
 target.append(box);
}
