// Identity and presentation helpers only. No calculation, approval or consent.
export const normalizeReference = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const words=s=>new Set(normalizeReference(s).split(' ').filter(Boolean));
export function programmeName(p){
 const name=p.name||p.title||'';
 const last=[...name.matchAll(/\(([^)]+)\)/g)].at(-1)?.[1];
 if(last&&!/honours|hons|m\.b\.b\.s/i.test(last)&&/Information (?:Systems|Technology)/i.test(name))return last;
 return name.replace(/^Bachelor (?:of|in) (?:Arts|Science|Communication|Technology) \((?:Honours|Hons)\)\s*/i,'').replace(/^Bachelor (?:of|in) /i,'').replace(/\s*\((?:Honours|Hons)\)/ig,'').replace(/ with Honours$/i,'');
}
export function referenceDuration(duration,mode){
 if(!duration)return 'Unknown in the retained evidence';
 const n=duration.replace(/[-–]/g,' ').replace(/\s+/g,' '),wanted=mode==='full_time'?'full':mode==='part_time'?'part':null;
 if(wanted){
  const prefix=new RegExp(wanted+' time\\s*:?\\s*(?:normal\\s*)?(\\d+(?:\\.\\d+)?\\s*years?)','i').exec(n),suffix=new RegExp('(\\d+(?:\\.\\d+)?\\s*years?)\\s*\\('+wanted+' time\\)','i').exec(n);
  if(prefix||suffix)return (prefix||suffix)[1];
 }
 if(/full time/i.test(n)&&/part time/i.test(n))return 'Mode-dependent; see full qualification details';
 return duration;
}
export function referenceFeePeriod(value){return typeof value==='string'?value.replace(/\b(20\d{2})-(0[1-9]|1[0-2])\b/g,(_,y,m)=>['January','February','March','April','May','June','July','August','September','October','November','December'][Number(m)-1]+' '+y):'Unconfirmed';}
// Degree aliases normalize words, not evidence or financial scope. Explicit
// qualifications constrain the population before any subject/family matching.
function degreeText(value){return normalizeReference(value).replace(/\bph d\b|\bdoctor of philosophy\b|\bdoctorate\b/g,'phd').replace(/\bm phil\b|\bmphil\b/g,'master philosophy').replace(/\bm sc\b|\bmsc\b/g,'master science').replace(/\bmba\b/g,'master business administration').replace(/\bb sc\b|\bbsc\b/g,'bachelor science').replace(/\bb eng\b|\bbeng\b/g,'bachelor engineering').replace(/\bpgdip\b/g,'postgraduate diploma').replace(/\b(master|bachelor) s\b/g,'$1').replace(/\b(?:with )?(?:honours|hons)\b|\b(?:of|in)\b/g,' ').replace(/\s+/g,' ').trim();}
export function qualificationType(value){const n=degreeText(value);return /^phd\b/.test(n)?'phd':/^postgraduate diploma\b/.test(n)?'postgraduate_diploma':/^master\b/.test(n)?'master':/^foundation\b/.test(n)?'foundation':/^bachelor\b/.test(n)?'bachelor':null;}
const uniqueProgrammes=rows=>[...new Map(rows.map(r=>[r.academicOffering?.offeringId||r.scope.programmeId,r])).values()];
export function analyseProgrammeRequest(text,rows){
 const n=degreeText(text).replace(/\b(?:students?|applicants?|studying)\b/g,' ').replace(/\s+/g,' ').trim(),hay=' '+n+' ',unique=uniqueProgrammes(rows),cfs=/\b(?:centre for foundation studies|cfs)\b/.test(n),types=[...new Set([...n.matchAll(/\b(postgraduate diploma|phd|master|foundation|bachelor)\b/g)].map(m=>m[1].replace(' ','_')))];
 if(cfs&&!types.includes('foundation'))types.push('foundation');
 const level=/\bpostgraduate\b/.test(n)?'postgraduate':/\bundergraduate\b/.test(n)?'undergraduate':null;
 const explicitQualification=types.length>0||!!level;
 const compatible=unique.filter(r=>(!types.length||types.includes(qualificationType(r.data.name)))&&(!level||(r.academicOffering?.qualificationLevel||(/^(master|phd|postgraduate_diploma)$/.test(qualificationType(r.data.name))?'postgraduate':'undergraduate'))===level));
 const hits=[],short={'utar-ise-kampar':['ise','ig'],'utar-cs-kampar':['cs'],'utar-se-sungai-long':['se']};
 const afterDegree=n.replace(/^.*?\b(?:postgraduate diploma|phd|master|foundation|bachelor)\b/,'').replace(/\bsungai long\b|\b(?:full|part) time\b|\b(?:what|are|the|fees?|tuition|costs?|for|international|malaysian|students?|kampar|campus|conventional|mode|nec|and|onwards)\b|\d+/g,' ').replace(/\s+/g,' ').trim();
 for(const r of compatible){const type=qualificationType(r.data.name),name=degreeText(r.data.name),aliases=[name,degreeText(programmeName(r.data)),...(r.data.aliases||[]).map(degreeText),...(short[r.scope.programmeId]||[])];
  if(explicitQualification&&type){const subject=type==='bachelor'?degreeText(programmeName(r.data)):name.replace(/^(?:postgraduate diploma|phd|master|foundation)\s*/,'').replace(/^(?:science|arts) (?=\S)/,'');if(subject)aliases.push(type.replace('_',' ')+' '+subject);}
  for(const a of new Set(aliases)){if(a.length<2||a==='phd'&&afterDegree)continue;let start=hay.indexOf(' '+a+' ');while(start>=0){hits.push({r,start,end:start+a.length+2,length:a.length});start=hay.indexOf(' '+a+' ',start+1);}}
 }
 const exact=hits.filter(h=>!hits.some(x=>x.r.scope.programmeId!==h.r.scope.programmeId&&x.start<=h.start&&x.end>=h.end&&x.length>h.length));let matches=uniqueProgrammes(exact.map(h=>h.r));
 if(!matches.length&&!explicitQualification){const family=['engineering','business administration','information systems','science'].find(f=>hay.includes(' '+f+' '));if(family)matches=compatible.filter(r=>degreeText(r.data.name).includes(family));}
 if(!matches.length&&types.length===1&&types[0]==='foundation'&&(cfs||afterDegree.replace(/\b(?:programmes?|programs?|courses?|studies|centre)\b/g,' ').trim()===''))matches=compatible;
 const variants=[...(/\bconventional\b/.test(n)?['conventional']:[]),...(/\b2u2i\b/.test(n)?['2u2i']:[]),...(/\bwork based learning\b|\bwbl\b/.test(n)?['work_based_learning']:[])];
 if(variants.length){const identities=new Set(matches.map(r=>r.academicOffering?.programmeIdentityId||r.scope.programmeId));matches=compatible.filter(r=>identities.has(r.academicOffering?.programmeIdentityId||r.scope.programmeId)&&variants.includes(r.academicOffering?.deliveryVariant||'conventional'));}
 const nec=n.match(/\bnec (\d{4})\b/)?.[1];if(nec)matches=matches.filter(r=>r.academicOffering?.necFields.includes(nec));
 const beforeCampus=matches,campuses=[...(/\bkampar\b/.test(n)?['kampar']:[]),...(/\bsungai long\b/.test(n)?['sungai long']:[])];if(campuses.length)matches=matches.filter(r=>campuses.includes(normalizeReference(r.data.campus)));
 return {matches,matchStrategy:exact.length?'named':matches.length?'family':'none',explicitQualification,qualificationTypes:types,campuses,variants,campusMismatch:beforeCampus.length>0&&!matches.length&&campuses.length>0,compatibleCampusChoices:beforeCampus};
}
export function resolveProgrammes(text,rows){return analyseProgrammeRequest(text,rows).matches;}
export function programmeLabel(r,rows=[]){const o=r.academicOffering;let label=o?.displayLabel||r.data.name+' · '+r.data.campus;if(o){const variants=new Set(rows.filter(x=>x.academicOffering?.programmeIdentityId===o.programmeIdentityId).map(x=>x.academicOffering.deliveryVariant));const variant=o.deliveryVariant.replaceAll('_',' ');if(variants.size>1&&!normalizeReference(label).includes(variant))label+=' · '+variant;}return label;}
const schemeAliases={
 '258':['top achievers','utar scholarship for top achievers','top achievers scholarship'],
 '269':['sibling study grant','sibling grant','sibling parent study grant','malaysian family grant'],
 '270':['international family rebate','international sibling rebate'],
 '279':['ptptn'], '280':['mara','tesp'], '281':['epf','kwsp','employee provident fund']
};
const ignored=new Set('tell me about the a an utar scholarship scholarships study programme program undergraduate postgraduate bachelor master phd foundation for of and what are is its requirements conditions cover coverage how much does it can i my parents use tuition students available apply at please financial funding assistance information on more'.split(' '));
export function resolveSchemes(text,records){
 const n=normalizeReference(text),hay=' '+n+' ';
 const aliasHits=records.filter(r=>(schemeAliases[r.versionId]||[]).some(a=>hay.includes(' '+a+' ')));
 if(aliasHits.length&&!/health sciences|mbbs|medicine/.test(n))return aliasHits;
 const query=[...words(text)].filter(w=>!ignored.has(w));if(!query.length)return [];
 const hits=records.map(r=>{const title=normalizeReference(r.data.name||r.data.title),set=words(title),matched=query.filter(w=>set.has(w));return {r,score:matched.length,exact:hay.includes(' '+title+' ')};}).filter(x=>x.exact||(x.score>=Math.min(2,query.length)&&x.score/query.length>=0.6));
 const max=Math.max(0,...hits.map(x=>x.exact?100:x.score));return hits.filter(x=>(x.exact?100:x.score)===max).map(x=>x.r);
}
export function sourceIdentity(s){
 try{const u=new URL(s.url);u.hash='';for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k))u.searchParams.delete(k);return u.href+'\n'+(s.sourceSHA256||'');}catch{return '';}
}
export function deduplicateSources(records){
 const map=new Map();for(const r of records)for(const s of r.sources||[]){const key=sourceIdentity(s);if(!key)continue;const existing=map.get(key);if(existing){existing.supportedClaims=[...new Set([...existing.supportedClaims,...(s.supportedClaims||[r.data.title])])];}else map.set(key,{...s,supportedClaims:s.supportedClaims||[r.data.title]});}return [...map.values()];
}
export function consolidateFunding(records){
 const epf=records.filter(r=>['281','408'].includes(r.versionId)&&r.data.routeType==='savings_withdrawal');
 const output=records.filter(r=>!epf.some(e=>e===r));if(epf.length){const primary=epf.find(r=>r.versionId==='281')||epf[0];output.push({...primary,equivalentVersionIds:[...new Set(epf.flatMap(r=>r.equivalentVersionIds||[r.versionId]))],sources:deduplicateSources(epf)});}
 return output;
}
const priority={confirmed_open:0,recurring_or_continuous:1,future_window:2,unconfirmed:3,conflicting:4,confirmed_closed:5,expired:6,historical_reference:7};
export function selectFunding(records,{includePast=false,onlyPast=false,programme=null,studentCategory=null}={}){
 return consolidateFunding(records).map(r=>{let score=r.referenceRelevance||0,note=r.referenceRelevanceNote||null;if(r.kind==='scholarship_information'&&(programme||studentCategory)){const evidence=normalizeReference((r.data.conditions||[]).join(' '));if(programme&&evidence.includes(normalizeReference(programme))){score+=2;note='The retained conditions mention this programme; eligibility is not determined.';}if(/malaysia(?:n)? citizen/.test(evidence))score+=studentCategory==='Malaysian'?1:studentCategory==='international'?-1:0;}return {...r,referenceRelevance:score,referenceRelevanceNote:note};}).filter(r=>onlyPast?['expired','confirmed_closed','historical_reference'].includes(r.availabilityCategory):includePast||!['expired','confirmed_closed','historical_reference','conflicting'].includes(r.availabilityCategory)).sort((a,b)=>(priority[a.availabilityCategory]??8)-(priority[b.availabilityCategory]??8)||(b.referenceRelevance||0)-(a.referenceRelevance||0)||Number(Boolean(b.data.benefit))-Number(Boolean(a.data.benefit))||a.data.title.localeCompare(b.data.title));
}
export function availabilityLabel(category){return ({confirmed_open:'Open in the retained source window — confirm before applying',recurring_or_continuous:'Recurring scheme — current funding needs confirmation',future_window:'Upcoming source window — confirm dates',unconfirmed:'Application availability needs confirmation',conflicting:'Conflicting availability — confirm with the provider',confirmed_closed:'Closed — not a current opportunity',expired:'Expired — not a current opportunity',historical_reference:'Historical reference — not a current opportunity'})[category]||'Availability not established';}
